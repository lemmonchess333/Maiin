/**
 * Progressive long runs in race-prep plans.
 *
 * ── The defect this pins against ─────────────────────────────────────────
 *
 * `pickLongTemplateId` used to choose ONE template for the whole plan from a
 * single `peakLongKm >= 15` comparison. Measured against the real generator
 * before the fix, a 27-week plan produced:
 *
 *     5k       longest long run = long_10k
 *     10k      longest long run = long_10k
 *     half     longest long run = long_15k
 *     marathon longest long run = long_15k
 *
 * A marathoner trained to 15 km and then raced 42.2 km — a 2.8x jump — and
 * `peakLongKm: 32` in RACE_CONFIGS was dead data, only ever feeding that
 * `>= 15`, which is why half and marathon were identical.
 *
 * ── What is asserted, and what would be circular ─────────────────────────
 *
 * The temptation with a ramp is to recompute the expected distance with the
 * same formula and compare — which pins consistency, not behaviour, and
 * survives almost any mutation of the formula. So the assertions here are
 * PROPERTIES a training block must have and the old code demonstrably did
 * not: monotone-non-decreasing up to a peak, a peak proportional to the race
 * distance, distinct plans for distinct distances, cutbacks that step DOWN,
 * and a base that starts near `baseLongKm` rather than at the ceiling.
 */
import { describe, it, expect } from "vitest";

import {
  generateRacePlanV2,
  easyRunMinutesForWeek,
  longRunKmForWeek,
  longTierForKm,
  maxSchedulableLongKm,
  PEAK_HOLD_FRACTION,
  LONG_RUN_MAX_MINUTES,
  MARATHON_LONG_RUN_MAX_MINUTES,
  TAPER_WEEKS_BY_DISTANCE,
  getRaceFloorWeeks,
  type RunVolumePreset,
} from "../runScheduler";
import { generateSchedule } from "@/lib/scheduleUtils";
import {
  RACE_PACE_LONG_LADDERS,
  racePaceLongTemplateId,
  OFF_LADDER_RUN_TEMPLATE_IDS,
  RUN_TEMPLATES,
} from "@/lib/workoutTemplates";
import {
  addLocalDays,
  localDateString,
  localWeekKey,
  parseLocalDate,
} from "@/lib/dateHelpers";

const CURRENT = "2026-06-01";
const WEEK_START = localWeekKey(parseLocalDate(CURRENT));
const DISTANCES = ["5k", "10k", "half", "marathon"] as const;

function targetDate(daysAhead: number): string {
  const d = parseLocalDate(CURRENT);
  d.setDate(d.getDate() + daysAhead);
  return localDateString(d);
}

function plan(args: {
  distance: (typeof DISTANCES)[number];
  daysAhead: number;
  volume?: RunVolumePreset;
}) {
  return generateRacePlanV2({
    recentLayoff: "none",
    weekSchedule: generateSchedule(2, 4),
    raceGoal: {
      distance: args.distance,
      targetDate: targetDate(args.daysAhead),
    },
    weeklyRunDays: 4,
    currentDate: CURRENT,
    weekStart: WEEK_START,
    tuning: { volume: args.volume ?? "standard", difficulty: "standard" },
  });
}

/* The distance ladder's long runs. Run26 (2): an ultra's or a trail
   race's long runs in time on feet are a ladder of their own, which these
   road plans never reach (`ultraTrailPlans.test.ts`). */
const DISTANCE_LONG = RUN_TEMPLATES.filter(
  (t) => t.type === "long" && !t.config.timeOnFeet
);
const LONG_KM_BY_ID = new Map(
  DISTANCE_LONG.map((t) => [t.id, t.config.targetDistanceKm ?? 0])
);
const LONG_MIN_BY_ID = new Map(
  DISTANCE_LONG.map((t) => [t.id, t.estimatedDuration])
);
const MIN_BY_ID = new Map(
  RUN_TEMPLATES.map((t) => [t.id, t.estimatedDuration])
);

/** Total prescribed minutes per week. */
function minutesPerWeek(p: { weeks: { templateId: string }[][] }): number[] {
  return p.weeks.map((wk) =>
    wk.reduce((s, d) => s + (MIN_BY_ID.get(d.templateId) ?? 0), 0)
  );
}

/** The long run's share of its own week's minutes, per week. */
function longSharePerWeek(p: { weeks: { templateId: string }[][] }): number[] {
  const totals = minutesPerWeek(p);
  return p.weeks.map((wk, i) => {
    const long = wk.reduce(
      (max, d) => Math.max(max, LONG_MIN_BY_ID.get(d.templateId) ?? 0),
      0
    );
    return totals[i] === 0 ? 0 : long / totals[i];
  });
}

/** Per-week longest prescribed long run in km; 0 for weeks with none
 *  (taper and race weeks drop the long run to an easy run by design). */
function longKmPerWeek(p: { weeks: { templateId: string }[][] }): number[] {
  return p.weeks.map((week) =>
    week.reduce(
      (max, d) => Math.max(max, LONG_KM_BY_ID.get(d.templateId) ?? 0),
      0
    )
  );
}

/** Every long template a plan can emit, across the whole input space. */
function emittedLongIds(): Set<string> {
  const emitted = new Set<string>();
  for (const distance of DISTANCES) {
    for (const daysAhead of [60, 120, 200, 300]) {
      for (const volume of ["lighter", "standard", "bigger"] as const) {
        for (const d of plan({ distance, daysAhead, volume }).weeks.flat()) {
          if (LONG_KM_BY_ID.has(d.templateId)) emitted.add(d.templateId);
        }
      }
    }
  }
  return emitted;
}

describe("LONG_RUN_TIERS ↔ RUN_TEMPLATES", () => {
  it("every long template under the marathon's time cap is reachable by some plan", () => {
    // The scheduler keeps its own ordered ladder rather than deriving it, so
    // a template added to the registry without a tier (or a tier pointing at
    // a template that was renamed away) is invisible until a plan emits an
    // id the prefill can't resolve. A rung nothing can reach is the same
    // dead data as the `peakLongKm: 32` this module was written to fix.
    // Run24 (6): `long_15k` and `long_25k` stay in the registry so a plan
    // that holds them still reads; the 2 km ladder climbs past them.
    // Run24 (5): a long run with race-pace blocks is a plain rung's twin,
    // held in place of it in a build week, so a rung is reached by either
    // (B6); each twin's rung is one the plans reach, and every twin a plan
    // holds is one of the ladders'.
    // A3: 7 and 9 km are a new runner's first plan's (`newRunnerReturns`).
    const retired = OFF_LADDER_RUN_TEMPLATE_IDS;
    const isTwin = (id: string) =>
      Boolean(RUN_TEMPLATES.find((t) => t.id === id)?.config.racePaceBlocks);
    const reachable = new Set(
      [...LONG_MIN_BY_ID.entries()]
        .filter(
          ([id, min]) =>
            min <= MARATHON_LONG_RUN_MAX_MINUTES &&
            !retired.has(id) &&
            !isTwin(id)
        )
        .map(([id]) => id)
    );
    const emitted = emittedLongIds();
    const rungOf = (id: string) =>
      isTwin(id) ? `long_${LONG_KM_BY_ID.get(id)}k` : id;
    expect(new Set([...emitted].map(rungOf))).toEqual(reachable);
    const twins = new Set([
      ...RACE_PACE_LONG_LADDERS.marathon,
      ...RACE_PACE_LONG_LADDERS.half,
    ]);
    for (const id of emitted) if (isTwin(id)) expect(twins).toContain(id);
    for (const twin of twins) {
      const km = LONG_KM_BY_ID.get(twin)!;
      const plain = [...reachable].find((id) => LONG_KM_BY_ID.get(id) === km);
      expect(plain, twin).toBeDefined();
      expect(
        racePaceLongTemplateId(
          plain!,
          RUN_TEMPLATES.find((t) => t.id === twin)!.config.racePaceBlocks!.race
        )
      ).toBe(twin);
    }
  });

  it("a long run past 150 minutes is the marathon's alone (Run24 (1))", () => {
    // Daniels caps the long run at 150 minutes; the marathon takes up to
    // 180 (Run24 (1)) and its ladder tops out at 32 km. Pin both halves, so
    // raising either cap is a deliberate act with a failing test attached.
    expect(LONG_MIN_BY_ID.get("long_30k")).toBeGreaterThan(
      LONG_RUN_MAX_MINUTES
    );
    const marathonIds = new Set<string>();
    for (const distance of DISTANCES)
      for (const daysAhead of [60, 120, 200, 300])
        for (const volume of ["lighter", "standard", "bigger"] as const)
          for (const d of plan({ distance, daysAhead, volume }).weeks.flat()) {
            const min = LONG_MIN_BY_ID.get(d.templateId);
            if (min === undefined) continue;
            if (distance === "marathon") marathonIds.add(d.templateId);
            expect(min, `${distance}: ${d.templateId}`).toBeLessThanOrEqual(
              distance === "marathon"
                ? MARATHON_LONG_RUN_MAX_MINUTES
                : LONG_RUN_MAX_MINUTES
            );
          }
    expect(marathonIds.has("long_32k")).toBe(true);
  });

  it("longTierForKm never prescribes MORE than asked, and floors at the shortest tier", () => {
    const ladder = [...LONG_KM_BY_ID.values()].sort((a, b) => a - b);
    const shortest = ladder[0];
    for (let km = 0; km <= 40; km += 0.5) {
      const chosen = LONG_KM_BY_ID.get(longTierForKm(km))!;
      if (km >= shortest) expect(chosen, `${km}km`).toBeLessThanOrEqual(km);
      else expect(chosen, `${km}km`).toBe(shortest);
    }
  });
});

describe("the long run progresses toward the race", () => {
  it("a marathon plan peaks far above a 5K plan (the 2.8x-jump defect)", () => {
    const peaks = Object.fromEntries(
      DISTANCES.map((d) => [
        d,
        Math.max(...longKmPerWeek(plan({ distance: d, daysAhead: 200 }))),
      ])
    ) as Record<(typeof DISTANCES)[number], number>;

    // Strictly ordered by race demand. Pre-fix, half === marathon === 15
    // and 5k === 10k === 10, so ALL THREE of these comparisons failed.
    expect(peaks["5k"]).toBeLessThan(peaks["10k"]);
    expect(peaks["10k"]).toBeLessThan(peaks.half);
    expect(peaks.half).toBeLessThan(peaks.marathon);
    // And the marathon peak is a credible fraction of the race rather than a
    // third of it. 25km/42.2km ≈ 0.59 — essentially Hansons' deliberately
    // conservative ~26km ceiling, which is where the 150-minute time cap
    // lands. 15km (0.36) was not defensible under any methodology.
    expect(peaks.marathon / 42.2).toBeGreaterThan(0.55);
  });

  it("the ramp actually ramps — a long marathon block uses several tiers", () => {
    const weekly = longKmPerWeek(
      plan({ distance: "marathon", daysAhead: 200 })
    );
    const tiers = new Set(weekly.filter((km) => km > 0));
    expect(tiers.size).toBeGreaterThanOrEqual(3);
    // First long run is near base, not at the ceiling.
    const first = weekly.find((km) => km > 0)!;
    expect(first).toBeLessThan(Math.max(...weekly));
  });

  it("the trend is non-decreasing except at cutbacks, and cutbacks step DOWN", () => {
    // Tests the shape rather than the formula: every week either holds,
    // rises, or is a genuine step back. A ramp that sawtoothed randomly
    // would satisfy neither.
    for (let w = 0; w < 30; w++) {
      const km = longRunKmForWeek({
        weekIndex: w,
        totalWeeks: 30,
        baseLongKm: 14,
        peakLongKm: 32,
        taperWeeks: 3,
        volume: "standard",
      });
      const prev =
        w === 0
          ? null
          : longRunKmForWeek({
              weekIndex: w - 1,
              totalWeeks: 30,
              baseLongKm: 14,
              peakLongKm: 32,
              taperWeeks: 3,
              volume: "standard",
            });
      expect(km, `week ${w}`).toBeGreaterThanOrEqual(14);
      if (prev !== null && km < prev) {
        // A step down is only legal as a cutback, and must recover next week.
        const next = longRunKmForWeek({
          weekIndex: w + 1,
          totalWeeks: 30,
          baseLongKm: 14,
          peakLongKm: 32,
          taperWeeks: 3,
          volume: "standard",
        });
        expect(next, `cutback at week ${w} must recover`).toBeGreaterThan(km);
      }
    }
  });

  it("inserts cutback weeks rather than climbing every single week", () => {
    const kms = Array.from({ length: 20 }, (_, w) =>
      longRunKmForWeek({
        weekIndex: w,
        totalWeeks: 24,
        baseLongKm: 14,
        peakLongKm: 32,
        taperWeeks: 3,
        volume: "standard",
      })
    );
    const stepsDown = kms.filter((km, i) => i > 0 && km < kms[i - 1]).length;
    expect(stepsDown).toBeGreaterThan(0);
  });

  it("the peak lands on the last pre-taper week, not before the block ends", () => {
    for (const distance of DISTANCES) {
      const taperWeeks = TAPER_WEEKS_BY_DISTANCE[distance];
      const totalWeeks = 20;
      const lastRamp = totalWeeks - 1 - taperWeeks - 1;
      const args = {
        totalWeeks,
        baseLongKm: 14,
        peakLongKm: 32,
        taperWeeks,
        volume: "standard" as const,
      };
      const atPeak = longRunKmForWeek({ ...args, weekIndex: lastRamp });
      for (let w = 0; w < lastRamp; w++) {
        expect(
          longRunKmForWeek({ ...args, weekIndex: w }),
          `${distance} week ${w}`
        ).toBeLessThanOrEqual(atPeak);
      }
      // Run17: the ramp ends at the peak the ceiling lets THIS runner
      // schedule — 26 km on the nominal table, held for the last ~15% of
      // the ramp — not at the 32 km the config declares, which left the
      // last six weeks flat at the ceiling tier.
      expect(maxSchedulableLongKm(null)).toBe(26);
      expect(atPeak).toBeLessThanOrEqual(26 * (1 + PEAK_HOLD_FRACTION));
      expect(atPeak).toBeGreaterThanOrEqual(26);
      expect(longTierForKm(atPeak)).toBe("long_26k");
    }
  });
});

describe("Run17 — the ceiling measures the runner's own pace: 150 minutes, and 180 for the marathon (Run24 (1))", () => {
  const marathon = (easyPaceSPerKm: number | null) =>
    generateRacePlanV2({
      recentLayoff: "none",
      weekSchedule: generateSchedule(2, 4),
      raceGoal: { distance: "marathon", targetDate: targetDate(20 * 7) },
      weeklyRunDays: 4,
      currentDate: CURRENT,
      weekStart: WEEK_START,
      easyPaceSPerKm,
    });
  const peakKm = (out: ReturnType<typeof generateRacePlanV2>) =>
    Math.max(
      ...out.weeks.flat().map((r) => LONG_KM_BY_ID.get(r.templateId) ?? 0)
    );

  const marathonCeiling = { maxMinutes: MARATHON_LONG_RUN_MAX_MINUTES };

  it("no confirmed benchmark → the nominal table", () => {
    // Run24 (6): the 2 km ladder's 26 km is its nominal 145 minutes.
    expect(maxSchedulableLongKm(null)).toBe(26);
    expect(maxSchedulableLongKm(undefined)).toBe(26);
    expect(longTierForKm(32)).toBe("long_26k");
    // The marathon's 180 minutes take the nominal 32 km's 180.
    expect(maxSchedulableLongKm(null, marathonCeiling)).toBe(32);
    // The race is on a Monday 20 weeks on, the plan's 21st week: a week of
    // rolling base, then a 20-week block (Run24 (3)), which climbs a rung a
    // week (Run23) to the 32 km rung before its taper.
    expect(peakKm(marathon(null))).toBe(32);
  });

  it("5:00/km → 30 km fits in 150 minutes, and the marathon reaches its 32 km cap", () => {
    expect(maxSchedulableLongKm(300)).toBe(30);
    expect(longTierForKm(32, 300)).toBe("long_30k");
    expect(longTierForKm(40, 300, marathonCeiling)).toBe("long_32k");
    // A week of base and a 20-week block (Run24 (3)), as above.
    expect(peakKm(marathon(300))).toBe(32);
  });

  it("6:00/km → 24 km fits the 150 and 30 km sits on the marathon's 180", () => {
    expect(maxSchedulableLongKm(360)).toBe(24);
    expect(maxSchedulableLongKm(360, marathonCeiling)).toBe(30);
    expect(peakKm(marathon(360))).toBe(30);
  });

  it("7:00/km → 24 km takes 168 minutes: past the 150, inside the marathon's 180", () => {
    expect(maxSchedulableLongKm(420)).toBe(20);
    expect(longTierForKm(32, 420)).toBe("long_20k");
    expect(longTierForKm(32, 420, marathonCeiling)).toBe("long_24k");
    expect(peakKm(marathon(420))).toBe(24);
  });

  it("never drops under a long run already run (Run24 (1))", () => {
    // A 7:30 /km runner's 180 minutes reach 24 km; one who has run 26 keeps it.
    expect(maxSchedulableLongKm(450, marathonCeiling)).toBe(24);
    expect(
      maxSchedulableLongKm(450, { ...marathonCeiling, floorKm: 26.4 })
    ).toBe(26);
  });

  it("a pace so slow that no tier fits still yields the shortest tier — the floor, not the ceiling", () => {
    expect(longTierForKm(32, 3600)).toBe("long_6k");
  });

  it("the ramp is monotone to the emitted peak — no flat run at the ceiling before the last ramp week", () => {
    for (const pace of [null, 300, 360, 420]) {
      const out = marathon(pace);
      const taperWeeks = TAPER_WEEKS_BY_DISTANCE.marathon;
      const longs = out.weeks
        .slice(0, out.totalWeeks - taperWeeks - 1)
        .map((w) => w.find((r) => r.type === "long"))
        .map((r) => (r ? (LONG_KM_BY_ID.get(r.templateId) ?? 0) : 0));
      const peak = Math.max(...longs);
      // The first week AT the peak tier is the last ramp week or a week
      // within one tier step of it: the curve reaches the ceiling, it does
      // not sit on it for six weeks.
      const firstAtPeak = longs.indexOf(peak);
      const weeksAtPeak = longs.filter((k) => k === peak).length;
      expect(
        weeksAtPeak,
        `pace ${pace}: weeks at peak ${peak}`
      ).toBeGreaterThanOrEqual(1);
      // A coarse ladder near the ceiling (15 → 20 km at 7:00/km) spends
      // longer at the top than a fine one; the property is "not flat for
      // the whole second half", not a fixed count.
      expect(
        weeksAtPeak,
        `pace ${pace}: weeks at peak ${peak}`
      ).toBeLessThanOrEqual(Math.ceil(longs.length / 2));
      expect(firstAtPeak).toBeGreaterThan(longs.length / 2);
    }
  });

  it("bigger never peaks below standard (both clamp to the same ceiling)", () => {
    for (const pace of [null, 300, 420]) {
      const std = longRunKmForWeek({
        weekIndex: 14,
        totalWeeks: 20,
        baseLongKm: 14,
        peakLongKm: 32,
        taperWeeks: 3,
        volume: "standard",
        easyPaceSPerKm: pace,
      });
      const big = longRunKmForWeek({
        weekIndex: 14,
        totalWeeks: 20,
        baseLongKm: 14,
        peakLongKm: 32,
        taperWeeks: 3,
        volume: "bigger",
        easyPaceSPerKm: pace,
      });
      expect(big).toBeGreaterThanOrEqual(std);
    }
  });
});

describe("the WEEK progresses, not just the long run", () => {
  it("a 10K plan is no longer 27 identical weeks", () => {
    // The measurement that prompted this: with a ladder starting at 10 km and
    // a fixed easy_30, every 10K week was `easy_30 ×3 + long_10k` = 145 min,
    // for 27 weeks. Both halves had to change — a finer ladder at the bottom
    // AND an easy run that ramps.
    const weekly = minutesPerWeek(plan({ distance: "10k", daysAhead: 200 }));
    expect(new Set(weekly).size).toBeGreaterThan(3);
    const longs = longKmPerWeek(plan({ distance: "10k", daysAhead: 200 }));
    expect(new Set(longs.filter((k) => k > 0)).size).toBeGreaterThan(1);
  });

  it("a 5K plan progresses too — the ladder floor no longer swallows it", () => {
    const longs = longKmPerWeek(plan({ distance: "5k", daysAhead: 200 }));
    expect(new Set(longs.filter((k) => k > 0)).size).toBeGreaterThan(1);
  });

  it("the long run stops being most of the week", () => {
    // Pre-fix the peak marathon week was 260 min of which the long run was
    // 170 — 65% of weekly volume in one session, which no methodology
    // programmes.
    //
    // Measured now, on a 4-run week: marathon peaks at 56%, half at 45%, 10K
    // at 33%, 5K at 28%. Daniels' rule is 25-30%, so the short races are
    // inside it and the marathon is not. Be honest about that rather than
    // asserting a number the code doesn't hit: a 25 km long run IS half the
    // week when the other three runs are 40-50 minutes, and the fix for that
    // is more run days — the user's `weekSchedule` to give, not the
    // scheduler's to invent. What the scheduler owes is that the share stops
    // GROWING with distance beyond the point of absurdity, which is what
    // these bounds hold.
    const shares = Object.fromEntries(
      DISTANCES.map((d) => [
        d,
        Math.max(...longSharePerWeek(plan({ distance: d, daysAhead: 200 }))),
      ])
    ) as Record<(typeof DISTANCES)[number], number>;
    expect(shares["5k"]).toBeLessThan(0.35);
    expect(shares["10k"]).toBeLessThan(0.4);
    expect(shares.half).toBeLessThan(0.5);
    expect(shares.marathon).toBeLessThan(0.6);
  });

  it("the EASY runs themselves progress, not just total volume", () => {
    // Written first as `peak weekly minutes > 1.5x the first week`, which
    // passed with the easy runs pinned at 30 forever — the long run alone
    // moves total volume that far. Mutation-testing caught it. The claim in
    // the name is about the easy runs, so assert that: more than one easy
    // tier is prescribed, and the longest of them exceeds the base.
    const easyMinutes = new Set<number>();
    for (const d of plan({
      distance: "marathon",
      daysAhead: 200,
    }).weeks.flat()) {
      const t = RUN_TEMPLATES.find((x) => x.id === d.templateId);
      if (t?.type === "easy") easyMinutes.add(t.estimatedDuration);
    }
    expect(easyMinutes.size).toBeGreaterThan(1);
    expect(Math.max(...easyMinutes)).toBeGreaterThan(Math.min(...easyMinutes));
  });

  it("total weekly volume rises across a block", () => {
    const weekly = minutesPerWeek(
      plan({ distance: "marathon", daysAhead: 200 })
    );
    // Ignore the taper/race tail; compare the first ramp week to the peak.
    const first = weekly[0];
    const peak = Math.max(...weekly.slice(0, weekly.length - 4));
    expect(peak).toBeGreaterThan(first * 1.5);
  });

  it("easy runs ramp on the SAME cutbacks as the long run", () => {
    // A cutback that only steps the long run back is a redistribution, not a
    // cutback. Both must dip in the same week.
    const args = { totalWeeks: 24, taperWeeks: 3, volume: "standard" as const };
    for (let w = 1; w < 18; w++) {
      const easyDown =
        easyRunMinutesForWeek({ ...args, weekIndex: w }) <
        easyRunMinutesForWeek({ ...args, weekIndex: w - 1 });
      const longDown =
        longRunKmForWeek({
          ...args,
          weekIndex: w,
          baseLongKm: 14,
          peakLongKm: 32,
        }) <
        longRunKmForWeek({
          ...args,
          weekIndex: w - 1,
          baseLongKm: 14,
          peakLongKm: 32,
        });
      expect(easyDown, `week ${w}`).toBe(longDown);
    }
  });

  it("the taper cuts easy volume back to base rather than carrying the peak in", () => {
    const p = plan({ distance: "marathon", daysAhead: 200 });
    const weekly = minutesPerWeek(p);
    const peak = Math.max(...weekly.slice(0, weekly.length - 4));
    // The last three non-race weeks are the taper: the first takes Run22's
    // 75% of the build's longest, the others less.
    const [first, ...rest] = weekly.slice(weekly.length - 4, weekly.length - 1);
    expect(first).toBeLessThan(peak * 0.75);
    // Run24 (3) and (5): a 20-week block's biggest week holds its 1 km
    // repeats (46 minutes) where a longer block's held an hour's
    // progression run, so the same taper weeks come to 60.4% of it.
    for (const wk of rest) expect(wk).toBeLessThan(peak * 0.61);
  });
});

describe("degenerate plans stay safe", () => {
  it("no headroom (peak <= base) is a flat line at base, for every volume", () => {
    for (const volume of ["lighter", "standard", "bigger"] as const) {
      for (let w = 0; w < 8; w++) {
        expect(
          longRunKmForWeek({
            weekIndex: w,
            totalWeeks: 8,
            baseLongKm: 14,
            peakLongKm: 14,
            taperWeeks: 2,
            volume,
          }),
          `${volume} week ${w}`
        ).toBe(14);
      }
    }
  });

  it("a plan with no pre-taper room never ramps", () => {
    // totalWeeks - 1 - taperWeeks - 1 <= 0: the whole plan is taper + race.
    for (let w = 0; w < 4; w++) {
      expect(
        longRunKmForWeek({
          weekIndex: w,
          totalWeeks: 4,
          baseLongKm: 14,
          peakLongKm: 32,
          taperWeeks: 3,
          volume: "standard",
        })
      ).toBe(14);
    }
  });

  it("a below-floor plan never exceeds baseLongKm, under any volume", () => {
    // The finish-safely shape. `bigger` used to need an explicit coercion to
    // "standard" here; it is now structural (the caller passes peak === base).
    for (const volume of ["lighter", "standard", "bigger"] as const) {
      const p = plan({ distance: "marathon", daysAhead: 14, volume });
      expect(p.belowFloor).toBe(true);
      // marathon baseLongKm is 14 → the 10K tier is the most it can pick.
      for (const km of longKmPerWeek(p)) expect(km).toBeLessThanOrEqual(10);
    }
  });

  it("a below-floor plan has no room to ramp — so the caller's cap is redundant TODAY", () => {
    // Honest bookkeeping for a guard whose mutation currently survives.
    //
    // generateRacePlanV2's below-floor branch passes peakLongKm ===
    // baseLongKm to stop "bigger" inflating a finish-safely week. Swapping
    // that back to config.peakLongKm changes no output, because
    //     belowFloor   ⇔ totalWeeks < taperWeeks + 1
    //     ramp exists  ⇔ totalWeeks - taperWeeks - 2 > 0
    // are mutually exclusive: the pre-taper window is already empty.
    //
    // That makes the cap defence-in-depth rather than the thing enforcing
    // the rule — fine, but only while the two definitions stay this far
    // apart. Pin the arithmetic so LOWERING getRaceFloorWeeks fails here and
    // whoever does it knows the cap has just become load-bearing.
    for (const distance of DISTANCES) {
      const taperWeeks = TAPER_WEEKS_BY_DISTANCE[distance];
      const floor = getRaceFloorWeeks(distance);
      for (let totalWeeks = 1; totalWeeks < floor; totalWeeks++) {
        const lastRampWeek = totalWeeks - 1 - taperWeeks - 1;
        expect(
          lastRampWeek,
          `${distance} @ ${totalWeeks}w`
        ).toBeLessThanOrEqual(0);
      }
    }
  });

  it("out-of-range week indices clamp instead of extrapolating", () => {
    const args = {
      totalWeeks: 20,
      baseLongKm: 14,
      peakLongKm: 32,
      taperWeeks: 3,
      volume: "standard" as const,
    };
    expect(longRunKmForWeek({ ...args, weekIndex: -5 })).toBe(14);
    const beyond = longRunKmForWeek({ ...args, weekIndex: 99 });
    expect(beyond).toBeLessThanOrEqual(32);
  });

  it("caps a returning runner's long run at +2 km above their longest completed run of the 30 days before it, without perturbing steady runners", () => {
    const returningCapped = generateRacePlanV2({
      recentLayoff: "detrained",
      weekSchedule: generateSchedule(2, 4),
      raceGoal: { distance: "half", targetDate: targetDate(84) },
      weeklyRunDays: 4,
      currentDate: CURRENT,
      weekStart: WEEK_START,
      tuning: { volume: "standard", difficulty: "standard" },
      // Came back two weeks ago, but only ran 4-5 km easy runs and skipped the
      // opening long runs — calendar re-entry must not climb past the floor.
      recentRuns: [
        { date: "2026-04-05", distance: 12000, duration: 4200 },
        { date: "2026-05-18", distance: 4000, duration: 1500 },
        { date: "2026-05-24", distance: 5000, duration: 1850 },
        { date: "2026-05-29", distance: 5000, duration: 1850 },
      ],
    });
    const returningLong = returningCapped.weeks[0].find(
      (r) => r.type === "long"
    );
    expect(LONG_KM_BY_ID.get(returningLong!.templateId)!).toBeLessThanOrEqual(
      8
    );

    const steady = generateRacePlanV2({
      recentLayoff: "none",
      weekSchedule: generateSchedule(2, 4),
      raceGoal: { distance: "marathon", targetDate: targetDate(112) },
      weeklyRunDays: 4,
      currentDate: CURRENT,
      weekStart: WEEK_START,
      tuning: { volume: "standard", difficulty: "standard" },
      recentRuns: [
        { date: "2026-05-24", distance: 8000, duration: 2880 },
        { date: "2026-05-28", distance: 6000, duration: 2160 },
      ],
    });
    const steadyLong = steady.weeks[0].find((r) => r.type === "long");
    expect(LONG_KM_BY_ID.get(steadyLong!.templateId)!).toBeGreaterThanOrEqual(
      14
    );
  });

  /* Pgm9 STATUS (owner): the cap is one rule for the week given, the weeks
     shown ahead and the first week back. */
  describe("the long-run cap, the same in every week", () => {
    const longKmOf = (week: readonly { type: string; templateId: string }[]) =>
      LONG_KM_BY_ID.get(week.find((r) => r.type === "long")?.templateId ?? "");
    const shift = (days: number) =>
      localDateString(addLocalDays(parseLocalDate(CURRENT), days));

    it("opens a first week back after 21 days or more at a share of the run before the break", () => {
      // Away 34 days from a 16 km long run, the race far enough out that the
      // plan is in its rolling base: 45% of it, and then a rung a week.
      const away = generateRacePlanV2({
        recentLayoff: "detrained",
        weekSchedule: generateSchedule(2, 4),
        raceGoal: { distance: "half", targetDate: targetDate(141) },
        weeklyRunDays: 4,
        currentDate: CURRENT,
        weekStart: WEEK_START,
        tuning: { volume: "standard", difficulty: "standard" },
        recentRuns: [
          { date: shift(-41), distance: 16000, duration: 5760 },
          { date: shift(-34), distance: 16000, duration: 5760 },
        ],
      });
      expect(longKmOf(away.weeks[0])).toBe(8);
      // A rung a week from there, as the weeks ahead are given.
      expect(longKmOf(away.weeks[1])).toBe(10);
    });

    it("counts the 30 days before the long run, not the 21 before its Monday (Eng1 call 15)", () => {
      // A 14 km run, then 6 km ones less than ten days apart, so no break
      // (`isReturnFrom`), the last eight days ago. The week's long run is
      // Saturday 6 June.
      const plan = (fourteenOn: number) =>
        generateRacePlanV2({
          recentLayoff: "gap",
          weekSchedule: generateSchedule(2, 4),
          raceGoal: { distance: "marathon", targetDate: targetDate(64) },
          weeklyRunDays: 4,
          currentDate: CURRENT,
          weekStart: WEEK_START,
          tuning: { volume: "standard", difficulty: "standard" },
          recentRuns: [
            { date: shift(fourteenOn), distance: 14000, duration: 5040 },
            { date: shift(-17), distance: 6000, duration: 2160 },
            { date: shift(-8), distance: 6000, duration: 2160 },
          ],
        });
      // 25 days before the Monday is 30 before the Saturday: capped at one
      // rung over the 14 km, the plan's own 14 km stands. The 21 days
      // before the Monday read only the 6 km ones.
      expect(longKmOf(plan(-25).weeks[0])).toBe(14);
      // A day earlier is outside the month before the long run: held at the
      // 6 km in it, as last week had no run. The return's opening 12 km
      // stood in for the cap before, twice the month's longest run.
      expect(longKmOf(plan(-26).weeks[0])).toBe(6);
    });

    it("shows a week ahead with the long run it will be given, when the plan is followed", () => {
      // Back ten days ago after 47 off, with 10 km run since: this week's
      // long run is a rung over that, though it was run before the plan's
      // first week, and a week ahead a rung over this one, as if it were run.
      const runs = [
        { date: shift(-57), distance: 16000, duration: 5760 },
        { date: shift(-10), distance: 6000, duration: 2160 },
        { date: shift(-8), distance: 10000, duration: 3600 },
        { date: shift(-4), distance: 6000, duration: 2160 },
      ];
      const base = {
        weekSchedule: generateSchedule(2, 4),
        raceGoal: { distance: "marathon" as const, targetDate: targetDate(64) },
        weeklyRunDays: 4,
        tuning: {
          volume: "standard" as const,
          difficulty: "standard" as const,
        },
      };
      const now = generateRacePlanV2({
        ...base,
        recentLayoff: "detrained",
        currentDate: CURRENT,
        weekStart: WEEK_START,
        recentRuns: runs,
      });
      expect(longKmOf(now.weeks[0])).toBe(12);
      expect(longKmOf(now.weeks[1])).toBe(14);
      // Next Monday, this week's runs done as planned: the week given.
      const nextMonday = shift(7);
      const done = now.weeks[0].map((run) => {
        const t = RUN_TEMPLATES.find((x) => x.id === run.templateId)!;
        return {
          date: run.date!,
          distance: (t.config.targetDistanceKm ?? 5) * 1000,
          duration: t.estimatedDuration * 60,
        };
      });
      const given = generateRacePlanV2({
        ...base,
        recentLayoff: "detrained",
        currentDate: nextMonday,
        weekStart: localWeekKey(parseLocalDate(nextMonday)),
        recentRuns: [...done, ...runs],
        planTotalWeeks: now.totalWeeks,
      });
      expect(longKmOf(given.weeks[0])).toBe(longKmOf(now.weeks[1]));
    });
  });
});

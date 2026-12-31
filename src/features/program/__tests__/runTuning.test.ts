/**
 * Pgm6 — run-plan tuning knobs (locked 2026-07-04: exactly two knobs,
 * volume preset + difficulty; no mileage cap, no free-form dials).
 *
 * The invariants pinned here are the ones that keep the knobs SAFE in a
 * correctness-critical engine:
 *
 *   1. `standard`/`standard` (and absent tuning) is BYTE-IDENTICAL to the
 *      pre-Pgm6 output — existing users' plans cannot shift under them.
 *   2. Safety rules always beat the knobs: below-floor plans ignore
 *      "bigger"; compressed plans ignore "harder". Conservative knobs
 *      ("lighter"/"gentler") are always honoured.
 *   3. B8: each choice is a step a person can see in their plan, or it is
 *      off with its reason (`tuningEffect.test.ts`).
 *   4. Each knob does exactly what its settings copy claims and nothing
 *      else (volume touches only long-run tier; difficulty touches only
 *      quality composition).
 */
import { describe, it, expect } from "vitest";
import {
  generateRacePlanV2,
  runTuningFromProfile,
  DEFAULT_RUN_TUNING,
  type RunTuning,
} from "../runScheduler";
import { buildPlan } from "../planBuilder";
import { isTimeTrialTemplateId, RUN_TEMPLATES } from "@/lib/workoutTemplates";
import { generateSchedule } from "@/lib/scheduleUtils";
import {
  localDateString,
  localWeekKey,
  parseLocalDate,
} from "@/lib/dateHelpers";

const CURRENT = "2026-06-01";
const WEEK_START = localWeekKey(parseLocalDate(CURRENT));

function targetDate(daysAhead: number): string {
  const d = parseLocalDate(CURRENT);
  d.setDate(d.getDate() + daysAhead);
  return localDateString(d);
}

function plan(args: {
  distance: "5k" | "10k" | "half" | "marathon";
  daysAhead: number;
  runDays?: number;
  liftDays?: number;
  tuning?: RunTuning;
}) {
  return generateRacePlanV2({
    recentLayoff: "none",
    weekSchedule: generateSchedule(args.liftDays ?? 2, args.runDays ?? 3),
    raceGoal: {
      distance: args.distance,
      targetDate: targetDate(args.daysAhead),
    },
    weeklyRunDays: args.runDays ?? 3,
    currentDate: CURRENT,
    weekStart: WEEK_START,
    tuning: args.tuning,
  });
}

const allDays = (p: { weeks: { templateId: string; type: string }[][] }) =>
  p.weeks.flat();

/** The distinct long-run tiers a plan actually prescribes, ascending km. */
function longTiersUsed(p: {
  weeks: { templateId: string; type: string }[][];
}): number[] {
  const km = new Set<number>();
  for (const d of allDays(p)) {
    const t = RUN_TEMPLATES.find((x) => x.id === d.templateId);
    if (t?.type === "long" && t.config.targetDistanceKm)
      km.add(t.config.targetDistanceKm);
  }
  return [...km].sort((a, b) => a - b);
}

/** Longest long run the plan prescribes, in km (0 if it prescribes none). */
function peakLongKmOf(p: {
  weeks: { templateId: string; type: string }[][];
}): number {
  const tiers = longTiersUsed(p);
  return tiers.length === 0 ? 0 : tiers[tiers.length - 1];
}

describe("Pgm6 — default equivalence (invariant 1)", () => {
  const DISTANCES = ["5k", "10k", "half", "marathon"] as const;
  const HORIZONS = [10, 30, 60, 120];

  it("absent tuning === explicit standard/standard, for every distance × horizon", () => {
    for (const distance of DISTANCES) {
      for (const daysAhead of HORIZONS) {
        const untuned = plan({ distance, daysAhead });
        const standard = plan({
          distance,
          daysAhead,
          tuning: { volume: "standard", difficulty: "standard" },
        });
        expect(standard).toEqual(untuned);
      }
    }
  });
});

describe("Pgm6 — volume knob", () => {
  it("lighter lowers the marathon ceiling without flattening the ramp", () => {
    // The knob used to clamp every distance to the 10K tier, which made a
    // "lighter" marathon and a "lighter" half byte-identical — the same
    // defect the progressive long run exists to fix. It now scales the
    // distance's OWN peak, so the plan stays race-relative.
    const lighter = plan({
      distance: "marathon",
      daysAhead: 120,
      tuning: { volume: "lighter", difficulty: "standard" },
    });
    const standard = plan({ distance: "marathon", daysAhead: 120 });
    expect(peakLongKmOf(lighter)).toBeLessThan(peakLongKmOf(standard));
    // Still a real progression, not a flat line at base.
    expect(longTiersUsed(lighter).length).toBeGreaterThan(1);
  });

  it("lighter keeps the half and the marathon distinguishable", () => {
    // The regression guard for the old absolute clamp: under `lighter` both
    // distances collapsed onto long_10k for every week of the plan.
    const half = plan({
      distance: "half",
      daysAhead: 120,
      tuning: { volume: "lighter", difficulty: "standard" },
    });
    const marathon = plan({
      distance: "marathon",
      daysAhead: 120,
      tuning: { volume: "lighter", difficulty: "standard" },
    });
    expect(peakLongKmOf(marathon)).toBeGreaterThan(peakLongKmOf(half));
  });

  it("bigger takes a 10K plan's long run a rung past standard's", () => {
    // Run24 (6): 25% over the 10K's 12 km is 15, and the 2 km ladder's
    // rung under it is 14.
    const standard = plan({ distance: "10k", daysAhead: 60 });
    expect(peakLongKmOf(standard)).toBeLessThanOrEqual(12);
    const bigger = plan({
      distance: "10k",
      daysAhead: 60,
      tuning: { volume: "bigger", difficulty: "standard" },
    });
    expect(allDays(bigger).some((d) => d.templateId === "long_14k")).toBe(true);
  });

  it("bigger does NOT inflate a 5K plan (peak 8km stays under the bigger threshold)", () => {
    const p = plan({
      distance: "5k",
      daysAhead: 60,
      tuning: { volume: "bigger", difficulty: "standard" },
    });
    expect(allDays(p).some((d) => d.templateId === "long_15k")).toBe(false);
  });

  it("bigger is IGNORED below the taper-safe floor — finish-safely never inflates (invariant 2)", () => {
    // Marathon 2 weeks out → belowFloor. baseLongKm=14 would clear the
    // bigger threshold (10) if the clamp were missing.
    const standard = plan({ distance: "marathon", daysAhead: 14 });
    const bigger = plan({
      distance: "marathon",
      daysAhead: 14,
      tuning: { volume: "bigger", difficulty: "standard" },
    });
    expect(standard.belowFloor).toBe(true);
    expect(bigger).toEqual(standard);
  });

  it("volume never touches quality composition", () => {
    const standard = plan({ distance: "half", daysAhead: 90 });
    const lighter = plan({
      distance: "half",
      daysAhead: 90,
      tuning: { volume: "lighter", difficulty: "standard" },
    });
    const qualityOf = (p: typeof standard) =>
      allDays(p)
        .filter((d) => d.type === "tempo" || d.type === "intervals")
        .map((d) => d.templateId);
    expect(qualityOf(lighter)).toEqual(qualityOf(standard));
  });
});

describe("Pgm6 — difficulty knob", () => {
  it("gentler schedules no intervals in the build: a tempo on the first rung, light sessions in the base and a sharpener in the taper", () => {
    const p = plan({
      distance: "half",
      daysAhead: 90,
      tuning: { volume: "standard", difficulty: "gentler" },
    });
    // B8: the base and the taper keep theirs, every other week, where
    // gentler had none in either.
    expect(
      allDays(p)
        .filter((d) => d.type === "intervals")
        .every((d) => /^(fartlek|hills_6x30s|sharpener)/.test(d.templateId))
    ).toBe(true);
    expect(
      allDays(p)
        .filter((d) => d.type === "tempo" && d.templateId !== "half_race")
        .map((d) => d.templateId)
        .filter(
          (id) =>
            ![
              "tempo_20",
              "cruise_3x8",
              "progression_40",
              "sharpener_half",
            ].includes(id)
        )
    ).toEqual([]);
    // Quality still exists (every other build week), just gentler.
    expect(allDays(p).some((d) => d.type === "tempo")).toBe(true);
  });

  it("gentler halves build quality: at most every other build week carries a quality session", () => {
    const standard = plan({ distance: "marathon", daysAhead: 120 });
    const gentler = plan({
      distance: "marathon",
      daysAhead: 120,
      tuning: { volume: "standard", difficulty: "gentler" },
    });
    const qualityWeeks = (p: typeof standard) =>
      p.weeks.filter((w) =>
        w.some((d) => d.type === "tempo" || d.type === "intervals")
      ).length;
    expect(qualityWeeks(gentler)).toBeLessThan(qualityWeeks(standard));
  });

  it("harder adds a second quality session to build weeks with a spare slot", () => {
    const standard = plan({ distance: "marathon", daysAhead: 120, runDays: 4 });
    const harder = plan({
      distance: "marathon",
      daysAhead: 120,
      runDays: 4,
      tuning: { volume: "standard", difficulty: "harder" },
    });
    const maxQualityInAWeek = (p: typeof standard) =>
      Math.max(
        ...p.weeks.map(
          (w) =>
            w.filter((d) => d.type === "tempo" || d.type === "intervals").length
        )
      );
    expect(maxQualityInAWeek(standard)).toBe(1);
    expect(maxQualityInAWeek(harder)).toBe(2);
    // A harder build week carries BOTH flavours, not a duplicate (a week
    // whose time trial took its tempo aside, Run24 (4)).
    const doubleWeek = harder.weeks.find(
      (w) =>
        !w.some((d) => isTimeTrialTemplateId(d.templateId)) &&
        w.filter((d) => d.type === "tempo" || d.type === "intervals").length ===
          2
    );
    const types = (doubleWeek ?? [])
      .filter((d) => d.type === "tempo" || d.type === "intervals")
      .map((d) => d.type)
      .sort();
    expect(types).toEqual(["intervals", "tempo"]);
  });

  it("harder is IGNORED on compressed plans — safety caps win (invariant 2)", () => {
    // Half 5 weeks out: below minWeeks (8), above floor (3) → compressed.
    const standard = plan({ distance: "half", daysAhead: 35 });
    const harder = plan({
      distance: "half",
      daysAhead: 35,
      tuning: { volume: "standard", difficulty: "harder" },
    });
    expect(standard.compressed).toBe(true);
    expect(standard.belowFloor).toBe(false);
    expect(harder).toEqual(standard);
  });

  it("harder never adds taper or race-week work — arrive fresh", () => {
    const harder = plan({
      distance: "10k",
      daysAhead: 60,
      runDays: 4,
      tuning: { volume: "standard", difficulty: "harder" },
    });
    const standard = plan({ distance: "10k", daysAhead: 60, runDays: 4 });
    // Compare the final two weeks (taper + race) verbatim.
    expect(harder.weeks.slice(-2)).toEqual(standard.weeks.slice(-2));
  });
});

describe("Pgm6 — runTuningFromProfile", () => {
  it("missing or foreign values fall back to standard (lazy default, no migration)", () => {
    expect(runTuningFromProfile({})).toEqual(DEFAULT_RUN_TUNING);
    expect(
      runTuningFromProfile({ runVolume: "mega", runDifficulty: "insane" })
    ).toEqual(DEFAULT_RUN_TUNING);
  });

  it("valid persisted values pass through", () => {
    expect(
      runTuningFromProfile({ runVolume: "lighter", runDifficulty: "harder" })
    ).toEqual({ volume: "lighter", difficulty: "harder" });
  });
});

describe("Pgm6 — planBuilder threading", () => {
  it("persists the knobs on profileUpdates and applies them to the generated runDays", () => {
    const out = buildPlan({
      primaryGoal: "hypertrophy",
      nutritionPhase: "recomp",
      experience: "intermediate",
      liftDays: 2,
      preferredSplit: "full_body",
      runMode: "race_prep",
      weeklyRunDays: 3,
      raceGoal: { distance: "marathon", targetDate: targetDate(120) },
      equipment: "full_gym",
      injuries: [],
      currentDate: CURRENT,
      runTuning: { volume: "lighter", difficulty: "gentler" },
    });
    expect(out.profileUpdates.runVolume).toBe("lighter");
    expect(out.profileUpdates.runDifficulty).toBe("gentler");
    // Week 0 of a lighter marathon plan carries no 15K long run.
    expect(
      (out.programState.runDays ?? []).some((d) => d.templateId === "long_15k")
    ).toBe(false);
  });

  it("defaults to standard/standard when runTuning is omitted", () => {
    const out = buildPlan({
      primaryGoal: "hypertrophy",
      nutritionPhase: "recomp",
      experience: "intermediate",
      liftDays: 2,
      preferredSplit: "full_body",
      runMode: "freeform",
      weeklyRunDays: 0,
      equipment: "full_gym",
      injuries: [],
      currentDate: CURRENT,
    });
    expect(out.profileUpdates.runVolume).toBe("standard");
    expect(out.profileUpdates.runDifficulty).toBe("standard");
  });
});

describe("Run18 — build weeks keep one easy run whenever there is room for one", () => {
  const isQuality = (d: { type: string }) =>
    d.type === "tempo" || d.type === "intervals";

  it("harder at THREE run days is one quality session, not two (the easy day survives)", () => {
    const harder = plan({
      distance: "marathon",
      daysAhead: 120,
      runDays: 3,
      tuning: { volume: "standard", difficulty: "harder" },
    });
    for (const week of harder.weeks) {
      const quality = week.filter(isQuality).length;
      const easy = week.filter((d) => d.type === "easy").length;
      if (quality > 0)
        expect(easy, "a build week with quality").toBeGreaterThan(0);
      expect(quality).toBeLessThanOrEqual(1);
    }
  });

  it("every uncompressed build week with ≥3 run days carries an easy run, for every distance × frequency × difficulty", () => {
    for (const distance of ["5k", "10k", "half", "marathon"] as const) {
      for (const runDays of [3, 4, 5, 6]) {
        for (const difficulty of ["gentler", "standard", "harder"] as const) {
          const out = plan({
            distance,
            daysAhead: 140,
            runDays,
            liftDays: 1,
            tuning: { volume: "standard", difficulty },
          });
          if (out.compressed) continue;
          out.weeks.forEach((week, i) => {
            if (!week.some(isQuality)) return; // base / taper / race weeks
            expect(
              week.some((d) => d.type === "easy"),
              `${distance} ${runDays}d ${difficulty} week ${i}`
            ).toBe(true);
          });
        }
      }
    }
  });

  it("the 2-run-day week stays long + quality — the long run is the week's easy work", () => {
    const out = plan({ distance: "half", daysAhead: 120, runDays: 2 });
    const buildWeek = out.weeks.find((w) => w.some(isQuality));
    expect(buildWeek).toBeDefined();
    expect(buildWeek!.filter(isQuality).length).toBe(1);
    expect(buildWeek!.some((d) => d.type === "long")).toBe(true);
    expect(buildWeek!.some((d) => d.type === "easy")).toBe(false);
  });
});

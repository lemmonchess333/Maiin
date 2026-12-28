/**
 * Booking the next race after a marathon or longer, over many people, races
 * and days: the two whole weeks after it hold easy runs only, however the
 * week comes to be built (the save, the rollover, a change of layout), and
 * the week after them (two after 50 miles or 100K) steps back up, easy runs
 * only, before the plan for the next race carries on as the one it was. A
 * race booked the day after a marathon put intervals four days after it, and
 * then went from three 20-minute runs to a whole week of the plan.
 */
import { describe, expect, it } from "vitest";
import fc from "fast-check";
import type { UserProfile } from "@/lib/auth";
import { assertProperty } from "@/test/property";
import {
  addLocalDays,
  localDateString,
  localWeekKey,
  parseLocalDate,
} from "@/lib/dateHelpers";
import { easyWeeksBanner } from "@/lib/easyWeeksAfterRace";
import { getRaceGoalPlannerState } from "@/lib/raceGoalPlanner";
import { buildRaceCockpitViewModel } from "@/lib/runProgrammeViewModel";
import {
  isRecoveryRunDay,
  RECOVERY_RUN_WHY,
  runSessionExplainer,
} from "@/lib/runSessionExplainer";
import {
  BACK_TO_BACK_MINUTES,
  backToBackId,
  RUN_TEMPLATES,
} from "@/lib/workoutTemplates";
import { layoutRunWeek } from "../layoutRunWeek";
import { buildPlan, type PlanBuilderInput } from "../planBuilder";
import { raceWeekNeedsBuilding, runWeekKeyOf } from "../programMaintenance";
import type {
  ProgramState,
  RaceDistance,
  ScheduledRunDay,
} from "../programTypes";
import {
  easyUntil,
  easyWeeksIn,
  isStepUpWeek,
  planCarriesOn,
} from "../recoveryRace";
import { TAPER_WEEKS_BY_DISTANCE } from "../runPlanTiming";
import type { DatedRun } from "../layoffDetection";
import { DEFAULT_RUN_TUNING } from "../runScheduler";
import { plannedRunMinutes } from "../runTimeLimits";
import { nextRunWeek } from "../weekRollover";

const plus = (date: string, days: number) =>
  localDateString(addLocalDays(parseLocalDate(date), days));
const RACE_WEEK = "2027-04-05";
const LONG = ["marathon", "50k", "50mi", "100k"] as const;

const people = fc.record({
  liftDays: fc.integer({ min: 0, max: 4 }),
  runDays: fc.integer({ min: 2, max: 6 }),
  experience: fc.constantFrom("beginner", "intermediate", "advanced"),
  distance: fc.constantFrom(...LONG),
  raceDay: fc.integer({ min: 0, max: 6 }),
  /** Days after the race the next one is booked. */
  bookedAfter: fc.integer({ min: 0, max: 30 }),
  next: fc.constantFrom<RaceDistance>("5k", "10k", "half", "marathon", "50k"),
  /** Days from the race to the next one. */
  apart: fc.integer({ min: 20, max: 180 }),
  baseline: fc.option(
    fc.record({
      longestRunMinutes: fc.integer({ min: 60, max: 180 }),
      weeklyMinutes: fc.integer({ min: 120, max: 400 }),
    }),
    { nil: null }
  ),
});
type Person = typeof people extends fc.Arbitrary<infer T> ? T : never;

const minutesOf = (run: ScheduledRunDay) =>
  plannedRunMinutes(
    RUN_TEMPLATES.find((t) => t.id === run.templateId)!,
    null
  );

const BACK_TO_BACKS = new Set(BACK_TO_BACK_MINUTES.map(backToBackId));

const typeOf = (run: ScheduledRunDay) =>
  RUN_TEMPLATES.find((t) => t.id === (run.userOverride ?? run.templateId))
    ?.type;

function book(p: Person, distance: RaceDistance = p.distance) {
  const race = plus(RACE_WEEK, p.raceDay);
  const today = plus(race, p.bookedAfter);
  // Booked before it is run.
  const next = {
    distance: p.next,
    targetDate: plus(race, Math.max(p.apart, p.bookedAfter + 2)),
  };
  const base = {
    primaryGoal: "running",
    experience: p.experience,
    nutritionPhase: "recomp",
    bodyweightKg: 70,
    liftDays: p.liftDays,
    equipment: "full_gym",
    sessionMinutes: 45,
    runMode: "race_prep",
    weeklyRunDays: p.runDays,
    raceGoal: { distance, targetDate: race },
    injuries: [],
    preferredSplit: "auto",
    currentDate: "2027-01-04",
    preserveHistory: false,
    ...(p.baseline
      ? {
          runningBaseline: {
            ...p.baseline,
            experience: "regular",
            recordedOn: "2027-01-04",
          },
        }
      : {}),
  } as unknown as PlanBuilderInput;
  const before = buildPlan(base);
  const recovering: ProgramState = {
    ...before.programState,
    liftWeekKey: localWeekKey(parseLocalDate(today)),
    runPlan: {
      ...before.programState.runPlan!,
      phase: "recovery",
      recoveryEndDate: plus(race, 28),
    },
  };
  const input = {
    ...base,
    currentDate: today,
    preserveHistory: true,
    existingState: recovering,
    raceGoal: next,
  } as unknown as PlanBuilderInput;
  const booked = buildPlan(input);
  const profile = {
    ...booked.profileUpdates,
    runMode: "race_prep",
    raceGoal: next,
    ...(p.baseline ? { runningBaseline: base.runningBaseline } : {}),
  } as unknown as UserProfile;
  return { race, today, next, input, booked, profile, recovering };
}

/** The weeks from the booking to the next race, as the rollover gives them:
 *  each week's Monday, runs and plan. */
function weeksOf(
  state: ProgramState,
  profile: UserProfile,
  until: string,
  recentRuns: readonly DatedRun[] | null = null
) {
  const weeks = [];
  let at = state;
  for (let i = 0; i < 40; i++) {
    const weekKey = runWeekKeyOf(at)!;
    weeks.push({ weekKey, runs: at.runDays ?? [], plan: at.runPlan! });
    const monday = plus(weekKey, 7);
    if (monday > until) break;
    const next = nextRunWeek(
      at,
      { weekStart: monday, date: monday },
      profile,
      "none",
      recentRuns
    );
    at = { ...at, runDays: next.runDays, runPlan: next.runPlan };
  }
  return weeks;
}

describe("the two weeks after a marathon or longer, with the next race booked", () => {
  it("hold easy runs only, whichever way each week is built", () => {
    assertProperty(
      fc.property(people, (p) => {
        const { race, today, next, booked, profile } = book(p);
        const until = easyUntil({ distance: p.distance, targetDate: race })!;
        // Two whole weeks: 14 days after a Sunday race, 20 after a Monday's.
        expect(until > plus(race, 14)).toBe(true);
        expect(until <= plus(race, 21)).toBe(true);
        const weeks = weeksOf(booked.programState, profile, next.targetDate);
        for (const { weekKey, runs, plan } of weeks) {
          const laid = layoutRunWeek({
            base: { ...booked.programState, runDays: runs, runPlan: plan },
            profile,
            weekSchedule: booked.weekSchedule,
            weeklyRunDays: p.runDays,
            tuning: DEFAULT_RUN_TUNING,
            today: weekKey > today ? weekKey : today,
            weekStart: weekKey,
            recentLayoff: "none",
            recentRuns: null,
          } as unknown as Parameters<typeof layoutRunWeek>[0]).runDays;
          for (const run of [...runs, ...(laid ?? [])]) {
            if (typeOf(run) === "race") continue;
            if (isStepUpWeek(plan.recoveryRace, next, weekKey))
              expect(["easy", "long"]).toContain(typeOf(run));
            if (run.date! >= until || !plan.recoveryRace) continue;
            expect([run.date, typeOf(run)]).toEqual([run.date, "easy"]);
            expect(["easy_20", "easy_30"]).toContain(run.templateId);
            expect(run.date! >= plus(race, 8)).toBe(true);
          }
        }
        // The next race keeps its day, and the plan gets there.
        const all = weeks.flatMap((w) => w.runs);
        expect(
          all.filter((r) => typeOf(r) === "race").map((r) => r.date)
        ).toEqual([next.targetDate]);
      }),
      { numRuns: 40 }
    );
  });

  it("change nothing after a half or shorter", () => {
    assertProperty(
      fc.property(
        people,
        fc.constantFrom<RaceDistance>("5k", "10k", "half"),
        (p, distance) => {
          const { booked, input } = book(p, distance);
          expect(booked.programState.runPlan?.recoveryRace).toBeUndefined();
          const { runDays } = buildPlan({
            ...input,
            existingState: { ...input.existingState!, runPlan: undefined },
          }).programState;
          expect(booked.programState.runDays).toEqual(runDays);
        }
      ),
      { numRuns: 25 }
    );
  });

  it("are followed by the weeks the plan had, and are not counted as weeks to build", () => {
    assertProperty(
      fc.property(people, (p) => {
        const { race, next, input, booked, profile } = book(p);
        // The same plan without the easy weeks: the race is a saved run, whose
        // recovery holds no hard run and no strides either way (`racedUntil`).
        const ran: DatedRun[] = [
          { date: race, templateId: `${p.distance}_race` },
        ];
        const fresh = buildPlan({
          ...input,
          recentRuns: ran,
          existingState: { ...input.existingState!, runPlan: undefined },
        } as PlanBuilderInput).programState;
        const plan = booked.programState.runPlan!;
        // What the plan says of its time is of the weeks it can build in.
        if (fresh.runPlan!.compressed) expect(plan.compressed).toBe(true);
        if (fresh.runPlan!.belowFloor) expect(plan.belowFloor).toBe(true);
        if (
          plan.compressed !== fresh.runPlan!.compressed ||
          plan.belowFloor !== fresh.runPlan!.belowFloor ||
          plan.compressed ||
          !plan.recoveryRace
        )
          return;
        const { from } = planCarriesOn(
          { distance: p.distance, targetDate: race },
          next
        )!;
        const later = (state: ProgramState, runs?: DatedRun[]) =>
          weeksOf(state, profile, next.targetDate, runs).filter(
            (w) => w.weekKey >= from
          );
        const own = later(fresh, ran);
        let caughtUp = true;
        later(booked.programState).forEach(({ runs }, i) => {
          const long = runs.find((r) => typeOf(r) === "long");
          const planned = own[i].runs.find((r) => r.date === long?.date);
          const held = !!long && minutesOf(long) < minutesOf(planned!);
          // The long run alone is held, while it climbs back to the plan's
          // (the next test); a taper after it takes its shares of that.
          if (held) caughtUp = false;
          if (caughtUp)
            expect(runs.map((r) => [r.date, r.templateId])).toEqual(
              own[i].runs.map((r) => [r.date, r.templateId])
            );
          else {
            expect(runs.map((r) => r.date)).toEqual(
              own[i].runs.map((r) => r.date)
            );
            if (long)
              expect(minutesOf(long)).toBeLessThanOrEqual(minutesOf(planned!));
          }
        });
      }),
      { numRuns: 25 }
    );
  });

  it.each([
    ["marathon", "half", 0],
    ["50k", "half", 0],
    ["50k", "marathon", 0],
    ["marathon", "marathon", 6],
    ["marathon", "marathon", 10],
  ] as const)(
    "keeps the fourth Sunday within one distance step after a %s, booking a %s %i days later",
    (distance, next, bookedAfter) => {
      const booking = book({
        liftDays: 3,
        runDays: 4,
        experience: "intermediate",
        distance,
        raceDay: 6,
        bookedAfter,
        next,
        apart: 56,
        baseline: { longestRunMinutes: 150, weeklyMinutes: 320 },
      });
      const { booked, profile, race } = booking;
      const weeks = weeksOf(booked.programState, profile, plus(race, 28));
      const distanceOn = (offset: number) => {
        const day = plus(race, offset);
        const run = weeks
          .find((w) => w.weekKey === localWeekKey(parseLocalDate(day)))
          ?.runs.find((r) => typeOf(r) === "long");
        const km = RUN_TEMPLATES.find((t) => t.id === run?.templateId)?.config
          ?.targetDistanceKm;
        expect(km, day).toBeGreaterThan(0);
        return km!;
      };
      const third = distanceOn(21);
      const fourth = distanceOn(28);
      expect(fourth).toBeLessThanOrEqual(third + 2);
    }
  );

  it("climb one rung at a time, including the first month after a marathon", () => {
    // Five weeks after 100K the plan's own long run came back at 18 km, from
    // 10: its starting point counted as run through its first four weeks,
    // which these had been.
    let climbs = 0;
    let earlyClimbs = 0;
    const KM = [6, 8, 10, 12, 14, 16, 18, 20, 22, 24, 26, 28, 30, 32];
    const MINUTES = Array.from({ length: 30 }, (_, k) => 60 + 15 * k);
    // Some ultra weeks use a distance template between two timed runs.
    // Compare in minutes on the planned run's own ladder throughout.
    const kmMinutes = KM.map((km) =>
      plannedRunMinutes(
        RUN_TEMPLATES.find((t) => t.id === `long_${km}k`)!,
        null
      )
    );
    assertProperty(
      fc.property(people, (p) => {
        const { race, next, booked, profile } = book({
          ...p,
          bookedAfter: p.bookedAfter % 8,
        });
        const plan = booked.programState.runPlan!;
        if (!plan.recoveryRace) return;
        const longs = weeksOf(booked.programState, profile, next.targetDate)
          .slice(0, 9)
          .flatMap((w) =>
            w.runs
              .filter(
                (r) => typeOf(r) === "long" && !BACK_TO_BACKS.has(r.templateId)
              )
              .map((r) => ({
                run: r,
                stepUp: isStepUpWeek(plan.recoveryRace, next, w.weekKey),
              }))
          );
        longs.forEach(({ run, stepUp }, i) => {
          const size = minutesOf(run);
          const rungs = RUN_TEMPLATES.find((t) => t.id === run.templateId)
            ?.config?.targetDistanceKm
            ? kmMinutes
            : MINUTES;
          const before = longs
            .slice(0, i)
            .filter(({ run: r }) => r.date! >= plus(run.date!, -30))
            .map(({ run: r }) => minutesOf(r));
          if (before.length === 0) return;
          const longest = Math.max(...before);
          // The second week stepping up asks for no less than the first.
          if (stepUp) expect(size, run.date).toBeGreaterThanOrEqual(longest);
          if (plus(race, 30) >= run.date!) earlyClimbs++;
          climbs++;
          expect(size, `${run.date} from ${longest}`).toBeLessThanOrEqual(
            rungs.find((rung) => rung > longest) ?? longest
          );
        });
      }),
      { numRuns: 60 }
    );
    expect(earlyClimbs).toBeGreaterThan(0);
    expect(climbs).toBeGreaterThan(40);
  });

  it("step back up to the plan, between the recovery's runs and its own", () => {
    let steps = 0;
    assertProperty(
      fc.property(people, (p) => {
        const { next, input, booked, profile } = book(p);
        const plan = booked.programState.runPlan!;
        const race = plan.recoveryRace;
        if (!race) return;
        const fresh = buildPlan({
          ...input,
          existingState: { ...input.existingState!, runPlan: undefined },
        } as PlanBuilderInput).programState;
        const minutes = (runs: ScheduledRunDay[]) =>
          runs
            .map((r) => RUN_TEMPLATES.find((t) => t.id === r.templateId)!)
            .reduce((sum, t) => sum + plannedRunMinutes(t, null), 0);
        const own = weeksOf(fresh, profile, next.targetDate);
        weeksOf(booked.programState, profile, next.targetDate).forEach(
          ({ weekKey, runs }) => {
            if (!isStepUpWeek(race, next, weekKey)) return;
            // Booked in this very week, the plan's own may start at the next.
            const planned = own.find((w) => w.weekKey === weekKey)?.runs;
            if (!planned) return;
            // The days are the plan's, and no run is longer than its own.
            expect(runs.map((r) => r.date)).toEqual(planned.map((r) => r.date));
            expect(runs.every((r) => typeOf(r) !== "race")).toBe(true);
            expect(minutes(runs)).toBeLessThanOrEqual(minutes(planned));
            // Something longer than the recovery's 30 minutes wherever the
            // plan's own week holds a run of over 50.
            const longest = (days: ScheduledRunDay[]) =>
              Math.max(0, ...days.map((r) => minutes([r])));
            const second = isStepUpWeek(race, next, plus(weekKey, -7));
            if (longest(planned) > 60 && !second) {
              expect(longest(runs)).toBeGreaterThan(30);
              expect(longest(runs)).toBeLessThanOrEqual(
                (longest(planned) + 30) / 2 + 1
              );
            }
            steps++;
          }
        );
      }),
      { numRuns: 30 }
    );
    expect(steps).toBeGreaterThan(10);
  });

  it("leave the taper no longer a run than the short weeks before it held", () => {
    // A taper takes its shares of the build's last week. Where that week was
    // one kept easy or stepping up, the plan's own, unheld, is not it.
    let tapers = 0;
    assertProperty(
      fc.property(people, (p) => {
        const { next, booked, profile } = book({
          ...p,
          // Three to six weeks on: the taper starts as the legs come back.
          apart: 21 + (p.apart % 22),
          bookedAfter: p.bookedAfter % 8,
        });
        const plan = booked.programState.runPlan!;
        const race = plan.recoveryRace;
        if (!race) return;
        const weeks = weeksOf(booked.programState, profile, next.targetDate);
        const last = weeks.length - 1 - TAPER_WEEKS_BY_DISTANCE[p.next] - 1;
        const before = weeks[last];
        if (!before || !isStepUpWeek(race, next, before.weekKey)) return;
        const minutes = (run: ScheduledRunDay) =>
          plannedRunMinutes(
            RUN_TEMPLATES.find((t) => t.id === run.templateId)!,
            null
          );
        const held = Math.max(
          30,
          ...before.runs.filter((r) => typeOf(r) === "easy").map(minutes)
        );
        for (const week of weeks.slice(last + 1))
          for (const run of week.runs) {
            // With a starting point the taper takes its shares of that.
            const most =
              typeOf(run) === "easy"
                ? held
                : typeOf(run) === "long" && !p.baseline
                  ? Math.max(30, ...before.runs.map(minutes))
                  : Infinity;
            if (most < Infinity) tapers++;
            expect(minutes(run), run.date).toBeLessThanOrEqual(most);
          }
      }),
      { numRuns: 60 }
    );
    expect(tapers).toBeGreaterThan(20);
  });

  it("taper the long run from the week stepping up, not the plan's own", () => {
    // A half forty days after a marathon: the week stepping up is all the
    // build there is, with a long run of 8 km. From the plan's own 10 km the
    // first taper week ran 8 km again.
    const { next, booked, profile, race } = book({
      distance: "marathon",
      next: "half",
      apart: 40,
      raceDay: 6,
      bookedAfter: 1,
      liftDays: 2,
      runDays: 3,
      experience: "advanced",
      baseline: null,
    } as Person);
    const longs = weeksOf(booked.programState, profile, next.targetDate).map(
      (w) => w.runs.find((r) => typeOf(r) === "long")?.templateId ?? null
    );
    expect(
      isStepUpWeek(
        { distance: "marathon", targetDate: race },
        next,
        plus(race, 15)
      )
    ).toBe(true);
    expect(longs.filter(Boolean)).toEqual(["long_8k", "long_6k"]);
  });

  it("say so on Train and before the save, and never where it is not so", () => {
    assertProperty(
      fc.property(people, (p) => {
        const { today, next, input, booked, profile } = book(p);
        for (const { weekKey, runs, plan } of weeksOf(
          booked.programState,
          profile,
          next.targetDate
        )) {
          const day = weekKey > today ? weekKey : today;
          const banner = easyWeeksBanner(plan, day);
          const others = runs.filter((r) => typeOf(r) !== "race");
          if (banner) {
            const steppingUp = isStepUpWeek(plan.recoveryRace, next, weekKey);
            expect(
              others.every(
                (r) =>
                  typeOf(r) === "easy" || (steppingUp && typeOf(r) === "long")
              )
            ).toBe(true);
            for (const run of others.filter((r) => typeOf(r) === "easy"))
              expect(
                runSessionExplainer({
                  type: "easy",
                  templateId: run.templateId,
                  inRecovery: isRecoveryRunDay(plan, run.date),
                } as Parameters<typeof runSessionExplainer>[0])
              ).toBe(RECOVERY_RUN_WHY);
          } else
            for (const run of others)
              expect(isRecoveryRunDay(plan, run.date)).toBe(false);
          // An empty week is built once, not on every load.
          if (runs.length === 0)
            expect(
              raceWeekNeedsBuilding(
                { runDays: runs, runPlan: plan },
                profile,
                day
              )
            ).toBe(false);
        }
        const plan = booked.programState.runPlan!;
        // Booked on the day itself, with no run day left in the week: the
        // week built is the next one, and it is built.
        if (booked.programState.runDays?.length === 0)
          expect(
            raceWeekNeedsBuilding(booked.programState, profile, today)
          ).toBe(false);
        const preview = getRaceGoalPlannerState({
          distance: p.next,
          targetDate: next.targetDate,
          currentDate: today,
          liftDays: p.liftDays,
          weeklyRunDays: p.runDays,
          tuning: DEFAULT_RUN_TUNING,
          existingState: input.existingState,
          runningBaseline: input.runningBaseline,
        } as Parameters<typeof getRaceGoalPlannerState>[0]);
        expect(preview.compressed).toBe(plan.compressed);
        expect(preview.belowFloor).toBe(plan.belowFloor);
        expect(
          preview.statusDescription.includes("while your legs recover")
        ).toBe(easyWeeksBanner(plan, today) !== null);
        // Opened again after the save, too.
        const again = getRaceGoalPlannerState({
          distance: p.next,
          targetDate: next.targetDate,
          currentDate: today,
          liftDays: p.liftDays,
          weeklyRunDays: p.runDays,
          tuning: DEFAULT_RUN_TUNING,
          existingState: booked.programState,
          runningBaseline: input.runningBaseline,
        } as Parameters<typeof getRaceGoalPlannerState>[0]);
        expect(
          again.statusDescription.includes("while your legs recover")
        ).toBe(easyWeeksBanner(plan, today) !== null);
        // The days a week it names are the plan's, not a recovery week's.
        if (
          !plan.recoveryRace ||
          next.targetDate >= planCarriesOn(plan.recoveryRace, next)!.from
        )
          expect(preview.recommendedRunDays).toBe(
            getRaceGoalPlannerState({
              distance: p.next,
              targetDate: next.targetDate,
              currentDate: today,
              liftDays: p.liftDays,
              weeklyRunDays: p.runDays,
              tuning: DEFAULT_RUN_TUNING,
              existingState: null,
              runningBaseline: input.runningBaseline,
            } as Parameters<typeof getRaceGoalPlannerState>[0])
              .recommendedRunDays
          );
        // "No weeks for a build" where the easy weeks took them all.
        const easy = easyWeeksIn(
          plan.recoveryRace,
          next.targetDate,
          plan.totalWeeks!
        );
        const card = buildRaceCockpitViewModel({
          raceGoal: next,
          currentWeek: plan.currentWeek,
          totalWeeks: plan.totalWeeks,
          compressed: plan.compressed === true,
          belowFloor: plan.belowFloor === true,
          easyWeeks: easy,
          todayKey: today,
        })!;
        if (card.compressed && !card.belowFloor && card.noBuild)
          expect(
            weeksOf(booked.programState, profile, next.targetDate)
              .flatMap((w) => w.runs)
              .filter((r) => ["tempo", "intervals"].includes(typeOf(r)!))
          ).toEqual([]);
      }),
      { numRuns: 25 }
    );
  });
});

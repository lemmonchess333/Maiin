/**
 * The plan's shape (owner, 29 November 2026) for each kind of plan a person
 * can have: what it draws, and where it draws nothing because the picture
 * would say nothing. The hybrid racer's numbers are held against the
 * simulator's own trace in `sim/planShape.sim.test.ts`; here each plan is
 * built as setup builds it (`buildOnboardingPlan`) and moved on as the
 * rollover moves it.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import type { UserProfile } from "@/lib/auth";
import {
  addLocalDays,
  localDateString,
  parseLocalDate,
} from "@/lib/dateHelpers";
import { buildOnboardingPlan } from "@/lib/onboardingPlan";
import type { OnboardingDraft } from "@/lib/onboardingDraft";
import { migrateProgramState } from "@/features/program/migrations";
import { planShape, runMinutesAtPace } from "@/features/program/planShape";
import {
  MAX_SHAPE_WEEKS,
  OPEN_PLAN_WEEKS,
  planShapeBelongsOn,
  planShapeLayout,
  type PlanShape,
} from "@/features/program/planShapeLayout";
import {
  normalizeProgramState,
  type ProgramState,
} from "@/features/program/programTypes";
import {
  regenerateRacePlan,
  rollLiftWeeks,
  rollRunWeeks,
} from "@/features/program/weekRollover";
import { trainingWeek } from "@/lib/trainingWeek";
import { restoreRealTimers } from "@/test/fakeTimers";

/** A Monday, from which every plan here is made. */
const START = "2026-03-09";

const day = (from: string, days: number) =>
  localDateString(addLocalDays(parseLocalDate(from), days));

const BASE: OnboardingDraft = {
  step: 7,
  primaryGoal: "general",
  daysPerWeek: 3,
  equipment: "full_gym",
  runFrequency: "none",
  runMode: "freeform",
  weeklyRunDays: 0,
  raceDistance: "10k",
  raceTargetDate: "",
  injuries: ["none"],
  gender: "male",
  heightCm: 178,
  weightKg: 80,
  heightUnit: "cm",
  weightUnit: "kg",
  trainingWhy: "",
  experience: "intermediate",
};

/** A runner's 5K, for a confirmed easy pace: about 6:22 /km easy. */
const RUN_FITNESS = {
  benchmark: { distanceM: 5000, timeS: 24 * 60 + 6 },
  vdot: 40,
  source: "manual" as const,
  updatedAt: `${START}T12:00:00.000Z`,
  pendingConfirmation: false,
};

interface Plan {
  state: ProgramState;
  profile: UserProfile;
  today: string;
}

function atNoon(date: string) {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(`${date}T12:00:00`));
}

/** A plan as setup makes it on `start`, as the loader reads it back. */
function setUp(
  answers: Partial<OnboardingDraft>,
  { start = START, runs = false } = {}
): Plan {
  atNoon(start);
  const draft = { ...BASE, ...answers };
  const plan = buildOnboardingPlan(draft, "recomp", start);
  const stamp = { toMillis: () => Date.now() };
  const profile = {
    uid: "plan-shape",
    onboardingComplete: true,
    createdAt: stamp,
    onboardingCompletedAt: stamp,
    ...plan.profileUpdates,
    experience: draft.experience,
    weightKg: draft.weightKg,
    runFrequency: draft.runFrequency,
    ...(runs ? { runFitness: RUN_FITNESS } : {}),
  } as unknown as UserProfile;
  const state = migrateProgramState(
    normalizeProgramState(plan.programState),
    start
  );
  return { state, profile, today: start };
}

/** The plan `weeks` weeks on, each week's sessions done, as the Monday
 *  rollover moves it. */
function liveOn(plan: Plan, weeks: number): Plan {
  let { state } = plan;
  let today = plan.today;
  for (let k = 0; k < weeks; k++) {
    state = {
      ...state,
      workouts: state.workouts.map((d) => ({ ...d, completed: true })),
    };
    today = day(today, 7);
    atNoon(today);
    state = rollRunWeeks(state, plan.profile, today, "none", null).state;
    state = rollLiftWeeks(state, plan.profile, today).state;
  }
  return { ...plan, state, today };
}

function shapeOf(plan: Plan): PlanShape | null {
  return planShape({
    profile: plan.profile,
    programState: plan.state,
    recentLayoff: "none",
    recentRuns: null,
    today: plan.today,
  });
}

function outlineOf(plan: Plan) {
  return (
    planShapeLayout({
      profile: plan.profile,
      programState: plan.state,
      recentLayoff: "none",
      recentRuns: null,
      today: plan.today,
    })?.outline ?? null
  );
}

const numbersWhere = (
  shape: PlanShape,
  test: (w: PlanShape["weeks"][number]) => boolean
) => shape.weeks.filter(test).map((w) => w.number);

/** A half marathon sixteen weeks out, on three lifts and four runs. */
const HYBRID_RACER: Partial<OnboardingDraft> = {
  trainingActivity: "both",
  runFrequency: "regular",
  runMode: "race_prep",
  weeklyRunDays: 4,
  raceDistance: "half",
  raceTargetDate: day(START, 15 * 7 + 6),
  raceLegTrim: true,
};

afterEach(() => restoreRealTimers());

describe("planShape", () => {
  it("a hybrid racer: the race block, lighter lifting on the run plan's easier weeks and the race's last weeks", () => {
    const plan = setUp(HYBRID_RACER, { runs: true });
    const shape = shapeOf(plan)!;
    expect(shape.kind).toBe("race");
    expect(shape.totalWeeks).toBe(16);
    expect(shape.distance).toBe("half");
    expect(shape.now).toBe(0);
    expect(shape.weeks.map((w) => w.number)).toEqual(
      Array.from({ length: 16 }, (_, i) => i + 1)
    );
    expect(shape.weeks.map((w) => w.when)).toEqual([
      "now",
      ...Array<string>(15).fill("ahead"),
    ]);
    expect(numbersWhere(shape, (w) => w.runStepBack)).toEqual([4, 8, 12]);
    expect(numbersWhere(shape, (w) => w.lighter)).toEqual([
      4, 8, 12, 14, 15, 16,
    ]);
    expect(numbersWhere(shape, (w) => w.raceWeek)).toEqual([16]);
    expect(numbersWhere(shape, (w) => w.phase === "taper")).toEqual([14, 15]);
    // Every week plans both; race week's lifting is one short session.
    expect(shape.weeks.every((w) => w.runMinutes > 0)).toBe(true);
    expect(shape.weeks.map((w) => w.liftSessions)).toEqual([
      ...Array<number>(15).fill(3),
      1,
    ]);
    // Lifting has no ramp: a lighter week is well under an ordinary one,
    // and each phase's ordinary weeks stay level, to the minute or two
    // their warm-ups move. The build's are shorter: its leg lifts are
    // trimmed (a yes at race setup).
    const week = (n: number) => shape.weeks[n - 1];
    expect(week(4).liftMinutes).toBeLessThan(week(3).liftMinutes - 30);
    const level = (phase: string) => {
      const minutes = shape.weeks
        .filter((w) => w.phase === phase && !w.lighter)
        .map((w) => w.liftMinutes);
      return Math.max(...minutes) - Math.min(...minutes);
    };
    expect(level("base")).toBeLessThanOrEqual(2);
    expect(level("build")).toBeLessThanOrEqual(2);
    expect(week(13).liftMinutes).toBeLessThan(week(1).liftMinutes);
    // The long run climbs to the peak and the race is the last week's.
    expect(week(13).longKm).toBeGreaterThan(week(1).longKm!);
  });

  /* A plan begun midweek has its whole plan from that day (TrainWk1), but
     the week has only the days left, and the lifts they cannot hold wait.
     The chart said "3 sessions" over a list saying "Lifts 0 of 2". */
  describe("the week the account began", () => {
    const LIFTER = { experience: "intermediate" as const };
    const firstWeek = (start: string) => {
      const plan = setUp(LIFTER, { start });
      const [first, second] = shapeOf(plan)!.weeks;
      const count = trainingWeek({
        weekKey: START,
        profile: plan.profile,
        programState: plan.state,
        workouts: [],
        runs: [],
        now: new Date(`${start}T12:00:00`),
      });
      return { plan, first, second, planned: count.lifts.planned ?? 0 };
    };

    it("counts the lifts its days hold, as the week's own count does", () => {
      const whole = firstWeek(START);
      expect(whole.first.liftSessions).toBe(3);
      for (const n of [1, 2]) {
        const { first, second, planned } = firstWeek(day(START, n));
        expect(planned).toBe(2);
        expect(first).toMatchObject({ weekKey: START, liftSessions: 2 });
        expect(first.liftMinutes).toBeLessThan(whole.first.liftMinutes);
        // The weeks after it are whole.
        expect(second.liftSessions).toBe(3);
      }
    });

    it("is whole for a start late in the week, whose first week is the next", () => {
      for (const n of [3, 4, 5, 6])
        expect(firstWeek(day(START, n)).first).toMatchObject({
          weekKey: day(START, 7),
          liftSessions: 3,
        });
    });

    it("keeps every lift done, beyond the days left or not", () => {
      const { plan } = firstWeek(day(START, 2));
      const done = {
        ...plan,
        state: {
          ...plan.state,
          workouts: plan.state.workouts.map((d) => ({ ...d, completed: true })),
        },
      };
      expect(shapeOf(done)!.weeks[0].liftSessions).toBe(3);
    });
  });

  it("this week moves along the block, and the weeks before it are drawn too", () => {
    const plan = liveOn(setUp(HYBRID_RACER, { runs: true }), 5);
    const shape = shapeOf(plan)!;
    expect(shape.now).toBe(5);
    expect(shape.weeks).toHaveLength(16);
    expect(shape.weeks[5]).toMatchObject({ number: 6, when: "now" });
    expect(shape.weeks.slice(0, 5).every((w) => w.when === "past")).toBe(true);
    expect(shape.weeks.slice(0, 5).every((w) => w.runMinutes > 0)).toBe(true);
    expect(numbersWhere(shape, (w) => w.lighter)).toEqual([
      4, 8, 12, 14, 15, 16,
    ]);
  });

  it("the layout places the same weeks without working out their sessions", () => {
    const plan = liveOn(setUp(HYBRID_RACER, { runs: true }), 5);
    const outline = outlineOf(plan)!;
    const shape = shapeOf(plan)!;
    expect(outline.now).toBe(shape.now);
    expect(outline.kind).toBe(shape.kind);
    expect(outline.slots).toEqual(
      shape.weeks.map(
        ({ weekKey, number, when, phase, raceWeek, runStepBack }) => ({
          weekKey,
          number,
          when,
          phase,
          raceWeek,
          runStepBack,
        })
      )
    );
    // Where the picture says nothing, so does the layout.
    expect(outlineOf(setUp({ experience: "beginner" }))).toBeNull();
    expect(
      outlineOf({ ...plan, today: day(HYBRID_RACER.raceTargetDate!, 1) })
    ).toBeNull();
  });

  it("a new lifter lifting alone draws nothing: no week differs from the next", () => {
    expect(shapeOf(setUp({ experience: "beginner" }))).toBeNull();
  });

  it("an intermediate lifting alone: this 4-week cycle and the next, the 4th weeks lighter", () => {
    const plan = setUp({ experience: "intermediate" });
    const shape = shapeOf(plan)!;
    expect(shape.kind).toBe("cycle");
    expect(shape.totalWeeks).toBeNull();
    expect(shape.weeks).toHaveLength(OPEN_PLAN_WEEKS);
    expect(shape.now).toBe(0);
    expect(numbersWhere(shape, (w) => w.lighter)).toEqual([4, 8]);
    expect(shape.weeks.every((w) => w.runs === 0 && w.phase === null)).toBe(
      true
    );
    const [ordinary, , , lighter] = shape.weeks;
    expect(lighter.liftMinutes).toBeLessThan(ordinary.liftMinutes);
    expect(lighter.liftSessions).toBe(ordinary.liftSessions);

    // Two weeks on, this is week 3 of the cycle, with its first two drawn.
    const later = shapeOf(liveOn(plan, 2))!;
    expect(later.now).toBe(2);
    expect(later.weeks.map((w) => w.number)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    expect(later.weeks.map((w) => w.when)).toEqual([
      "past",
      "past",
      "now",
      ...Array<string>(5).fill("ahead"),
    ]);
    expect(numbersWhere(later, (w) => w.lighter)).toEqual([4, 8]);
  });

  it("a run plan with no race date: its 4-week cycle and the next, stepping back every 4th", () => {
    const plan = setUp(
      {
        trainingActivity: "running",
        primaryGoal: "running",
        daysPerWeek: 0,
        runFrequency: "regular",
        runMode: "freeform",
        rollingGoal: "build_10k",
        weeklyRunDays: 4,
      },
      { runs: true }
    );
    const shape = shapeOf(plan)!;
    expect(shape.kind).toBe("rolling");
    expect(shape.totalWeeks).toBeNull();
    expect(shape.weeks).toHaveLength(OPEN_PLAN_WEEKS);
    expect(numbersWhere(shape, (w) => w.runStepBack)).toEqual([4, 8]);
    expect(shape.weeks.every((w) => w.phase === null && !w.raceWeek)).toBe(
      true
    );
    expect(shape.weeks.every((w) => w.liftMinutes === 0)).toBe(true);
    expect(shape.weeks.every((w) => w.runs === 4)).toBe(true);
    expect(shape.weeks[3].runMinutes).toBeLessThan(shape.weeks[2].runMinutes);
  });

  it("a free runner draws the lifting cycle, and nothing for runs it has no plan for", () => {
    const lifter = setUp({
      trainingActivity: "both",
      runFrequency: "occasional",
      runMode: "freeform",
      rollingGoal: undefined,
      weeklyRunDays: 2,
    });
    expect(lifter.state.runPlan).toBeUndefined();
    const shape = shapeOf(lifter)!;
    expect(shape.kind).toBe("cycle");
    expect(shape.weeks.every((w) => w.runs === 0)).toBe(true);
    // Running alone, with no plan, there is nothing to draw.
    const runner = setUp({
      trainingActivity: "running",
      primaryGoal: "running",
      daysPerWeek: 0,
      runFrequency: "occasional",
      runMode: "freeform",
      weeklyRunDays: 2,
    });
    expect(shapeOf(runner)).toBeNull();
  });

  it("the lifting cycle is the Lift tab's picture; a run plan's is both tabs'", () => {
    // A free runner's Run tab opened under the lift plan's bars, which
    // read as the running's.
    expect(planShapeBelongsOn("cycle", "lift")).toBe(true);
    expect(planShapeBelongsOn("cycle", "run")).toBe(false);
    for (const kind of ["race", "rolling"] as const) {
      expect(planShapeBelongsOn(kind, "lift")).toBe(true);
      expect(planShapeBelongsOn(kind, "run")).toBe(true);
    }
  });

  it("a light trainer on two lift days: nothing alone, the race's own weeks with a race plan", () => {
    expect(shapeOf(setUp({ daysPerWeek: 2 }))).toBeNull();
    const racer = shapeOf(
      setUp(
        { ...HYBRID_RACER, daysPerWeek: 2, weeklyRunDays: 3 },
        { runs: true }
      )
    )!;
    expect(racer.kind).toBe("race");
    // No calendar lighter weeks on two days; the race's last weeks are
    // lighter for everyone with a race plan.
    expect(numbersWhere(racer, (w) => w.lighter)).toEqual([14, 15, 16]);
    expect(numbersWhere(racer, (w) => w.runStepBack)).toEqual([4, 8, 12]);
  });

  it("a race already run draws nothing", () => {
    const plan = setUp(HYBRID_RACER, { runs: true });
    const after = { ...plan, today: day(HYBRID_RACER.raceTargetDate!, 1) };
    expect(shapeOf(after)).toBeNull();
    // Race day itself is still the plan's.
    const raceDay = { ...plan, today: HYBRID_RACER.raceTargetDate! };
    expect(shapeOf(raceDay)?.kind).toBe("race");
  });

  it("a plan rebuilt partway draws every week as the rebuilt plan lays it out", () => {
    const plan = liveOn(setUp(HYBRID_RACER, { runs: true }), 5);
    // Three run days from week 6 on, as a Settings save rebuilds the
    // block for the same race (`regenerateRacePlan`, the plan carried).
    const fewer = setUp({ ...HYBRID_RACER, weeklyRunDays: 3 }, { runs: true });
    const profile = {
      ...plan.profile,
      weekSchedule: fewer.profile.weekSchedule,
      weeklyRunDaysTarget: 3,
      weeklyRunsTarget: 3,
    } as UserProfile;
    atNoon(plan.today);
    const runPlan = plan.state.runPlan!;
    const rebuilt = regenerateRacePlan({
      record: null,
      profile,
      raceGoal: profile.raceGoal as never,
      recentLayoff: "none",
      recentRuns: null,
      weekSchedule: profile.weekSchedule ?? [],
      weeklyRunDays: 3,
      currentDate: plan.today,
      weekStart: plan.today,
      carry: {
        currentWeek: runPlan.currentWeek,
        totalWeeks: runPlan.totalWeeks,
        blockInputs: runPlan.blockInputs,
        shortBase: runPlan.shortBase,
        startedOn: runPlan.startedOn,
      },
    });
    const shape = shapeOf({
      ...plan,
      profile,
      state: { ...plan.state, ...rebuilt },
    })!;
    expect(shape.totalWeeks).toBe(16);
    expect(shape.now).toBe(5);
    // Weeks before this one too: nothing stores the weeks a plan held.
    expect(shape.weeks.slice(0, 15).every((w) => w.runs === 3)).toBe(true);
  });

  it("a lead-in week: the plan's first week is next week's, and no week is this one", () => {
    // Made on a Thursday: the plan counts its weeks from the Monday after.
    const plan = setUp(HYBRID_RACER, { start: day(START, 3), runs: true });
    expect(plan.state.runPlan?.leadInWeek).toBeDefined();
    const shape = shapeOf(plan)!;
    expect(shape.now).toBeNull();
    expect(shape.weeks[0]).toMatchObject({
      number: 1,
      when: "ahead",
      weekKey: day(START, 7),
    });
    expect(shape.weeks.at(-1)?.raceWeek).toBe(true);
    expect(shape.weeks).toHaveLength(shape.totalWeeks!);
  });

  it("a race far out shows at most MAX_SHAPE_WEEKS, this week in them", () => {
    const plan = setUp(
      {
        ...HYBRID_RACER,
        raceDistance: "marathon",
        raceTargetDate: day(START, 29 * 7 + 6),
      },
      { runs: true }
    );
    const shape = shapeOf(plan)!;
    expect(shape.totalWeeks).toBe(30);
    expect(shape.weeks).toHaveLength(MAX_SHAPE_WEEKS);
    expect(shape.now).toBe(0);
    expect(shape.weeks[0].number).toBe(1);
    expect(shape.weeks.some((w) => w.raceWeek)).toBe(false);
  });

  it("a run's minutes: a distance at the pace, a set time, or the session's estimate", () => {
    expect(runMinutesAtPace("long_10k", 360)).toBe(60);
    expect(runMinutesAtPace("long_10k", null)).toBeGreaterThan(0);
    expect(runMinutesAtPace("easy_40", 360)).toBe(40);
    expect(runMinutesAtPace("no-such-run", 360)).toBe(0);
  });
});

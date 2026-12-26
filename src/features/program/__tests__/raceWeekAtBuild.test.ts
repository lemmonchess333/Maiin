/**
 * The race's final weeks on the week a plan is made or a race is added
 * (Lift4 (10); training deep dive, hybrid-week defect 4). Only the rollover
 * applied them, so a race added 6, 13 or 20 days out left the week's
 * lifting whole: squats 4 × 3 three days before a 10K, and a full week
 * after it. The week the race is added in is now the race's: its days
 * still to do lighter, race week's one short session, and the week after
 * lighter too.
 *
 * Dates are fixed: `buildPlan` takes its day as `currentDate`.
 */
import { describe, expect, it } from "vitest";
import type { UserProfile } from "@/lib/auth";
import {
  addLocalDays,
  localDateString,
  parseLocalDate,
} from "@/lib/dateHelpers";
import type { ScheduleDay } from "@/lib/scheduleUtils";
import { advanceWeek } from "../programEngine";
import { buildPlan, type PlanBuilderInput } from "../planBuilder";
import type { ProgramState, WorkoutDay } from "../programTypes";
import { raceBlockWeek } from "../weekPrescription";
import { rollLiftWeeks, rollRunWeeks } from "../weekRollover";

/** The week of Monday 11 May 2026. */
const MONDAY = "2026-05-11";
const TUESDAY = "2026-05-12";
/** Lifts Monday, Thursday and Friday; runs Tuesday, Wednesday and Saturday
 *  (day 0 is Sunday). */
const SCHEDULE: ScheduleDay[] = [
  { day: 0, type: "rest" },
  { day: 1, type: "lift" },
  { day: 2, type: "run" },
  { day: 3, type: "run" },
  { day: 4, type: "lift" },
  { day: 5, type: "lift" },
  { day: 6, type: "run" },
];

const lifting: PlanBuilderInput = {
  primaryGoal: "strength",
  nutritionPhase: "recomp",
  experience: "intermediate",
  bodyweightKg: 80,
  sex: "male",
  liftDays: 3,
  preferredSplit: "full_body",
  runMode: "freeform",
  weeklyRunDays: 0,
  equipment: "full_gym",
  injuries: [],
  weekSchedule: SCHEDULE,
  sessionMinutes: 60,
  currentDate: MONDAY,
};

/** Monday's plan, with Monday's lift done. */
function mondayDone(): ProgramState {
  const state = buildPlan(lifting).programState;
  return {
    ...state,
    workouts: state.workouts.map((day, i) =>
      i === 0 ? { ...day, completed: true } : day
    ),
  };
}

/** Monday's plan, made once: each build gives its lifts new slots. */
const MONDAY_PLAN = mondayDone();

/** A 10K on `targetDate` added on Tuesday to the plan Monday made. */
function raceAdded(targetDate: string): ProgramState {
  return buildPlan({
    ...lifting,
    runMode: "race_prep",
    weeklyRunDays: 3,
    raceGoal: { distance: "10k", targetDate },
    currentDate: TUESDAY,
    existingState: MONDAY_PLAN,
    preserveHistory: true,
  }).programState;
}

const setsOf = (day: WorkoutDay) => day.exercises.map((ex) => ex.sets);
const baseOf = (day: WorkoutDay) =>
  day.exercises.map((ex) => ex.baseSets ?? ex.sets);
const half = (n: number) => Math.max(1, Math.ceil(n / 2));

describe("a race added in its own week", () => {
  // Sunday 17 May, five days out.
  const state = raceAdded("2026-05-17");

  it("makes the week race week", () => {
    expect(raceBlockWeek(state.runPlan)).not.toBeNull();
    expect(state.raceWeek).toBe("race");
    expect(state.currentPhase).toBe("deload");
  });

  it("keeps the lift done, and gives one short session of the days left", () => {
    const [done, next, last] = state.workouts;
    expect(done.completed).toBe(true);
    expect(setsOf(done)).toEqual(setsOf(MONDAY_PLAN.workouts[0]));
    expect(next.skipped).not.toBe(true);
    expect(setsOf(next)).toEqual(baseOf(next).map(half));
    expect(last.skipped).toBe(true);
  });

  it("puts nothing heavy on the legs in that session", () => {
    const before = MONDAY_PLAN.workouts[1].exercises;
    const legs = state.workouts[1].exercises.filter(
      (ex) => ex.preDeloadWeight !== undefined
    );
    expect(legs.length).toBeGreaterThan(0);
    for (const ex of legs) {
      const was = before.find((b) => b.instanceId === ex.instanceId)!;
      expect(ex.weight).toBeLessThan(was.weight);
      expect(ex.preDeloadWeight).toBe(was.weight);
    }
  });

  it("makes the week after it lighter too, and the one after that whole", () => {
    const finished: ProgramState = {
      ...state,
      workouts: state.workouts.map((day) => ({ ...day, completed: true })),
    };
    const after = advanceWeek(finished, "intermediate", "2026-05-18", null);
    expect(after.raceWeek).toBe("after");
    expect(after.currentPhase).toBe("deload");
    for (const day of after.workouts)
      expect(setsOf(day)).toEqual(baseOf(day).map(half));
    const whole = advanceWeek(
      {
        ...after,
        workouts: after.workouts.map((day) => ({ ...day, completed: true })),
      },
      "intermediate",
      "2026-05-25",
      null
    );
    expect(whole.raceWeek).toBeUndefined();
    for (const day of whole.workouts) expect(setsOf(day)).toEqual(baseOf(day));
  });
});

describe("a race added one or two weeks out", () => {
  it.each([
    ["2026-05-24", 12],
    ["2026-05-31", 19],
  ])("makes the week a lighter one, for a race on %s (%i days out)", (date) => {
    const state = raceAdded(date);
    expect(state.raceWeek).toBe("taper");
    expect(state.currentPhase).toBe("deload");
    const [done, ...left] = state.workouts;
    expect(setsOf(done)).toEqual(setsOf(MONDAY_PLAN.workouts[0]));
    for (const day of left) {
      expect(day.skipped).not.toBe(true);
      expect(setsOf(day)).toEqual(baseOf(day).map(half));
    }
  });
});

describe("a race added further out", () => {
  it("leaves the week as it was", () => {
    const state = raceAdded("2026-06-28");
    expect(state.raceWeek).toBeUndefined();
    expect(state.currentPhase).toBe("progression");
    for (const day of state.workouts) expect(setsOf(day)).toEqual(baseOf(day));
  });
});

describe("a first plan made late in the week", () => {
  // Friday 15 May: the lifts' first week runs on to Sunday 24 May
  // (`firstLiftWeekKey`), and the runs start on Monday 18 May.
  const made = (targetDate: string) =>
    buildPlan({
      ...lifting,
      runMode: "race_prep",
      weeklyRunDays: 3,
      raceGoal: { distance: "10k", targetDate },
      currentDate: "2026-05-15",
    }).programState;

  it("reads the race from the week its lifts are in", () => {
    // Sunday 24 May closes the lifts' first week: it is race week.
    expect(made("2026-05-24").raceWeek).toBe("race");
    // Sunday 31 May is a week later: the first week is a lighter one.
    expect(made("2026-05-31").raceWeek).toBe("taper");
    // Five weeks out, nothing changes.
    expect(made("2026-06-21").raceWeek).toBeUndefined();
  });
});

describe("a race moved from its final weeks", () => {
  const shift = (day: string, days: number) =>
    localDateString(addLocalDays(parseLocalDate(day), days));
  /** Ten weeks from Monday's plan, a Sunday. */
  const RACE = shift(MONDAY, 9 * 7 + 6);
  const RACE_WEEK = shift(RACE, -6);
  const racing: PlanBuilderInput = {
    ...lifting,
    runMode: "race_prep",
    weeklyRunDays: 3,
    raceGoal: { distance: "marathon", targetDate: RACE },
  };
  const profileFor = (targetDate: string) =>
    ({
      runMode: "race_prep",
      raceGoal: { distance: "marathon", targetDate },
      weekSchedule: SCHEDULE,
      weeklyRunDaysTarget: 3,
      weeklyWorkoutsTarget: 3,
      experience: "intermediate",
    }) as unknown as UserProfile;
  const roll = (state: ProgramState, targetDate: string, day: string) => {
    const profile = profileFor(targetDate);
    return rollLiftWeeks(
      rollRunWeeks(state, profile, day, "none", []).state,
      profile,
      day,
      []
    ).state;
  };
  const made = buildPlan(racing).programState;
  /** The plan on the Monday `weeksBefore` race week, no lift done yet. */
  const onMonday = (weeksBefore: number) => {
    let state = made;
    const day = shift(RACE_WEEK, -7 * weeksBefore);
    for (
      let monday = shift(MONDAY, 7);
      monday <= day;
      monday = shift(monday, 7)
    )
      state = roll(state, RACE, monday);
    return { state, day };
  };
  /** The race moved `days` on, saved on that Monday's Tuesday. */
  const moved = (
    from: { state: ProgramState; day: string },
    days: number,
    over: Partial<PlanBuilderInput> = {}
  ) =>
    buildPlan({
      ...racing,
      raceGoal: { distance: "marathon", targetDate: shift(RACE, days) },
      currentDate: shift(from.day, 1),
      existingState: from.state,
      preserveHistory: true,
      recentRuns: [],
      ...over,
    }).programState;
  const loads = (state: ProgramState) =>
    state.workouts
      .map((day) =>
        [
          day.dayName,
          ...day.exercises.map(
            (ex) => `${ex.exerciseId} ${ex.weight} x ${ex.sets}`
          ),
        ].join(", ")
      )
      .sort();
  const own = loads(made);
  const isWhole = (state: ProgramState) => {
    expect(state.raceWeek).toBeUndefined();
    expect(state.currentPhase).toBe("progression");
    expect(state.workouts.some((day) => day.skipped)).toBe(false);
    expect(loads(state)).toEqual(own);
  };

  describe.each([
    { week: "race week", weeksBefore: 0, marked: "race" },
    { week: "taper week", weeksBefore: 1, marked: "taper" },
  ])("in $week", ({ weeksBefore, marked }) => {
    const from = onMonday(weeksBefore);
    const nextMonday = shift(from.day, 7);

    it("starts lighter", () => {
      expect(from.state.raceWeek).toBe(marked);
      expect(loads(from.state)).not.toEqual(own);
    });

    it.each([6 * 7, 12 * 7])(
      "gives the lifts back at once when it moves %i days on",
      (days) => {
        const state = moved(from, days);
        expect(state.runPlan?.raceGoal?.targetDate).toBe(shift(RACE, days));
        isWhole(state);
        // And the next Monday is no week after a race.
        const next = roll(state, shift(RACE, days), nextMonday);
        expect(next.raceWeek).toBeUndefined();
        expect(next.raceRun).toBeUndefined();
        expect(loads(next)).toEqual(own);
      }
    );

    it("does the same for someone ill, whose runs are off", () => {
      const pause = {
        kind: "ill",
        since: from.day,
        askedWeek: from.day,
      } as const;
      const ill: ProgramState = {
        ...from.state,
        runDays: [],
        runPlan: {
          ...from.state.runPlan!,
          pause,
          emptyRunWeekKey: from.day,
        },
      };
      const state = moved({ state: ill, day: from.day }, 6 * 7);
      expect(state.runPlan?.pause?.kind).toBe("ill");
      isWhole(state);
      const next = roll(state, shift(RACE, 6 * 7), nextMonday);
      expect(loads(next)).toEqual(own);
    });

    it("trims the legs instead where that was the answer at race setup", () => {
      // Three weeks to race week: the last week the trim is on.
      const days = (3 - weeksBefore) * 7;
      isWhole(moved(from, days));
      const state = moved(from, days, { raceLegTrim: true });
      expect(state.raceWeek).toBe("build");
      expect(state.currentPhase).toBe("progression");
    });

    it("keeps its final weeks when it moves 3 days on", () => {
      const state = moved(from, 3);
      const race = shift(RACE, 3);
      // The race is in the week after: this one is a taper week, with every
      // session of it back and at the taper's sets.
      expect(state.raceWeek).toBe("taper");
      expect(state.currentPhase).toBe("deload");
      expect(state.workouts.some((day) => day.skipped)).toBe(false);
      for (const day of state.workouts) {
        expect(setsOf(day)).toEqual(baseOf(day).map(half));
      }
      // Moved to the Wednesday of the week after, this Friday is within five
      // days of it. Two of the three sessions left on the Tuesday end there,
      // so their legs are light; every other weight is the plan's own.
      const light = state.workouts.map((day) =>
        day.exercises.filter(
          (ex) => (ex.preDeloadWeight ?? ex.weight) !== ex.weight
        )
      );
      expect(light.map((legs) => legs.length > 0)).toEqual(
        weeksBefore === 0 ? [false, true, true] : [false, false, false]
      );
      for (const ex of light.flat())
        expect(ex.weight).toBeLessThanOrEqual(0.55 * ex.preDeloadWeight!);
      const next = roll(state, race, nextMonday);
      expect(next.raceWeek).toBe(weeksBefore === 0 ? "race" : "taper");
    });
  });

  /* Kept on purpose: on race day a race is over, so one moved that day
     with nothing said of it is taken as run, as a race left alone with
     nothing said is (`raceVerdict`). Someone who sat it out without saying so
     gets a week of light legs they did not need, where the other way round
     someone who ran it without the app would get full weights the day after
     a marathon. */
  it("takes a race moved on race day, with nothing said of it, as run", () => {
    const { state } = onMonday(0);
    const newRace = shift(RACE, 42);
    const saveOn = (day: string) => {
      const saved = moved({ state, day: RACE_WEEK }, 42, { currentDate: day });
      return roll(saved, newRace, shift(RACE_WEEK, 7));
    };
    const after = saveOn(RACE);
    expect(after.raceWeek).toBe("after");
    expect(after.raceRun).toEqual({ distance: "marathon", targetDate: RACE });
    // The day before, it is a race that never was.
    expect(saveOn(shift(RACE, -1)).raceWeek).toBeUndefined();
  });

  it("leaves a session done in race week as it was done when the race moves", () => {
    const from = onMonday(0);
    const isToDo = (day: WorkoutDay) => !day.completed && !day.skipped;
    const at = from.state.workouts.findIndex(isToDo);
    const done = {
      ...from.state,
      workouts: from.state.workouts.map((day, i) =>
        i === at ? { ...day, completed: true } : day
      ),
    };
    for (const days of [3, 42]) {
      const { workouts } = moved({ ...from, state: done }, days);
      expect(workouts[at]).toEqual(done.workouts[at]);
      expect(workouts.filter(isToDo)).toHaveLength(workouts.length - 1);
    }
    // The Monday after, its sets are the plan's own again.
    const next = roll(
      moved({ ...from, state: done }, 42),
      shift(RACE, 42),
      shift(RACE_WEEK, 7)
    );
    for (const day of next.workouts) expect(setsOf(day)).toEqual(baseOf(day));
  });

  it("keeps a session the person skipped in the taper, wherever the race moves", () => {
    const from = onMonday(1);
    const skipped = {
      ...from.state,
      workouts: from.state.workouts.map((day, i) =>
        i === 1 ? { ...day, skipped: true } : day
      ),
    };
    for (const days of [3, 42]) {
      const { workouts } = moved({ ...from, state: skipped }, days);
      expect(workouts.map((day) => day.skipped === true)).toEqual([
        false,
        true,
        false,
      ]);
    }
    // But for the days the race itself rested, two before it: a race on the
    // Tuesday rests the taper's last Sunday.
    const { state } = from;
    const tuesday = shift(RACE_WEEK, 1);
    const rested: ProgramState = {
      ...skipped,
      runPlan: {
        ...state.runPlan!,
        raceGoal: { ...state.runPlan!.raceGoal!, targetDate: tuesday },
      },
    };
    const back = moved({ ...from, state: rested }, 42, {
      currentDate: shift(tuesday, -2),
    });
    expect(back.workouts.some((day) => day.skipped)).toBe(false);
  });

  it("reads its own week on a Sunday whose runs are off and planned next week", () => {
    // Saved after the week's last run day, the plan holds next week, the
    // first of the taper; with no run in it, it was read as this one's.
    const { state, day } = onMonday(3);
    expect(state.raceWeek).toBeUndefined();
    const ill: ProgramState = {
      ...state,
      runDays: [],
      runPlan: {
        ...state.runPlan!,
        pause: { kind: "ill", since: day, askedWeek: day },
        emptyRunWeekKey: day,
      },
    };
    const saved = buildPlan({
      ...racing,
      currentDate: shift(day, 6),
      existingState: ill,
      preserveHistory: true,
      recentRuns: [],
    }).programState;
    expect(saved.runPlan?.emptyRunWeekKey).toBe(shift(day, 7));
    expect(saved.raceWeek).toBeUndefined();
    expect(saved.currentPhase).toBe("progression");
  });
});

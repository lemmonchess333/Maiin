/**
 * What the weeks after a marathon say of the leg lifts, against the lifts
 * themselves: one added to the day at its usual weight, the weeks the climb
 * back takes, and a taper that comes while it is still going. Each said
 * something the session's own weights did not (25 December 2026). And a
 * weight the person sets by hand in those weeks stays theirs.
 */
import { createRequire } from "node:module";
import { describe, expect, it } from "vitest";
import {
  addLocalDays,
  localDateString,
  parseLocalDate,
} from "@/lib/dateHelpers";
import {
  liftSessionPurpose,
  RACE_LEGS_BACK,
  RACE_LEGS_CLIMBING,
  RACE_TAPER,
  RACE_TAPER_LEGS_BACK,
  RACE_WEEK,
} from "@/lib/liftSessionPurpose";
import { legsComingBack } from "../afterRace";
import { loadsTheLegs } from "../easierToday";
import { buildPlan, type PlanBuilderInput } from "../planBuilder";
import { advanceWeek, raceWeekSession } from "../programEngine";
import type { ProgramState, RunPlan, WorkoutDay } from "../programTypes";
import { addedRow } from "../sessionAdd";

const { applyProgramCommand, workoutDaySignature } = createRequire(
  import.meta.url
)("../../../../functions/lib/programCommands.js") as {
  applyProgramCommand: (input: unknown) => { state: ProgramState };
  workoutDaySignature: (day: WorkoutDay) => string;
};

const RACE = "2027-04-18";
const RACE_WEEK_KEY = "2027-04-12";
const plus = (date: string, days: number) =>
  localDateString(addLocalDays(parseLocalDate(date), days));
const AFTER = plus(RACE_WEEK_KEY, 7);
const SECOND = plus(RACE_WEEK_KEY, 14);
const THIRD = plus(RACE_WEEK_KEY, 21);

const built = buildPlan({
  primaryGoal: "general",
  experience: "intermediate",
  nutritionPhase: "recomp",
  bodyweightKg: 78,
  liftDays: 3,
  equipment: "full_gym",
  sessionMinutes: 60,
  runMode: "race_prep",
  weeklyRunDays: 3,
  raceGoal: { distance: "marathon", targetDate: RACE },
  injuries: [],
  currentDate: "2027-01-04",
  preserveHistory: false,
} as unknown as PlanBuilderInput);

const done = (state: ProgramState): ProgramState => ({
  ...state,
  workouts: state.workouts.map((day) => ({ ...day, completed: true })),
});
const raceWeek: ProgramState = {
  ...built.programState,
  currentPhase: "deload",
  raceWeek: "race",
  weekNumber: 14,
  liftWeekKey: RACE_WEEK_KEY,
  runPlan: {
    mode: "race_prep",
    phase: "recovery",
    raceGoal: { distance: "marathon", targetDate: RACE },
  } as RunPlan,
  workouts: raceWeekSession(built.programState.workouts, false, "kg"),
};
const roll = (state: ProgramState, weekKey: string) =>
  advanceWeek(done(state), "intermediate", weekKey);
const after = roll(raceWeek, AFTER);
const second = roll(after, SECOND);
const third = roll(second, THIRD);

const says = (state: ProgramState, day: WorkoutDay, date: string) =>
  liftSessionPurpose(state, day, date, "intermediate") ?? "";
const legDay = (state: ProgramState) =>
  state.workouts.find((day) =>
    day.exercises.some((ex) => loadsTheLegs(ex) && ex.weight > 0)
  )!;
/** The day with a leg press added, as both Adds put one there. */
const withLegPress = (day: WorkoutDay): WorkoutDay => ({
  ...day,
  exercises: [
    ...day.exercises.filter((ex) => ex.exerciseId !== "leg-press"),
    addedRow("leg-press", "added", 120),
  ],
});

describe("a leg lift added in a race's weeks", () => {
  it("is not said to be at half weight", () => {
    expect(after.raceWeek).toBe("after");
    const day = legDay(after);
    const date = plus(AFTER, 1);
    expect(says(after, day, date)).toContain("at about half weight");
    const now = says(after, withLegPress(day), date);
    expect(now).toContain(
      "Your plan keeps your legs light in the five days after a marathon. Leg Press is at its usual weight."
    );
    expect(now).not.toContain("half weight");
    expect(now).not.toContain("Nothing heavy");
  });

  it("is named on a day of its own, and past the five days", () => {
    const upper: WorkoutDay = { ...legDay(after), exercises: [] };
    expect(says(after, withLegPress(upper), plus(AFTER, 1))).toContain(
      "Leg Press is at its usual weight."
    );
    expect(says(after, withLegPress(upper), plus(AFTER, 6))).toContain(
      "Your plan has your leg lifts a little lighter while your legs recover. Leg Press is at its usual weight."
    );
  });

  it("is named in race week and in the second week too", () => {
    const race = says(raceWeek, withLegPress(raceWeek.workouts[0]), AFTER);
    expect(race).toContain(RACE_WEEK);
    expect(race).toContain("Leg Press is at its usual weight.");
    const back = says(second, withLegPress(legDay(second)), SECOND);
    expect(back).toContain(
      `${RACE_LEGS_BACK} Leg Press is at its usual weight.`
    );
  });

  it("says nothing of a lift the plan lowered, or of an ordinary week", () => {
    for (const [state, key] of [
      [raceWeek, RACE_WEEK_KEY],
      [after, AFTER],
      [second, SECOND],
    ] as const)
      for (const day of state.workouts)
        for (const offset of [0, 1, 3, 5, 6])
          expect(says(state, day, plus(key, offset))).not.toContain("usual");
    const own = built.programState;
    expect(says(own, withLegPress(legDay(own)), "2027-01-05")).not.toContain(
      "usual"
    );
  });
});

describe("the climb back", () => {
  it("is said for as long as a leg lift in the session is on it", () => {
    expect(third.raceWeek).not.toBe("back");
    const day = legDay(third);
    expect(legsComingBack(day)).toBe(true);
    expect(says(third, day, THIRD)).toContain(RACE_LEGS_CLIMBING);
    const up: WorkoutDay = {
      ...day,
      exercises: day.exercises.map(({ lowered, ...ex }) =>
        lowered ? { ...ex, weight: lowered.from } : ex
      ),
    };
    expect(says(third, up, THIRD)).not.toContain(RACE_LEGS_CLIMBING);
    expect(says(built.programState, day, "2027-01-05")).toBeTruthy();
    expect(
      says(built.programState, legDay(built.programState), "2027-01-05")
    ).not.toContain(RACE_LEGS_CLIMBING);
  });

  it("decides what the next race's taper says of the weights", () => {
    // Past the second week, so the plan no longer keeps the race just run.
    const taper: ProgramState = {
      ...third,
      currentPhase: "deload",
      raceWeek: "taper",
    };
    expect(says(taper, legDay(taper), THIRD)).toContain(RACE_TAPER_LEGS_BACK);
    const ordinary: ProgramState = {
      ...taper,
      workouts: built.programState.workouts,
    };
    expect(says(ordinary, legDay(ordinary), THIRD)).toContain(RACE_TAPER);
  });
});

describe("a weight set by hand after a marathon", () => {
  const byHand = (state: ProgramState, weight: number) => {
    const dayIndex = state.workouts.indexOf(legDay(state));
    const day = state.workouts[dayIndex];
    const lift = day.exercises.find((ex) => loadsTheLegs(ex) && ex.weight > 0)!;
    const { state: nextState } = applyProgramCommand({
      state,
      profile: {},
      now: 1,
      command: {
        kind: "updateExercise",
        commandId: "cmd_reducer0123456789",
        dayIndex,
        expectedWeekNumber: state.weekNumber,
        expectedDaySignature: workoutDaySignature(day),
        exerciseInstanceId: lift.instanceId,
        patch: { weight },
      },
    });
    const find = (s: ProgramState) =>
      s.workouts
        .flatMap((d) => d.exercises)
        .find((ex) => ex.instanceId === lift.instanceId)!;
    return { nextState, find };
  };

  it("is the lift's own from then on, not the one it was climbing to", () => {
    const { nextState, find } = byHand(second, 60);
    expect(find(second).lowered?.rested).toBe("race");
    expect(find(nextState)).toMatchObject({ weight: 60 });
    expect(find(nextState)).not.toHaveProperty("lowered");
    expect(find(roll(nextState, THIRD)).weight).toBe(60);
  });

  it("isn't put back to the old one when the lighter week ends", () => {
    const { nextState, find } = byHand(after, 30);
    expect(find(after).preDeloadWeight).toBeGreaterThan(60);
    // The second week starts from it, a step back as for any other.
    expect(find(roll(nextState, SECOND)).weight).toBeLessThanOrEqual(30);
  });
});

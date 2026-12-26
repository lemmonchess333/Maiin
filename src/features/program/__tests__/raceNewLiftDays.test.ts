/**
 * Days to lift moved in the week after a race. The leg lifts kept the weights
 * laid for the old days: a layout saved the Monday after a Sunday half
 * marathon, with the second session moved to Tuesday, asked for deadlifts at
 * full weight two days after the race (25 December 2026).
 */
import { describe, expect, it } from "vitest";
import {
  addLocalDays,
  localDateString,
  parseLocalDate,
} from "@/lib/dateHelpers";
import type { ScheduleDay } from "@/lib/scheduleUtils";
import { legFreeAfter, liftDatesOf } from "../afterRace";
import { loadsTheLegs } from "../easierToday";
import { loadGridFor } from "../loadSteps";
import {
  buildPlan,
  relaidAfterRace,
  type PlanBuilderInput,
} from "../planBuilder";
import { advanceWeek, raceWeekSession } from "../programEngine";
import type { ProgramState, RunPlan } from "../programTypes";

const MONDAY = "2027-04-19";
const plus = (days: number) =>
  localDateString(addLocalDays(parseLocalDate(MONDAY), days));
const own = new Map<string | undefined, number>();

/** The Monday after a race of `distance` on the Saturday or the Sunday. */
function monday(
  liftDays: number,
  runDays: number,
  distance: "half" | "marathon",
  day: "Saturday" | "Sunday"
) {
  const race = plus(day === "Saturday" ? -2 : -1);
  const input = {
    primaryGoal: "general",
    experience: "intermediate",
    nutritionPhase: "recomp",
    bodyweightKg: 78,
    liftDays,
    equipment: "full_gym",
    sessionMinutes: 60,
    runMode: "race_prep",
    weeklyRunDays: runDays,
    raceGoal: { distance, targetDate: race },
    injuries: [],
    currentDate: "2027-01-04",
    preserveHistory: false,
  } as unknown as PlanBuilderInput;
  const built = buildPlan(input);
  for (const ex of built.programState.workouts.flatMap((d) => d.exercises))
    own.set(ex.instanceId, ex.weight);
  const raceWeek: ProgramState = {
    ...built.programState,
    currentPhase: "deload",
    raceWeek: "race",
    liftWeekKey: plus(-7),
    runPlan: {
      mode: "race_prep",
      raceGoal: { distance, targetDate: race },
    } as RunPlan,
    workouts: raceWeekSession(built.programState.workouts, false, "kg"),
  };
  const state = advanceWeek(raceWeek, "intermediate", MONDAY, null, {
    weekSchedule: built.weekSchedule,
  });
  expect(state.raceWeek).toBe("after");
  return { input, state, race, schedule: built.weekSchedule, distance };
}

/** The same week with lifts on these days (0 is Sunday). */
const liftingOn = (
  schedule: readonly ScheduleDay[],
  days: readonly number[]
): ScheduleDay[] =>
  schedule.map(({ day, type }) => {
    const runs = type === "run" || type === "both";
    return {
      day,
      type: days.includes(day)
        ? runs
          ? "both"
          : "lift"
        : runs
          ? "run"
          : "rest",
    };
  });

/** No leg lift over half its own weight on the race's days, and after a
 *  marathon none at its own on a later one. */
function expectLight(
  workouts: ProgramState["workouts"],
  dates: readonly string[],
  race: string,
  distance: "half" | "marathon"
) {
  const { to } = legFreeAfter({ distance, targetDate: race })!;
  const left = workouts.filter((day) => !day.completed && !day.skipped);
  let near = 0;
  left.forEach((day, k) => {
    for (const ex of day.exercises.filter(loadsTheLegs)) {
      const full = own.get(ex.instanceId) ?? ex.preDeloadWeight ?? 0;
      if (!(full > 0)) continue;
      const said = `${ex.exerciseId} ${ex.weight} of ${full} on ${dates[k]}`;
      if (dates[k] <= to) {
        near++;
        expect(ex.weight, said).toBeLessThanOrEqual(
          loadGridFor(ex.exerciseId, false, "kg").above(full / 2)
        );
      } else if (distance === "marathon")
        expect(ex.weight, said).toBeLessThan(full);
      else expect(ex.weight, said).toBe(full);
      expect(ex.sets, said).toBeLessThan(ex.baseSets ?? ex.sets + 1);
    }
  });
  return near;
}

const LAYOUTS: [number, number, "half" | "marathon", "Saturday" | "Sunday"][] =
  [
    [2, 4, "half", "Sunday"],
    [3, 3, "half", "Sunday"],
    [4, 3, "half", "Sunday"],
    [2, 4, "marathon", "Saturday"],
    [3, 3, "marathon", "Saturday"],
    [4, 2, "marathon", "Sunday"],
  ];

describe("days to lift moved in the week after a race", () => {
  it.each(LAYOUTS)(
    "keeps the legs light on the new days: %i lifts, %i runs, a %s on %s",
    (lifts, runs, distance, day) => {
      const { state, race, schedule } = monday(lifts, runs, distance, day);
      const early = [1, 2, 3, 4].slice(0, lifts);
      const next = liftingOn(schedule, early);
      const laid = relaidAfterRace(
        {
          existingState: state,
          preserveHistory: true,
          currentDate: MONDAY,
          previousWeekSchedule: schedule,
        },
        state.workouts,
        next
      );
      const near = expectLight(laid, liftDatesOf(MONDAY, next), race, distance);
      if (distance === "marathon" || lifts < 4) expect(near).toBeGreaterThan(0);
      // The sessions are the ones the week had, and the plan's order is kept
      // for the week after.
      expect(laid.map((d) => d.dayName).sort()).toEqual(
        state.workouts.map((d) => d.dayName).sort()
      );
    }
  );

  it("leaves a week whose days stay where they are to the letter", () => {
    const { state, schedule } = monday(3, 3, "marathon", "Sunday");
    const input = {
      existingState: state,
      preserveHistory: true,
      currentDate: MONDAY,
      previousWeekSchedule: schedule,
    };
    expect(relaidAfterRace(input, state.workouts, schedule)).toBe(
      state.workouts
    );
    const running = schedule.map((d) =>
      d.type === "run" ? { ...d, type: "rest" as const } : d
    );
    expect(relaidAfterRace(input, state.workouts, running)).toBe(
      state.workouts
    );
    // Nor any other week.
    const back = { ...state, raceWeek: "back" as const };
    expect(
      relaidAfterRace(
        { ...input, existingState: back },
        state.workouts,
        liftingOn(schedule, [1, 2, 3])
      )
    ).toBe(state.workouts);
  });

  it("keeps a session done as it was, and counts today as still to do unless the week says not", () => {
    const { state, race, schedule } = monday(3, 3, "marathon", "Sunday");
    const [first, ...rest] = state.workouts;
    const wednesday = plus(2);
    const one = {
      ...state,
      workouts: [{ ...first, completed: true }, ...rest],
    };
    const next = liftingOn(schedule, [1, 3, 4]);
    const laid = relaidAfterRace(
      {
        existingState: one,
        preserveHistory: true,
        currentDate: wednesday,
        previousWeekSchedule: schedule,
      },
      one.workouts,
      next
    );
    expect(laid[0]).toMatchObject({
      completed: true,
      exercises: first.exercises,
    });
    expectLight(laid, [wednesday, plus(3)], race, "marathon");
  });

  it("does so where Run plan takes the race away and lays new days", () => {
    const { input, state, race, schedule } = monday(
      3,
      3,
      "marathon",
      "Saturday"
    );
    const saved = buildPlan({
      ...input,
      runMode: "freeform",
      raceGoal: undefined,
      weeklyRunDays: 0,
      weekSchedule: schedule.map(({ day }) => ({
        day,
        type: [1, 2, 3].includes(day) ? "lift" : "rest",
      })),
      previousWeekSchedule: schedule,
      currentDate: MONDAY,
      existingState: state,
      preserveHistory: true,
      previousExperience: "intermediate",
      previousSessionMinutes: 60,
    } as PlanBuilderInput);
    expect(saved.programState.raceWeek).toBe("after");
    const dates = liftDatesOf(MONDAY, saved.weekSchedule);
    expect(
      expectLight(saved.programState.workouts, dates, race, "marathon")
    ).toBeGreaterThan(2);
  });
});

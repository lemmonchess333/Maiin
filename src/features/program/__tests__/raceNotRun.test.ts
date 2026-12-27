/**
 * A race skipped, never run, or moved to a later date in its own race week.
 * The plan took any race day that had passed for a race run: two weeks of
 * lighter squats and deadlifts for a marathon nobody ran, under "while you
 * recover" (25 December 2026).
 */
import { describe, expect, it } from "vitest";
import {
  addLocalDays,
  localDateString,
  parseLocalDate,
} from "@/lib/dateHelpers";
import { liftSessionPurpose } from "@/lib/liftSessionPurpose";
import { liftWeekLabel } from "@/lib/liftWeekLabel";
import { lastRaceWas, legFreeLine, weekAfterNextLine } from "../afterRace";
import { loadsTheLegs } from "../easierToday";
import { weekAsRaceSaid } from "../lateRace";
import { buildPlan, type PlanBuilderInput } from "../planBuilder";
import { advanceWeek, raceWeekSession } from "../programEngine";
import type {
  ProgramState,
  RunPlan,
  ScheduledRunDay,
  ScheduledRunStatus,
} from "../programTypes";

const RACE = "2027-04-18";
const RACE_WEEK = "2027-04-12";
const plus = (date: string, days: number) =>
  localDateString(addLocalDays(parseLocalDate(date), days));
const AFTER = plus(RACE_WEEK, 7);
const SECOND = plus(RACE_WEEK, 14);

const input = {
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
} as unknown as PlanBuilderInput;
const built = buildPlan(input);
const own = new Map(
  built.programState.workouts.flatMap((day) =>
    day.exercises.map((ex) => [ex.instanceId, ex] as const)
  )
);

const raceDay = (status: ScheduledRunStatus): ScheduledRunDay => ({
  id: "race",
  date: RACE,
  dayIndex: 0,
  templateId: "marathon_race",
  type: "race",
  status,
});

/** Race week, its one session done, with the race's day as `status`. */
function raceWeek(over: Partial<ProgramState> = {}): ProgramState {
  return {
    ...built.programState,
    currentPhase: "deload",
    raceWeek: "race",
    weekNumber: 14,
    liftWeekKey: RACE_WEEK,
    runPlan: {
      mode: "race_prep",
      raceGoal: { distance: "marathon", targetDate: RACE },
    } as RunPlan,
    runDays: [raceDay("planned")],
    workouts: raceWeekSession(built.programState.workouts, false, "kg").map(
      (day, i) => (i === 0 ? { ...day, completed: true } : day)
    ),
    ...over,
  };
}

const roll = (state: ProgramState, to: string) =>
  advanceWeek(state, "intermediate", to, null, {
    weekSchedule: built.weekSchedule,
  });
const legs = (state: ProgramState) =>
  state.workouts.flatMap((day) => day.exercises.filter(loadsTheLegs));
const said = (state: ProgramState, date = state.liftWeekKey!) =>
  state.workouts
    .map((day) => liftSessionPurpose(state, day, date, "intermediate"))
    .join(" ");

/** Every leg lift at the plan's own weight and sets, with nothing to climb
 *  back to. */
function expectOwnWeek(state: ProgramState) {
  expect(state.raceWeek).toBeUndefined();
  expect(state.raceRun).toBeUndefined();
  expect(state.currentPhase).toBe("progression");
  for (const ex of legs(state)) {
    expect(ex.weight).toBe(own.get(ex.instanceId)!.weight);
    expect(ex.sets).toBe(own.get(ex.instanceId)!.sets);
    expect(ex.lowered).toBeUndefined();
  }
}

describe("a race skipped before the week after it", () => {
  const next = roll(raceWeek({ runDays: [raceDay("skipped")] }), AFTER);

  it("has the plan back at its own weights and sets", () => {
    expectOwnWeek(next);
    expectOwnWeek(roll(next, SECOND));
  });

  it("says nothing of a race or of recovering", () => {
    expect(said(next)).not.toMatch(/race|recover/i);
  });

  it("counts race week as the lighter week of its cycle", () => {
    // Week 14 was the taper's end; the next cycle opens on 17.
    expect(next.weekNumber).toBe(17);
  });
});

describe("a race never run", () => {
  const week = roll(raceWeek(), AFTER);
  const marked = { ...week, runDays: [raceDay("race_no_show")] };

  it("keeps the legs light until the plan knows, and claims no race run", () => {
    // Someone who ran it and hasn't logged it yet has the same plan.
    expect(week.raceWeek).toBe("after");
    expect(lastRaceWas(week)).toBe("past");
    expect(said(week)).toContain("after your race day");
    expect(said(week)).not.toMatch(/recover|after your race,/);
  });

  it("gives every leg lift its own weight at the next rollover", () => {
    expectOwnWeek(roll(marked, SECOND));
  });

  it("stops naming the race the day it is marked", () => {
    expect(lastRaceWas(marked)).toBe("not-run");
    expect(legFreeLine(marked)).toBeNull();
    expect(weekAfterNextLine(marked)).toBeNull();
    expect(said(marked)).not.toMatch(/after your race|marathon|recover/);
    expect(said(marked)).toContain("lighter than your plan’s");
    expect(liftWeekLabel(marked, AFTER, "intermediate")).toMatch(
      /Lighter week$/
    );
  });

  const rebuild = (existingState: ProgramState) =>
    buildPlan({
      ...input,
      raceGoal: undefined,
      runMode: "freeform",
      currentDate: plus(AFTER, 3),
      existingState,
      preserveHistory: true,
      rebuildLiftDays: true,
    } as PlanBuilderInput).programState;

  it("keeps the light week to its end through a rebuild", () => {
    // Nobody has said it wasn't run, so days built again are as light as the
    // days they replace.
    const rebuilt = rebuild(marked);
    expect(rebuilt.raceRun).toEqual({ ...marked.raceRun, noShow: true });
    expect(lastRaceWas(rebuilt)).toBe("not-run");
    for (const ex of legs(rebuilt))
      if (ex.weight > 0) expect(ex.weight).toBeLessThan(ex.preDeloadWeight!);
    expectOwnWeek(roll(rebuilt, SECOND));
  });

  it("gives the weights back once its day is skipped, a rebuild after it too", () => {
    const skipped = weekAsRaceSaid(
      { ...week, runDays: [raceDay("skipped")] },
      [],
      plus(AFTER, 3),
      built.weekSchedule
    )!;
    expectOwnWeek(skipped);
    const rebuilt = rebuild(skipped);
    expect(rebuilt.raceRun).toBeUndefined();
    expect(rebuilt.raceWeek).toBeUndefined();
    for (const ex of legs(rebuilt)) {
      expect(ex.preDeloadWeight).toBeUndefined();
      expect(ex.lowered).toBeUndefined();
    }
  });
});

describe("a race logged late", () => {
  it("has the marathon's two weeks, though its day was marked first", () => {
    const week = {
      ...roll(raceWeek(), AFTER),
      runDays: [raceDay("race_no_show")],
      runPlan: {
        mode: "race_prep",
        phase: "recovery",
        raceGoal: { distance: "marathon", targetDate: RACE },
      } as RunPlan,
    };
    expect(lastRaceWas(week)).toBe("run");
    expect(said(week)).toContain("while you recover");
    const next = roll(week, SECOND);
    expect(next.raceWeek).toBe("back");
    expect(legs(next).some((ex) => ex.lowered?.rested === "race")).toBe(true);
  });
});

describe("a race moved to a later date in its race week", () => {
  const moved = (weeks: number) =>
    raceWeek({
      runPlan: {
        mode: "race_prep",
        raceGoal: { distance: "marathon", targetDate: plus(RACE, weeks * 7) },
      } as RunPlan,
      runDays: [],
    });

  it("goes on with the plan the week after", () => {
    const next = roll(moved(8), AFTER);
    expectOwnWeek(next);
    expect(said(next)).not.toMatch(/after your race|recover/);
  });

  it("is the new date's taper where that is two weeks off", () => {
    const next = advanceWeek(moved(2), "intermediate", AFTER, {
      weekIndex: 13,
      totalWeeks: 15,
      distance: "marathon",
    });
    expect(next.raceWeek).toBe("taper");
    for (const ex of legs(next))
      expect(ex.weight).toBe(own.get(ex.instanceId)!.weight);
  });
});

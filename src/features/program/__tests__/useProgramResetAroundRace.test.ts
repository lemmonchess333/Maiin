// @vitest-environment jsdom — renders the hook; the rest of this directory runs in the node environment.
/**
 * Reset programme, and a new number of lift days in the weekly layout, in
 * race week or the week after a marathon (`regenerateProgram`). Both end a
 * lighter week on the spot. In a race week that meant the legs' weights:
 * the plan started again at half of them, for good, with full sets three
 * days before the race and nothing in it to say a race was on (25 December
 * 2026).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, renderHook, waitFor } from "@testing-library/react";

import {
  localDateString,
  addLocalDays,
  parseLocalDate,
} from "@/lib/dateHelpers";

vi.mock("firebase/firestore");
vi.mock("@/lib/firebase", () => ({
  db: {},
  functions: {},
  auth: {
    get currentUser() {
      return USER;
    },
  },
}));

import {
  seedFirestore,
  resetFirestore,
  readDoc,
  resumeReads,
} from "@/test/firestoreHarness";
import { restoreRealTimers } from "@/test/fakeTimers";
import { savedWorkoutDoc } from "@/test/sessionFixtures";

const USER = { uid: "userA" };
let mockProfile: Record<string, unknown> | null = null;

vi.mock("@/lib/auth", () => ({
  useAuth: () => ({
    user: USER,
    profile: mockProfile,
    updateProfile: vi.fn(async () => ({ ok: true })),
    refreshProfile: vi.fn(async () => undefined),
  }),
  useUid: () => USER.uid,
}));

vi.mock("../programCommandClient", () => ({
  sendProgramCommand: vi.fn(async () => undefined),
}));
vi.mock("@/lib/socialApi", () => ({ postActivity: vi.fn() }));
vi.mock("@/lib/shareComposer", () => ({
  compose: vi.fn(),
  enqueueShare: vi.fn(),
  showQueuedToast: vi.fn(),
}));
vi.mock("@/lib/workoutBurn", () => ({ estimateLiftBurn: vi.fn(() => 0) }));
vi.mock("sonner", () => ({
  toast: { success: vi.fn(), info: vi.fn(), error: vi.fn() },
}));

import { useProgram } from "../useProgram";
import { loadsTheLegs } from "../easierToday";
import { loadGridFor } from "../loadSteps";
import { buildPlan, type PlanBuilderInput } from "../planBuilder";
import { advanceWeek } from "../programEngine";
import type { ProgramState } from "../programTypes";

const PATH = `users/${USER.uid}/programState/current`;
const MONDAY = "2027-04-12";
/** The Wednesday: which days are light turns on the day it is. */
const TODAY = new Date(2027, 3, 14, 12);
const shift = (key: string, n: number) =>
  localDateString(addLocalDays(parseLocalDate(key), n));

const built = buildPlan({
  primaryGoal: "general",
  experience: "intermediate",
  nutritionPhase: "recomp",
  bodyweightKg: 78,
  liftDays: 3,
  equipment: "full_gym",
  sessionMinutes: 45,
  runMode: "freeform",
  weeklyRunDays: 0,
  injuries: [],
  currentDate: shift(MONDAY, -70),
  preserveHistory: false,
} as unknown as PlanBuilderInput);

/** Some months in, at weights of the person's own. */
const trained: ProgramState = {
  ...built.programState,
  currentPhase: "progression",
  workouts: built.programState.workouts.map((day) => ({
    ...day,
    exercises: day.exercises.map((ex) => {
      if (!(ex.weight > 0)) return ex;
      const weight = loadGridFor(ex.exerciseId, false, "kg").nearest(
        ex.weight * 1.6
      );
      const { sets, reps } = ex;
      return {
        ...ex,
        weight,
        baseSets: sets,
        performanceHistory: [
          {
            date: shift(MONDAY, -16),
            weight,
            repsCompleted: reps,
            repsTarget: reps,
          },
        ],
        lastPerformance: { sets, reps, weight, completed: true },
      };
    }),
  })),
};

/** This week, with the race on its Sunday or the Sunday before, as the
 *  Monday rollovers make it from a marathon plan's last taper week. */
function around(raceWeek: "race" | "after"): ProgramState {
  const raceGoal = {
    distance: "marathon" as const,
    targetDate: shift(MONDAY, raceWeek === "race" ? 6 : -1),
  };
  const roll = (state: ProgramState, week: string, weekIndex?: number) =>
    advanceWeek(
      state,
      "intermediate",
      week,
      weekIndex === undefined
        ? null
        : { weekIndex, totalWeeks: 16, distance: "marathon" },
      { weekSchedule: built.weekSchedule }
    );
  const before = {
    ...trained,
    liftWeekKey: shift(MONDAY, raceWeek === "race" ? -7 : -14),
    runPlan: {
      mode: "race_prep",
      raceGoal,
      currentWeek: 15,
      totalWeeks: 16,
      phase: "taper",
    },
  } as unknown as ProgramState;
  if (raceWeek === "race") return roll(before, MONDAY, 15);
  const race = roll(before, shift(MONDAY, -7), 15);
  return {
    ...roll(race, MONDAY),
    runPlan: { ...before.runPlan!, phase: "recovery" },
  } as ProgramState;
}

const legs = (state: ProgramState) =>
  state.workouts.flatMap((day) =>
    day.exercises.filter((ex) => loadsTheLegs(ex) && ex.weight > 20)
  );
const own = new Map(legs(trained).map((ex) => [ex.exerciseId, ex.weight]));

beforeEach(() => {
  resetFirestore();
  resumeReads();
  vi.useFakeTimers({ toFake: ["Date"], now: TODAY });
});
afterEach(restoreRealTimers);

describe("starting the plan again around a marathon", () => {
  it.each([
    ["race", 3],
    ["race", 4],
    ["after", 3],
    ["after", 4],
  ] as const)(
    "keeps the %s week, and the legs' weights behind it, on %i lift days",
    async (raceWeek, liftDays) => {
      const start = around(raceWeek);
      expect(start.raceWeek).toBe(raceWeek);
      mockProfile = {
        uid: USER.uid,
        weekSchedule: built.weekSchedule,
        weekScheduleVersion: 1,
        weeklyWorkoutsTarget: 3,
        weeklyRunDaysTarget: 2,
        experience: "intermediate",
        weightKg: 78,
        runMode: "race_prep",
        raceGoal: start.runPlan!.raceGoal,
        primaryGoal: "general",
        program: { goal: "recomp" },
      };
      seedFirestore({
        [`users/${USER.uid}`]: mockProfile,
        [PATH]: start as never,
        // Each leg lift's last session, for a slot the new days add.
        [`users/${USER.uid}/workouts/w1`]: savedWorkoutDoc(shift(MONDAY, -16), {
          exercises: legs(trained).map((ex) => ({
            exerciseId: ex.exerciseId,
            exerciseName: ex.name,
            category: ex.movementCategory,
            sets: [1, 2, 3].map(() => ({
              reps: ex.reps,
              weightKg: ex.weight,
            })),
          })),
        }),
      });
      const { result } = renderHook(() => useProgram());
      await waitFor(() => expect(result.current.loading).toBe(false));
      const schedule = built.weekSchedule.map((day) => ({ ...day }));
      if (liftDays === 4)
        schedule.find((day) => day.type === "rest")!.type = "lift";
      await act(async () => {
        await result.current.regenerateProgram(undefined, liftDays, {
          weekSchedule: schedule,
        });
      });

      const saved = readDoc(PATH) as unknown as ProgramState;
      expect(saved.workouts.filter((d) => d.exercises.length)).toHaveLength(
        liftDays
      );
      expect(saved.raceWeek).toBe(raceWeek);
      expect(saved.raceRun).toEqual(start.raceRun);
      if (raceWeek === "after") expect(saved.raceRun).toBeDefined();
      expect(saved.currentPhase).toBe("deload");
      const lightest: number[] = [];
      // Race week keeps one session, its legs light; the rest are rested.
      const toDo = saved.workouts.filter((day) => !day.skipped);
      expect(toDo).toHaveLength(raceWeek === "race" ? 1 : liftDays);
      for (const ex of legs({ ...saved, workouts: toDo })) {
        const weight = own.get(ex.exerciseId);
        if (weight === undefined) continue;
        lightest.push(ex.weight / weight);
        expect(ex.weight, ex.exerciseId).toBeLessThan(weight);
        expect(ex.preDeloadWeight, ex.exerciseId).toBe(weight);
        expect(ex.sets, ex.exerciseId).toBeLessThan(ex.baseSets!);
      }
      // Half before the race and for the five days after it. Four lift days
      // have a session without legs for each day that is left of them.
      if (liftDays === 3) expect(Math.min(...lightest)).toBeLessThan(0.6);

      // The Monday after the race's weeks: a step under the old weight, and
      // climbing back to it.
      let next = saved;
      for (let week = raceWeek === "race" ? 14 : 7, n = 7; n <= week; n += 7)
        next = advanceWeek(next, "intermediate", shift(MONDAY, n), null, {
          weekSchedule: schedule,
        });
      expect(next.raceWeek).toBe("back");
      let compared = 0;
      for (const ex of legs(next)) {
        const weight = own.get(ex.exerciseId);
        if (weight === undefined) continue;
        compared++;
        expect(ex.weight, ex.exerciseId).toBeGreaterThanOrEqual(weight * 0.8);
        expect(ex.lowered?.from, ex.exerciseId).toBe(weight);
      }
      expect(compared).toBeGreaterThan(2);
    }
  );
});

describe("the weekly layout saved in the week after a marathon", () => {
  // With the race still on the run plan, and once it is taken off it, when
  // the layout had nothing of the running to lay.
  it.each(["race_prep", "freeform"] as const)(
    "lays the leg lifts again on the new days: %s",
    async (runMode) => {
      vi.setSystemTime(new Date(2027, 3, 12, 12));
      const start = around("after");
      const isRace = runMode === "race_prep";
      const { runPlan, ...plan } = start;
      mockProfile = {
        uid: USER.uid,
        weekSchedule: built.weekSchedule,
        weekScheduleVersion: 1,
        weeklyWorkoutsTarget: 3,
        weeklyRunDaysTarget: isRace ? 2 : 0,
        experience: "intermediate",
        weightKg: 78,
        runMode,
        ...(isRace ? { raceGoal: runPlan!.raceGoal } : {}),
        primaryGoal: "general",
        program: { goal: "recomp" },
      };
      seedFirestore({
        [`users/${USER.uid}`]: mockProfile,
        [PATH]: (isRace ? start : { ...plan, runDays: [] }) as never,
      });
      const { result } = renderHook(() => useProgram());
      await waitFor(() => expect(result.current.loading).toBe(false));
      // Lifts on Monday, Tuesday and Wednesday, all inside the five days.
      const weekSchedule = built.weekSchedule.map(({ day }) => ({
        day,
        type: [1, 2, 3].includes(day) ? ("lift" as const) : ("rest" as const),
      }));
      await act(async () => {
        await result.current.refreshRunSchedule({
          weekSchedule,
          profileUpdates: { weekSchedule },
        });
      });
      const saved = readDoc(PATH) as unknown as ProgramState;
      expect(saved.raceWeek).toBe("after");
      let compared = 0;
      for (const ex of legs(saved)) {
        const weight = own.get(ex.exerciseId);
        if (weight === undefined) continue;
        compared++;
        expect(ex.weight / weight, ex.exerciseId).toBeLessThan(0.6);
        expect(ex.preDeloadWeight, ex.exerciseId).toBe(weight);
      }
      expect(compared).toBeGreaterThan(2);
      expect(
        (readDoc(`users/${USER.uid}`) as Record<string, unknown>).weekSchedule
      ).toEqual(weekSchedule);
    }
  );
});

// @vitest-environment jsdom
/**
 * What Reset programme and a change of lift days keep of the plan
 * (`withKeptOnReset`), through the real hook. The save replaces the whole
 * programme, so a field nobody names is deleted, and nothing says so: "Run it
 * easy" was lost that way. Every field is listed here with what becomes of
 * it, and the types refuse a list that leaves a new one out.
 */
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("firebase/firestore");
vi.mock("@/lib/firebase", () => ({
  db: {},
  functions: {},
  auth: { currentUser: { uid: "u1" } },
}));
const { user, home } = vi.hoisted(() => ({
  user: { uid: "u1" },
  home: { profile: null as unknown },
}));
vi.mock("@/lib/auth", () => ({
  useAuth: () => ({
    user,
    profile: home.profile,
    updateProfile: vi.fn(async () => ({ ok: true })),
    refreshProfile: vi.fn(async () => undefined),
  }),
  useUid: () => "u1",
}));
vi.mock("../programCommandClient", () => ({
  sendProgramCommand: vi.fn(async () => undefined),
}));
vi.mock("sonner", () => ({
  toast: { success: vi.fn(), info: vi.fn(), error: vi.fn() },
}));

import type { UserProfile } from "@/lib/auth";
import {
  addLocalDays,
  localDateString,
  parseLocalDate,
} from "@/lib/dateHelpers";
import type { OnboardingDraft } from "@/lib/onboardingDraft";
import { buildOnboardingPlan } from "@/lib/onboardingPlan";
import { isLongScheduledRun } from "@/lib/runSpacing";
import {
  readDoc,
  resetFirestore,
  seedFirestore,
} from "@/test/firestoreHarness";
import { tookOutCalfRaise } from "../calfRaise";
import { carriedToMonday } from "../carriedRun";
import { isLowerBodyDay } from "../easierToday";
import type { ProgramState } from "../programTypes";
import { useProgram } from "../useProgram";
import { rollRunWeeks } from "../weekRollover";

const PATH = "users/u1/programState/current";
const START = "2026-03-02";
const plus = (day: string, days: number) =>
  localDateString(addLocalDays(parseLocalDate(day), days));
const MONDAY = plus(START, 7);
const RACE = plus(START, 14 * 7 - 1);

/** A half marathon plan as setup makes it. */
const setUp = (daysPerWeek = 4, weeklyRunDays = 2) => {
  const plan = buildOnboardingPlan(
    {
      primaryGoal: "hypertrophy",
      trainingActivity: "both",
      daysPerWeek,
      equipment: "full_gym",
      sessionMinutes: 60,
      runFrequency: "regular",
      runMode: "race_prep",
      weeklyRunDays,
      raceDistance: "half",
      raceTargetDate: RACE,
      injuries: ["none"],
      gender: "male",
      heightCm: 178,
      weightKg: 80,
      heightUnit: "cm",
      weightUnit: "kg",
      trainingWhy: "",
      experience: "intermediate",
    } as unknown as OnboardingDraft,
    "recomp",
    START
  );
  return {
    state: plan.programState,
    profile: {
      uid: "u1",
      ...plan.profileUpdates,
      experience: "intermediate",
      weightKg: 80,
    } as unknown as UserProfile,
  };
};
type LiftDays = Parameters<
  ReturnType<typeof useProgram>["regenerateProgram"]
>[0];

/** The plan as stored after a reset, or a change to `liftDays`, on `day`. */
async function reset(
  { state, profile }: ReturnType<typeof setUp>,
  day: string,
  liftDays?: LiftDays
): Promise<ProgramState> {
  vi.setSystemTime(parseLocalDate(day).getTime() + 12 * 3_600_000);
  home.profile = profile;
  seedFirestore({
    "users/u1": { ...profile } as unknown as Record<string, unknown>,
    [PATH]: state as unknown as Record<string, unknown>,
  });
  const { result } = renderHook(() => useProgram());
  await waitFor(() => expect(result.current.readiness).toBe("ready"));
  await act(async () => {
    await result.current.regenerateProgram(liftDays);
  });
  return readDoc(PATH) as unknown as ProgramState;
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  resetFirestore();
  localStorage.clear();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

/** What a reset makes of each field of a programme. */
const FIELDS: Record<keyof ProgramState, "built again" | "kept" | string> = {
  currentPhase: "built again",
  weekNumber: "built again",
  splitType: "built again",
  workouts: "built again",
  updatedAt: "built again",
  primaryGoal: "built again",
  sessionMinutes: "built again",
  programSchemaVersion: "built again",
  liftWeekKey: "built again",
  // On the run plan's own week, by `layoutRunWeek`.
  runDays: "built again",
  runPlan: "built again",
  weekHistory: "built again",

  settings: "kept",
  trainingBlock: "kept",
  runWeekHistory: "kept",
  manualCompletions: "kept",
  restedRunDays: "kept",
  runsOff: "kept",
  easyRaceOn: "kept",
  easeSnapshot: "kept",
  pendingFellBehindPrompt: "kept",
  raceUnrun: "kept",
  recoveringFrom: "kept",
  calfRaiseOut: "kept",
  // The light legs of race week and the weeks after a long race; any other
  // week's are cleared with the lifts, below.
  raceWeek: "kept",
  raceRun: "kept",

  nextWorkoutOverride: "cleared: a place among the sessions it replaced",
  lastRemovedExercise: "cleared: its Undo is for a session that has gone",
  deloadSnapshot: "cleared: its Undo would put the old lifts back",
  easingBack: "cleared with the lifts whose sets it counts down",
};

describe("what a reset makes of the plan", () => {
  const THURSDAY = plus(MONDAY, 3);
  const made = setUp();
  const week = rollRunWeeks(made.state, made.profile, MONDAY, "none", []).state;
  const gone = week.runDays!.find((run) => run.date! < THURSDAY)!;
  const full: Required<ProgramState> = {
    ...(week as Required<ProgramState>),
    weekNumber: 6,
    currentPhase: "deload",
    settings: { autoProgression: false, smallPlates: true, loadUnit: "kg" },
    // The calf raise taken out for good (`calfRaiseOut`).
    workouts: week.workouts.map((day) => ({
      ...day,
      exercises: day.exercises.filter((ex) =>
        tookOutCalfRaise({
          calfRaiseOut: true,
          workouts: [{ ...day, exercises: [ex] }],
        })
      ),
    })),
    weekHistory: [{ weekNumber: 5, workouts: week.workouts }],
    trainingBlock: {
      id: `${START}-1`,
      owned: true,
      focus: "hypertrophy",
      pace: "full",
      durationWeeks: 8,
      startDate: START,
      goalBefore: "general",
      weeklyLiftTarget: 4,
      anchorExerciseIds: [],
      why: "",
      createdAt: 1,
      schemaVersion: 1,
    },
    runWeekHistory: [{ weekKey: START, runDays: made.state.runDays! }],
    manualCompletions: { [gone.id!]: { completedAt: 1 } } as never,
    restedRunDays: [plus(START, 1)],
    runsOff: [{ from: START, until: plus(START, 2) }],
    easyRaceOn: RACE,
    easeSnapshot: { weekKey: MONDAY, runDays: week.runDays!, appliedAt: 1 },
    pendingFellBehindPrompt: {
      weekKey: START,
      completedRatio: 0.25,
      realRunCount: 1,
      weeklyTarget: 4,
    },
    raceUnrun: { distance: "10k", targetDate: plus(START, 6) },
    recoveringFrom: { distance: "marathon", targetDate: plus(START, 6) },
    calfRaiseOut: true,
    nextWorkoutOverride: 1,
    lastRemovedExercise: {
      dayIndex: 0,
      index: 0,
      exercise: week.workouts[0].exercises[0],
      removedAt: 1,
    },
    deloadSnapshot: {
      weekKey: MONDAY,
      workouts: week.workouts,
      currentPhase: "progression",
      appliedAt: 1,
    },
    easingBack: { weeksLeft: 1 },
    raceWeek: "after",
    raceRun: { distance: "marathon", targetDate: plus(START, 6), saved: true },
  };

  it.each([
    { what: "Reset programme", liftDays: undefined },
    { what: "one lift day fewer", liftDays: 3 },
  ])("decides every field: $what", async ({ liftDays }) => {
    const saved = await reset(
      { state: full, profile: made.profile },
      THURSDAY,
      liftDays
    );
    const known = Object.keys(FIELDS) as (keyof ProgramState)[];
    expect(known).toEqual(expect.arrayContaining(Object.keys(saved)));
    for (const field of known) {
      const fate = FIELDS[field];
      if (fate === "kept") expect(saved[field], field).toEqual(full[field]);
      else if (fate === "built again")
        expect(saved[field], field).toBeDefined();
      else expect(saved, field).not.toHaveProperty(field);
    }
    expect(saved.weekNumber).toBe(1);
    expect(saved.weekHistory).toEqual([]);
    expect(saved.liftWeekKey).toBe(MONDAY);
    expect(saved.runPlan?.raceGoal?.targetDate).toBe(RACE);
  });

  it("keeps none of what is about another race, or another week", async () => {
    const saved = await reset(
      {
        state: {
          ...full,
          easyRaceOn: plus(RACE, 7),
          easeSnapshot: { ...full.easeSnapshot, weekKey: START },
          manualCompletions: { long_gone: { completedAt: 1 } } as never,
        },
        profile: made.profile,
      },
      THURSDAY
    );
    for (const field of ["easyRaceOn", "easeSnapshot", "manualCompletions"])
      expect(saved, field).not.toHaveProperty(field);
  });

  it("keeps a race's week only where the race is this week's or behind it", async () => {
    const { raceRun: _run, raceUnrun: _unrun, ...ahead } = full;
    for (const state of [
      { ...ahead, raceWeek: "build" as const },
      { ...ahead, raceWeek: "taper" as const },
      // The lifts still in an earlier week, which has gone.
      { ...ahead, raceWeek: "race" as const, liftWeekKey: START },
    ]) {
      const saved = await reset({ state, profile: made.profile }, THURSDAY);
      expect(saved, state.raceWeek).not.toHaveProperty("raceWeek");
      expect(saved, state.raceWeek).not.toHaveProperty("raceRun");
      expect(saved.currentPhase).toBe("base");
      cleanup();
      resetFirestore();
    }
  });
});

it("keeps the light legs of the days before an early-week race", async () => {
  // A Tuesday race: Thursday to Sunday are inside its five light days. Started
  // over that Thursday, the plan had full squats three days before it.
  const { state, profile } = setUp(4, 2);
  const race = plus(MONDAY, 8);
  const goal = { ...profile.raceGoal!, targetDate: race };
  const at = (raceDay: string) => ({
    profile: { ...profile, raceGoal: { ...goal, targetDate: raceDay } },
    state: {
      ...state,
      liftWeekKey: MONDAY,
      raceWeek: "taper" as const,
      currentPhase: "deload" as const,
      runPlan: {
        ...state.runPlan!,
        raceGoal: { ...state.runPlan!.raceGoal!, targetDate: raceDay },
      },
    },
  });
  const legsLight = (saved: ProgramState) =>
    saved.workouts.flatMap((day) =>
      day.exercises.filter((ex) => ex.preDeloadWeight !== undefined)
    ).length;
  const saved = await reset(at(race), plus(MONDAY, 3));
  expect(saved.raceWeek).toBe("taper");
  expect(saved.currentPhase).toBe("deload");
  expect(legsLight(saved)).toBeGreaterThan(0);
  cleanup();
  resetFirestore();
  // A Sunday race's light days are its own week's: this one starts over.
  const sunday = await reset(at(plus(MONDAY, 13)), plus(MONDAY, 3));
  expect(sunday.raceWeek).toBeUndefined();
  expect(legsLight(sunday)).toBe(0);
});

it("lays the new lifts around Sunday's long run on its Monday", async () => {
  // Six lifts and four runs open on a leg session; four and two don't.
  const { state, profile } = setUp(6, 4);
  const sunday = plus(MONDAY, -1);
  const long = state.runDays!.find(
    (run) => run.date === sunday && isLongScheduledRun(run)
  )!;
  const waiting = carriedToMonday(
    state,
    long.id!,
    sunday,
    profile.weekSchedule!
  )!;
  const monday = (from: ProgramState) => ({
    profile,
    state: rollRunWeeks(from, profile, MONDAY, "none", []).state,
  });
  // The plan's own first session is a leg one.
  const plain = await reset(monday(state), MONDAY);
  expect(isLowerBodyDay(plain.workouts[0])).toBe(true);
  cleanup();
  const saved = await reset(monday(waiting), MONDAY);
  expect(saved.runDays!.some((run) => run.carried)).toBe(true);
  expect(isLowerBodyDay(saved.workouts[0])).toBe(false);
});

/* The plan held a copy of the calorie goal until 31 December 2026, and a
   reset wrote it over the profile's: somebody who had moved from a cut to
   maintenance in a way that missed the copy was put back on the cut by
   "Reset programme", calories and all. */
describe("a reset and the calorie goal", () => {
  it.each([
    { what: "Reset programme", liftDays: undefined },
    { what: "one lift day fewer", liftDays: 3 },
  ])(
    "leaves the profile's goal and targets alone: $what",
    async ({ liftDays }) => {
      const made = setUp();
      const calories = {
        program: { goal: "recomp" as const, currentPhase: "build" },
        targetCalories: 2510,
        targetProtein: 150,
      };
      const saved = await reset(
        {
          state: { ...made.state, goal: "cut" } as ProgramState,
          profile: { ...made.profile, ...calories },
        },
        MONDAY,
        liftDays
      );
      expect(readDoc("users/u1")).toMatchObject(calories);
      expect(saved).not.toHaveProperty("goal");
    }
  );
});

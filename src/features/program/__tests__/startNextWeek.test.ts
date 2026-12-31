// @vitest-environment jsdom — renders the hook; the rest of this directory runs in the node environment.
/**
 * "Start next week" (the Lift tab's button, `advanceToNextWeek`) moves the
 * lifts on, and only the lifts (audit H21).
 *
 * Runs are pinned to dates and lifts to the split's order (ADR-0002), so a
 * person who finishes the week's lifting early starts the next week's lifts
 * while this week's runs stay where they are; the runs move on Monday, when
 * the run rollover holds the lifts still (`rollRunWeek`'s `liftsAhead`).
 * The button wrote the run side of next week too, from `nextRunWeek`: this
 * week's runs still to come (Thursday to Sunday, the long run among them)
 * were deleted, a second tap in the same week moved the run plan on a
 * second week, and a starter finishing its last stage lost the finish.
 *
 * These drive the real hook, on a Wednesday, against the one Firestore fake
 * (ADR-0009), and step the Monday after through `rollRunWeeks`, the pure
 * function the run rollover effect writes.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { renderHook, waitFor, act } from "@testing-library/react";

import {
  addLocalDays,
  localDateString,
  parseLocalDate,
} from "@/lib/dateHelpers";
import type { ScheduleDay } from "@/lib/scheduleUtils";

vi.mock("firebase/firestore");
vi.mock("@/lib/firebase", () => ({
  db: {},
  functions: {},
  auth: { currentUser: { uid: "userA" } },
}));

import {
  seedFirestore,
  resetFirestore,
  readDoc,
} from "@/test/firestoreHarness";
import { savedRunDoc } from "@/test/sessionFixtures";

let mockProfile: Record<string, unknown> | null = null;
// Stable identity: a fresh object each render churns the hook's effect deps.
const user = { uid: "userA" };

vi.mock("@/lib/auth", () => ({
  useAuth: () => ({
    user,
    profile: mockProfile,
    updateProfile: vi.fn(async () => ({ ok: true })),
    refreshProfile: vi.fn(async () => undefined),
  }),
  useUid: () => "userA",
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
import type { UserProfile } from "@/lib/auth";
import type { ProgramState, ScheduledRunDay } from "../programTypes";
import { rollRunWeeks } from "../weekRollover";
import { regenerateRollingPlan, rollingRunnerOf } from "../rollingWeek";
import { starterRunPlan } from "../starterWeek";
import { scheduleStarterWeek } from "../runScheduler";
import { STARTER_STAGES } from "../starterPlan";

/* ── the week ──────────────────────────────────────────────────────── */

const shift = (key: string, n: number) =>
  localDateString(addLocalDays(parseLocalDate(key), n));
/** A Monday, and the Wednesday of its week the button is tapped on. */
const MONDAY = "2026-10-19";
const WEDNESDAY = shift(MONDAY, 2);
const NEXT_MONDAY = shift(MONDAY, 7);

/** Lifts Monday, Wednesday and Friday; runs Tuesday, Thursday, Saturday
 *  and Sunday, the long run among the last. */
const SCHEDULE: ScheduleDay[] = [
  { day: 0, type: "run" },
  { day: 1, type: "lift" },
  { day: 2, type: "run" },
  { day: 3, type: "lift" },
  { day: 4, type: "run" },
  { day: 5, type: "lift" },
  { day: 6, type: "run" },
];

const PROGRAM = "users/userA/programState/current";
const stored = () => readDoc(PROGRAM) as unknown as ProgramState;

function setClock(day: string): void {
  const noon = parseLocalDate(day);
  noon.setHours(12);
  vi.setSystemTime(noon);
}

function baseProfile(): Record<string, unknown> {
  return {
    uid: "userA",
    weekSchedule: SCHEDULE,
    weekScheduleVersion: 1,
    weeklyWorkoutsTarget: 3,
    weeklyRunDaysTarget: 4,
    primaryGoal: "hypertrophy",
    program: { goal: "recomp" },
    experience: "intermediate",
  };
}

const raceProfile = () => ({
  ...baseProfile(),
  runMode: "race_prep",
  // Ten weeks out from the Monday: a full block, mid-build.
  raceGoal: { distance: "10k", targetDate: shift(MONDAY, 10 * 7 + 6) },
});
const freeformProfile = () => ({ ...baseProfile(), runMode: "freeform" });
const starterProfile = () => ({
  ...baseProfile(),
  runMode: "starter",
  starterGoal: { startedOn: shift(MONDAY, -9 * 7) },
});

/** A trained runner's last month, ending the day before `day`. */
function seedRunHistory(day: string): void {
  const tree: Record<string, Record<string, unknown>> = {};
  for (let i = 0; i < 10; i++) {
    tree[`users/userA/runs/h${i}`] = savedRunDoc(
      shift(day, -(1 + i * 3)),
      i === 1
        ? { distance: 16000, duration: 5600 }
        : { distance: 8000, duration: 2700 }
    );
  }
  seedFirestore(tree);
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  setClock(MONDAY);
  resetFirestore();
});

afterEach(() => {
  vi.useRealTimers();
});

/** The plan the hook makes for `profile` on the clock's day, written and
 *  then let go of: the week as the person has been following it. */
async function plannedToday(
  profile: () => Record<string, unknown>,
  written: (doc: ProgramState | undefined) => boolean
): Promise<ProgramState> {
  mockProfile = profile();
  const hook = renderHook(() => useProgram());
  await waitFor(() => expect(written(stored())).toBe(true));
  hook.unmount();
  return stored();
}

/** Every lift session done, so the week can be started early. */
const liftsDone = (doc: ProgramState): ProgramState => ({
  ...doc,
  workouts: doc.workouts.map((w) => ({ ...w, completed: true })),
});

/** On `doc` as stored, a fresh mount taps "Start next week" once. */
async function startNextWeek(
  doc: ProgramState,
  profile: () => Record<string, unknown>
): Promise<ProgramState> {
  seedFirestore({
    [PROGRAM]: liftsDone(doc) as unknown as Record<string, unknown>,
  });
  mockProfile = profile();
  const hook = renderHook(() => useProgram());
  await waitFor(() =>
    expect(
      hook.result.current.programState?.workouts.every((w) => w.completed)
    ).toBe(true)
  );
  const before = stored().weekNumber;
  await act(async () => {
    await hook.result.current.advanceToNextWeek();
  });
  await waitFor(() => expect(stored().weekNumber).toBe(before + 1));
  hook.unmount();
  return stored();
}

/** The run days still to come after `day`, by what identifies them. */
const runsAfter = (doc: ProgramState, day: string) =>
  (doc.runDays ?? [])
    .filter((run: ScheduledRunDay) => !!run.date && run.date > day)
    .map((run) => [run.id, run.date, run.templateId, run.status]);

describe("Start next week moves the lifts on and leaves this week's runs (H21)", () => {
  it("a race plan: Thursday to Sunday's runs are still there, the plan still in this week", async () => {
    seedRunHistory(MONDAY);
    const planned = await plannedToday(
      raceProfile,
      (doc) => (doc?.runDays?.length ?? 0) > 0
    );
    // The anchor: the week holds runs after Wednesday, the long run among them.
    const toCome = runsAfter(planned, WEDNESDAY);
    expect(toCome.length).toBeGreaterThan(1);
    expect(
      (planned.runDays ?? []).some(
        (run) => run.type === "long" && run.date! > WEDNESDAY
      )
    ).toBe(true);

    setClock(WEDNESDAY);
    const started = await startNextWeek(planned, raceProfile);

    expect(runsAfter(started, WEDNESDAY)).toEqual(toCome);
    expect(started.runPlan?.currentWeek).toBe(planned.runPlan?.currentWeek);
    // The lifts are next week's: the Monday rollover leaves them be.
    expect(started.liftWeekKey).toBe(NEXT_MONDAY);
    expect(started.weekNumber).toBe(planned.weekNumber + 1);
  });

  it("a race plan: a second tap in the same week moves the run plan on no further", async () => {
    seedRunHistory(MONDAY);
    const planned = await plannedToday(
      raceProfile,
      (doc) => (doc?.runDays?.length ?? 0) > 0
    );
    setClock(WEDNESDAY);
    const once = await startNextWeek(planned, raceProfile);
    const twice = await startNextWeek(once, raceProfile);

    expect(twice.runPlan?.currentWeek).toBe(planned.runPlan?.currentWeek);
    expect(runsAfter(twice, WEDNESDAY)).toEqual(runsAfter(planned, WEDNESDAY));
    expect(twice.weekNumber).toBe(planned.weekNumber + 2);

    // Monday: the runs move one week, and the lifts, a week ahead, hold.
    const monday = rollRunWeeks(
      twice,
      raceProfile() as unknown as UserProfile,
      NEXT_MONDAY,
      "none",
      null
    );
    expect(monday.state.runPlan?.currentWeek).toBe(
      (planned.runPlan?.currentWeek ?? 0) + 1
    );
    expect(monday.state.runDays?.[0]?.weekKey).toBe(NEXT_MONDAY);
    expect(monday.state.weekNumber).toBe(twice.weekNumber);
    expect(monday.state.liftWeekKey).toBe(NEXT_MONDAY);
  });

  it("a race plan's taper comes on its own week, however often the button is tapped", async () => {
    seedRunHistory(MONDAY);
    const planned = await plannedToday(
      raceProfile,
      (doc) => (doc?.runDays?.length ?? 0) > 0
    );
    // Four weeks before race week: next week is the last before the taper.
    const block = { ...planned.runPlan!, currentWeek: 5, totalWeeks: 10 };
    const placed = { ...planned, runPlan: block };
    setClock(WEDNESDAY);
    const once = await startNextWeek(placed, raceProfile);
    const twice = await startNextWeek(once, raceProfile);
    // Week 7 of 10 is a build week; the taper starts at week 8, a calendar
    // week later. Before, the second tap put the lifts in it.
    expect(once.raceWeek).not.toBe("taper");
    expect(twice.raceWeek).not.toBe("taper");
    expect(twice.runPlan?.currentWeek).toBe(5);
  });

  it("is refused in race week, the lifts before the race skipped by the app", async () => {
    seedRunHistory(MONDAY);
    const planned = await plannedToday(
      raceProfile,
      (doc) => (doc?.runDays?.length ?? 0) > 0
    );
    setClock(WEDNESDAY);
    const [first, ...rested] = planned.workouts;
    const raceWeek: ProgramState = {
      ...planned,
      workouts: [
        { ...first, completed: true },
        ...rested.map((w) => ({ ...w, skipped: true })),
      ],
      raceWeek: "race",
    };
    seedFirestore({
      [PROGRAM]: raceWeek as unknown as Record<string, unknown>,
    });
    mockProfile = raceProfile();
    const hook = renderHook(() => useProgram());
    await waitFor(() =>
      expect(hook.result.current.programState?.raceWeek).toBe("race")
    );
    const before = stored();
    await act(async () => {
      await hook.result.current.advanceToNextWeek();
    });
    expect(stored()).toEqual(before);

    // The week on the server is race week too, whatever the page was drawn
    // from: a page left open from before it is refused as it saves.
    hook.unmount();
    seedFirestore({
      [PROGRAM]: liftsDone(planned) as unknown as Record<string, unknown>,
    });
    const stale = renderHook(() => useProgram());
    await waitFor(() =>
      expect(
        stale.result.current.programState?.workouts.every((w) => w.completed)
      ).toBe(true)
    );
    const tap = stale.result.current.advanceToNextWeek;
    seedFirestore({
      [PROGRAM]: raceWeek as unknown as Record<string, unknown>,
    });
    await act(async () => {
      await tap();
    });
    expect(stored().weekNumber).toBe(planned.weekNumber);
    expect(stored().raceWeek).toBe("race");
    stale.unmount();
  });

  it("runs already in next week: the lifts move into that week's place in the block", async () => {
    // No run on Sunday: a plan made on Sunday has none of this week's run
    // days left, and plans next week's runs (Run19).
    const noSunday = () => ({
      ...raceProfile(),
      weekSchedule: SCHEDULE.map((d) =>
        d.day === 0 ? { day: 0, type: "rest" } : d
      ),
      weeklyRunDaysTarget: 3,
    });
    const sunday = shift(MONDAY, 6);
    setClock(sunday);
    seedRunHistory(sunday);
    const planned = await plannedToday(
      noSunday,
      (doc) => (doc?.runDays?.length ?? 0) > 0
    );
    // The anchor: the runs are next week's.
    expect(planned.runDays?.[0]?.weekKey).toBe(NEXT_MONDAY);
    // Next week is the last build week, the taper the week after it.
    const placed = {
      ...planned,
      runPlan: {
        ...planned.runPlan!,
        currentWeek: 6,
        totalWeeks: 10,
        leadInWeek: undefined,
      },
    };
    const started = await startNextWeek(placed, noSunday);
    expect(started.liftWeekKey).toBe(NEXT_MONDAY);
    expect(started.raceWeek).not.toBe("taper");
    expect(started.runPlan?.currentWeek).toBe(6);
    expect(started.runDays).toEqual(planned.runDays);
  });

  it("a plan with no race date: this week's runs stay, and a second tap skips none of its climb", async () => {
    const lifts = await plannedToday(
      freeformProfile,
      (doc) => (doc?.workouts?.length ?? 0) > 0
    );
    const profile = freeformProfile() as unknown as UserProfile;
    const week = regenerateRollingPlan({
      record: null,
      runner: rollingRunnerOf(profile),
      goal: "build_10k",
      planWeek: 3,
      weekSchedule: SCHEDULE,
      weeklyRunDays: 4,
      currentDate: MONDAY,
      weekStart: MONDAY,
      recentLayoff: "none",
      recentRuns: null,
    });
    const planned: ProgramState = {
      ...lifts,
      runDays: week.runDays,
      runPlan: week.runPlan,
    };
    const toCome = runsAfter(planned, WEDNESDAY);
    expect(toCome.length).toBeGreaterThan(1);

    setClock(WEDNESDAY);
    const once = await startNextWeek(planned, freeformProfile);
    expect(runsAfter(once, WEDNESDAY)).toEqual(toCome);
    expect(once.runPlan?.currentWeek).toBe(3);
    expect(once.runPlan?.rollingWeekKey).toBe(planned.runPlan?.rollingWeekKey);

    const twice = await startNextWeek(once, freeformProfile);
    expect(runsAfter(twice, WEDNESDAY)).toEqual(toCome);
    expect(twice.runPlan?.currentWeek).toBe(3);
  });

  it("a starter on its last stage: the finish is kept for Monday's rollover", async () => {
    const lifts = await plannedToday(
      freeformProfile,
      (doc) => (doc?.workouts?.length ?? 0) > 0
    );
    const stage = STARTER_STAGES;
    const planned: ProgramState = {
      ...lifts,
      runDays: scheduleStarterWeek({
        weekSchedule: SCHEDULE,
        weekStart: MONDAY,
        stage,
      }),
      runPlan: starterRunPlan(stage, MONDAY),
    };
    // The last stage's week done: two runs saved by Wednesday.
    seedFirestore({
      "users/userA/runs/mon": savedRunDoc(MONDAY, {
        distance: 4000,
        duration: 1800,
      }),
      "users/userA/runs/tue": savedRunDoc(shift(MONDAY, 1), {
        distance: 4000,
        duration: 1800,
      }),
    });

    setClock(WEDNESDAY);
    const started = await startNextWeek(planned, starterProfile);
    // The starter plan is still the week's: nothing finished it yet, so
    // the profile and the plan still agree.
    expect(started.runPlan).toEqual(planned.runPlan);
    expect(runsAfter(started, WEDNESDAY)).toEqual(
      runsAfter(planned, WEDNESDAY)
    );

    // Monday: the run rollover finishes the goal, with the day it was
    // done for the profile's patch, and the lifts hold.
    const monday = rollRunWeeks(
      started,
      starterProfile() as unknown as UserProfile,
      NEXT_MONDAY,
      "none",
      [MONDAY, shift(MONDAY, 1)].map((date) => ({
        date,
        templateId: "run_nonstop_30",
        ranAll: "all" as const,
        distance: 4000,
        duration: 1800,
        isInvalid: false,
        savedAnyway: false,
      }))
    );
    expect(monday.starterFinishedOn).toBe(shift(MONDAY, 1));
    expect(monday.state.weekNumber).toBe(started.weekNumber);
  });
});

/**
 * `usePlanLevelOffer` (G1): what it reads before it asks, and what "Use",
 * "Keep" and Undo write. The rules are `trainingActivityLevel.ts`'s and
 * tested there.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, renderHook, waitFor } from "@testing-library/react";
import type { PlannedTraining } from "@/lib/trainingActivityLevel";

const h = vi.hoisted(() => ({
  profile: null as Record<string, unknown> | null,
  planned: null as unknown,
  steps: [] as { dateKey: string; value: number }[],
  connected: false,
  sessions: [] as unknown[],
  paused: false,
  weights: [] as { date: string; trend: number }[],
  weightLoading: false,
  weightFailed: false,
  pending: false,
  updateProfile: vi.fn(),
}));
vi.mock("@/hooks/useBodyweightTrend", () => ({
  useBodyweightTrend: () => ({
    points: h.weights,
    loading: h.weightLoading,
    failed: h.weightFailed,
  }),
}));
vi.mock("@/hooks/useSteps", () => ({
  useSteps: () => ({
    status: h.connected ? "connected" : "unavailable",
    pending: false,
  }),
}));
vi.mock("@/lib/healthKit", () => ({
  readDailyStepTotals: async () => h.steps,
}));
vi.mock("@/hooks/useLocalDateKey", () => ({
  useLocalDateKey: () => "2026-11-11",
}));
vi.mock("@/hooks/useTrainingFuelData", () => ({
  useTrainingFuelData: (uid: string | null) => ({
    program: uid ? { runPlan: { pause: h.paused ? {} : null } } : null,
    sessions: h.sessions,
    workouts: [],
    runs: [],
    workoutsLoaded: !!uid,
    runsLoaded: !!uid,
  }),
}));
vi.mock("@/hooks/usePlannedTraining", () => ({
  usePlannedTraining: (profile: unknown) => ({
    planned: profile ? h.planned : null,
    pending: h.pending,
  }),
}));
vi.mock("@/lib/auth", () => ({
  useAuth: () => ({
    user: { uid: "u1" },
    profile: h.profile,
    updateProfile: h.updateProfile,
  }),
}));
vi.mock("@/lib/firebase", () => ({ db: {} }));
// ADR-0009: the one shared Firestore fake — bare mock + seedFirestore.
vi.mock("firebase/firestore");
const setDocGuarded = vi.fn((..._args: unknown[]) => Promise.resolve());
vi.mock("@/lib/firestoreWrite", () => ({
  setDocGuarded: (...args: unknown[]) => setDocGuarded(...args),
}));
vi.mock("@/lib/logger", () => ({
  logger: { error: vi.fn(), log: vi.fn(), warn: vi.fn() },
}));
const toastSuccess = vi.fn();
const toastError = vi.fn();
vi.mock("@/lib/toast", () => ({
  toast: {
    success: (...args: unknown[]) => toastSuccess(...args),
    error: (...args: unknown[]) => toastError(...args),
  },
}));

import { buildActivityLevelPersistPayload } from "@/lib/goalWeightPlan";
import {
  deferReads,
  rejectRead,
  releaseRead,
  resetFirestore,
  seedFirestore,
} from "@/test/firestoreHarness";
import { usePlanLevelOffer } from "../usePlanLevelOffer";

const SETTINGS_DOC = "users/u1/settings/planLevelOffer";
const RUNNER = {
  uid: "u1",
  weightKg: 62,
  heightCm: 165,
  age: 33,
  sex: "female",
  activityLevel: "moderate",
  activityLevelSource: "plan",
  goalWeightKg: 62,
  weeklyRateKg: 0,
  program: { goal: "recomp", currentPhase: "base" },
  targetCalories: 2054,
  targetProtein: 112,
};
const week = (runKm: number): PlannedTraining => ({
  runs: 5,
  runKm,
  liftDays: 0,
  sessionMinutes: null,
});

/** Long enough for the settings read and its state to land. */
const settle = () => act(async () => void (await Promise.resolve()));

beforeEach(() => {
  resetFirestore();
  vi.clearAllMocks();
  h.profile = { ...RUNNER };
  h.planned = week(65);
  h.pending = false;
  h.weights = [];
  h.weightLoading = false;
  h.weightFailed = false;
  h.connected = false;
  h.paused = false;
  h.sessions = [];
  h.steps = [];
  h.updateProfile.mockResolvedValue({ ok: true });
});

describe("usePlanLevelOffer", () => {
  it("asks when the plan holds more running than the level counts", async () => {
    const { result } = renderHook(() => usePlanLevelOffer(2054));
    await waitFor(() => expect(result.current.offer).not.toBeNull());
    expect(result.current.offer).toMatchObject({
      from: "moderate",
      to: "active",
      planned: { runKm: 65 },
    });
    // The build list's 2,286, on the app's rounded resting burn.
    expect(result.current.offer!.nextTarget).toBeCloseTo(2286, -1);
    expect(h.updateProfile).not.toHaveBeenCalled();
  });

  it("says it is reading until its last answer is in, or could not be", async () => {
    deferReads();
    const first = renderHook(() => usePlanLevelOffer(2054));
    await settle();
    expect(first.result.current).toMatchObject({ offer: null, reading: true });
    act(() => void releaseRead());
    await waitFor(() => expect(first.result.current.offer).not.toBeNull());
    expect(first.result.current.reading).toBe(false);
    first.unmount();

    const second = renderHook(() => usePlanLevelOffer(2054));
    await settle();
    expect(second.result.current.reading).toBe(true);
    act(() => void rejectRead());
    await waitFor(() => expect(second.result.current.reading).toBe(false));
    expect(second.result.current.offer).toBeNull();
  });

  it("is still reading while the plan's week is worked out", async () => {
    h.planned = null;
    h.pending = true;
    const { result, rerender } = renderHook(() => usePlanLevelOffer(2054));
    await settle();
    expect(result.current).toMatchObject({ offer: null, reading: true });
    // Worked out, and the level fits it: nothing to read, nothing to ask.
    h.planned = week(45);
    h.pending = false;
    rerender();
    await settle();
    expect(result.current).toMatchObject({ offer: null, reading: false });
  });

  it("asks down when a new plan holds less", async () => {
    h.planned = week(20);
    const { result } = renderHook(() => usePlanLevelOffer(2054));
    await waitFor(() =>
      expect(result.current.offer).toMatchObject({ to: "light" })
    );
  });

  it("asks the six-day lifter to come down a step, and Keep is remembered", async () => {
    h.profile = {
      ...RUNNER,
      weightKg: 80,
      goalWeightKg: 80,
      activityLevel: "very_active",
    };
    h.planned = { runs: 0, runKm: 0, liftDays: 6, sessionMinutes: 60 };
    const { result } = renderHook(() => usePlanLevelOffer(2860));
    await waitFor(() =>
      expect(result.current.offer).toMatchObject({ to: "active" })
    );
    await act(async () => void (await result.current.keep()));
    expect(result.current.offer).toBeNull();
    expect(setDocGuarded).toHaveBeenCalledWith(
      expect.anything(),
      { declined: "very_active>active@none" },
      { merge: true }
    );
    expect(h.updateProfile).not.toHaveBeenCalled();
  });

  it("checks logged training, extra walking, recovery and real weight trends before offering six-day lifters a decrease", async () => {
    h.profile = {
      ...RUNNER,
      weightKg: 80,
      goalWeightKg: 80,
      activityLevel: "very_active",
    };
    h.planned = { runs: 0, runKm: 0, liftDays: 6, sessionMinutes: 45 };
    h.weightLoading = true;
    const { result, rerender } = renderHook(() => usePlanLevelOffer(2860));
    await settle();
    expect(result.current).toMatchObject({ offer: null, reading: true });
    h.weightLoading = false;
    h.weightFailed = true;
    rerender();
    await settle();
    expect(result.current.offer).toBeNull();
    h.weightFailed = false;
    h.weights = ["10-01", "10-10", "10-16", "10-23", "10-29", "11-05"].map(
      (d) => ({ date: "2026-" + d, trend: 80 })
    );
    rerender();
    await settle();
    expect(result.current.offer).toBeNull();
    h.weights = [];
    h.paused = true;
    rerender();
    await settle();
    expect(result.current.offer).toBeNull();
    h.paused = false;
    const dates = ["02", "03", "04", "05", "06", "07"].map(
      (d) => "2026-11-" + d
    );
    h.sessions = dates.map((date) => ({
      kind: "lift",
      date,
      durationMinutes: 100,
    }));
    rerender();
    await settle();
    expect(result.current.offer).toBeNull();
    h.sessions = [];
    h.connected = true;
    h.steps = dates.map((dateKey) => ({ dateKey, value: 14600 }));
    rerender();
    await settle();
    expect(result.current.offer).toBeNull();
    await act(async () => void (await result.current.accept()));
    expect(h.updateProfile).not.toHaveBeenCalled();
    h.connected = false;
    rerender();
    await waitFor(() =>
      expect(result.current.offer).toMatchObject({ to: "active" })
    );
  });

  it("never asks someone losing weight down", async () => {
    // Losing 0.5 kg a week, and the new plan holds less running.
    h.profile = {
      ...RUNNER,
      goalWeightKg: 55,
      weeklyRateKg: -0.5,
      program: { goal: "cut", currentPhase: "base" },
    };
    h.planned = week(20);
    const { result, rerender } = renderHook(
      (target: number) => usePlanLevelOffer(target),
      { initialProps: 1504 }
    );
    await settle();
    expect(result.current.offer).toBeNull();
    // A six-day lifter who is cutting, whose level came down a step.
    h.profile = { ...h.profile, activityLevel: "very_active" };
    h.planned = { runs: 0, runKm: 0, liftDays: 6, sessionMinutes: 60 };
    rerender(1968);
    await settle();
    expect(result.current.offer).toBeNull();
    // Up is still asked, and down once the weight is where they want it.
    h.profile = { ...h.profile, activityLevel: "light" };
    rerender(1272);
    await waitFor(() => expect(result.current.offer).not.toBeNull());
    h.profile = { ...RUNNER };
    h.planned = week(20);
    rerender(2054);
    await waitFor(() =>
      expect(result.current.offer).toMatchObject({ to: "light" })
    );
  });

  it("asks nothing of a level the person picked, or one that fits", async () => {
    h.profile = { ...RUNNER, activityLevelSource: "chosen" };
    const { result, rerender } = renderHook(() => usePlanLevelOffer(2054));
    await settle();
    expect(result.current.offer).toBeNull();
    h.profile = { ...RUNNER };
    h.planned = week(45);
    rerender();
    await settle();
    expect(result.current.offer).toBeNull();
  });

  it("asks nothing for a race's last weeks alone", async () => {
    h.planned = { ...week(20), lastWeeksOnly: true };
    const { result } = renderHook(() => usePlanLevelOffer(2054));
    await settle();
    expect(result.current.offer).toBeNull();
  });

  it("Use saves the level, whose it is and its target in one patch; Undo puts them back", async () => {
    const { result } = renderHook(() => usePlanLevelOffer(2054));
    await waitFor(() => expect(result.current.offer).not.toBeNull());
    await act(async () => void (await result.current.accept()));
    expect(h.updateProfile).toHaveBeenCalledTimes(1);
    expect(h.updateProfile).toHaveBeenCalledWith(
      buildActivityLevelPersistPayload(RUNNER as never, "active", "plan")
        .payload
    );
    expect(result.current.offer).toBeNull();
    // The toast names what was asked: the target, not the level.
    expect(toastSuccess.mock.calls[0][0]).toMatch(
      /^Daily target set to 2\D?2\d\d kcal$/
    );

    const undo = (
      toastSuccess.mock.calls[0][1] as { action: { onClick: () => void } }
    ).action.onClick;
    await act(async () => {
      undo();
      await new Promise((r) => setTimeout(r, 0));
    });
    expect(h.updateProfile).toHaveBeenLastCalledWith(
      expect.objectContaining({
        activityLevel: "moderate",
        activityLevelSource: "plan",
        targetCalories: 2054,
      })
    );
    await waitFor(() => expect(setDocGuarded).toHaveBeenCalledTimes(1));
  });

  it("Keep is kept for that ask, and another level asks again", async () => {
    const { result, unmount } = renderHook(() => usePlanLevelOffer(2054));
    await waitFor(() => expect(result.current.offer).not.toBeNull());
    await act(async () => void (await result.current.keep()));
    expect(result.current.offer).toBeNull();
    expect(setDocGuarded.mock.calls[0][1]).toEqual({
      declined: "moderate>active@none",
    });
    expect(h.updateProfile).not.toHaveBeenCalled();
    unmount();

    seedFirestore({ [SETTINGS_DOC]: { declined: "moderate>active@none" } });
    const again = renderHook(() => usePlanLevelOffer(2054));
    await settle();
    await settle();
    expect(again.result.current.offer).toBeNull();
    h.planned = week(110);
    again.rerender();
    await waitFor(() =>
      expect(again.result.current.offer).toMatchObject({ to: "very_active" })
    );
  });

  it("a Keep is not an answer for the next plan, or from another level", async () => {
    seedFirestore({ [SETTINGS_DOC]: { declined: "moderate>active@none" } });
    // The same distance for a new race.
    h.profile = {
      ...RUNNER,
      raceGoal: { distance: "marathon", targetDate: "2027-04-18" },
    };
    const race = renderHook(() => usePlanLevelOffer(2054));
    await waitFor(() =>
      expect(race.result.current.offer).toMatchObject({ to: "active" })
    );
    race.unmount();
    // Moved down to light by a lighter plan since, then 65 km again: kept by
    // the level alone, this never asked and left 1,822 kcal for it.
    h.profile = { ...RUNNER, activityLevel: "light", targetCalories: 1822 };
    const down = renderHook(() => usePlanLevelOffer(1822));
    await waitFor(() =>
      expect(down.result.current.offer).toMatchObject({
        from: "light",
        to: "active",
      })
    );
  });

  it("a Keep that did not save comes back, and says so", async () => {
    setDocGuarded.mockRejectedValueOnce(new Error("offline"));
    const { result } = renderHook(() => usePlanLevelOffer(2054));
    await waitFor(() => expect(result.current.offer).not.toBeNull());
    await act(async () => void (await result.current.keep()));
    expect(toastError).toHaveBeenCalled();
    expect(result.current.offer).not.toBeNull();
  });
});

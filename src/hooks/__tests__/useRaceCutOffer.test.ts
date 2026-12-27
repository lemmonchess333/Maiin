/**
 * `useRaceCutOffer` (G2): what it reads before it asks, and what each
 * answer and Undo write. The rules are `raceBuildCut.ts`'s, tested there.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, renderHook, waitFor } from "@testing-library/react";

const h = vi.hoisted(() => ({
  profile: null as Record<string, unknown> | null,
  next: null as unknown,
  nextPending: false,
  sessions: [] as unknown[],
  loaded: true,
  pending: false,
  today: "2026-11-16",
  updateProfile: vi.fn(),
}));
vi.mock("@/hooks/useLocalDateKey", () => ({
  useLocalDateKey: () => h.today,
}));
vi.mock("@/hooks/useTrainingFuelData", () => ({
  useTrainingFuelData: (uid: string | null) => ({
    program: uid ? {} : null,
    runs: [],
    runsLoaded: !!uid,
    workoutsLoaded: !!uid && h.loaded,
    sessions: h.sessions,
  }),
}));
vi.mock("@/hooks/useNextRunWeek", () => ({
  useNextRunWeek: (profile: unknown) => ({
    week: profile ? h.next : null,
    pending: profile ? h.nextPending : false,
  }),
}));
vi.mock("@/hooks/usePlannedTraining", () => ({
  usePlannedTraining: () => ({ planned: null, pending: h.pending }),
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

import {
  deferReads,
  flushSnapshots,
  rejectRead,
  releaseRead,
  resetFirestore,
  seedFirestore,
} from "@/test/firestoreHarness";
import { useRaceCutOffer } from "../useRaceCutOffer";

const DOC = "users/u1/settings/raceCut";
const RACE = "2027-02-21";
const RUNNER = {
  uid: "u1",
  weightKg: 62,
  heightCm: 165,
  age: 33,
  sex: "female",
  activityLevel: "active",
  goalWeightKg: 56,
  weeklyRateKg: -0.5,
  program: { goal: "cut", currentPhase: "base" },
  targetCalories: 1734,
  targetProtein: 136,
  preferredWeightUnit: "kg",
  runMode: "race_prep",
  raceGoal: { distance: "marathon", targetDate: RACE },
};
const TARGETS = {
  everydayTarget: 1734,
  adaptiveSource: "formula" as const,
  taperActive: false,
};
const settle = () =>
  act(async () => void (await new Promise((r) => setTimeout(r, 0))));
const tapUndo = async () => {
  const { action } = toastSuccess.mock.calls[0][1] as {
    action: { onClick: () => void };
  };
  await act(async () => {
    action.onClick();
    await new Promise((r) => setTimeout(r, 0));
  });
};

beforeEach(() => {
  resetFirestore();
  vi.clearAllMocks();
  h.profile = { ...RUNNER };
  h.next = { runKm: 65, phase: "build" };
  h.nextPending = false;
  h.sessions = [];
  h.loaded = true;
  h.pending = false;
  h.today = "2026-11-16";
  h.updateProfile.mockResolvedValue({ ok: true });
});

describe("useRaceCutOffer", () => {
  it("owns the question while next week is unknown, asked or answered, and not on a quiet week", async () => {
    h.next = null;
    const { result, rerender } = renderHook(() => useRaceCutOffer(TARGETS));
    expect(result.current.owns).toBe(true);
    h.next = { runKm: 65, phase: "build" };
    rerender();
    await waitFor(() => expect(result.current.offer).not.toBeNull());
    expect(result.current.owns).toBe(true);
    await act(async () => void (await result.current.keep()));
    expect(result.current.offer).toBeNull();
    expect(result.current.owns).toBe(true);
    h.next = { runKm: 12, phase: "build" };
    rerender();
    expect(result.current.owns).toBe(false);
  });

  it("asks, and moves nothing until it is answered", async () => {
    const { result } = renderHook(() => useRaceCutOffer(TARGETS));
    await waitFor(() => expect(result.current.offer).not.toBeNull());
    expect(result.current.offer).toMatchObject({ kind: "slow", to: 0.25 });
    expect(h.updateProfile).not.toHaveBeenCalled();
    expect(setDocGuarded).not.toHaveBeenCalled();
  });

  it("says it is reading until its last answer is in, or could not be", async () => {
    deferReads();
    const first = renderHook(() => useRaceCutOffer(TARGETS));
    await settle();
    expect(first.result.current).toMatchObject({ offer: null, reading: true });
    act(() => void releaseRead());
    await waitFor(() => expect(first.result.current.offer).not.toBeNull());
    expect(first.result.current.reading).toBe(false);
    first.unmount();

    const second = renderHook(() => useRaceCutOffer(TARGETS));
    await settle();
    expect(second.result.current.reading).toBe(true);
    act(() => void rejectRead());
    await waitFor(() => expect(second.result.current.reading).toBe(false));
    expect(second.result.current.offer).toBeNull();
  });

  it("is still reading while next week is worked out", async () => {
    h.next = null;
    h.nextPending = true;
    const { result, rerender } = renderHook(() => useRaceCutOffer(TARGETS));
    await settle();
    expect(result.current).toMatchObject({ offer: null, reading: true });
    // Worked out, and a quiet week: nothing to read, nothing to ask.
    h.next = { runKm: 12, phase: "build" };
    h.nextPending = false;
    rerender();
    expect(result.current).toMatchObject({
      offer: null,
      reading: false,
      owns: false,
    });
  });

  it("is still reading a way back until the plan after the race is", async () => {
    seedFirestore({ [DOC]: { slowedFrom: 0.5, race: RACE } });
    h.profile = { ...RUNNER, weeklyRateKg: -0.25, targetCalories: 2004 };
    h.today = "2027-03-02";
    h.pending = true;
    const targets = { ...TARGETS, everydayTarget: 2004 };
    const { result, rerender } = renderHook(() => useRaceCutOffer(targets));
    await settle();
    await settle();
    expect(result.current).toMatchObject({ offer: null, reading: true });
    h.pending = false;
    rerender();
    await waitFor(() => expect(result.current.offer).not.toBeNull());
    expect(result.current.reading).toBe(false);
  });

  it("waits for completed sessions and holds a faster cut after a high-volume week", async () => {
    seedFirestore({ [DOC]: { slowedFrom: 0.5, race: RACE } });
    h.profile = { ...RUNNER, weeklyRateKg: -0.25, targetCalories: 2004 };
    h.today = "2027-03-02";
    h.loaded = false;
    const targets = { ...TARGETS, everydayTarget: 2004 };
    const { result, rerender } = renderHook(() => useRaceCutOffer(targets));
    await settle();
    expect(result.current).toMatchObject({ offer: null, reading: true });
    h.sessions = ["22", "24", "26", "28"].map((day) => ({
      date: "2027-02-" + day,
      kind: "run",
      distanceM: 14000,
    }));
    h.loaded = true;
    rerender();
    await waitFor(() => expect(result.current.reading).toBe(false));
    expect(result.current.offer).toBeNull();
    expect(h.updateProfile).not.toHaveBeenCalled();
  });

  it("does not wait for the plan with no way back to weigh", async () => {
    h.profile = { ...RUNNER, weeklyRateKg: -0.25, targetCalories: 2004 };
    h.today = "2027-03-02";
    h.pending = true;
    const { result } = renderHook(() =>
      useRaceCutOffer({ ...TARGETS, everydayTarget: 2004 })
    );
    await waitFor(() => expect(result.current.reading).toBe(false));
    expect(result.current.offer).toBeNull();
  });

  it("Slow it down stores the way back, then the pace; Undo puts it back and stays quiet", async () => {
    const { result } = renderHook(() => useRaceCutOffer(TARGETS));
    await waitFor(() => expect(result.current.offer).not.toBeNull());
    await act(async () => void (await result.current.accept()));
    expect(setDocGuarded.mock.calls[0][1]).toEqual({
      slowedFrom: 0.5,
      race: RACE,
    });
    expect(h.updateProfile).toHaveBeenCalledWith(
      expect.objectContaining({ weeklyRateKg: -0.25, goalWeightKg: 56 })
    );
    expect(setDocGuarded.mock.invocationCallOrder[0]).toBeLessThan(
      h.updateProfile.mock.invocationCallOrder[0]
    );
    expect(result.current.offer).toBeNull();

    await tapUndo();
    expect(h.updateProfile).toHaveBeenLastCalledWith(
      expect.objectContaining({ weeklyRateKg: -0.5, targetCalories: 1734 })
    );
    // The activity level is another offer's, and is not touched.
    expect(h.updateProfile.mock.lastCall![0]).not.toHaveProperty(
      "activityLevel"
    );
    expect(setDocGuarded.mock.lastCall![1]).toEqual({
      kept: `${RACE}:0.5`,
      slowedFrom: null,
    });
    expect(result.current.offer).toBeNull();
  });

  it("Keep it stands for that race and pace, and a faster cut asks again", async () => {
    seedFirestore({ [DOC]: { kept: `${RACE}:0.5` } });
    const { result, rerender } = renderHook(() => useRaceCutOffer(TARGETS));
    await settle();
    await settle();
    expect(result.current.offer).toBeNull();
    h.profile = { ...RUNNER, weeklyRateKg: -0.75 };
    rerender();
    await waitFor(() => expect(result.current.offer).not.toBeNull());
    await act(async () => void (await result.current.keep()));
    expect(setDocGuarded.mock.lastCall![1]).toEqual({ kept: `${RACE}:0.75` });
    expect(h.updateProfile).not.toHaveBeenCalled();
    expect(result.current.offer).toBeNull();
  });

  it("an answer that did not save comes back, and says so", async () => {
    const { result } = renderHook(() => useRaceCutOffer(TARGETS));
    await waitFor(() => expect(result.current.offer).not.toBeNull());
    for (const answer of ["keep", "accept"] as const) {
      setDocGuarded.mockRejectedValueOnce(new Error("refused"));
      await act(async () => void (await result.current[answer]()));
      expect(result.current.offer).not.toBeNull();
    }
    expect(toastError).toHaveBeenCalledTimes(2);
    expect(h.updateProfile).not.toHaveBeenCalled();
  });

  it("keeps the way back for the race ahead now, when that has moved", async () => {
    // Slowed for the marathon, then a second race booked after it: the plan
    // forgets a race when its recovery ends, so the date is kept.
    seedFirestore({ [DOC]: { slowedFrom: 0.5, race: RACE } });
    h.profile = {
      ...RUNNER,
      weeklyRateKg: -0.25,
      targetCalories: 2004,
      raceGoal: { distance: "10k", targetDate: "2027-05-09" },
    };
    const targets = { ...TARGETS, everydayTarget: 2004 };
    const { result } = renderHook(() => useRaceCutOffer(targets));
    await waitFor(() => expect(setDocGuarded).toHaveBeenCalledTimes(1));
    expect(setDocGuarded.mock.calls[0][1]).toEqual({ race: "2027-05-09" });
    await settle();
    expect(setDocGuarded).toHaveBeenCalledTimes(1);
    expect(result.current.offer).toBeNull();
  });

  it("offers the old pace back a week after the race, once", async () => {
    seedFirestore({ [DOC]: { slowedFrom: 0.5, race: RACE } });
    h.profile = { ...RUNNER, weeklyRateKg: -0.25, targetCalories: 2004 };
    h.today = "2027-03-02";
    const targets = { ...TARGETS, everydayTarget: 2004 };
    const { result } = renderHook(() => useRaceCutOffer(targets));
    await waitFor(() =>
      expect(result.current.offer).toMatchObject({ kind: "resume", to: 0.5 })
    );
    await act(async () => void (await result.current.accept()));
    expect(h.updateProfile).toHaveBeenCalledWith(
      expect.objectContaining({ weeklyRateKg: -0.5 })
    );
    await settle();
    expect(setDocGuarded.mock.lastCall![1]).toEqual({ slowedFrom: null });
    expect(result.current.offer).toBeNull();
  });

  it.each([
    // Ill, and the race taken off the plan the same day.
    { today: "2026-11-16", over: { runMode: "freeform", raceGoal: undefined } },
    // Ill more than a week after it.
    { today: "2027-03-02", over: {} },
  ])(
    "asks nobody who is ill or hurt to eat less, until they are better ($today)",
    async ({ today, over }) => {
      const plan = (pause?: object) => ({
        "users/u1/programState/current": { runPlan: { pause } },
      });
      seedFirestore({
        [DOC]: { slowedFrom: 0.5, race: RACE },
        ...plan({ kind: "ill", since: today }),
      });
      h.profile = {
        ...RUNNER,
        weeklyRateKg: -0.25,
        targetCalories: 2004,
        ...over,
      };
      h.today = today;
      const targets = { ...TARGETS, everydayTarget: 2004 };
      const { result } = renderHook(() => useRaceCutOffer(targets));
      await settle();
      await settle();
      expect(result.current.offer).toBeNull();
      await act(async () => {
        seedFirestore(plan());
        await flushSnapshots();
      });
      await waitFor(() =>
        expect(result.current.offer).toMatchObject({ kind: "resume" })
      );
    }
  );
});

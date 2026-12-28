/**
 * `useLowTargetOffer`: what it reads before Food says a target is under
 * what the body uses at rest, and what each answer and Undo write. Who it
 * is about is `lowTarget.ts`'s, tested there.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, renderHook, waitFor } from "@testing-library/react";

const h = vi.hoisted(() => ({
  profile: null as Record<string, unknown> | null,
  planned: null as unknown,
  pending: false,
  sessions: [] as unknown[],
  updateProfile: vi.fn(),
}));
vi.mock("@/hooks/useLocalDateKey", () => ({
  useLocalDateKey: () => "2026-11-11",
}));
vi.mock("@/hooks/useTrainingFuelData", () => ({
  useTrainingFuelData: (uid: string | null) => ({
    program: uid ? {} : null,
    sessions: h.sessions,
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
// ADR-0009: the one shared Firestore fake, bare mock + seedFirestore.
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
  failNextFirestore,
  rejectRead,
  releaseRead,
  resetFirestore,
  seedFirestore,
} from "@/test/firestoreHarness";
import { useLowTargetOffer } from "../useLowTargetOffer";

const DOC = "users/u1/settings/lowTarget";
const LOSING = {
  uid: "u1",
  weightKg: 62,
  heightCm: 165,
  age: 33,
  sex: "female",
  activityLevel: "light",
  goalWeightKg: 56,
  weeklyRateKg: -0.5,
  program: { goal: "cut", currentPhase: "base" },
  targetCalories: 1272,
  targetProtein: 136,
};
const TARGETS = {
  everydayTarget: 1272,
  adaptiveSource: "formula" as const,
  taperActive: false,
};
const settle = () =>
  act(async () => void (await new Promise((r) => setTimeout(r, 0))));

beforeEach(() => {
  resetFirestore();
  vi.clearAllMocks();
  h.profile = { ...LOSING };
  h.planned = null;
  h.pending = false;
  h.sessions = [];
  h.updateProfile.mockResolvedValue({ ok: true });
});

describe("useLowTargetOffer", () => {
  it("says it, and moves nothing until it is answered", async () => {
    const { result } = renderHook(() => useLowTargetOffer(TARGETS));
    await waitFor(() => expect(result.current.offer).not.toBeNull());
    expect(result.current.offer).toMatchObject({ from: 0.5, to: 0.25 });
    expect(h.updateProfile).not.toHaveBeenCalled();
    expect(setDocGuarded).not.toHaveBeenCalled();
  });

  it("counts actual runs a plan missed and tells the reader which week", async () => {
    const targets = { ...TARGETS, everydayTarget: 1504 };
    h.profile = { ...LOSING, activityLevel: "moderate", targetCalories: 1504 };
    h.sessions = ["02", "04", "06"].map((day) => ({
      kind: "run",
      distanceM: 11000,
      date: "2026-11-" + day,
    }));
    const { result } = renderHook(() => useLowTargetOffer(targets));
    await waitFor(() =>
      expect(result.current.offer).toMatchObject({ why: "logged", to: 0.25 })
    );
    expect(result.current.offer!.nextTarget).toBeGreaterThan(1504);
    expect(h.updateProfile).not.toHaveBeenCalled();
  });

  it("waits for the plan, then counts its training", async () => {
    const targets = { ...TARGETS, everydayTarget: 1504 };
    h.profile = { ...LOSING, activityLevel: "moderate", targetCalories: 1504 };
    h.pending = true;
    const { result, rerender } = renderHook(() => useLowTargetOffer(targets));
    await settle();
    expect(result.current.offer).toBeNull();
    h.pending = false;
    h.planned = { runs: 3, runKm: 25, liftDays: 3, sessionMinutes: 60 };
    rerender();
    await waitFor(() =>
      expect(result.current.offer).toMatchObject({ why: "training", to: 0.25 })
    );
  });

  it("says it is reading until the plan and the last answer are in, or could not be", async () => {
    h.pending = true;
    deferReads();
    const first = renderHook(() => useLowTargetOffer(TARGETS));
    await settle();
    expect(first.result.current).toMatchObject({ offer: null, reading: true });
    h.pending = false;
    first.rerender();
    await settle();
    expect(first.result.current).toMatchObject({ offer: null, reading: true });
    act(() => void releaseRead());
    await waitFor(() => expect(first.result.current.offer).not.toBeNull());
    expect(first.result.current.reading).toBe(false);
    first.unmount();

    const second = renderHook(() => useLowTargetOffer(TARGETS));
    await settle();
    expect(second.result.current.reading).toBe(true);
    act(() => void rejectRead());
    await waitFor(() => expect(second.result.current.reading).toBe(false));
    expect(second.result.current.offer).toBeNull();
  });

  it("reads nothing for a target that leaves enough", async () => {
    const { result } = renderHook(() =>
      useLowTargetOffer({ ...TARGETS, everydayTarget: 1900 })
    );
    await settle();
    expect(result.current).toMatchObject({ offer: null, reading: false });
  });

  it("Keep this pace is remembered, for that pace and slower ones alone", async () => {
    const { result, rerender } = renderHook(() => useLowTargetOffer(TARGETS));
    await waitFor(() => expect(result.current.offer).not.toBeNull());
    await act(async () => void (await result.current.keep()));
    expect(result.current.offer).toBeNull();
    expect(setDocGuarded).toHaveBeenCalledWith(
      expect.anything(),
      { kept: 0.5 },
      { merge: true }
    );
    h.profile = { ...LOSING, weeklyRateKg: -0.75 };
    rerender();
    await waitFor(() =>
      expect(result.current.offer).toMatchObject({ from: 0.75 })
    );
  });

  it("asks nobody who kept it on another phone, and says nothing if that cannot be read", async () => {
    seedFirestore({ [DOC]: { kept: 0.5 } });
    const first = renderHook(() => useLowTargetOffer(TARGETS));
    await settle();
    expect(first.result.current.offer).toBeNull();
    first.unmount();
    resetFirestore();
    failNextFirestore("getDoc", { path: DOC });
    const second = renderHook(() => useLowTargetOffer(TARGETS));
    await settle();
    expect(second.result.current.offer).toBeNull();
  });

  it("a Keep that did not save comes back", async () => {
    const { result } = renderHook(() => useLowTargetOffer(TARGETS));
    await waitFor(() => expect(result.current.offer).not.toBeNull());
    setDocGuarded.mockRejectedValueOnce(new Error("no"));
    await act(async () => void (await result.current.keep()));
    expect(toastError).toHaveBeenCalled();
    expect(result.current.offer).not.toBeNull();
  });

  it("the slower pace saves in one patch, and Undo puts the old one back and stays quiet", async () => {
    const { result } = renderHook(() => useLowTargetOffer(TARGETS));
    await waitFor(() => expect(result.current.offer).not.toBeNull());
    await act(async () => void (await result.current.accept()));
    expect(h.updateProfile).toHaveBeenCalledTimes(1);
    expect(h.updateProfile.mock.calls[0][0]).toMatchObject({
      weeklyRateKg: -0.25,
      goalWeightKg: 56,
      program: { goal: "cut" },
    });
    const [words, { action }] = toastSuccess.mock.calls[0] as [
      string,
      { action: { onClick: () => void } },
    ];
    expect(words).toBe("Weekly pace set to 0.25 kg a week");
    await act(async () => {
      action.onClick();
      await new Promise((r) => setTimeout(r, 0));
    });
    expect(h.updateProfile.mock.calls[1][0]).toMatchObject({
      weeklyRateKg: -0.5,
      targetCalories: 1272,
    });
    expect(result.current.offer).toBeNull();
  });

  it("is not said in a race taper", async () => {
    const { result } = renderHook(() =>
      useLowTargetOffer({ ...TARGETS, taperActive: true })
    );
    await settle();
    expect(result.current.offer).toBeNull();
  });
});

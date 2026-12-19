/**
 * useLiftWeek — a saved lift's week and the plan, read once for the saved
 * workout's "Muscles worked" card (Hist7 call 2), against the one Firestore
 * fake (ADR-0009).
 *
 * The clock is fixed (only `Date` is faked, so `waitFor` still polls), and
 * restored with `restoreRealTimers`.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { renderHook, waitFor } from "@testing-library/react";

vi.mock("firebase/firestore");
vi.mock("@/lib/firebase", () => ({ db: {}, functions: {} }));
vi.mock("@/lib/logger", () => ({
  logger: { error: vi.fn(), warn: vi.fn(), log: vi.fn(), info: vi.fn() },
}));

const auth = vi.hoisted(() => ({
  user: { uid: "u1" } as { uid: string } | null,
}));
vi.mock("@/lib/auth", () => ({
  useAuth: () => ({ user: auth.user, profile: null }),
  useUid: () => auth.user?.uid ?? null,
}));

import { useLiftWeek } from "../useLiftWeek";
import {
  failNextFirestore,
  resetFirestore,
  seedFirestore,
  unfiredFailures,
} from "@/test/firestoreHarness";
import { savedRunDoc, savedWorkoutDoc } from "@/test/sessionFixtures";
import { restoreRealTimers } from "@/test/fakeTimers";

/** Saturday 18 July 2026, mid-morning: the week of Monday 13 July. */
const NOW = new Date(2026, 6, 18, 10, 0, 0);
const WEDNESDAY = "2026-07-15";

beforeEach(() => {
  resetFirestore();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
  auth.user = { uid: "u1" };
});

afterEach(async () => {
  await restoreRealTimers();
});

describe("useLiftWeek", () => {
  it("reads nothing without a session day", () => {
    seedFirestore({ "users/u1/workouts/w1": savedWorkoutDoc("2026-07-13") });
    const { result } = renderHook(() => useLiftWeek(null));
    expect(result.current).toEqual({ status: "loading" });
  });

  it("reads the session's own week of lifts, and the plan", async () => {
    seedFirestore({
      "users/u1/workouts/w1": savedWorkoutDoc("2026-07-13"),
      "users/u1/workouts/w2": savedWorkoutDoc(WEDNESDAY),
      "users/u1/workouts/w3": savedWorkoutDoc("2026-07-19"),
      // Neither is a lift of that week: the week before, and a run.
      "users/u1/workouts/w0": savedWorkoutDoc("2026-07-12"),
      "users/u1/runs/r1": savedRunDoc("2026-07-14"),
      "users/u1/programState/current": { currentWeek: 3 },
    });
    const { result } = renderHook(() => useLiftWeek(WEDNESDAY));
    await waitFor(() => expect(result.current.status).toBe("ready"));
    if (result.current.status !== "ready") return;
    expect(result.current.lifts.map((w) => w.date).sort()).toEqual([
      "2026-07-13",
      "2026-07-15",
      "2026-07-19",
    ]);
    expect(result.current.plan).toMatchObject({ currentWeek: 3 });
  });

  it("reads a week with no plan as one with none", async () => {
    seedFirestore({ "users/u1/workouts/w2": savedWorkoutDoc(WEDNESDAY) });
    const { result } = renderHook(() => useLiftWeek(WEDNESDAY));
    await waitFor(() => expect(result.current.status).toBe("ready"));
    if (result.current.status !== "ready") return;
    expect(result.current.plan).toBeNull();
    expect(result.current.lifts).toHaveLength(1);
  });

  it("says the read failed, so the card can show the session alone", async () => {
    failNextFirestore("getDoc", { path: "users/u1/programState/current" });
    const { result } = renderHook(() => useLiftWeek(WEDNESDAY));
    await waitFor(() => expect(result.current.status).toBe("failed"));
    expect(unfiredFailures()).toEqual([]);
  });

  it("reads nothing without an account", () => {
    auth.user = null;
    const { result } = renderHook(() => useLiftWeek(WEDNESDAY));
    expect(result.current).toEqual({ status: "loading" });
  });
});

/**
 * useSessionWeek — the week a saved lift was done in, read once for the
 * lift's finish screen and laid out as Home lays its week out, against the
 * one Firestore fake (ADR-0009).
 *
 * The clock is fixed (only `Date` is faked, so `waitFor` still polls), and
 * restored with `restoreRealTimers`.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { act, renderHook, waitFor } from "@testing-library/react";

vi.mock("firebase/firestore");
vi.mock("@/lib/firebase", () => ({ db: {}, functions: {} }));
vi.mock("@/lib/logger", () => ({
  logger: { error: vi.fn(), warn: vi.fn(), log: vi.fn(), info: vi.fn() },
}));

const auth = vi.hoisted(() => ({
  user: { uid: "u1" } as { uid: string } | null,
  profile: null as Record<string, unknown> | null,
}));
vi.mock("@/lib/auth", () => ({
  useAuth: () => ({ user: auth.user, profile: auth.profile }),
  useUid: () => auth.user?.uid ?? null,
}));

import { useSessionWeek } from "../useSessionWeek";
import {
  deferReads,
  failNextFirestore,
  pendingReads,
  releaseAllReads,
  resetFirestore,
  resumeReads,
  seedFirestore,
  unfiredFailures,
} from "@/test/firestoreHarness";
import { savedRunDoc, savedWorkoutDoc } from "@/test/sessionFixtures";
import { restoreRealTimers } from "@/test/fakeTimers";

/** Saturday 18 July 2026, mid-morning: the week of Monday 13 July. */
const NOW = new Date(2026, 6, 18, 10, 0, 0);
const SATURDAY = "2026-07-18";

beforeEach(() => {
  resetFirestore();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
  auth.user = { uid: "u1" };
  /* Sunday first: rest, then lift, run, lift, run, lift, rest. */
  auth.profile = {
    weekSchedule: ["rest", "lift", "run", "lift", "run", "lift", "rest"].map(
      (type, day) => ({ day, type })
    ),
  };
});

afterEach(async () => {
  await restoreRealTimers();
});

describe("useSessionWeek", () => {
  it("reads nothing before the session is saved", () => {
    seedFirestore({
      "users/u1/workouts/w1": savedWorkoutDoc("2026-07-13"),
    });
    const { result } = renderHook(() => useSessionWeek(null));
    expect(result.current).toEqual({ status: "loading" });
  });

  it("lays out the session's week as Home's strip draws it, with its counts", async () => {
    seedFirestore({
      "users/u1/workouts/w1": savedWorkoutDoc("2026-07-13"),
      "users/u1/runs/r1": savedRunDoc("2026-07-14"),
      // Today's lift, the session the finish screen is about.
      "users/u1/workouts/w2": savedWorkoutDoc(SATURDAY),
      // The week before: not in this week.
      "users/u1/workouts/w0": savedWorkoutDoc("2026-07-10"),
    });
    const { result } = renderHook(() => useSessionWeek(SATURDAY));
    await waitFor(() => expect(result.current.status).toBe("ready"));
    if (result.current.status !== "ready") return;
    const { week } = result.current;
    expect(week.weekKey).toBe("2026-07-13");
    expect(week.days.map((d) => d.key)).toEqual([
      "2026-07-13",
      "2026-07-14",
      "2026-07-15",
      "2026-07-16",
      "2026-07-17",
      "2026-07-18",
      "2026-07-19",
    ]);
    expect(week.days.map((d) => d.state)).toEqual([
      "lift-done",
      "run-done",
      "rest",
      "rest",
      "rest",
      "lift-done",
      "rest",
    ]);
    expect(week.days.find((d) => d.isToday)?.key).toBe(SATURDAY);
    expect(week.lifts).toEqual({ done: 2, planned: 3 });
    expect(week.runs.done).toBe(1);
  });

  it("reads a session begun on Sunday night in its own week after midnight", async () => {
    vi.setSystemTime(new Date(2026, 6, 20, 0, 30, 0)); // Monday 00:30
    seedFirestore({
      "users/u1/workouts/w1": savedWorkoutDoc("2026-07-19"),
    });
    const { result } = renderHook(() => useSessionWeek("2026-07-19"));
    await waitFor(() => expect(result.current.status).toBe("ready"));
    if (result.current.status !== "ready") return;
    expect(result.current.week.weekKey).toBe("2026-07-13");
    expect(result.current.week.days[6].state).toBe("lift-done");
    expect(result.current.week.days.some((d) => d.isToday)).toBe(false);
  });

  it("says the read failed, so the screen can say what comes next instead", async () => {
    failNextFirestore("getDoc", { path: "users/u1/programState/current" });
    const { result } = renderHook(() => useSessionWeek(SATURDAY));
    await waitFor(() => expect(result.current.status).toBe("failed"));
    expect(unfiredFailures()).toEqual([]);
  });

  /* The muscles card needs the week's lifts and not its runs. It waited
     for both, so its bars stood empty under "Saved" on a weak signal
     (TestFlight build 38). */
  it("hands over the lifts before the runs are read", async () => {
    seedFirestore({ "users/u1/workouts/w1": savedWorkoutDoc("2026-07-13") });
    deferReads();
    const { result } = renderHook(() => useSessionWeek(SATURDAY));
    await waitFor(() => expect(pendingReads()).toHaveLength(2));
    await act(async () => releaseAllReads());

    // The runs are asked for next, and have not answered.
    await waitFor(() => expect(pendingReads()).toContain("users/u1/runs"));
    expect(result.current.status).toBe("loading");
    expect(
      result.current.status === "loading" &&
        result.current.early?.lifts.map((w) => w.id)
    ).toEqual(["w1"]);

    resumeReads();
    await act(async () => releaseAllReads());
    await waitFor(() => expect(result.current.status).toBe("ready"));
  });

  it("keeps the lifts when only the runs cannot be read", async () => {
    seedFirestore({ "users/u1/workouts/w1": savedWorkoutDoc("2026-07-13") });
    failNextFirestore("getDocs", { path: "users/u1/runs" });
    const { result } = renderHook(() => useSessionWeek(SATURDAY));
    await waitFor(() => expect(result.current.status).toBe("failed"));
    expect(
      result.current.status === "failed" &&
        result.current.early?.lifts.map((w) => w.id)
    ).toEqual(["w1"]);
    expect(unfiredFailures()).toEqual([]);
  });

  it("reads nothing without an account", () => {
    auth.user = null;
    const { result } = renderHook(() => useSessionWeek(SATURDAY));
    expect(result.current).toEqual({ status: "failed" });
  });
});

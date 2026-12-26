/**
 * The next workout's name the training-day reminder says (Mob1 call 3),
 * read from the programme document and following it.
 */
import { describe, it, expect, beforeEach, vi } from "vitest";
import { renderHook, waitFor, act } from "@testing-library/react";

vi.mock("firebase/firestore");
vi.mock("@/lib/firebase", () => ({ db: {}, functions: {} }));
vi.mock("@/lib/logger", () => ({
  logger: { error: vi.fn(), warn: vi.fn(), log: vi.fn(), info: vi.fn() },
}));

let mockUid: string | null = "u1";
vi.mock("@/lib/auth", () => ({
  useUid: () => mockUid,
}));

import { doc, setDoc } from "firebase/firestore";
import { useReminderProgramme } from "../useReminderProgramme";
import {
  seedFirestore,
  resetFirestore,
  flushSnapshots,
} from "@/test/firestoreHarness";

const workouts = (doneFirst: boolean) => [
  { dayName: "Upper — Chest & Back", exercises: [], completed: doneFirst },
  { dayName: "Lower — Squat Focus", exercises: [], completed: false },
  { dayName: "Upper — Shoulders & Arms", exercises: [], completed: false },
  { dayName: "Lower — Deadlift Focus", exercises: [], completed: false },
];

beforeEach(() => {
  resetFirestore();
  mockUid = "u1";
});

describe("useReminderProgramme", () => {
  it("names the programme's next workout, and the one after once it is done", async () => {
    seedFirestore({
      "users/u1/programState/current": { workouts: workouts(false) },
    });
    const { result } = renderHook(() => useReminderProgramme());
    await waitFor(() => expect(result.current.liftName).toBe("Upper A"));

    await act(async () => {
      await setDoc(doc({} as never, "users", "u1", "programState", "current"), {
        workouts: workouts(true),
      });
    });
    await waitFor(() => expect(result.current.liftName).toBe("Lower A"));
  });

  it("is null for an account with no programme, never the last account's name", async () => {
    seedFirestore({
      "users/u1/programState/current": { workouts: workouts(false) },
      "users/u2": { displayName: "B" },
    });
    const { result, rerender } = renderHook(() => useReminderProgramme());
    // Anchored on the first account's name, so the switch is what is read.
    await waitFor(() => expect(result.current.liftName).toBe("Upper A"));
    mockUid = "u2";
    rerender();
    expect(result.current.liftName).toBeNull();
    await act(async () => {
      await flushSnapshots();
    });
    expect(result.current.liftName).toBeNull();
  });

  it("says the runs are off while it hurts to run, and not once they are back", async () => {
    const current = doc({} as never, "users", "u1", "programState", "current");
    const plan = (kind: string | null) => ({
      workouts: workouts(false),
      runPlan: kind
        ? { pause: { kind, since: "2026-10-05", askedWeek: "2026-10-05" } }
        : {},
    });
    seedFirestore({ "users/u1/programState/current": plan("stopped") });
    const { result } = renderHook(() => useReminderProgramme());
    await waitFor(() => expect(result.current.runsOff).toBe(true));
    // Something sore keeps its easy runs, and their reminders.
    await act(async () => {
      await setDoc(current, plan("sore"));
    });
    await waitFor(() => expect(result.current.runsOff).toBe(false));
    await act(async () => {
      await setDoc(current, plan(null));
    });
    expect(result.current.runsOff).toBe(false);
  });

  it("is null signed out", () => {
    mockUid = null;
    const { result } = renderHook(() => useReminderProgramme());
    expect(result.current.liftName).toBeNull();
  });
});

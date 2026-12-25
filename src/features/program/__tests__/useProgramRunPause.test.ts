// @vitest-environment jsdom — renders the hook; the rest of this directory runs in the node environment.
/**
 * "Something hurts" and "I'm ill" saved (D2): one write on the live plan,
 * and only for an account that has agreed to health details being stored.
 * What each answer makes of a week is `runPause.test.ts`'s.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";

import { generateSchedule } from "@/lib/scheduleUtils";
import { addLocalDays, localDateString } from "@/lib/dateHelpers";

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
  failNextFirestore,
  readDoc,
  resetFirestore,
  resumeReads,
  unfiredFailures,
} from "@/test/firestoreHarness";

const USER = { uid: "userA" };

vi.mock("@/lib/auth", () => ({
  useAuth: () => ({
    user: USER,
    profile: PROFILE,
    updateProfile: vi.fn(async () => ({ ok: true })),
    refreshProfile: vi.fn(async () => undefined),
  }),
  useUid: () => USER.uid,
}));

vi.mock("../programCommandClient", () => ({ sendProgramCommand: vi.fn() }));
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
import { toast } from "sonner";
import { HEALTH_DATA_CONSENT_VERSION } from "@/lib/healthConsent";
import { changeStands } from "../programOutcome";
import type { ProgramState } from "../programTypes";

const PATH = `users/${USER.uid}/programState/current`;
const AGREED = { at: null, version: HEALTH_DATA_CONSENT_VERSION };
const PROFILE: Record<string, unknown> = {
  healthDataConsent: AGREED,
  uid: USER.uid,
  weekSchedule: generateSchedule(3, 4),
  weekScheduleVersion: 1,
  weeklyWorkoutsTarget: 3,
  weeklyRunDaysTarget: 4,
  experience: "intermediate",
  runMode: "race_prep" as const,
  raceGoal: {
    distance: "half" as const,
    targetDate: localDateString(addLocalDays(new Date(), 10 * 7)),
  },
  primaryGoal: "running",
  program: { goal: "recomp" },
};

async function loaded() {
  const { result } = renderHook(() => useProgram());
  // The first load takes over a second on a busy machine.
  await waitFor(() => expect(result.current.readiness).toBe("ready"), {
    timeout: 15_000,
  });
  await waitFor(() =>
    expect(result.current.programState?.runDays?.length).toBeGreaterThan(0)
  );
  return result;
}
const stored = () => readDoc(PATH) as unknown as ProgramState;

beforeEach(() => {
  resetFirestore();
  resumeReads();
  PROFILE.healthDataConsent = AGREED;
  vi.mocked(toast.error).mockClear();
});

describe("saying something hurts, and that it is better", () => {
  it("takes the runs off the stored plan, keeps its inputs, and gives them back", async () => {
    const program = await loaded();
    const before = stored();
    await act(async () => {
      expect(
        changeStands(
          await program.current.changeRunPause({
            kind: "pause",
            pause: "stopped",
          })
        )
      ).toBe(true);
    });
    const today = localDateString();
    expect(stored().runPlan?.pause).toMatchObject({
      kind: "stopped",
      since: today,
    });
    expect(
      stored().runDays!.filter((run) => (run.date ?? "") >= today)
    ).toEqual([]);
    expect(stored().runPlan?.blockInputs).toEqual(before.runPlan?.blockInputs);
    // The empty week is the plan's own, not one the load builds again.
    await waitFor(() =>
      expect(program.current.programState?.runPlan?.pause?.kind).toBe("stopped")
    );

    await act(async () => {
      // Read from the plan saved, not the one on screen.
      expect(await program.current.changeRunPause({ kind: "better" })).toEqual({
        status: "applied",
        saved: "takenBack",
      });
    });
    expect(stored().runPlan?.pause).toBeUndefined();
    // Taken back the same day, the week is as it stood.
    expect(stored().runDays).toEqual(before.runDays);
    expect(stored().runPlan?.comingBack).toBeUndefined();
    expect(toast.error).not.toHaveBeenCalled();
  });

  it("stores nothing for an account that has not agreed to health details", async () => {
    PROFILE.healthDataConsent = undefined;
    const program = await loaded();
    const before = stored();
    await act(async () => {
      expect(
        await program.current.changeRunPause({ kind: "pause", pause: "ill" })
      ).toMatchObject({ status: "declined" });
    });
    expect(stored()).toEqual(before);
    expect(toast.error).toHaveBeenCalledTimes(1);
  });

  it("reads the runs again after a read that failed, so Better works on a second try", async () => {
    const first = await loaded();
    await act(async () => {
      await first.current.changeRunPause({ kind: "pause", pause: "stopped" });
    });
    cleanup();
    // The app is opened again, and its first read of the runs fails.
    failNextFirestore("getDocs", {
      path: `users/${USER.uid}/runs`,
      code: "unavailable",
    });
    const { result } = renderHook(() => useProgram());
    await waitFor(() => expect(result.current.readiness).toBe("ready"), {
      timeout: 15_000,
    });
    await waitFor(() => expect(unfiredFailures()).toEqual([]));
    await act(async () => {
      expect(
        await result.current.changeRunPause({ kind: "better" })
      ).toMatchObject({ status: "applied" });
    });
    expect(stored().runPlan?.pause).toBeUndefined();
    expect(toast.error).not.toHaveBeenCalled();
  });

  it("says so when there is nothing to end", async () => {
    const program = await loaded();
    await act(async () => {
      expect(
        await program.current.changeRunPause({ kind: "better" })
      ).toMatchObject({ status: "declined" });
    });
    expect(toast.error).toHaveBeenCalledTimes(1);
  });
});

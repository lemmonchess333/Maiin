// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, renderHook } from "@testing-library/react";
import type {
  WatchLiftCommand,
  WatchLiftCommandAck,
  WatchLiftSnapshot,
} from "@/lib/watchLiftBridge";

const H = vi.hoisted(() => ({
  native: true,
  commandListener: null as
    ((command: WatchLiftCommand) => void | Promise<void>) | null,
  publish: vi.fn(async (_snapshot: WatchLiftSnapshot) => true),
  ack: vi.fn(async (_ack: WatchLiftCommandAck) => true),
  clear: vi.fn(async (_sessionId?: string) => {}),
}));

vi.mock("@/lib/platform", () => ({
  isNativePlatform: () => H.native,
}));

vi.mock("@/lib/watchLiftBridge", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/watchLiftBridge")>();
  return {
    ...actual,
    publishWatchLiftSnapshot: (snapshot: WatchLiftSnapshot) =>
      H.publish(snapshot),
    acknowledgeWatchLiftCommand: (ack: WatchLiftCommandAck) => H.ack(ack),
    clearWatchLiftSession: (sessionId?: string) => H.clear(sessionId),
    subscribeWatchLiftCommands: async (
      handler: (command: WatchLiftCommand) => void | Promise<void>
    ) => {
      H.commandListener = handler;
      return () => {
        H.commandListener = null;
      };
    },
  };
});

import {
  useWatchLiftCompanion,
  WATCH_LIFT_HEARTBEAT_MS,
  type WatchLiftState,
} from "../useWatchLiftCompanion";

const BASE_STATE: WatchLiftState = {
  workoutName: "Upper A",
  exerciseIndex: 0,
  exerciseName: "Bench press",
  setIndex: 0,
  setNumber: 1,
  totalSets: 3,
  weightDisplay: 80,
  weightUnit: "kg",
  weightStep: 2.5,
  reps: 8,
  isBodyweight: false,
  isTimed: false,
  restEndsAtMs: null,
  allDone: false,
  setsDone: 0,
};

beforeEach(() => {
  H.native = true;
  H.commandListener = null;
  vi.clearAllMocks();
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("useWatchLiftCompanion", () => {
  it("stays completely inert on web", async () => {
    H.native = false;
    renderHook(() =>
      useWatchLiftCompanion({
        uid: "u1",
        state: BASE_STATE,
        onLogSet: vi.fn(async () => "logged" as const),
        onSkipRest: vi.fn(),
        onExtendRest: vi.fn(),
      })
    );
    await Promise.resolve();
    expect(H.publish).not.toHaveBeenCalled();
    expect(H.commandListener).toBeNull();
  });

  it("publishes transitions with monotonic revisions, heartbeats at same revision, and clears on end/unmount", async () => {
    vi.useFakeTimers();
    const { rerender, unmount } = renderHook(
      ({ state }: { state: WatchLiftState | null }) =>
        useWatchLiftCompanion({
          uid: "u1",
          state,
          onLogSet: vi.fn(async () => "logged" as const),
          onSkipRest: vi.fn(),
          onExtendRest: vi.fn(),
        }),
      { initialProps: { state: BASE_STATE as WatchLiftState | null } }
    );

    await vi.waitFor(() => expect(H.publish).toHaveBeenCalledTimes(1));
    const first = H.publish.mock.calls[0][0];
    expect(first.revision).toBe(0);
    expect(first.exerciseName).toBe("Bench press");

    // 5s heartbeat refreshes recordedAtMs without bumping revision.
    await act(async () => {
      await vi.advanceTimersByTimeAsync(WATCH_LIFT_HEARTBEAT_MS);
    });
    expect(H.publish).toHaveBeenCalledTimes(2);
    expect(H.publish.mock.calls[1][0].revision).toBe(0);
    expect(H.publish.mock.calls[1][0].sessionId).toBe(first.sessionId);

    // State transition bumps revision.
    rerender({
      state: { ...BASE_STATE, setIndex: 1, setNumber: 2, setsDone: 1 },
    });
    await vi.waitFor(() => expect(H.publish).toHaveBeenCalledTimes(3));
    expect(H.publish.mock.calls[2][0].revision).toBe(1);

    // Ending workout clears Watch session.
    rerender({ state: null });
    await vi.waitFor(() =>
      expect(H.clear).toHaveBeenCalledWith(first.sessionId)
    );

    unmount();
  });

  it("handles log_set (logged, needs_confirm, rejected), skip_rest, extend_rest, and duplicate replay", async () => {
    const onLogSet = vi
      .fn()
      .mockResolvedValueOnce("logged")
      .mockResolvedValueOnce("needs_confirm")
      .mockResolvedValueOnce("rejected");
    const onSkipRest = vi.fn();
    const onExtendRest = vi.fn();

    const { rerender } = renderHook(
      ({ state }: { state: WatchLiftState }) =>
        useWatchLiftCompanion({
          uid: "u1",
          state,
          onLogSet,
          onSkipRest,
          onExtendRest,
        }),
      { initialProps: { state: BASE_STATE } }
    );

    await vi.waitFor(() => {
      expect(H.publish).toHaveBeenCalledTimes(1);
      expect(H.commandListener).not.toBeNull();
    });
    const sessionId = H.publish.mock.calls[0][0].sessionId;
    const now = Date.now();

    // 1. Valid log_set → logged, revision bumps to 1, accepted ack sent.
    const logCmd: WatchLiftCommand = {
      sessionId,
      commandId: "cmd-log-1",
      expectedRevision: 0,
      action: "log_set",
      exerciseIndex: 0,
      setIndex: 0,
      weightDisplay: 82.5,
      reps: 8,
      createdAtMs: now - 500,
      expiresAtMs: now + 7_500,
    };
    await act(async () => {
      await H.commandListener!(logCmd);
    });
    expect(onLogSet).toHaveBeenCalledWith({
      exerciseIndex: 0,
      setIndex: 0,
      weightDisplay: 82.5,
      reps: 8,
    });
    expect(H.ack).toHaveBeenLastCalledWith({
      sessionId,
      commandId: "cmd-log-1",
      revision: 1,
      accepted: true,
    });

    // Duplicate delivery of cmd-log-1 replays cached ack without calling onLogSet again.
    await act(async () => {
      await H.commandListener!(logCmd);
    });
    expect(onLogSet).toHaveBeenCalledTimes(1);
    expect(H.ack).toHaveBeenCalledTimes(2);

    // 2. Weight-jump warning → rejected with needs-confirmation (revision stays 1).
    await act(async () => {
      await H.commandListener!({
        ...logCmd,
        commandId: "cmd-log-2",
        expectedRevision: 1,
        weightDisplay: 200,
      });
    });
    expect(H.ack).toHaveBeenLastCalledWith({
      sessionId,
      commandId: "cmd-log-2",
      revision: 1,
      accepted: false,
      reason: "needs-confirmation",
    });

    // 3. Hard validation block → rejected with validation-failed.
    await act(async () => {
      await H.commandListener!({
        ...logCmd,
        commandId: "cmd-log-3",
        expectedRevision: 1,
        reps: 0,
      });
    });
    expect(H.ack).toHaveBeenLastCalledWith({
      sessionId,
      commandId: "cmd-log-3",
      revision: 1,
      accepted: false,
      reason: "validation-failed",
    });

    // 4. Transition into rest (revision advances to 2) → extend_rest and skip_rest succeed.
    rerender({
      state: { ...BASE_STATE, restEndsAtMs: now + 90_000 },
    });
    await vi.waitFor(() => expect(H.publish).toHaveBeenCalledTimes(2));
    expect(H.publish.mock.calls[1][0].revision).toBe(2);

    await act(async () => {
      await H.commandListener!({
        sessionId,
        commandId: "cmd-extend",
        expectedRevision: 2,
        action: "extend_rest",
        deltaSeconds: 15,
        createdAtMs: now - 100,
        expiresAtMs: now + 7_900,
      });
    });
    expect(onExtendRest).toHaveBeenCalledWith(15);
    expect(H.ack).toHaveBeenLastCalledWith({
      sessionId,
      commandId: "cmd-extend",
      revision: 3,
      accepted: true,
    });

    await act(async () => {
      await H.commandListener!({
        sessionId,
        commandId: "cmd-skip",
        expectedRevision: 3,
        action: "skip_rest",
        createdAtMs: now - 100,
        expiresAtMs: now + 7_900,
      });
    });
    expect(onSkipRest).toHaveBeenCalledOnce();
    expect(H.ack).toHaveBeenLastCalledWith({
      sessionId,
      commandId: "cmd-skip",
      revision: 4,
      accepted: true,
    });
  });
});

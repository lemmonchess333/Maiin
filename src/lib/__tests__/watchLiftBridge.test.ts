// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";

const H = vi.hoisted(() => ({
  native: false,
  listeners: new Map<string, (value: unknown) => void>(),
  appStateListener: null as ((value: { isActive: boolean }) => void) | null,
  pendingLiftCommands: [] as unknown[],
  publishLiftSnapshot: vi.fn(async (_value: unknown) => {}),
  acknowledgeLiftCommand: vi.fn(async (_value: unknown) => {}),
  clearLiftSession: vi.fn(async (_value: unknown) => {}),
  getPendingLiftCommands: vi.fn(async () => ({
    commands: H.pendingLiftCommands,
  })),
}));

vi.mock("../platform", () => ({ isNativePlatform: () => H.native }));
vi.mock("../connectedTrainingRelease", () => ({
  CONNECTED_TRAINING_RELEASED: true,
}));
vi.mock("@capacitor/core", () => ({
  registerPlugin: () => ({
    publishLiftSnapshot: H.publishLiftSnapshot,
    acknowledgeLiftCommand: H.acknowledgeLiftCommand,
    clearLiftSession: H.clearLiftSession,
    getPendingLiftCommands: H.getPendingLiftCommands,
    addListener: async (name: string, listener: (value: unknown) => void) => {
      H.listeners.set(name, listener);
      return { remove: async () => H.listeners.delete(name) };
    },
  }),
}));
vi.mock("@capacitor/app", () => ({
  App: {
    addListener: async (
      _name: string,
      listener: (value: { isActive: boolean }) => void
    ) => {
      H.appStateListener = listener;
      return { remove: async () => (H.appStateListener = null) };
    },
  },
}));

import {
  acknowledgeWatchLiftCommand,
  clearWatchLiftSession,
  isWatchLiftCommand,
  publishWatchLiftSnapshot,
  subscribeWatchLiftCommands,
  validateWatchLiftCommand,
  WatchLiftCommandLedger,
  watchWeightStepFor,
  type WatchLiftCommand,
  type WatchLiftCommandContext,
  type WatchLiftSnapshot,
} from "../watchLiftBridge";

const baseSnapshot: WatchLiftSnapshot = {
  sessionId: "lift-1",
  revision: 0,
  workoutName: "Push A",
  exerciseIndex: 0,
  exerciseName: "Bench press",
  setIndex: 1,
  setNumber: 2,
  totalSets: 4,
  weightDisplay: 80,
  weightUnit: "kg",
  weightStep: 2.5,
  reps: 8,
  isBodyweight: false,
  isTimed: false,
  restEndsAtMs: null,
  allDone: false,
  setsDone: 1,
  recordedAtMs: 10_000,
};

const baseCommand: WatchLiftCommand = {
  sessionId: "lift-1",
  commandId: "cmd-1",
  expectedRevision: 2,
  action: "log_set",
  exerciseIndex: 0,
  setIndex: 1,
  weightDisplay: 82.5,
  reps: 8,
  createdAtMs: 1_000,
  expiresAtMs: 9_000,
};

const baseContext: WatchLiftCommandContext = {
  uid: "user-1",
  sessionId: "lift-1",
  revision: 2,
  allDone: false,
  isResting: false,
  exerciseIndex: 0,
  setIndex: 1,
};

beforeEach(() => {
  H.native = false;
  H.listeners.clear();
  H.appStateListener = null;
  H.pendingLiftCommands = [];
  vi.clearAllMocks();
});

describe("watchLiftBridge", () => {
  it("computes unit-aware weight steps for kg and lbs with and without small plates", () => {
    expect(watchWeightStepFor("kg", false)).toBe(2.5);
    expect(watchWeightStepFor("kg", true)).toBe(1.25);
    expect(watchWeightStepFor("lbs", false)).toBe(5);
    expect(watchWeightStepFor("lbs", true)).toBe(2.5);
  });

  it("is completely inert on web without calling native bridge methods", async () => {
    expect(await publishWatchLiftSnapshot(baseSnapshot)).toBe(false);
    expect(
      await acknowledgeWatchLiftCommand({
        sessionId: "lift-1",
        commandId: "cmd-1",
        revision: 1,
        accepted: true,
      })
    ).toBe(false);
    await clearWatchLiftSession("lift-1");
    const unsub = await subscribeWatchLiftCommands(vi.fn());
    unsub();
    expect(H.publishLiftSnapshot).not.toHaveBeenCalled();
    expect(H.acknowledgeLiftCommand).not.toHaveBeenCalled();
    expect(H.clearLiftSession).not.toHaveBeenCalled();
  });

  it("sanitizes snapshots on native publish and drops null restEndsAtMs", async () => {
    H.native = true;
    expect(
      await publishWatchLiftSnapshot({
        ...baseSnapshot,
        workoutName: "   ",
        exerciseName: "A".repeat(80),
        weightDisplay: 1800,
        reps: 1200,
      })
    ).toBe(true);
    expect(H.publishLiftSnapshot).toHaveBeenCalledOnce();
    const sent = H.publishLiftSnapshot.mock.calls[0][0] as Record<
      string,
      unknown
    >;
    expect(sent.workoutName).toBe("Workout");
    expect((sent.exerciseName as string).length).toBe(64);
    expect(sent.weightDisplay).toBe(1500);
    expect(sent.reps).toBe(999);
    expect(sent).not.toHaveProperty("restEndsAtMs");
  });

  it("preserves positive restEndsAtMs and swallows native rejections", async () => {
    H.native = true;
    await publishWatchLiftSnapshot({
      ...baseSnapshot,
      restEndsAtMs: 95_000,
    });
    expect(H.publishLiftSnapshot).toHaveBeenLastCalledWith(
      expect.objectContaining({ restEndsAtMs: 95_000 })
    );

    H.publishLiftSnapshot.mockRejectedValueOnce(new Error("watch busy"));
    expect(await publishWatchLiftSnapshot(baseSnapshot)).toBe(false);
  });

  it("replays pending lift commands on mount and foreground and deduplicates in-flight", async () => {
    H.native = true;
    H.pendingLiftCommands = [baseCommand, { bad: true }];
    let releaseHandler!: () => void;
    const handler = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          releaseHandler = resolve;
        })
    );

    const unsub = await subscribeWatchLiftCommands(handler);
    expect(handler).toHaveBeenCalledTimes(1);
    expect(handler).toHaveBeenCalledWith(baseCommand);

    // Live event for the same command while still in flight is skipped.
    H.listeners.get("watchLiftCommand")?.(baseCommand);
    expect(handler).toHaveBeenCalledTimes(1);

    releaseHandler();
    await Promise.resolve();
    await Promise.resolve();

    // Returning to foreground replays pending commands that were not yet acked.
    H.appStateListener?.({ isActive: true });
    await vi.waitFor(() => expect(handler).toHaveBeenCalledTimes(2));

    unsub();
  });

  it("rejects malformed Watch lift commands in isWatchLiftCommand", () => {
    expect(isWatchLiftCommand(baseCommand)).toBe(true);
    expect(isWatchLiftCommand({ ...baseCommand, action: "pause" })).toBe(false);
    expect(isWatchLiftCommand({ ...baseCommand, weightDisplay: -1 })).toBe(
      false
    );
    expect(isWatchLiftCommand({ ...baseCommand, weightDisplay: 2000 })).toBe(
      false
    );
    expect(isWatchLiftCommand({ ...baseCommand, reps: 1000 })).toBe(false);
    expect(isWatchLiftCommand({ ...baseCommand, deltaSeconds: 0 })).toBe(false);
    expect(isWatchLiftCommand({ ...baseCommand, expiresAtMs: 500 })).toBe(
      false
    );
  });

  it("validates account, session, expiry, revision, rest, and cursor strictly", () => {
    expect(
      validateWatchLiftCommand(baseCommand, baseContext, "user-1", 5_000)
    ).toBeNull();
    expect(
      validateWatchLiftCommand(baseCommand, baseContext, "user-2", 5_000)
    ).toBe("account-changed");
    expect(
      validateWatchLiftCommand(
        { ...baseCommand, sessionId: "lift-other" },
        baseContext,
        "user-1",
        5_000
      )
    ).toBe("stale-session");
    expect(
      validateWatchLiftCommand(baseCommand, baseContext, "user-1", 9_000)
    ).toBe("expired-command");
    expect(
      validateWatchLiftCommand(
        { ...baseCommand, expectedRevision: 1 },
        baseContext,
        "user-1",
        5_000
      )
    ).toBe("stale-revision");
    expect(
      validateWatchLiftCommand(
        baseCommand,
        { ...baseContext, allDone: true },
        "user-1",
        5_000
      )
    ).toBe("invalid-transition");
    expect(
      validateWatchLiftCommand(
        { ...baseCommand, action: "skip_rest" },
        baseContext,
        "user-1",
        5_000
      )
    ).toBe("invalid-transition");
    expect(
      validateWatchLiftCommand(
        { ...baseCommand, action: "extend_rest", deltaSeconds: 15 },
        { ...baseContext, isResting: true },
        "user-1",
        5_000
      )
    ).toBeNull();
    expect(
      validateWatchLiftCommand(
        { ...baseCommand, setIndex: 2 },
        baseContext,
        "user-1",
        5_000
      )
    ).toBe("invalid-transition");
  });

  it("evicts oldest acknowledgements from WatchLiftCommandLedger at capacity", () => {
    const ledger = new WatchLiftCommandLedger(2);
    const ack1 = {
      sessionId: "lift-1",
      commandId: "c1",
      revision: 1,
      accepted: true,
    };
    const ack2 = {
      sessionId: "lift-1",
      commandId: "c2",
      revision: 2,
      accepted: true,
    };
    const ack3 = {
      sessionId: "lift-1",
      commandId: "c3",
      revision: 3,
      accepted: true,
    };
    ledger.record(ack1);
    ledger.record(ack2);
    ledger.record(ack3);
    expect(ledger.get({ ...baseCommand, commandId: "c1" })).toBeUndefined();
    expect(ledger.get({ ...baseCommand, commandId: "c2" })).toEqual(ack2);
    expect(ledger.get({ ...baseCommand, commandId: "c3" })).toEqual(ack3);
  });
});

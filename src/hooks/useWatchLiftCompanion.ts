import { useEffect, useEffectEvent, useRef, useState } from "react";
import { isNativePlatform } from "@/lib/platform";
import type {
  WatchLiftCommand,
  WatchLiftCommandAck,
  WatchLiftCommandLedger,
  WatchLiftWeightUnit,
} from "@/lib/watchLiftBridge";

export const WATCH_LIFT_HEARTBEAT_MS = 5_000;

export type WatchLiftLogResult = "logged" | "needs_confirm" | "rejected";

export interface WatchLiftState {
  workoutName: string;
  exerciseIndex: number;
  exerciseName: string;
  setIndex: number;
  setNumber: number;
  totalSets: number;
  weightDisplay: number;
  weightUnit: WatchLiftWeightUnit;
  weightStep: number;
  reps: number;
  isBodyweight: boolean;
  isTimed: boolean;
  restEndsAtMs: number | null;
  allDone: boolean;
  setsDone: number;
}

export interface UseWatchLiftCompanionOptions {
  uid: string | null;
  state: WatchLiftState | null;
  onLogSet: (override: {
    exerciseIndex: number;
    setIndex: number;
    weightDisplay?: number;
    reps?: number;
  }) => Promise<WatchLiftLogResult>;
  onSkipRest: () => void;
  onExtendRest: (deltaSeconds: number) => void;
}

let bridgeModule: Promise<typeof import("@/lib/watchLiftBridge")> | null = null;
function loadWatchLiftBridge() {
  bridgeModule ??= import("@/lib/watchLiftBridge");
  return bridgeModule;
}

function createWatchLiftSessionId(): string {
  if (
    typeof crypto !== "undefined" &&
    typeof crypto.randomUUID === "function"
  ) {
    return `lift_${crypto.randomUUID()}`;
  }
  return `lift_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
}

/**
 * Keeps the Apple Watch lifting companion synced with the active workout on
 * iOS native builds. Lazily imports `@/lib/watchLiftBridge` only on native so
 * web users pay zero bundle cost.
 */
export function useWatchLiftCompanion({
  uid,
  state,
  onLogSet,
  onSkipRest,
  onExtendRest,
}: UseWatchLiftCompanionOptions): void {
  const [sessionId] = useState(createWatchLiftSessionId);
  const revisionRef = useRef(0);
  const publishedRef = useRef(false);
  const lastKeyRef = useRef<string | null>(null);
  const ledgerRef = useRef<WatchLiftCommandLedger | null>(null);

  const stateKey = state === null ? "" : JSON.stringify(state);
  const active = state !== null && uid !== null;

  const publishCurrent = useEffectEvent((advanceRevision: boolean) => {
    if (!isNativePlatform() || !state) return;
    if (advanceRevision && lastKeyRef.current !== null) {
      revisionRef.current += 1;
    }
    lastKeyRef.current = stateKey;
    publishedRef.current = true;
    const snapshot = {
      sessionId,
      revision: revisionRef.current,
      ...state,
      recordedAtMs: Date.now(),
    };
    void loadWatchLiftBridge()
      .then(({ publishWatchLiftSnapshot }) =>
        publishWatchLiftSnapshot(snapshot)
      )
      .catch(() => {});
  });

  const clearCurrent = useEffectEvent(() => {
    if (!isNativePlatform() || !publishedRef.current) return;
    publishedRef.current = false;
    lastKeyRef.current = null;
    void loadWatchLiftBridge()
      .then(({ clearWatchLiftSession }) => clearWatchLiftSession(sessionId))
      .catch(() => {});
  });

  // Publish on start and on every workout/rest/cursor transition; clear when
  // the session finishes or becomes inactive.
  useEffect(() => {
    if (!isNativePlatform()) return;
    if (!active) {
      clearCurrent();
      return;
    }
    publishCurrent(true);
  }, [active, stateKey]);

  // 5-second heartbeat keeps the Watch's 15-second freshness window alive
  // without bumping revision (so the lifter's local stepper edits stay intact).
  useEffect(() => {
    if (!isNativePlatform() || !active) return;
    const id = window.setInterval(() => {
      publishCurrent(false);
    }, WATCH_LIFT_HEARTBEAT_MS);
    return () => window.clearInterval(id);
  }, [active]);

  // Handle commands sent from the Watch (log_set, skip_rest, extend_rest).
  const handleCommand = useEffectEvent(async (command: WatchLiftCommand) => {
    const bridge = await loadWatchLiftBridge();
    ledgerRef.current ??= new bridge.WatchLiftCommandLedger();
    const ledger = ledgerRef.current;

    const cached = ledger.get(command);
    if (cached) {
      await bridge.acknowledgeWatchLiftCommand(cached);
      return;
    }

    const context =
      state && uid
        ? {
            uid,
            sessionId,
            revision: revisionRef.current,
            allDone: state.allDone,
            isResting:
              state.restEndsAtMs !== null && state.restEndsAtMs > Date.now(),
            exerciseIndex: state.exerciseIndex,
            setIndex: state.setIndex,
          }
        : null;

    const rejection = bridge.validateWatchLiftCommand(command, context, uid);
    if (rejection) {
      const ack: WatchLiftCommandAck = {
        sessionId: command.sessionId,
        commandId: command.commandId,
        revision: revisionRef.current,
        accepted: false,
        reason: rejection,
      };
      ledger.record(ack);
      await bridge.acknowledgeWatchLiftCommand(ack);
      return;
    }

    let ack: WatchLiftCommandAck;
    try {
      if (command.action === "log_set") {
        const result = await onLogSet({
          exerciseIndex: command.exerciseIndex ?? state!.exerciseIndex,
          setIndex: command.setIndex ?? state!.setIndex,
          weightDisplay: command.weightDisplay,
          reps: command.reps,
        });
        if (result === "logged") {
          revisionRef.current += 1;
          ack = {
            sessionId: command.sessionId,
            commandId: command.commandId,
            revision: revisionRef.current,
            accepted: true,
          };
        } else {
          ack = {
            sessionId: command.sessionId,
            commandId: command.commandId,
            revision: revisionRef.current,
            accepted: false,
            reason:
              result === "needs_confirm"
                ? "needs-confirmation"
                : "validation-failed",
          };
        }
      } else if (command.action === "skip_rest") {
        onSkipRest();
        revisionRef.current += 1;
        ack = {
          sessionId: command.sessionId,
          commandId: command.commandId,
          revision: revisionRef.current,
          accepted: true,
        };
      } else {
        onExtendRest(command.deltaSeconds ?? 15);
        revisionRef.current += 1;
        ack = {
          sessionId: command.sessionId,
          commandId: command.commandId,
          revision: revisionRef.current,
          accepted: true,
        };
      }
    } catch {
      ack = {
        sessionId: command.sessionId,
        commandId: command.commandId,
        revision: revisionRef.current,
        accepted: false,
        reason: "command-failed",
      };
    }

    ledger.record(ack);
    await bridge.acknowledgeWatchLiftCommand(ack);
  });

  useEffect(() => {
    if (!isNativePlatform() || !active) return;
    let cancelled = false;
    let unsubscribe: (() => void) | null = null;
    void loadWatchLiftBridge()
      .then(({ subscribeWatchLiftCommands }) =>
        subscribeWatchLiftCommands((command) => handleCommand(command))
      )
      .then((unsub) => {
        if (cancelled) unsub();
        else unsubscribe = unsub;
      })
      .catch(() => {});
    return () => {
      cancelled = true;
      unsubscribe?.();
    };
  }, [active]);

  // Clear the Watch session immediately on unmount.
  useEffect(
    () => () => {
      if (!isNativePlatform() || !publishedRef.current) return;
      publishedRef.current = false;
      void loadWatchLiftBridge()
        .then(({ clearWatchLiftSession }) => clearWatchLiftSession(sessionId))
        .catch(() => {});
    },
    [sessionId]
  );
}

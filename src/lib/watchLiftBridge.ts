/**
 * Phone side of the Apple Watch lifting companion. Multiplexes over the
 * existing `WatchRun` Capacitor plugin (`WatchRunCoordinator` / `WCSession`)
 * so watchOS keeps one delegate and one transport generation counter.
 *
 * The iPhone owns set validation, PRs, rest notifications and Firestore save.
 * The Watch receives a lightweight cursor snapshot and sends explicit commands
 * (`log_set`, `skip_rest`, `extend_rest`) validated against the active
 * account, session, revision, and rest/set state before acknowledgement.
 */
import { App } from "@capacitor/app";
import type { PluginListenerHandle } from "@capacitor/core";
import { getWatchNativePlugin, getWatchReleasedPlugin } from "./watchRunBridge";
import type { LiftUnit } from "./liftLoad";

export type WatchLiftAction = "log_set" | "skip_rest" | "extend_rest";
export type WatchLiftWeightUnit = "kg" | "lb";

export interface WatchLiftSnapshot {
  sessionId: string;
  revision: number;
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
  restEndsAtMs?: number | null;
  allDone: boolean;
  setsDone: number;
  recordedAtMs: number;
}

export interface WatchLiftCommand {
  sessionId: string;
  commandId: string;
  expectedRevision: number;
  action: WatchLiftAction;
  exerciseIndex?: number;
  setIndex?: number;
  weightDisplay?: number;
  reps?: number;
  deltaSeconds?: number;
  createdAtMs: number;
  expiresAtMs: number;
}

export type WatchLiftCommandRejection =
  | "account-changed"
  | "stale-session"
  | "stale-revision"
  | "expired-command"
  | "invalid-transition"
  | "needs-confirmation"
  | "validation-failed"
  | "command-failed";

export interface WatchLiftCommandAck {
  sessionId: string;
  commandId: string;
  revision: number;
  accepted: boolean;
  reason?: WatchLiftCommandRejection;
}

export interface WatchLiftCommandContext {
  uid: string;
  sessionId: string;
  revision: number;
  allDone: boolean;
  isResting: boolean;
  exerciseIndex: number;
  setIndex: number;
}

/** Weight stepper increment shown on the Watch wrist controls. */
export function watchWeightStepFor(
  unit: LiftUnit,
  smallPlates = false
): number {
  if (unit === "lbs") return smallPlates ? 2.5 : 5;
  return smallPlates ? 1.25 : 2.5;
}

function sanitizeSnapshot(
  snapshot: WatchLiftSnapshot
): Record<string, unknown> {
  const workoutName = snapshot.workoutName.trim().slice(0, 64) || "Workout";
  const exerciseName = snapshot.exerciseName.trim().slice(0, 64);
  const weightDisplay = Number.isFinite(snapshot.weightDisplay)
    ? Math.max(
        0,
        Math.min(1500, Math.round(snapshot.weightDisplay * 100) / 100)
      )
    : 0;
  const weightStep = Number.isFinite(snapshot.weightStep)
    ? Math.max(0.25, Math.min(50, snapshot.weightStep))
    : snapshot.weightUnit === "lb"
      ? 5
      : 2.5;
  const payload: Record<string, unknown> = {
    sessionId: snapshot.sessionId.slice(0, 128),
    revision: Math.max(0, Math.trunc(snapshot.revision)),
    workoutName,
    exerciseIndex: Math.max(
      0,
      Math.min(200, Math.trunc(snapshot.exerciseIndex))
    ),
    exerciseName,
    setIndex: Math.max(0, Math.min(200, Math.trunc(snapshot.setIndex))),
    setNumber: Math.max(1, Math.min(200, Math.trunc(snapshot.setNumber))),
    totalSets: Math.max(1, Math.min(200, Math.trunc(snapshot.totalSets))),
    weightDisplay,
    weightUnit: snapshot.weightUnit === "lb" ? "lb" : "kg",
    weightStep,
    reps: Math.max(0, Math.min(999, Math.trunc(snapshot.reps))),
    isBodyweight: Boolean(snapshot.isBodyweight),
    isTimed: Boolean(snapshot.isTimed),
    allDone: Boolean(snapshot.allDone),
    setsDone: Math.max(0, Math.min(1000, Math.trunc(snapshot.setsDone))),
    recordedAtMs: snapshot.recordedAtMs,
  };
  if (
    typeof snapshot.restEndsAtMs === "number" &&
    Number.isFinite(snapshot.restEndsAtMs) &&
    snapshot.restEndsAtMs > 0
  ) {
    payload.restEndsAtMs = snapshot.restEndsAtMs;
  }
  return payload;
}

/** Best effort: a Watch transport failure must never interrupt a phone workout. */
export async function publishWatchLiftSnapshot(
  snapshot: WatchLiftSnapshot
): Promise<boolean> {
  const native = getWatchReleasedPlugin();
  if (!native) return false;
  try {
    await native.publishLiftSnapshot(sanitizeSnapshot(snapshot));
    return true;
  } catch {
    return false;
  }
}

export async function acknowledgeWatchLiftCommand(
  ack: WatchLiftCommandAck
): Promise<boolean> {
  const native = getWatchReleasedPlugin();
  if (!native) return false;
  try {
    await native.acknowledgeLiftCommand({ ...ack });
    return true;
  } catch {
    return false;
  }
}

export async function clearWatchLiftSession(sessionId?: string): Promise<void> {
  const native = getWatchNativePlugin();
  if (!native) return;
  try {
    await native.clearLiftSession(sessionId ? { sessionId } : {});
  } catch {
    // The phone remains authoritative if the Watch is absent or an older shell lacks lift APIs.
  }
}

export function isWatchLiftCommand(value: unknown): value is WatchLiftCommand {
  if (!value || typeof value !== "object") return false;
  const cmd = value as Partial<WatchLiftCommand>;
  if (
    typeof cmd.sessionId !== "string" ||
    cmd.sessionId.length === 0 ||
    typeof cmd.commandId !== "string" ||
    cmd.commandId.length === 0 ||
    !Number.isSafeInteger(cmd.expectedRevision) ||
    typeof cmd.createdAtMs !== "number" ||
    !Number.isFinite(cmd.createdAtMs) ||
    typeof cmd.expiresAtMs !== "number" ||
    !Number.isFinite(cmd.expiresAtMs) ||
    cmd.expiresAtMs <= cmd.createdAtMs ||
    (cmd.action !== "log_set" &&
      cmd.action !== "skip_rest" &&
      cmd.action !== "extend_rest")
  ) {
    return false;
  }
  if (
    cmd.exerciseIndex !== undefined &&
    (!Number.isSafeInteger(cmd.exerciseIndex) ||
      cmd.exerciseIndex < 0 ||
      cmd.exerciseIndex > 200)
  ) {
    return false;
  }
  if (
    cmd.setIndex !== undefined &&
    (!Number.isSafeInteger(cmd.setIndex) ||
      cmd.setIndex < 0 ||
      cmd.setIndex > 200)
  ) {
    return false;
  }
  if (
    cmd.weightDisplay !== undefined &&
    (typeof cmd.weightDisplay !== "number" ||
      !Number.isFinite(cmd.weightDisplay) ||
      cmd.weightDisplay < 0 ||
      cmd.weightDisplay > 1500)
  ) {
    return false;
  }
  if (
    cmd.reps !== undefined &&
    (!Number.isSafeInteger(cmd.reps) || cmd.reps < 0 || cmd.reps > 999)
  ) {
    return false;
  }
  if (
    cmd.deltaSeconds !== undefined &&
    (!Number.isSafeInteger(cmd.deltaSeconds) ||
      cmd.deltaSeconds < 1 ||
      cmd.deltaSeconds > 300)
  ) {
    return false;
  }
  return true;
}

/** Subscribes to live and retained lifting commands from the Watch, replaying
 * pending commands on mount and whenever iOS foregrounds the web view. */
export async function subscribeWatchLiftCommands(
  handler: (command: WatchLiftCommand) => void | Promise<void>
): Promise<() => void> {
  const native = getWatchReleasedPlugin();
  if (!native) return () => {};
  const inFlight = new Set<string>();
  let disposed = false;
  const deliver = (value: unknown) => {
    if (disposed || !isWatchLiftCommand(value)) return;
    const key = `${value.sessionId}:${value.commandId}`;
    if (inFlight.has(key)) return;
    inFlight.add(key);
    void Promise.resolve()
      .then(() => handler(value))
      .catch(() => {})
      .finally(() => inFlight.delete(key));
  };
  const replay = async () => {
    try {
      const response = await native.getPendingLiftCommands();
      response.commands.forEach(deliver);
    } catch {
      // Older native shells may not expose lift command APIs yet.
    }
  };
  try {
    const nativeListener = await native.addListener(
      "watchLiftCommand",
      deliver
    );
    let appListener: PluginListenerHandle | null = null;
    try {
      appListener = await App.addListener("appStateChange", ({ isActive }) => {
        if (isActive) void replay();
      });
    } catch {
      // Initial replay and live events remain available.
    }
    await replay();
    return () => {
      disposed = true;
      void nativeListener.remove();
      void appListener?.remove();
    };
  } catch {
    return () => {};
  }
}

/** Validates a Watch lifting command against the active account, workout
 * session, revision, cursor, and rest state before mutating workout logs. */
export function validateWatchLiftCommand(
  command: WatchLiftCommand,
  context: WatchLiftCommandContext | null,
  currentUid: string | null,
  nowMs = Date.now()
): WatchLiftCommandRejection | null {
  if (!context || !currentUid || context.uid !== currentUid) {
    return "account-changed";
  }
  if (command.sessionId !== context.sessionId) return "stale-session";
  if (nowMs >= command.expiresAtMs) return "expired-command";
  if (command.expectedRevision !== context.revision) return "stale-revision";
  if (context.allDone) return "invalid-transition";
  if (
    (command.action === "skip_rest" || command.action === "extend_rest") &&
    !context.isResting
  ) {
    return "invalid-transition";
  }
  if (
    command.action === "log_set" &&
    ((command.exerciseIndex !== undefined &&
      command.exerciseIndex !== context.exerciseIndex) ||
      (command.setIndex !== undefined && command.setIndex !== context.setIndex))
  ) {
    return "invalid-transition";
  }
  return null;
}

/** Bounded deduplication ledger for Watch lifting acknowledgements. */
export class WatchLiftCommandLedger {
  private readonly acknowledgements = new Map<string, WatchLiftCommandAck>();
  private readonly capacity: number;

  constructor(capacity = 128) {
    this.capacity = capacity;
  }

  get(command: WatchLiftCommand): WatchLiftCommandAck | undefined {
    return this.acknowledgements.get(
      `${command.sessionId}:${command.commandId}`
    );
  }

  record(ack: WatchLiftCommandAck): void {
    const key = `${ack.sessionId}:${ack.commandId}`;
    this.acknowledgements.delete(key);
    this.acknowledgements.set(key, ack);
    while (this.acknowledgements.size > this.capacity) {
      const oldest = this.acknowledgements.keys().next().value;
      if (oldest === undefined) break;
      this.acknowledgements.delete(oldest);
    }
  }
}

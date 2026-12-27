import type { SessionPrescription } from "@/features/program/sessionCompletion";
import type { ProgrammeCompletionContext } from "@/lib/workoutCompletion";
import { useCallback } from "react";
import {
  keysWithPrefix,
  readString,
  remove,
  writeJson,
} from "@/lib/localStore";

/**
 * In-progress workout draft persistence (weights / reps / notes /
 * elapsed). Keyed per uid and per session identity, so account B on a
 * shared device never inherits account A's in-flight workout, and two
 * sessions under way (Push and Pull) keep a draft each.
 *
 * LIFT-01 (session identity): a draft carries a deterministic identity
 * string derived from the workout's scope (programme vs a specific saved
 * routine), epoch (programme week number), day metadata, and the
 * executable exercise layout. `load()` only offers a draft whose identity
 * matches the session being opened. `setLogs`/`exerciseNotes` are
 * POSITIONAL over `day.exercises`, so a draft restored onto a
 * rebuilt/customised programme day, a new programme week, or a different
 * saved routine would land its weights/reps/notes on the wrong exercises.
 * Identified drafts that don't match are left in place (they belong to
 * their own surface, e.g. another day's in-flight session).
 */

const STORAGE_KEY_PREFIX = "tropos_workout_draft:v2";

const MAX_AGE_MS = 24 * 60 * 60 * 1000;
const MAX_DRAFTS_PER_USER = 12;

function userKeyPrefix(uid: string): string {
  return `${STORAGE_KEY_PREFIX}:${encodeURIComponent(uid)}:`;
}
function storageKey(uid: string, identity: string): string {
  return userKeyPrefix(uid) + encodeURIComponent(identity);
}

type SetType = "working" | "warmup" | "dropset" | "failure";

interface DraftSetLog {
  reps: number;
  weight: number;
  completed: boolean;
  type: SetType;
  rpe?: number;
}

export interface WorkoutDraft {
  dayIndex: number;
  dayName: string;
  /** The day as Train names it in its week ("Pull B"), for the screens
   *  outside the workout; absent for a routine and an empty workout. */
  dayLabel?: string;
  setLogs: DraftSetLog[][];
  exerciseNotes: Record<number, string>;
  elapsedSeconds: number;
  currentExIndex: number;
  savedAt: number;
  /** LIFT-01 session identity — see `computeDraftIdentity`. */
  identity: string;
  /** Stable idempotency key for this session's completion (packet 15).
   *  Drives the deterministic workout doc id so a retried/resumed Finish
   *  targets the SAME workout instead of appending a duplicate. */
  completionId: string;
  /** Stable idempotency key for packet 18's program-command receipt. A retry
   *  or outbox replay must reuse this so one lost callable response cannot mint
   *  a second receipt. */
  completionCommandId: string;
  /** A finished session awaiting server acknowledgement must not expire. */
  completionPending?: boolean;
  /** Preserve the original date when retrying a finished session later. */
  startedAt?: number;
  prescription?: SessionPrescription;
  /** The rows each skipped exercise set aside (Lift4 (11)), by its place in
   *  the session, so a resumed session can still bring them back. */
  skippedRows?: Record<number, DraftSetLog[]>;
  programmeContext?: ProgrammeCompletionContext;
  /** Wall-clock start (ms) and target duration (s) of an active rest timer,
   *  so leaving and resuming mid-rest keeps the countdown alive. */
  restStartedAt?: number;
  restTarget?: number;
  /** Paused rest, using the same wall clock as restStartedAt. */
  restPausedAt?: number;
  /** The set that started the rest, scoped to the draft's own exercise layout. */
  restSavedSet?: { exIdx: number; setIdx: number; at: number };
}

/**
 * Mint a session-stable workout completion id. Used when a fresh session
 * starts. crypto.randomUUID
 * where available, with a timestamp+random fallback for older WebViews.
 */
export function createWorkoutCompletionId(): string {
  if (
    typeof crypto !== "undefined" &&
    typeof crypto.randomUUID === "function"
  ) {
    return crypto.randomUUID();
  }
  return (
    "fallback-" +
    Date.now().toString(36) +
    "-" +
    Math.random().toString(36).slice(2)
  );
}

export interface DraftIdentityParts {
  /** `"programme"` for scheduled programme days; `"routine:<id>"` for
   *  a saved-routine session — isolates each routine's draft instead
   *  of all routines sharing the synthetic dayIndex -1 slot. */
  scope: string;
  /** Invalidation epoch within a scope: the programme `weekNumber`
   *  for programme days (a stale draft can't claim the next week's
   *  session), 0 for routines (layout drift covers routine edits). */
  epoch: string | number;
  dayIndex: number;
  dayName: string;
  /** Executable exercise layout, in order: id (or name fallback) +
   *  planned set count. `setLogs`/`exerciseNotes` are positional over
   *  this layout, so any reorder/swap/resize must invalidate. */
  layout: Array<{ id: string; sets: number }>;
}

/**
 * A session's executable layout as its draft identity records it: each
 * exercise's id (its name when it has none) and planned set count. The
 * workout screen and the readers that look for a session to resume both
 * take it from here, so the two cannot fingerprint a day differently.
 */
export function draftLayout(
  exercises: readonly { exerciseId?: string; name: string; sets: number }[]
): DraftIdentityParts["layout"] {
  return exercises.map((ex) => ({
    id: ex.exerciseId || ex.name,
    sets: ex.sets,
  }));
}

/**
 * Deterministic identity for the session a draft belongs to. Plain
 * readable string (not a hash) — trivially small for ≤~15 exercises
 * and debuggable straight out of localStorage.
 */
export function computeDraftIdentity(parts: DraftIdentityParts): string {
  return [
    "v1",
    parts.scope,
    `e${parts.epoch}`,
    `d${parts.dayIndex}`,
    parts.dayName,
    parts.layout.map((l) => `${l.id}x${l.sets}`).join(","),
  ].join("|");
}

/** The scope an identity was computed with (`computeDraftIdentity`), or
 *  null for one in no form this version writes. */
export function draftIdentityScope(identity: string): string | null {
  const [version, scope] = identity.split("|");
  return version === "v1" && scope ? scope : null;
}

function writeDraftAt(key: string, draft: WorkoutDraft): boolean {
  return writeJson(key, draft);
}

/**
 * Read + validate a draft at an exact key. Drops it if malformed (no
 * identity or completion ids: never safe to restore) or expired.
 */
function readDraftAt(key: string): WorkoutDraft | null {
  const raw = readString(key);
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<WorkoutDraft>;
    if (
      !parsed ||
      typeof parsed.savedAt !== "number" ||
      typeof parsed.dayIndex !== "number" ||
      !isNonEmptyString(parsed.identity) ||
      !isNonEmptyString(parsed.completionId) ||
      !isNonEmptyString(parsed.completionCommandId)
    ) {
      remove(key);
      return null;
    }
    if (!parsed.completionPending && Date.now() - parsed.savedAt > MAX_AGE_MS) {
      remove(key);
      return null;
    }
    return parsed as WorkoutDraft;
  } catch {
    return null;
  }
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.length > 0;
}

/** Keep only the MAX_DRAFTS_PER_USER newest drafts for a uid. */
function pruneUserDrafts(uid: string): void {
  const drafts: Array<{ key: string; savedAt: number }> = [];
  // Newest storage entry first: on equal savedAt (saves inside one
  // millisecond) the later-written draft must survive the cap.
  for (const key of keysWithPrefix(userKeyPrefix(uid)).reverse()) {
    const draft = readDraftAt(key);
    if (draft && !draft.completionPending)
      drafts.push({ key, savedAt: draft.savedAt });
  }
  drafts
    .sort((a, b) => b.savedAt - a.savedAt)
    .slice(MAX_DRAFTS_PER_USER)
    .forEach((d) => remove(d.key));
}

/**
 * Non-hook clear of every workout draft for a uid. Used by the sign-out path
 * to wipe the outgoing user's in-flight drafts before the next account signs
 * in. Best-effort; never throws.
 */
export function clearWorkoutDraft(uid: string): void {
  if (!uid) return;
  for (const key of keysWithPrefix(userKeyPrefix(uid))) remove(key);
}

/** Removes one unfinished workout from this phone, by its identity: the
 *  person said to, from another workout's screen. */
export function removeWorkoutDraft(uid: string, identity: string): void {
  const key = storageKey(uid, identity);
  if (!readDraftAt(key)?.completionPending) remove(key);
}

/**
 * Every workout under way on this phone for a uid, newest first: each
 * draft that has not expired and is not a finished session waiting for
 * the server. Read by the screens outside the workout that offer it back
 * (`useSessionsInFlight`); which of them can still be resumed is the
 * reader's question, answered by matching identities.
 */
export function listWorkoutDrafts(uid: string): WorkoutDraft[] {
  if (!uid) return [];
  const drafts: WorkoutDraft[] = [];
  for (const key of keysWithPrefix(userKeyPrefix(uid))) {
    const draft = readDraftAt(key);
    if (draft && !draft.completionPending) drafts.push(draft);
  }
  return drafts.sort((a, b) => b.savedAt - a.savedAt);
}

/**
 * The workout drafts stored for a uid, as one string that changes when any
 * of them does. For telling whether `listWorkoutDrafts` would answer
 * differently, without parsing them.
 */
export function workoutDraftsSignature(uid: string): string {
  return keysWithPrefix(userKeyPrefix(uid))
    .sort()
    .map((key) => `${key}=${readString(key) ?? ""}`)
    .join("\n");
}

/** Retire a server-acknowledged completion even after the user changes week. */
export function clearCompletedWorkoutDraft(
  uid: string,
  completionId: string
): void {
  if (!uid || !completionId) return;
  for (const key of keysWithPrefix(userKeyPrefix(uid))) {
    const draft = readDraftAt(key);
    if (draft?.completionPending && draft.completionId === completionId)
      remove(key);
  }
}

export function useWorkoutDraft(
  uid: string | undefined,
  dayIndex: number,
  identity: string
) {
  const key = uid ? storageKey(uid, identity) : null;

  const load = useCallback((): WorkoutDraft | null => {
    if (!uid || !key) return null;
    const draft = readDraftAt(key);
    if (!draft) return null;
    // The key already encodes (uid, identity); a defensive re-check.
    if (draft.dayIndex === dayIndex && draft.identity === identity)
      return draft;
    remove(key);
    return null;
  }, [uid, key, dayIndex, identity]);

  const save = useCallback(
    (draft: Omit<WorkoutDraft, "savedAt" | "identity">) => {
      if (!uid || !key) return false;
      const existing = readDraftAt(key);
      if (
        existing?.completionPending &&
        existing.completionId !== draft.completionId
      )
        return false;
      const stored = writeDraftAt(key, {
        ...draft,
        identity,
        savedAt: Date.now(),
      });
      // Overwriting an existing key cannot raise the per-user count past the cap.
      if (!existing && stored) pruneUserDrafts(uid);
      return stored;
    },
    [uid, key, identity]
  );

  const clear = useCallback(
    (completionId?: string) => {
      if (!uid || !key) return;
      const existing = readDraftAt(key);
      if (completionId && existing && existing.completionId !== completionId)
        return;
      remove(key);
    },
    [uid, key]
  );

  return { load, save, clear };
}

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
 * elapsed). Keyed per uid (one draft per user; dayIndex is checked at
 * read time, not part of the key) so account B on a shared device never
 * inherits account A's in-flight workout — a cross-account
 * leak the pre-scoping global key allowed. The legacy un-scoped key is
 * dropped on first read (mirrors offlineQueue.ts PR #820: there's no
 * safe way to attribute a pre-scoping draft to a uid retroactively, so
 * better to discard than to risk surfacing it under the wrong account).
 *
 * LIFT-01 (session identity): a draft additionally carries a
 * deterministic identity string derived from the workout's scope
 * (programme vs a specific saved routine), epoch (programme week
 * number), day metadata, and the executable exercise layout. `load()`
 * only offers a draft whose identity matches the session being opened.
 * Pre-identity `setLogs`/`exerciseNotes` are POSITIONAL over
 * `day.exercises`, so a draft restored onto a rebuilt/customised
 * programme day, a new programme week, or a different saved routine
 * (they all shared synthetic dayIndex -1) silently landed old
 * weights/reps/notes on the wrong exercises. Identified drafts that
 * don't match are left in place (they belong to their own surface,
 * e.g. another day's in-flight session); legacy drafts with no
 * identity are dropped on read — their layout provenance is unknown,
 * so restoring them is never safe.
 */

// Packet 15b — V2 per-session keys. V1 was a single `tropos_workout_draft:<uid>`
// slot, so starting a second session (a different `identity`) overwrote the
// first session's recovery record. V2 keys each (uid, identity) pair, so Push
// and Pull drafts coexist. V1 is still read for a one-time migration.
const V1_STORAGE_KEY_PREFIX = "tropos_workout_draft";
const V2_STORAGE_KEY_PREFIX = "tropos_workout_draft:v2";
/** Legacy un-scoped key from before uid scoping — dropped on first read. */
const LEGACY_STORAGE_KEY = "tropos_workout_draft";

const MAX_AGE_MS = 24 * 60 * 60 * 1000;
const MAX_DRAFTS_PER_USER = 12;

function v1StorageKey(uid: string): string {
  return `${V1_STORAGE_KEY_PREFIX}:${uid}`;
}
function v2UserKeyPrefix(uid: string): string {
  return `${V2_STORAGE_KEY_PREFIX}:${encodeURIComponent(uid)}:`;
}
function v2StorageKey(uid: string, identity: string): string {
  return v2UserKeyPrefix(uid) + encodeURIComponent(identity);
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
  setLogs: DraftSetLog[][];
  exerciseNotes: Record<number, string>;
  elapsedSeconds: number;
  currentExIndex: number;
  savedAt: number;
  /** LIFT-01 session identity — see `computeDraftIdentity`. Drafts
   *  written before identity existed lack this field and are dropped
   *  on read. */
  identity: string;
  /** Stable idempotency key for this session's completion (packet 15).
   *  Drives the deterministic workout doc id so a retried/resumed Finish
   *  targets the SAME workout instead of appending a duplicate. Repaired
   *  once (and persisted) if a pre-packet-15 draft is resumed. */
  completionId: string;
  /** Stable idempotency key for packet 18's program-command receipt. A retry
   *  or outbox replay must reuse this so one lost callable response cannot mint
   *  a second receipt. Defaults to `completionId` when repairing an older
   *  draft. */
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
}

/**
 * Mint a session-stable workout completion id. Used when a fresh session
 * starts (or a legacy draft without one is resumed). crypto.randomUUID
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
 * Read + validate a draft at an exact key. Drops it if malformed, identity-
 * less (positional provenance unknown → never safe to restore), or expired.
 * Repairs a pre-packet-15 draft missing `completionId` once (mint + persist)
 * so a resumed session keeps a stable idempotency key across remounts.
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
      typeof parsed.identity !== "string" ||
      parsed.identity.length === 0
    ) {
      remove(key);
      return null;
    }
    if (!parsed.completionPending && Date.now() - parsed.savedAt > MAX_AGE_MS) {
      remove(key);
      return null;
    }
    const completionId =
      typeof parsed.completionId === "string" && parsed.completionId.length > 0
        ? parsed.completionId
        : createWorkoutCompletionId();
    // Packet 18's command receipt needs a session-stable key too. Reuse the
    // completion id when repairing an older draft so a retry after a lost
    // callable response cannot mint a second receipt.
    const completionCommandId =
      typeof parsed.completionCommandId === "string" &&
      parsed.completionCommandId.length > 0
        ? parsed.completionCommandId
        : completionId;
    if (
      parsed.completionId === completionId &&
      parsed.completionCommandId === completionCommandId
    ) {
      return parsed as WorkoutDraft;
    }
    // Persist the repaired ids so a later remount doesn't mint different ones
    // and defeat retry idempotency.
    const repaired: WorkoutDraft = {
      ...(parsed as WorkoutDraft),
      completionId,
      completionCommandId,
    };
    writeDraftAt(key, repaired);
    return repaired;
  } catch {
    return null;
  }
}

/** Keep only the MAX_DRAFTS_PER_USER newest V2 drafts for a uid. */
function pruneUserDrafts(uid: string): void {
  const drafts: Array<{ key: string; savedAt: number }> = [];
  // Newest storage entry first: on equal savedAt (saves inside one
  // millisecond) the later-written draft must survive the cap.
  for (const key of keysWithPrefix(v2UserKeyPrefix(uid)).reverse()) {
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
 * in. Sweeps all V2 keys for the uid plus the legacy V1 / un-scoped keys.
 * Best-effort; never throws.
 */
export function clearWorkoutDraft(uid: string): void {
  if (!uid) return;
  for (const key of keysWithPrefix(v2UserKeyPrefix(uid))) remove(key);
  remove(v1StorageKey(uid));
  remove(LEGACY_STORAGE_KEY);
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
  for (const key of keysWithPrefix(v2UserKeyPrefix(uid))) {
    const draft = readDraftAt(key);
    if (draft && !draft.completionPending) drafts.push(draft);
  }
  return drafts.sort((a, b) => b.savedAt - a.savedAt);
}

/** Retire a server-acknowledged completion even after the user changes week. */
export function clearCompletedWorkoutDraft(
  uid: string,
  completionId: string
): void {
  if (!uid || !completionId) return;
  for (const key of keysWithPrefix(v2UserKeyPrefix(uid))) {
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
  const key = uid ? v2StorageKey(uid, identity) : null;

  const load = useCallback((): WorkoutDraft | null => {
    if (!uid || !key) return null;
    // Drop the pre-scoping global draft on first read.
    remove(LEGACY_STORAGE_KEY);

    const v2 = readDraftAt(key);
    if (v2) {
      // The key already encodes (uid, identity); a defensive re-check.
      if (v2.dayIndex === dayIndex && v2.identity === identity) return v2;
      remove(key);
      return null;
    }

    // No V2 record yet — migrate a matching V1 single-slot draft exactly once.
    // A V1 record for a DIFFERENT surface stays put (its surface migrates it);
    // an identity-less V1 is dropped by readDraftAt (positional provenance
    // unknown → never safe to restore).
    const oldKey = v1StorageKey(uid);
    const v1 = readDraftAt(oldKey);
    if (!v1 || v1.identity !== identity || v1.dayIndex !== dayIndex) {
      return null;
    }
    writeDraftAt(key, v1);
    remove(oldKey);
    pruneUserDrafts(uid);
    return v1;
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
      // Also clear a matching V1 key so a not-yet-migrated slot can't resurface.
      const oldKey = v1StorageKey(uid);
      const v1 = readDraftAt(oldKey);
      if (v1 && v1.identity === identity && v1.dayIndex === dayIndex) {
        remove(oldKey);
      }
    },
    [uid, key, dayIndex, identity]
  );

  return { load, save, clear };
}

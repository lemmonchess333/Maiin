/**
 * Lightweight routine watcher & external-load redaction helpers.
 *
 * Kept separate from `savedRoutines.ts` (which imports `postedExercises` from
 * `liftPost.ts` → `exercises.ts` + `formArtCutouts.ts`, ~154.5 KB) so root
 * chrome (`Layout` → `ActiveSessionMiniBar` → `useSessionsInFlight`) can watch
 * an active routine draft without pulling the exercise catalogue onto every
 * signed-in page.
 */

import { doc, onSnapshot, type Timestamp } from "firebase/firestore";
import { db } from "@/lib/firebase";

export interface SavedRoutineExercise {
  /** Display name e.g. "Bench Press" — denormalised from the source. */
  name: string;
  /** Maps back into src/lib/exercises for category / icon lookup when
   *  PR 4.1 wires the runnable workout flow. May be missing on very
   *  old activities posted before the structured payload — caller
   *  treats the routine as freeform in that case. */
  exerciseId?: string;
  /** Plain-text recap from the source activity, used for compact
   *  preview rendering on Program.tsx so we don't have to recompute. */
  summary: string;
  setCount: number;
  targetReps: number;
  targetWeightKg: number;
}

export interface SavedRoutine {
  id: string;
  /** User-chosen name (defaults to the source workout name). */
  name: string;
  /** Original activity doc id, kept for "go to source post" links. Absent
   *  on a routine saved from the person's own workout that was never
   *  posted. */
  sourceActivityId?: string;
  sourceAuthorId: string;
  sourceAuthorName: string;
  /** Optional — original workout's display name on the activity card. */
  sourceWorkoutName?: string;
  exercises: SavedRoutineExercise[];
  /** Server timestamp; serialized via firestore Timestamp on read. */
  createdAt?: Timestamp;
}

/**
 * Structure-only external saves (ROUTINE-EXCHANGE privacy contract).
 *
 * The locked share contract is "routine blueprint with personal working
 * weights hidden by default": when a member saves ANOTHER member's workout,
 * the copy they receive is the structure (order, sets, reps) — never the
 * source member's working loads. The recipient's own history sets their
 * weights from there, exactly like the curated blueprint library
 * (`blueprintToRoutineInput` blanks `targetWeightKg`). Saving your OWN
 * workout keeps your own loads — they're yours.
 *
 * `isExternalRoutineSource` is the single ownership predicate; redaction is
 * applied BOTH at write time (`saveRoutine`) and at read time
 * (`listSavedRoutines` / `getSavedRoutine`) so routines saved before this
 * shipped are served structure-only too — a read adapter, not a risky
 * background migration.
 */
export function isExternalRoutineSource(
  uid: string,
  sourceAuthorId: string | undefined
): boolean {
  return !!sourceAuthorId && sourceAuthorId !== uid;
}

/** Strip the weight from a summary recap. Summaries with no weight token
 *  pass through untouched (blueprint summaries carry cues — "3×1 (45s
 *  holds)" — that a rebuild would destroy). Weight-bearing structured
 *  entries rebuild as "sets × reps"; one with no figures behind it
 *  ("5×5×100kg", "5 × 100 kg × 5") has the weight token removed. */
function redactedSummary(ex: SavedRoutineExercise): string {
  const summary = ex.summary || "";
  if (!/\d+(?:\.\d+)?\s*kg/i.test(summary)) return summary;
  if (ex.setCount > 0 && ex.targetReps > 0) {
    return `${ex.setCount} × ${ex.targetReps}`;
  }
  return summary.replace(/\s*×\s*\d+(?:\.\d+)?\s*kg/gi, "").trim();
}

export function redactExternalRoutineExercises(
  uid: string,
  sourceAuthorId: string | undefined,
  exercises: SavedRoutineExercise[]
): SavedRoutineExercise[] {
  if (!isExternalRoutineSource(uid, sourceAuthorId)) return exercises;
  return exercises.map((ex) => ({
    ...ex,
    summary: redactedSummary(ex),
    targetWeightKg: 0,
  }));
}

/** A routine as it is served: an external source's loads redacted. */
export function servedRoutine(
  uid: string,
  id: string,
  data: Omit<SavedRoutine, "id">
): SavedRoutine {
  return {
    id,
    ...data,
    exercises: redactExternalRoutineExercises(
      uid,
      data.sourceAuthorId,
      data.exercises || []
    ),
  };
}

/**
 * Follow one routine as its document is now, served as `getSavedRoutine`
 * serves it: `onChange` gets the routine, or null while it is gone or
 * cannot be read. Returns the way to stop following it.
 */
export function watchSavedRoutine(
  uid: string,
  routineId: string,
  onChange: (routine: SavedRoutine | null) => void
): () => void {
  return onSnapshot(
    doc(db, "users", uid, "savedRoutines", routineId),
    (snap) =>
      onChange(
        snap.exists()
          ? servedRoutine(uid, snap.id, snap.data() as Omit<SavedRoutine, "id">)
          : null
      ),
    () => onChange(null)
  );
}

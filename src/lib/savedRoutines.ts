/**
 * Saved routines (PR 4 — "Save as routine" / copy-this-workout).
 *
 * Lets users save a workout they see in the social feed as a reusable
 * routine on their own profile. Storage is per-user, owner-only:
 *   users/{uid}/savedRoutines/{routineId}
 *
 * Source-of-truth fields are denormalised at save time. If the original
 * activity is later edited or deleted, the saved routine doesn't drift —
 * it's a snapshot, not a pointer.
 *
 * The "run this routine" path lives in src/pages/Routine.tsx (PR 4.1)
 * and reuses the existing WorkoutSession component with a synthetic
 * dayIndex (-1) so saved-routine sessions don't collide with program
 * day drafts.
 */

import {
  collection,
  doc,
  getDoc,
  getDocs,
  orderBy,
  query,
  serverTimestamp,
} from "firebase/firestore";
import {
  deleteDocGuarded,
  setDocGuarded,
  updateDocGuarded,
} from "@/lib/firestoreWrite";
import { settleWrite } from "@/lib/settleWrite";
import { db } from "@/lib/firebase";
import { postedExercises } from "@/lib/liftPost";
import type { WorkoutExercise } from "@/lib/savedWorkouts";
import {
  isExternalRoutineSource,
  redactExternalRoutineExercises,
  servedRoutine,
  watchSavedRoutine,
  type SavedRoutine,
  type SavedRoutineExercise,
} from "@/lib/savedRoutineWatch";

export {
  isExternalRoutineSource,
  redactExternalRoutineExercises,
  watchSavedRoutine,
  type SavedRoutine,
  type SavedRoutineExercise,
};

export interface SaveRoutineInput {
  name: string;
  sourceActivityId?: string;
  sourceAuthorId: string;
  sourceAuthorName: string;
  sourceWorkoutName?: string;
  exercises: SavedRoutineExercise[];
}

export async function saveRoutine(
  uid: string,
  input: SaveRoutineInput
): Promise<string> {
  const ref = doc(collection(db, "users", uid, "savedRoutines"));
  await settleWrite(
    setDocGuarded(ref, {
      name: input.name,
      ...(input.sourceActivityId
        ? { sourceActivityId: input.sourceActivityId }
        : {}),
      sourceAuthorId: input.sourceAuthorId,
      sourceAuthorName: input.sourceAuthorName,
      ...(input.sourceWorkoutName
        ? { sourceWorkoutName: input.sourceWorkoutName }
        : {}),
      exercises: redactExternalRoutineExercises(
        uid,
        input.sourceAuthorId,
        input.exercises
      ),
      createdAt: serverTimestamp(),
    }),
    { label: "savedRoutines.save" }
  );
  return ref.id;
}

export async function listSavedRoutines(uid: string): Promise<SavedRoutine[]> {
  const snap = await getDocs(
    query(
      collection(db, "users", uid, "savedRoutines"),
      orderBy("createdAt", "desc")
    )
  );
  return snap.docs.map((d) =>
    servedRoutine(uid, d.id, d.data() as Omit<SavedRoutine, "id">)
  );
}

export async function deleteSavedRoutine(
  uid: string,
  routineId: string
): Promise<void> {
  await settleWrite(
    deleteDocGuarded(doc(db, "users", uid, "savedRoutines", routineId)),
    { label: "savedRoutines.delete" }
  );
}

/**
 * Put a routine back exactly as it was — same id, same fields — so the
 * Undo on a removal restores the row the user saw and any /routine/:id
 * link to it keeps working. The exercises are written as loaded (already
 * redacted for an external source), so no second redaction pass runs.
 */
export async function restoreSavedRoutine(
  uid: string,
  routine: SavedRoutine
): Promise<void> {
  const { id, createdAt, ...fields } = routine;
  await settleWrite(
    setDocGuarded(doc(db, "users", uid, "savedRoutines", id), {
      ...fields,
      createdAt: createdAt ?? serverTimestamp(),
    }),
    { label: "savedRoutines.restore" }
  );
}

export async function getSavedRoutine(
  uid: string,
  routineId: string
): Promise<SavedRoutine | null> {
  const snap = await getDoc(doc(db, "users", uid, "savedRoutines", routineId));
  if (!snap.exists()) return null;
  return servedRoutine(uid, snap.id, snap.data() as Omit<SavedRoutine, "id">);
}

/**
 * A saved workout's exercises as a routine: what was done, in the shape a
 * lift post lists them (`postedExercises`), so a routine saved from your
 * own workout matches one saved from its post. Warm-ups are not the
 * session's work and are left out; an exercise with no working set done
 * is left out as the post leaves it out.
 */
export function workoutExercisesToRoutine(
  exercises: readonly WorkoutExercise[]
): SavedRoutineExercise[] {
  return activityExercisesToRoutine(
    postedExercises(
      exercises.map((ex) => ({
        ...ex,
        sets: (ex.sets ?? []).filter((set) => set.type !== "warmup"),
      }))
    )
  );
}

/**
 * Map an activity's `exercises` array (as written by useProgram) into
 * the SavedRoutineExercise shape. Tolerates two payload shapes:
 *   - PR 4+ payload: structured fields + summary
 *   - Pre-PR 4 payload: just `{ name, summary }` — setCount/reps/weight
 *     fall back to 0 and exerciseId is absent. The routine still saves
 *     and is viewable, but PR 4.1 will surface "freeform" routines
 *     differently from structured ones.
 */
export function activityExercisesToRoutine(
  raw: unknown
): SavedRoutineExercise[] {
  if (!Array.isArray(raw)) return [];
  return raw.map((ex) => {
    const e = ex as {
      name?: string;
      exerciseId?: string;
      summary?: string;
      setCount?: number;
      targetReps?: number;
      targetWeightKg?: number;
    };
    return {
      name: e.name || "Exercise",
      ...(e.exerciseId ? { exerciseId: e.exerciseId } : {}),
      summary: e.summary || "",
      setCount: typeof e.setCount === "number" ? e.setCount : 0,
      targetReps: typeof e.targetReps === "number" ? e.targetReps : 0,
      targetWeightKg:
        typeof e.targetWeightKg === "number" ? e.targetWeightKg : 0,
    };
  });
}

/**
 * Update a saved routine's name and exercise list. Once the user edits their
 * own routine (or syncs it from their own completed session), mark
 * `sourceAuthorId: uid` so their own target weights are preserved on reload
 * instead of being treated as an external member's redacted copy.
 */
export async function updateSavedRoutine(
  uid: string,
  routineId: string,
  patch: {
    name: string;
    exercises: SavedRoutineExercise[];
  }
): Promise<void> {
  await settleWrite(
    updateDocGuarded(doc(db, "users", uid, "savedRoutines", routineId), {
      name: patch.name,
      exercises: patch.exercises,
      sourceAuthorId: uid,
      updatedAt: serverTimestamp(),
    }),
    { label: "savedRoutines.update" }
  );
}

export interface RoutineDiffResult {
  changed: boolean;
  updatedExercises: SavedRoutineExercise[];
  summary: string;
}

/**
 * Compare a completed routine session's working sets against the saved
 * routine blueprint. Returns `changed: true` with the rebuilt exercise list
 * when exercises were added, removed, reordered, or completed with different
 * working set counts, reps, or weights.
 */
export function diffCompletedRoutine(
  saved: readonly SavedRoutineExercise[],
  ran: readonly { name: string; exerciseId?: string }[],
  setLogs: readonly (readonly {
    weight: number;
    reps: number;
    completed: boolean;
    type?: string;
  }[])[]
): RoutineDiffResult {
  const workoutRows: WorkoutExercise[] = ran.map((ex, i) => ({
    exerciseId: ex.exerciseId ?? "",
    exerciseName: ex.name,
    category: "Other",
    caloriesBurned: 0,
    sets: (setLogs[i] ?? [])
      .filter((s) => s.completed && s.type !== "warmup")
      .map((s, idx) => ({
        setNumber: idx + 1,
        weightKg: s.weight,
        reps: s.reps,
        ...(s.type ? { type: s.type } : {}),
      })),
  }));
  const updatedExercises = workoutExercisesToRoutine(workoutRows);
  if (updatedExercises.length === 0) {
    return { changed: false, updatedExercises: [], summary: "" };
  }

  let changedCount = 0;
  const lengthChanged = updatedExercises.length !== saved.length;
  const maxLen = Math.max(updatedExercises.length, saved.length);
  for (let i = 0; i < maxLen; i += 1) {
    const a = saved[i];
    const b = updatedExercises[i];
    if (!a || !b) {
      changedCount += 1;
      continue;
    }
    const sameIdentity =
      a.exerciseId && b.exerciseId
        ? a.exerciseId === b.exerciseId
        : a.name.trim().toLowerCase() === b.name.trim().toLowerCase();
    const sameTargets =
      a.setCount === b.setCount &&
      a.targetReps === b.targetReps &&
      Math.abs((a.targetWeightKg || 0) - (b.targetWeightKg || 0)) <= 0.01;
    if (!sameIdentity || !sameTargets) {
      changedCount += 1;
    }
  }

  if (!lengthChanged && changedCount === 0) {
    return { changed: false, updatedExercises, summary: "" };
  }

  const summary = lengthChanged
    ? `Now ${updatedExercises.length} ${updatedExercises.length === 1 ? "exercise" : "exercises"} (was ${saved.length}).`
    : `${changedCount} ${changedCount === 1 ? "exercise" : "exercises"} updated from what you lifted today.`;
  return { changed: true, updatedExercises, summary };
}

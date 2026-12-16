/**
 * The sets of a saved workout that were new bests (Mob2 call 1, lifting
 * finding 8). The finish screen lists a session's new bests and the set
 * table marks them in gold, but nothing about them is stored on the
 * workout, so its page had no way to say which sets they were.
 *
 * They are worked out again from the history, by the rule the session
 * used (`sessionRecords`): the workouts before this one give each
 * exercise's best by rep range and how many sessions trained it, and a
 * set is a new best when it beats the exercise's best so far, counting
 * the sets before it in this workout, once the exercise has three
 * sessions behind it (`checkSetPR`). Warm-ups and timed holds are never
 * bests. "Before" is by the day the workout started, then by when it was
 * saved, so two sessions on one day are in the order they were done.
 *
 * Read-side only: the stored best-lift map (`liftRecordsStore`) is the
 * state after every session, not before this one, so it cannot answer.
 */
import { isSetEligibleForStrengthPr } from "@/features/program/sessionSetPolicy";
import { fetchSavedWorkouts, type Workout } from "./savedWorkouts";
import { buildPRMap, checkSetPR, recordSetBest } from "./prTracking";

/** A saved workout's sets as its page lists them: every set but the
 *  warm-ups, in order. */
export function listedSets(
  exercise: Workout["exercises"][number]
): Workout["exercises"][number]["sets"] {
  return (exercise.sets ?? []).filter((set) => set.type !== "warmup");
}

/** The saved workouts up to a day, every one before it included. */
const historyTo = (uid: string, until: string) =>
  fetchSavedWorkouts(uid, { since: "1970-01-01", until });

const savedAt = (workout: Pick<Workout, "createdAt">) =>
  workout.createdAt?.toMillis?.() ?? 0;

/** Whether `other` came before `workout`. */
function before(other: Workout, workout: Workout): boolean {
  if (other.date !== workout.date) return other.date < workout.date;
  return savedAt(other) < savedAt(workout);
}

/**
 * Each exercise's new-best sets, by the exercise's place in the workout
 * and each set's place among its listed sets (`listedSets`). An exercise
 * with none is absent.
 */
export function workoutBests(
  workout: Workout,
  history: readonly Workout[]
): Map<number, Set<number>> {
  const earlier = history.filter(
    (other) => other.id !== workout.id && before(other, workout)
  );
  let map = buildPRMap(earlier);
  const counts: Record<string, number> = {};
  for (const other of earlier)
    for (const name of new Set(
      other.exercises
        .filter((ex) => (ex.sets ?? []).length > 0)
        .map((ex) => ex.exerciseName)
    ))
      counts[name] = (counts[name] ?? 0) + 1;

  const bests = new Map<number, Set<number>>();
  workout.exercises.forEach((exercise, exIdx) => {
    const name = exercise.exerciseName;
    listedSets(exercise).forEach((set, setIdx) => {
      const type = set.type ?? "working";
      if (!isSetEligibleForStrengthPr(type, exercise.repUnit)) return;
      const weight = set.weightKg;
      const reps = set.reps;
      if (!(weight > 0) || !(reps > 0)) return;
      if (checkSetPR(name, weight, reps, map, counts, 3)?.kind === "best") {
        const marked = bests.get(exIdx) ?? new Set<number>();
        marked.add(setIdx);
        bests.set(exIdx, marked);
      }
      map = recordSetBest(map, name, { weight, reps, date: workout.date });
    });
  });
  return bests;
}

/** Pure single-pass computation of which target workouts set a new best
 *  given the full history up to their newest date. Chronological buckets
 *  grouped by (date, savedAt) preserve exact `before(other, workout)`
 *  semantics while avoiding O(V × H × E) repeated PR-map rebuilds. */
export function computeWorkoutsWithBests(
  workouts: readonly Workout[],
  history: readonly Workout[]
): Set<string> {
  if (workouts.length === 0) return new Set();
  const targetById = new Map<string, Workout>();
  for (const w of workouts) targetById.set(w.id, w);

  const byId = new Map<string, Workout>();
  for (const h of history) byId.set(h.id, h);
  for (const w of workouts) {
    if (!byId.has(w.id)) byId.set(w.id, w);
  }

  const chronological = [...byId.values()].sort((a, b) => {
    if (a.date !== b.date) return a.date < b.date ? -1 : 1;
    return savedAt(a) - savedAt(b);
  });

  let map = buildPRMap([]);
  const counts: Record<string, number> = {};
  const winners = new Set<string>();

  let i = 0;
  while (i < chronological.length) {
    const bucketDate = chronological[i].date;
    const bucketSavedAt = savedAt(chronological[i]);
    let end = i + 1;
    while (
      end < chronological.length &&
      chronological[end].date === bucketDate &&
      savedAt(chronological[end]) === bucketSavedAt
    ) {
      end += 1;
    }

    // Evaluate any target workouts in this timestamp bucket against the
    // PR map & session counts strictly BEFORE this bucket.
    for (let j = i; j < end; j += 1) {
      const target = targetById.get(chronological[j].id);
      if (!target) continue;
      let localMap = map;
      let foundBest = false;
      for (const exercise of target.exercises) {
        const name = exercise.exerciseName;
        for (const set of listedSets(exercise)) {
          const type = set.type ?? "working";
          if (!isSetEligibleForStrengthPr(type, exercise.repUnit)) continue;
          const weight = set.weightKg;
          const reps = set.reps;
          if (!(weight > 0) || !(reps > 0)) continue;
          if (
            checkSetPR(name, weight, reps, localMap, counts, 3)?.kind === "best"
          ) {
            foundBest = true;
            break;
          }
          localMap = recordSetBest(localMap, name, {
            weight,
            reps,
            date: target.date,
          });
        }
        if (foundBest) break;
      }
      if (foundBest) winners.add(target.id);
    }

    // Fold every workout in this bucket into the running history for later buckets.
    for (let j = i; j < end; j += 1) {
      const other = chronological[j];
      if (!byId.has(other.id)) continue;
      const seenNames = new Set<string>();
      for (const exercise of other.exercises) {
        const sets = exercise.sets ?? [];
        if (sets.length > 0) seenNames.add(exercise.exerciseName);
        if (exercise.repUnit === "seconds") continue;
        for (const set of sets) {
          const type = set.type ?? "working";
          if (!isSetEligibleForStrengthPr(type, exercise.repUnit)) continue;
          if (
            Number.isFinite(set.weightKg) &&
            set.weightKg > 0 &&
            Number.isFinite(set.reps) &&
            set.reps > 0
          ) {
            map = recordSetBest(map, exercise.exerciseName, {
              weight: set.weightKg,
              reps: set.reps,
              date: other.date,
            });
          }
        }
      }
      for (const name of seenNames) {
        counts[name] = (counts[name] ?? 0) + 1;
      }
    }

    i = end;
  }

  return winners;
}

/** Which of these saved workouts set a new best, from one read of the
 *  history up to the newest of them (All sessions' PR marks). */
export async function workoutsWithBests(
  uid: string,
  workouts: readonly Workout[]
): Promise<Set<string>> {
  const newest = workouts.reduce((day, w) => (w.date > day ? w.date : day), "");
  if (!newest) return new Set();
  const history = await historyTo(uid, newest);
  return computeWorkoutsWithBests(workouts, history);
}

export interface WorkoutExerciseComparison {
  /** Top working set in this workout vs the most recent earlier workout. */
  currentTopWeightKg: number;
  currentTopReps: number;
  previousTopWeightKg: number;
  previousTopReps: number;
  timed: boolean;
  /** Bar fill percentages (0..100) comparing top-set performance. */
  currentPct: number;
  previousPct: number;
  /** Weight or rep delta vs previous session (e.g. weightDeltaKg > 0). */
  weightDeltaKg: number;
  repsDelta: number;
}

function normalizeExerciseKey(name: string, id?: string): string {
  return (id || name).trim().toLowerCase();
}

function topWorkingSet(
  exercise: Workout["exercises"][number]
): { weightKg: number; reps: number; score: number } | null {
  const timed = exercise.repUnit === "seconds";
  let best: { weightKg: number; reps: number; score: number } | null = null;
  for (const set of listedSets(exercise)) {
    const reps = Math.max(0, set.reps || 0);
    const weightKg = Math.max(0, set.weightKg || 0);
    if (reps <= 0) continue;
    const score = timed ? reps : weightKg > 0 ? weightKg * reps : reps;
    if (!best || score > best.score) {
      best = { weightKg, reps, score };
    }
  }
  return best;
}

/**
 * For each exercise in `workout`, compare its top working set against the
 * most recent earlier workout that included that exercise.
 */
export function workoutExerciseComparisons(
  workout: Workout,
  history: readonly Workout[]
): Map<number, WorkoutExerciseComparison> {
  const earlier = history
    .filter((other) => other.id !== workout.id && before(other, workout))
    .sort((a, b) => {
      if (a.date !== b.date) return b.date.localeCompare(a.date);
      return savedAt(b) - savedAt(a);
    });

  const prevByKey = new Map<
    string,
    { weightKg: number; reps: number; score: number }
  >();
  for (const other of earlier) {
    for (const ex of other.exercises ?? []) {
      const idKey = ex.exerciseId
        ? normalizeExerciseKey(ex.exerciseName, ex.exerciseId)
        : null;
      const nameKey = normalizeExerciseKey(ex.exerciseName);
      if (
        (idKey && prevByKey.has(idKey)) ||
        (!idKey && prevByKey.has(nameKey))
      ) {
        continue;
      }
      const top = topWorkingSet(ex);
      if (!top) continue;
      if (idKey && !prevByKey.has(idKey)) prevByKey.set(idKey, top);
      if (!prevByKey.has(nameKey)) prevByKey.set(nameKey, top);
    }
  }

  const out = new Map<number, WorkoutExerciseComparison>();
  workout.exercises.forEach((exercise, idx) => {
    const current = topWorkingSet(exercise);
    if (!current) return;
    const prev =
      (exercise.exerciseId
        ? prevByKey.get(
            normalizeExerciseKey(exercise.exerciseName, exercise.exerciseId)
          )
        : undefined) ??
      prevByKey.get(normalizeExerciseKey(exercise.exerciseName));
    if (!prev || prev.score <= 0) return;

    const maxScore = Math.max(current.score, prev.score, 1);
    const currentPct = Math.max(
      18,
      Math.min(100, Math.round((current.score / maxScore) * 100))
    );
    const previousPct = Math.max(
      18,
      Math.min(100, Math.round((prev.score / maxScore) * 100))
    );

    out.set(idx, {
      currentTopWeightKg: current.weightKg,
      currentTopReps: current.reps,
      previousTopWeightKg: prev.weightKg,
      previousTopReps: prev.reps,
      timed: exercise.repUnit === "seconds",
      currentPct,
      previousPct,
      weightDeltaKg: Number((current.weightKg - prev.weightKg).toFixed(2)),
      repsDelta: current.reps - prev.reps,
    });
  });

  return out;
}

/** The new-best sets of a saved workout, from the history up to its day. */
export async function loadWorkoutBests(
  uid: string,
  workout: Workout
): Promise<Map<number, Set<number>>> {
  return workoutBests(workout, await historyTo(uid, workout.date));
}

/**
 * Both new-best sets and previous-session per-exercise comparisons from the
 * single `historyTo` Firestore read `WorkoutDetail` already makes.
 */
export async function loadWorkoutInsights(
  uid: string,
  workout: Workout
): Promise<{
  bests: Map<number, Set<number>>;
  comparisons: Map<number, WorkoutExerciseComparison>;
}> {
  const history = await historyTo(uid, workout.date);
  return {
    bests: workoutBests(workout, history),
    comparisons: workoutExerciseComparisons(workout, history),
  };
}

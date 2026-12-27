import type { Exercise } from "@/lib/exercises";
import type { Workout } from "@/lib/savedWorkouts";

/** The last exercises trained, each once, newest first. `workouts` arrive
 *  newest first; an exercise that is in no list any more (a custom one
 *  since deleted) is left out. */
export function recentExercises(
  workouts: Pick<Workout, "exercises">[],
  known: Exercise[],
  limit: number
): Exercise[] {
  const byId = new Map(known.map((exercise) => [exercise.id, exercise]));
  const recent = new Set<Exercise>();
  for (const workout of workouts)
    for (const { exerciseId } of workout.exercises) {
      const exercise = byId.get(exerciseId);
      if (exercise) recent.add(exercise);
      if (recent.size >= limit) return [...recent];
    }
  return [...recent];
}

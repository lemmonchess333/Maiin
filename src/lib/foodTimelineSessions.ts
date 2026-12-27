/**
 * Interleaves completed lifts and runs from the selected day into the Food
 * diary timeline (zero extra Firestore reads — populated from the shared
 * `useTrainingFuelData` subscription).
 */
import type { Workout } from "./savedWorkouts";
import type { SavedRun } from "./savedRuns";
import type { Meal } from "@/hooks/useMeals";
import { runTitle } from "./runLabels";

export interface TrainingTimelineSession {
  id: string;
  kind: "lift" | "run";
  /** Local day key "YYYY-MM-DD" matching Food's selectedDate. */
  date: string;
  title: string;
  /** Epoch ms for chronological ordering alongside logged meals (0 if unknown). */
  loggedAtMs: number;
  calories: number;
  durationMinutes?: number;
  /** Distance in metres (runs only). */
  distanceM?: number;
  /** Number of exercises logged (lifts only). */
  exerciseCount?: number;
  /** The lead lift, whose drawing is the row's picture (lifts only). */
  leadExerciseId?: string;
  /** Saved from a circuit, so it is drawn as one. */
  circuit?: true;
}

function timestampToMs(raw: unknown): number {
  if (!raw) return 0;
  if (raw instanceof Date) {
    const ms = raw.getTime();
    return Number.isFinite(ms) ? ms : 0;
  }
  if (typeof raw === "number") return Number.isFinite(raw) ? raw : 0;
  if (
    typeof raw === "object" &&
    "toMillis" in raw &&
    typeof (raw as { toMillis?: unknown }).toMillis === "function"
  ) {
    const ms = (raw as { toMillis: () => number }).toMillis();
    return Number.isFinite(ms) ? ms : 0;
  }
  if (
    typeof raw === "object" &&
    "toDate" in raw &&
    typeof (raw as { toDate?: unknown }).toDate === "function"
  ) {
    const date = (raw as { toDate: () => Date }).toDate();
    const ms = date instanceof Date ? date.getTime() : NaN;
    return Number.isFinite(ms) ? ms : 0;
  }
  return 0;
}

export function workoutToTimelineSession(
  workout: Workout
): TrainingTimelineSession {
  const exerciseCount = Array.isArray(workout.exercises)
    ? workout.exercises.length
    : 0;
  const lead = exerciseCount > 0 ? workout.exercises[0] : undefined;
  const leadExerciseId =
    workout.format === "circuit"
      ? undefined
      : lead?.exerciseId || lead?.exerciseName || undefined;
  const title =
    workout.format === "circuit"
      ? "Circuit workout"
      : exerciseCount > 0 && workout.exercises[0]?.exerciseName
        ? exerciseCount === 1
          ? workout.exercises[0].exerciseName
          : `Lift · ${workout.exercises[0].exerciseName}`
        : "Strength workout";
  const durationMinutes =
    typeof workout.durationMinutes === "number" &&
    Number.isFinite(workout.durationMinutes) &&
    workout.durationMinutes > 0
      ? Math.round(workout.durationMinutes)
      : undefined;
  return {
    id: workout.id,
    kind: "lift",
    date: workout.date,
    title,
    loggedAtMs: timestampToMs(workout.createdAt),
    calories:
      typeof workout.totalCalories === "number" &&
      Number.isFinite(workout.totalCalories) &&
      workout.totalCalories > 0
        ? Math.round(workout.totalCalories)
        : 0,
    ...(durationMinutes !== undefined ? { durationMinutes } : {}),
    ...(exerciseCount > 0 ? { exerciseCount } : {}),
    ...(leadExerciseId ? { leadExerciseId } : {}),
    ...(workout.format === "circuit" ? { circuit: true } : {}),
  };
}

export function runToTimelineSession(run: SavedRun): TrainingTimelineSession {
  const loggedAtMs =
    timestampToMs(run.completedAt) || timestampToMs(run.startedAt);
  const durationMinutes =
    typeof run.duration === "number" &&
    Number.isFinite(run.duration) &&
    run.duration > 0
      ? Math.max(1, Math.round(run.duration / 60))
      : undefined;
  const distanceM =
    typeof run.distance === "number" &&
    Number.isFinite(run.distance) &&
    run.distance > 0
      ? Math.round(run.distance)
      : undefined;
  return {
    id: run.id,
    kind: "run",
    date: run.day,
    /* The title the run's own page has. Built here from the stored type,
       a free run read "Freerun run". */
    title: runTitle(run),
    loggedAtMs,
    calories:
      typeof run.calories === "number" &&
      Number.isFinite(run.calories) &&
      run.calories > 0
        ? Math.round(run.calories)
        : 0,
    ...(durationMinutes !== undefined ? { durationMinutes } : {}),
    ...(distanceM !== undefined ? { distanceM } : {}),
  };
}

export function sessionsForFoodDate(
  sessions: readonly TrainingTimelineSession[],
  dateKey: string
): TrainingTimelineSession[] {
  return sessions
    .filter((s) => s.date === dateKey)
    .sort((a, b) => b.loggedAtMs - a.loggedAtMs);
}

/**
 * Calm post-session fuelling context for a completed workout/run shown inside
 * the Food timeline.
 *
 * - If a meal was logged after the session (within 3 h, or any later meal with
 *   meaningful protein/carbs), notes "Refuelled after".
 * - On today with no meal logged after the session yet, gives one concise
 *   recovery cue ("Post-lift · aim for protein" for lifts, "Post-run · top up
 *   carbs & fluids" for runs).
 * - On past days without a matching post-session meal, returns null so past
 *   days stay factual and never nag.
 */
export function sessionFuelCue(
  session: TrainingTimelineSession,
  meals: ReadonlyArray<Pick<Meal, "createdAt" | "totalProtein" | "totalCarbs">>,
  isToday: boolean
): string | null {
  if (session.loggedAtMs <= 0) {
    if (!isToday || meals.length > 0) return null;
    return session.kind === "lift"
      ? "Post-lift · aim for protein"
      : "Post-run · top up carbs & fluids";
  }

  const afterWindowEnd = session.loggedAtMs + 3 * 60 * 60 * 1000;

  const hasRefuelMeal = meals.some((meal) => {
    const ms = timestampToMs(meal.createdAt);
    if (ms <= 0 || ms < session.loggedAtMs || ms > afterWindowEnd) {
      return false;
    }
    return session.kind === "lift"
      ? (meal.totalProtein ?? 0) >= 15
      : (meal.totalCarbs ?? 0) >= 20 || (meal.totalProtein ?? 0) >= 15;
  });

  if (hasRefuelMeal) return "Refuelled after";
  if (!isToday) return null;
  return session.kind === "lift"
    ? "Post-lift · aim for protein"
    : "Post-run · top up carbs & fluids";
}

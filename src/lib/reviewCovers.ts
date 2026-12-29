import { liftPhoto, runPhoto } from "@/lib/homePhotos";
import type { SavedRun } from "@/lib/savedRuns";
import type { Workout } from "@/lib/savedWorkouts";
import { workoutTitle } from "@/lib/workoutLabels";
import { countedSessions } from "@/lib/trainingWeek";

export interface ReviewCover {
  key: string;
  sport: "lift" | "run";
  day: string;
  photo: string;
}

export function liftCover(workout: Workout): ReviewCover {
  const title = workoutTitle(workout);
  const dayType =
    /^(push|pull|legs|upper|lower)\b/i.exec(title)?.[1].toLowerCase() ?? "full";
  return {
    key: "lift:" + workout.id,
    day: workout.date,
    sport: "lift",
    photo: liftPhoto({ dayType, title }),
  };
}

export function runCover(run: SavedRun): ReviewCover {
  const kind = run.activityType;
  return {
    key: "run:" + run.id,
    day: run.day,
    sport: "run",
    photo: runPhoto(
      kind === "race" ||
        kind === "tempo" ||
        kind === "intervals" ||
        kind === "long"
        ? kind
        : "easy",
      run.day
    ),
  };
}

/** Use only saved, counted sessions in chronological order, as on the
 * review. The same workout keeps its art from the invitation to its tile.
 * A manually checked plan day can contribute to a total but has no cover. */
export function reviewCovers(
  workouts: readonly Workout[],
  runs: readonly SavedRun[]
) {
  const counted = countedSessions(workouts, runs);
  return [...counted.lifts.map(liftCover), ...counted.runs.map(runCover)]
    .sort((a, b) => a.day.localeCompare(b.day))
    .slice(0, 3);
}

/** Carry geometry only through this tap. Cancelled navigation may not
 * initialise a later review. No records, images or IDs are persisted. */
let opening: { keys: string; rects: DOMRect[] } | null = null;
export function rememberReviewStack(
  link: HTMLElement,
  covers: readonly ReviewCover[]
) {
  const rects = Array.from(
    link.querySelectorAll(".review-covers > span"),
    (card) => card.getBoundingClientRect()
  );
  if (!rects.length || rects.some((box) => !box.width || !box.height)) return;
  const frame = { keys: JSON.stringify(covers.map((c) => c.key)), rects };
  opening = frame;
  window.setTimeout(() => {
    if (opening === frame) opening = null;
  }, 2500);
}

export function reviewStackFrame(keys: string) {
  return keys === opening?.keys ? opening.rects : null;
}

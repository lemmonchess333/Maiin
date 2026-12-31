import { HOME_PHOTOS, liftPhoto, finishedRunPhoto } from "@/lib/homePhotos";
import { wholeWeeksBetween } from "@/lib/dateHelpers";
import type { SavedRun } from "@/lib/savedRuns";
import type { Workout } from "@/lib/savedWorkouts";
import { workoutTitle } from "@/lib/workoutLabels";
import { countedSessions } from "@/lib/trainingWeek";

type LiftSplit = "push" | "pull" | "legs" | "lower" | "upper" | "full";

export interface ReviewCover {
  key: string;
  sport: "lift" | "run";
  day: string;
  photo: string;
  /** Named sessions have a first choice. Unnamed workouts can rotate freely. */
  split?: LiftSplit;
}

export function liftCover(workout: Workout): ReviewCover {
  const title = workoutTitle(workout);
  const split = /^(push|pull|legs|upper|lower|full)\b/i
    .exec(title)?.[1]
    .toLowerCase() as LiftSplit | undefined;
  return {
    key: "lift:" + workout.id,
    day: workout.date,
    sport: "lift",
    photo: liftPhoto({ dayType: split ?? "full", title }),
    ...(split ? { split } : {}),
  };
}

export function runCover(run: SavedRun): ReviewCover {
  return {
    key: "run:" + run.id,
    day: run.day,
    sport: "run",
    photo: finishedRunPhoto(run.activityType, run.day),
  };
}

// Eight existing lifting photographs. The split sets share pictures with one
// another and with the four full-body choices, so include each asset once.
const liftPhotos = [
  HOME_PHOTOS.lower[0],
  HOME_PHOTOS.push[0],
  HOME_PHOTOS.legs[1],
  HOME_PHOTOS.pull[1],
  ...HOME_PHOTOS.full,
];

/** The fan shows three. Advance by a full fan each Monday, from the same
 * reference Monday as reviewPhoto, so adjacent unnamed weeks share no
 * opening photo. Only the reviewed dates and stable session keys matter. */
function weeklyLiftPhotos(day: string): string[] {
  const turn = wholeWeeksBetween("2026-01-05", day);
  const start = (3 * turn) % liftPhotos.length;
  return [...liftPhotos.slice(start), ...liftPhotos.slice(0, start)];
}

/** Assign the whole week before slicing the fan. Reserve named choices
 * first, so an earlier Workout cannot borrow a later Legs A squat. */
export function orderedReviewCovers<T extends ReviewCover>(
  covers: readonly T[]
): T[] {
  const ordered = [...covers].sort(
    (a, b) => a.day.localeCompare(b.day) || a.key.localeCompare(b.key)
  );
  if (!ordered.length) return [];
  const rotation = weeklyLiftPhotos(ordered[0].day);
  const fixed = (c: ReviewCover) => c.sport === "run" || !!c.split;
  const reserved = new Set(ordered.filter(fixed).map((c) => c.photo));
  const uses = new Map<string, number>();
  const count = (photo: string) => uses.get(photo) ?? 0;
  return ordered.map((cover) => {
    let photo = cover.photo;
    if (!fixed(cover) || uses.has(photo)) {
      const choices =
        cover.sport === "run"
          ? HOME_PHOTOS.easy
          : cover.split
            ? [...HOME_PHOTOS[cover.split], ...HOME_PHOTOS.full]
            : rotation;
      // Prefer the first unused choice. Once exhausted, cycle fairly without
      // taking a still-unseen photograph from a named session.
      photo =
        choices
          .filter((p) => !reserved.has(p) || uses.has(p))
          .sort((a, b) => count(a) - count(b))[0] ?? photo;
    }
    uses.set(photo, count(photo) + 1);
    return photo === cover.photo ? cover : { ...cover, photo };
  });
}

/** Use only saved, counted sessions in chronological order, as on the
 * review. The same workout keeps its art from the invitation to its tile.
 * A manually checked plan day can contribute to a total but has no cover. */
export function reviewCovers(
  workouts: readonly Workout[],
  runs: readonly SavedRun[]
) {
  const counted = countedSessions(workouts, runs);
  return orderedReviewCovers([
    ...counted.lifts.map(liftCover),
    ...counted.runs.map(runCover),
  ]).slice(0, 3);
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

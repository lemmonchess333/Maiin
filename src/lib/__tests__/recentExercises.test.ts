import { expect, it } from "vitest";
import { EXERCISES, type Exercise } from "../exercises";
import { recentExercises } from "../recentExercises";
import type { Workout } from "../savedWorkouts";

const workout = (...ids: string[]) =>
  ({ exercises: ids.map((exerciseId) => ({ exerciseId })) }) as Pick<
    Workout,
    "exercises"
  >;
const ids = (found: Exercise[]) => found.map((exercise) => exercise.id);

it("names each exercise once, newest first, and stops at the limit", () => {
  const workouts = [
    workout("squat", "bench-press"),
    workout("bench-press", "deadlift"),
    workout("pull-ups"),
  ];
  expect(ids(recentExercises(workouts, EXERCISES, 3))).toEqual([
    "squat",
    "bench-press",
    "deadlift",
  ]);
});

it("leaves out one that is in no list any more", () => {
  expect(
    ids(recentExercises([workout("custom-gone", "squat")], EXERCISES, 5))
  ).toEqual(["squat"]);
  expect(recentExercises([], EXERCISES, 5)).toEqual([]);
});

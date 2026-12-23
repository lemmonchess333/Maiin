import type { ProgressWorkout } from "@/lib/liftProgress";
import type { StoryInput, StoryRun } from "@/lib/progressStory";
import { addLocalDays, localDateString } from "@/lib/dateHelpers";

/** Accounts for Progress's story, in days before a fixed Wednesday. The
 *  picker is handed "today", so nothing here reads the clock. */
export const STORY_TODAY = new Date(2026, 11, 23);
export const storyDay = (daysAgo: number) =>
  localDateString(addLocalDays(STORY_TODAY, -daysAgo));

/** Days ago, from `from` down to `to`, that fall on `every` of seven. */
export const daysOn = (from: number, to: number, every: readonly number[]) =>
  Array.from({ length: from - to + 1 }, (_, i) => from - i).filter((n) =>
    every.includes(n % 7)
  );

export type Sets = readonly [name: string, kg: number, reps: number][];

export const lifted = (daysAgo: number, sets: Sets): ProgressWorkout => ({
  date: storyDay(daysAgo),
  exercises: sets.map(([exerciseName, weightKg, reps]) => ({
    exerciseId: "",
    exerciseName,
    sets: Array.from({ length: 3 }, () => ({ weightKg, reps })),
  })),
});

export function ran(
  daysAgo: number,
  km: number,
  pace: number,
  extra: Partial<StoryRun> = {}
): StoryRun {
  const completedAt = addLocalDays(STORY_TODAY, -daysAgo);
  completedAt.setHours(8, 0);
  return {
    id: `run-${daysAgo}`,
    distance: km * 1000,
    duration: km * pace,
    avgPace: pace,
    activityType: "easy",
    completedAt,
    date: storyDay(daysAgo),
    ...extra,
  };
}

export const account = (over: Partial<StoryInput> = {}): StoryInput => ({
  workouts: [],
  runs: [],
  allRunsKnown: true,
  todayKey: storyDay(0),
  weightDown: null,
  ...over,
});

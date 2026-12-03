/**
 * Names the plan once wrote for a catalogue lift, and the catalogue's name
 * for each. Injury swaps wrote their own copy of a substitute's name, which
 * had drifted from `src/lib/exercises.ts` on seven lifts ("Seated DB Press"
 * for the Dumbbell Shoulder Press), and records, session counts and the
 * exercise page are kept by name, so one lift kept two records (engine
 * audit, 30 November 2026, S5). The swap now writes the catalogue's name
 * (11b); a plan or a saved session from before reads the old one as it.
 *
 * Only the pair counts: a name is read as the catalogue's only on the lift
 * it was written for, so a lift the person named themselves stays theirs.
 * Pinned to the catalogue by `exerciseNames.test.ts`.
 */
export const RENAMED_EXERCISES: Readonly<
  Record<string, { name: string; was: readonly string[] }>
> = {
  "chest-supported-db-row": {
    name: "Chest-Supported Dumbbell Row",
    was: ["Chest-Supported DB Row"],
  },
  "barbell-step-ups": { name: "Barbell Step-Ups", was: ["Step-Up"] },
  "db-shoulder-press": {
    name: "Dumbbell Shoulder Press",
    was: ["Seated DB Press"],
  },
  "incline-db-press": {
    name: "Incline Dumbbell Press",
    was: ["Incline DB Press"],
  },
  "barbell-floor-press": { name: "Barbell Floor Press", was: ["Floor Press"] },
  "close-grip-bench": {
    name: "Close Grip Bench Press",
    was: ["Close-Grip Bench Press"],
  },
  "incline-db-curl": {
    name: "Incline Dumbbell Curl",
    was: ["Incline DB Curl"],
  },
};

/** The name a lift is kept under: the catalogue's, where `name` is one the
 *  plan once wrote for this lift; otherwise `name` as it is. */
export function catalogueName(
  exerciseId: string | undefined,
  name: string
): string {
  const renamed = exerciseId ? RENAMED_EXERCISES[exerciseId] : undefined;
  return renamed && renamed.was.includes(name) ? renamed.name : name;
}

const OLD_NAMES: ReadonlySet<string> = new Set(
  Object.values(RENAMED_EXERCISES).flatMap(({ was }) => was)
);

/** Whether `name` is one the plan once wrote for a catalogue lift. */
export function isOldExerciseName(name: string): boolean {
  return OLD_NAMES.has(name);
}

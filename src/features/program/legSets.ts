import type { WorkoutDay } from "./programTypes";
import { weeklyVolumeByMuscle, type CanonicalMuscle } from "./volumeModel";

/** The lower body's direct and indirect sets in a session (Lift13): the
 *  weight a leg day carries wherever a run follows it, in the order search
 *  (`overlapModel`) and the week's layout (`layOutWeek`, Eng1 call 3). Its
 *  own module so the week's layout, which Home and Train load, does not
 *  bring the order search with it. */
const LEGS: ReadonlySet<CanonicalMuscle> = new Set([
  "Quads",
  "Hamstrings",
  "Glutes",
] as CanonicalMuscle[]);

export function legSets(day: WorkoutDay): number {
  return weeklyVolumeByMuscle([day])
    .filter((v) => LEGS.has(v.muscle))
    .reduce((sum, v) => sum + v.sets, 0);
}

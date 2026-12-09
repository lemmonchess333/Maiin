/**
 * The person's last session of each lift, read once from their saved
 * workouts for a plan's first weights (owner, 29 November 2026): a plan
 * built, reset or rebuilt starts a lift it has no history for from these
 * before the profile's guess (`lastLoadFor`). The newest 50 workouts, as
 * Train reads them (`useWorkouts`). Undefined when they can't be read: the
 * plan then starts from the profile's guess, as it did before.
 */
import { fetchSavedWorkouts } from "@/lib/savedWorkouts";
import { logger } from "@/lib/logger";
import type { LastSetsMap } from "./carriedLoads";
import { lastSetsByExercise } from "./lastSets";

/** As many workouts as Train's own read (`useWorkouts`, "recent"). */
const RECENT_WORKOUTS = 50;

export async function fetchLastSets(
  uid: string | null | undefined
): Promise<LastSetsMap | undefined> {
  if (!uid) return undefined;
  try {
    const workouts = await fetchSavedWorkouts(uid, { latest: RECENT_WORKOUTS });
    return lastSetsByExercise(workouts);
  } catch (error) {
    logger.warn("fetchLastSets: saved workouts unread", error);
    return undefined;
  }
}

import { draftIdentityScope } from "@/hooks/useWorkoutDraft";

/**
 * A programme day's workout draft, as its name reads: the plan's week and
 * day it was kept from, and the gym it was adapted for. The peer of
 * `draftRoutineId` and `emptyWorkoutDraftSession`.
 *
 * It says where a draft belongs, not whether Resume can still open it:
 * that takes the plan as it is now (`resumableWorkout`). Its own module, so
 * a page that only asks which week a draft holds does not load the session
 * builders that answer the rest.
 */

const GYM_PREFIX = "gym:";

/** The draft scope of a day started under a Switch gym kit override, each
 *  gym with its own: the lifts are that gym's. */
export function gymDraftScope(gymProfileId: string): string {
  return GYM_PREFIX + gymProfileId;
}

export interface ProgrammeDraftPlace {
  weekNumber: number;
  dayIndex: number;
  dayName: string;
  /** The gym or travel kit the day was adapted for, or null. */
  gymProfileId: string | null;
}

/** Where a draft's name places it in the plan, or null for a routine's or
 *  an empty workout's. */
export function programmeDraftPlace(
  identity: string
): ProgrammeDraftPlace | null {
  const scope = draftIdentityScope(identity);
  const gymProfileId = scope?.startsWith(GYM_PREFIX)
    ? scope.slice(GYM_PREFIX.length)
    : null;
  if (!gymProfileId && !/^programme(:|$)/.test(scope ?? "")) return null;
  const [, , epoch, day, dayName = ""] = identity.split("|");
  const at = /^e(\d+)$/.exec(epoch ?? "");
  const on = /^d(\d+)$/.exec(day ?? "");
  return at && on
    ? {
        weekNumber: Number(at[1]),
        dayIndex: Number(on[1]),
        dayName,
        gymProfileId,
      }
    : null;
}

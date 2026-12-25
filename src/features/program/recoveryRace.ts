/**
 * Its own file because the weeks after a race read it from the engine
 * (`afterRace.ts`), and `rollingAfterRecovery.ts` reaches the profile, which
 * reaches the engine: an import there would be a circle.
 */
import type { RunPlan } from "./programTypes";

/** The race a recovery week is graded from (`scheduleRecoveryWeekV2`'s
 *  `race`): a race plan's own, or the one a goal with no race date waits
 *  on. */
export function recoveryRaceOf(
  plan: Partial<Pick<RunPlan, "raceGoal" | "recoveryRace">> | null | undefined
): { distance: string; targetDate: string } | null {
  return plan?.raceGoal ?? plan?.recoveryRace ?? null;
}

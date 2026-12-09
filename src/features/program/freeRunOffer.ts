/**
 * Which offer Train's Run tab shows a free runner, one at a time.
 *
 * Free running carried up to three offer cards under its week: the
 * 30-minute goal for someone new to running (Run9), a plan with no race
 * date (Run24 (3)) and "Set a race goal" (#975). Two of them stacked
 * for nearly everyone, and the owner asked for one at a time (28 November
 * 2026, the same clutter as two Pro prompts on one screen). Dismissing
 * one brings the next.
 *
 * The order follows what the person told the plan:
 *  - someone new to running is offered the 30-minute goal first;
 *  - someone with no race is offered a race goal before a plan with no
 *    race, unless their plan says otherwise: they set a weekly goal of
 *    their own (`nonRaceGoal`), or they are new to running and have not
 *    had the 30-minute goal, whose next step is building up, not a date;
 *  - nothing while the starter goal's Done shows, which offers the next
 *    goal itself.
 * A Tropos decision.
 */
export type FreeRunOffer = "starter" | "race-goal" | "rolling";

export function freeRunOffer({
  starterOffered,
  starterDoneShowing,
  raceGoalDismissed,
  rollingDismissed,
  hasNonRaceGoal,
  newToRunning,
}: {
  /** The 30-minute goal is on offer (`starterOffered`). */
  starterOffered: boolean;
  /** The starter goal's Done card is showing. */
  starterDoneShowing: boolean;
  raceGoalDismissed: boolean;
  rollingDismissed: boolean;
  /** The runner set a weekly goal of their own. */
  hasNonRaceGoal: boolean;
  /** Setup's answer was "new to running", and they have not had the
   *  30-minute goal: once that is done or ended, a race is their next
   *  step as it is anyone's. */
  newToRunning: boolean;
}): FreeRunOffer | null {
  if (starterDoneShowing) return null;
  if (starterOffered) return "starter";
  const order: FreeRunOffer[] =
    hasNonRaceGoal || newToRunning
      ? ["rolling", "race-goal"]
      : ["race-goal", "rolling"];
  return (
    order.find((offer) =>
      offer === "race-goal" ? !raceGoalDismissed : !rollingDismissed
    ) ?? null
  );
}

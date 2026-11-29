/** Which of Food's two Pro offers the page shows, if either. */
export type FoodProPrompt = "personal-target" | "photo-logging";

/**
 * Food's one Pro offer (owner, 28 November 2026: one Pro prompt a screen,
 * below the main content).
 *
 * Food showed two at once: the personal target card under the wheel,
 * between the page's hero and its week, and the photo logging line under
 * the composer. Where both are due, the personal target wins: it carries
 * the person's own number, the day it is ready is the moment the trial is
 * offered (whole-app grill Q71, Q87), and it is snoozed for a month after
 * "Not now". The photo line says the same thing every day, and the
 * scanner already says it where photos are taken (its photo tabs carry
 * the offer). With the card snoozed or not due, the line takes its place.
 * A Tropos decision.
 */
export function foodProPrompt({
  personalTargetDue,
  photoLineDue,
}: {
  personalTargetDue: boolean;
  photoLineDue: boolean;
}): FoodProPrompt | null {
  if (personalTargetDue) return "personal-target";
  if (photoLineDue) return "photo-logging";
  return null;
}

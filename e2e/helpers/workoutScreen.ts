import type { Locator, Page } from "@playwright/test";
import { WORKOUT } from "../../src/test/journeyScreens";

/** The chips of the sets still to do on the exercise in hand. Folded
 *  warm-ups are done, so they are not among them. */
export function setsToDo(page: Page): Locator {
  return page
    .getByRole("list", { name: "Sets" })
    .locator('[data-chip]:not([aria-label^="Edit completed"])');
}

/** The screen's one button while a set is in hand: "Log set 2 · 60 kg ×
 *  8", "Log warm-up 1 · 20 kg × 5". */
export function logSetButton(page: Page): Locator {
  return page.getByRole("button", { name: WORKOUT.logSet });
}

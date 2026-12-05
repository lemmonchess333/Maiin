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

/** Chooses the set named ("Set 2", "Warm-up 1") by its chip, so its
 *  figures, fields and Last time are the ones on screen. */
export async function chooseSet(page: Page, name: string): Promise<void> {
  await page
    .getByRole("list", { name: "Sets" })
    .locator(`[data-chip][aria-label^="${name}, "]`)
    .click();
}

/** The chip of a set already done: "Edit completed set 1". */
export function doneChip(page: Page, name: string): Locator {
  return page.getByRole("button", {
    name: `Edit completed ${name.charAt(0).toLowerCase()}${name.slice(1)}`,
    exact: true,
  });
}

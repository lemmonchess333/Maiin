import type { Locator, Page } from "@playwright/test";
import { WORKOUT } from "../../src/test/journeyScreens";

/** The completion check buttons of the sets still to do on the current
 *  exercise. Folded warm-ups are done, so they are not among them. */
export function setsToDo(page: Page): Locator {
  return page
    .locator("[data-set-row]")
    .getByRole("button", { name: "Mark set complete", exact: true });
}

/** The screen's bottom action button while a set is active: "Log set 2 ·
 *  60 kg × 8", "Log warm-up 1 · 20 kg × 5". */
export function logSetButton(page: Page): Locator {
  return page.getByRole("button", { name: WORKOUT.logSet });
}

/** Focuses the set named ("Set 2", "Warm-up 1") so it becomes the active row. */
export async function chooseSet(page: Page, name: string): Promise<void> {
  const weight = page.getByRole("spinbutton", {
    name: `${name} weight`,
    exact: true,
  });
  if ((await weight.count()) > 0) {
    await weight.focus();
    return;
  }
  const reps = page.getByRole("spinbutton", {
    name: `${name} reps`,
    exact: true,
  });
  if ((await reps.count()) > 0) {
    await reps.focus();
    return;
  }
  await page
    .getByRole("spinbutton", { name: `${name} seconds`, exact: true })
    .focus();
}

/** The done check button of a set already completed: "Edit completed set 1". */
export function doneChip(page: Page, name: string): Locator {
  return page.getByRole("button", {
    name: `Edit completed ${name.charAt(0).toLowerCase()}${name.slice(1)}`,
    exact: true,
  });
}

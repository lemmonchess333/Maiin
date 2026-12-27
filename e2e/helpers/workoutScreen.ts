import { expect, type Locator, type Page } from "@playwright/test";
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

/** Train on a lift: today's, or on a day with none the next one, by the rest
 *  day's own button. A plan's rest days move as its week is laid out, so a
 *  spec that expects a lift today fails on some day of the week. */
export async function openTrainsLift(page: Page): Promise<void> {
  const lift = page.getByRole("button", { name: /^How to do / }).first();
  const next = page.getByRole("button", { name: /^Next lift \(/ });
  await expect(lift.or(next).first()).toBeVisible({ timeout: 20_000 });
  if (await next.isVisible()) await next.click();
  await expect(lift).toBeVisible();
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

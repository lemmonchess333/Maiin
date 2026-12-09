/**
 * The workout screen (DESIGN_GUIDE §14u, owner 5 December 2026), for the
 * owner to set beside the screen as it was (`app-store.capture.spec.ts`,
 * "03 workout"): the 3-2-1 over the first set, a set in hand, a rest, the
 * move to the next exercise and the finish, in both themes, then a whole
 * session from Start, filmed.
 */
import { test, expect, type Page } from "@playwright/test";
import { signInAsTestUser } from "../helpers/auth";
import { emulatorActive } from "../helpers/emulator";
import { settleImages } from "../helpers/settleImages";
import { setsToDo } from "../helpers/workoutScreen";
import { COUNT_IN_UNDER_AUTOMATION_KEY } from "../../src/lib/setCountIn";
import { WORKOUT } from "../../src/test/journeyScreens";

test.use({ viewport: { width: 393, height: 852 }, deviceScaleFactor: 2 });

/** The 3-2-1 counts here, and the Auth emulator's warning strip, which
 *  sits where the screen's button is, is hidden. */
async function prepare(page: Page) {
  await page.addInitScript((key: string) => {
    localStorage.setItem(key, "on");
    document.addEventListener("DOMContentLoaded", () => {
      const style = document.createElement("style");
      style.textContent =
        ".firebase-emulator-warning { display: none !important; }";
      document.head.append(style);
    });
  }, COUNT_IN_UNDER_AUTOMATION_KEY);
}

async function theme(page: Page, dark: boolean) {
  await page.evaluate(
    (value) => document.documentElement.classList.toggle("dark", value),
    dark
  );
}

/** Both themes of the screen as it stands, as `workout-<name>-<theme>`. */
async function shoot(page: Page, name: string) {
  for (const dark of [true, false]) {
    await theme(page, dark);
    await settleImages(page);
    await page.screenshot({
      animations: "disabled",
      path: `screenshots/workout-${name}-${dark ? "dark" : "light"}.png`,
    });
  }
  await theme(page, true);
}

/** Train's session up next, started: the 3-2-1 is on screen. */
async function startFromTrain(page: Page) {
  await page.goto("program");
  const start = page.getByRole("button", {
    name: "Start workout",
    exact: true,
  });
  await expect(start).toBeVisible({ timeout: 20_000 });
  // The account's own theme is applied once its profile loads; a theme set
  // before then is undone.
  await page.waitForTimeout(1500);
  await start.click();
  await expect(page.getByRole("button", { name: "Go now" })).toBeVisible({
    timeout: 15_000,
  });
}

const log = (page: Page) => page.getByRole("button", { name: WORKOUT.logSet });
const endRest = (page: Page) =>
  page.getByRole("button", { name: "End rest", exact: true });

/** Logs the set in hand, and ends its rest if one starts. */
async function logSet(page: Page) {
  await log(page).click();
  await page.waitForTimeout(300);
  if (await endRest(page).isVisible()) await endRest(page).click();
}

test.describe("the workout screen", () => {
  test.skip(!emulatorActive, "emulator capture only");
  test.describe.configure({ timeout: 180_000 });

  test("each part, both themes", async ({ page }) => {
    await prepare(page);
    await signInAsTestUser(page);
    await startFromTrain(page);
    await shoot(page, "count-in");

    await page.getByRole("button", { name: "Go now" }).click();
    await expect(log(page)).toBeVisible();
    await page.waitForTimeout(600);
    await shoot(page, "set");

    // The first set logged: its rest takes the drawing's place.
    await log(page).click();
    await expect(endRest(page)).toBeVisible({ timeout: 10_000 });
    await page.waitForTimeout(600);
    await shoot(page, "rest");
    await endRest(page).click();

    // The rest of the first exercise: its last set moves the screen on to
    // the second, and its segment says it is done.
    const firstSegment = page
      .getByRole("navigation", { name: "Exercises" })
      .getByRole("button")
      .first();
    for (let round = 0; round < 20; round++) {
      if ((await firstSegment.getAttribute("aria-label"))?.endsWith(", done"))
        break;
      await logSet(page);
    }
    await expect(firstSegment).toHaveAttribute("aria-label", /, done$/);
    // Back on the finished exercise, the button moves on.
    await firstSegment.click();
    const bar = page.locator("[data-workout-bar]");
    const next = bar.getByRole("button", { name: WORKOUT.nextExercise });
    await expect(next).toBeVisible();
    await page.waitForTimeout(600);
    await shoot(page, "next");
    await next.click();

    // Every set to the last: the last one opens the review, and saving it
    // opens the finish.
    const save = page.getByRole("button", { name: WORKOUT.save });
    for (let round = 0; round < 60; round++) {
      if (await save.isVisible()) break;
      await logSet(page);
    }
    await expect(save).toBeVisible({ timeout: 10_000 });
    await page.waitForTimeout(800);
    await shoot(page, "review");
    await save.click();
    await expect(page.getByRole("button", { name: WORKOUT.done })).toBeVisible({
      timeout: 20_000,
    });
    await page.waitForTimeout(2500);
    await shoot(page, "finish");
  });

  // Filmed in its own context: a video forces a worker of its own when it
  // is asked for with test.use inside a group.
  test("a session from Start, filmed", async ({ browser, baseURL }) => {
    const context = await browser.newContext({
      baseURL,
      viewport: { width: 393, height: 852 },
      deviceScaleFactor: 2,
      recordVideo: {
        dir: "screenshots/video",
        size: { width: 786, height: 1704 },
      },
    });
    const page = await context.newPage();
    await prepare(page);
    await signInAsTestUser(page);
    await startFromTrain(page);
    // The 3, 2, 1, then the first set. (A tap while the 3-2-1 covers the
    // screen has Playwright scroll the list looking for a clear spot.)
    await expect(page.getByRole("button", { name: "Go now" })).toBeHidden({
      timeout: 6_000,
    });
    await page.waitForTimeout(800);
    await page
      .getByRole("button", { name: /^(More weight|More reps)$/ })
      .first()
      .click();
    await page.waitForTimeout(600);
    for (let set = 0; set < 3; set++) {
      await log(page).click();
      await page.waitForTimeout(1800);
      if (await endRest(page).isVisible()) await endRest(page).click();
      await page.waitForTimeout(700);
    }
    // A set chosen out of order, then back.
    const waiting = setsToDo(page);
    if ((await waiting.count()) > 1) {
      await waiting.last().click();
      await page.waitForTimeout(1200);
      await waiting.first().click();
      await page.waitForTimeout(900);
    }
    // The rest of the exercise: its last set moves the screen on to the
    // next, and one set there.
    const firstSegment = page
      .getByRole("navigation", { name: "Exercises" })
      .getByRole("button")
      .first();
    for (let round = 0; round < 20; round++) {
      if ((await firstSegment.getAttribute("aria-label"))?.endsWith(", done"))
        break;
      await log(page).click();
      await page.waitForTimeout(900);
      if (await endRest(page).isVisible()) await endRest(page).click();
      await page.waitForTimeout(400);
    }
    await page.waitForTimeout(1500);
    await log(page).click();
    await page.waitForTimeout(2000);
    await context.close();
  });
});

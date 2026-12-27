/**
 * The Hevy-style set-table workout screen capture: set table, docked compact
 * rest timer, move to next exercise, review, and finish in both themes, then
 * a full session filmed.
 */
import { test, expect, type Locator, type Page } from "@playwright/test";
import { signInAsTestUser } from "../helpers/auth";
import { emulatorActive } from "../helpers/emulator";
import { settleImages } from "../helpers/settleImages";
import { setsToDo } from "../helpers/workoutScreen";
import { WORKOUT } from "../../src/test/journeyScreens";

test.use({ viewport: { width: 393, height: 852 }, deviceScaleFactor: 2 });

/** Hide the Auth emulator warning banner that sits over the bottom bar. */
async function prepare(page: Page) {
  await page.addInitScript(() => {
    document.addEventListener("DOMContentLoaded", () => {
      const style = document.createElement("style");
      style.textContent =
        ".firebase-emulator-warning { display: none !important; }";
      document.head.append(style);
    });
  });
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

const log = (page: Page) => page.getByRole("button", { name: WORKOUT.logSet });
const endRest = (page: Page) =>
  page.getByRole("button", { name: "Skip rest", exact: true });

/** Train's session up next, started directly on the set table. */
async function startFromTrain(page: Page) {
  await page.goto("program");
  const start = page
    .getByRole("button", { name: "Start workout", exact: true })
    .filter({ visible: true });
  const week = page.getByRole("tablist", { name: "Training week" });
  await expect(start.or(week).first()).toBeVisible({ timeout: 20_000 });
  if (!(await start.isVisible())) {
    // Test 1 completes today's lift on the shared E2E account, leaving today's
    // calendar cell Done with no Start CTA. Pick the next lift still to do: an
    // open day on the week strip, or late in the week, with no day left to
    // hold one, a session under "Also this week". One that is upcoming is
    // promoted with "Make this next".
    const makeNext = page
      .getByRole("button", { name: "Make this next", exact: true })
      .filter({ visible: true });
    const open: Locator[] = [];
    for (const tab of await week.getByRole("tab").all()) {
      const label = (await tab.getAttribute("aria-label")) ?? "";
      if (/, (completed lift|rest day|before you started)/.test(label))
        continue;
      if (label.includes(",")) open.push(tab);
    }
    open.push(
      ...(await page
        .getByLabel("More sessions this week")
        .getByRole("button")
        .all())
    );
    for (const lift of open) {
      await lift.click();
      // A skipped day has neither, so the next one is tried.
      await start
        .or(makeNext)
        .first()
        .waitFor({ timeout: 5_000 })
        .catch(() => {});
      if (await start.isVisible()) break;
      if (await makeNext.isVisible()) {
        await makeNext.click();
        await expect(start).toBeVisible({ timeout: 10_000 });
        break;
      }
    }
  }
  await expect(start).toBeVisible({ timeout: 20_000 });
  await page.waitForTimeout(1500);
  await start.click();
  await expect(log(page)).toBeVisible({ timeout: 15_000 });
}

/** Logs the active set, and ends its rest if one starts. */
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
    await page.waitForTimeout(600);
    await shoot(page, "set");

    // The first set logged: the rest, one row joined to the Log bar over
    // the foot of the set table.
    await log(page).click();
    await expect(endRest(page)).toBeVisible({ timeout: 10_000 });
    await page.waitForTimeout(600);
    await shoot(page, "rest");
    await endRest(page).click();

    // The rest of the first exercise: its last set moves the screen on to
    // the second, and its rail thumb says it is done.
    const firstExercise = page
      .getByRole("navigation", { name: "Exercises" })
      .getByRole("button")
      .first();
    for (let round = 0; round < 20; round++) {
      if ((await firstExercise.getAttribute("aria-label"))?.endsWith(", done"))
        break;
      await logSet(page);
    }
    await expect(firstExercise).toHaveAttribute("aria-label", /, done$/);
    // Back on the finished exercise, the bottom bar offers Next exercise.
    await firstExercise.click();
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
    await page.waitForTimeout(800);
    for (let set = 0; set < 3; set++) {
      await log(page).click();
      await page.waitForTimeout(1800);
      if (await endRest(page).isVisible()) await endRest(page).click();
      await page.waitForTimeout(700);
    }
    // Log a set directly via its row check button.
    const waiting = setsToDo(page);
    if ((await waiting.count()) > 0) {
      await waiting.first().click();
      await page.waitForTimeout(1200);
      if (await endRest(page).isVisible()) await endRest(page).click();
    }
    // Finish the rest of the first exercise and log one set of the second.
    const firstExercise = page
      .getByRole("navigation", { name: "Exercises" })
      .getByRole("button")
      .first();
    for (let round = 0; round < 20; round++) {
      if ((await firstExercise.getAttribute("aria-label"))?.endsWith(", done"))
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

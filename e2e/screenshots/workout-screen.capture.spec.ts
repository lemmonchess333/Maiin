/**
 * The Hevy-style set-table workout screen capture: set table, docked compact
 * rest timer, move to next exercise, review, and finish in both themes, then
 * a full session filmed.
 */
import { test as base, expect, type Page } from "@playwright/test";
import { deleteApp, initializeApp } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getFirestore } from "firebase-admin/firestore";
import { signInAsTestUser, TEST_USER } from "../helpers/auth";
import { emulatorActive } from "../helpers/emulator";
import { settleImages } from "../helpers/settleImages";
import { setsToDo } from "../helpers/workoutScreen";
import { WORKOUT } from "../../src/test/journeyScreens";

// Each capture starts its own copy of the seeded plan. Saving the first
// session can otherwise leave no workout to film on the last day of a week.
const test = base.extend<{ lifter: typeof TEST_USER }>({
  lifter: async ({ browserName }, runCapture) => {
    if (!emulatorActive) throw new Error("A lifter needs the local emulators");
    const app = initializeApp(
      { projectId: "demo-tropos" },
      `workout-capture-${browserName}`
    );
    try {
      const auth = getAuth(app);
      const db = getFirestore(app);
      const seed = await auth.getUserByEmail(TEST_USER.email);
      const users = db.collection("users");
      const profile = (await users.doc(seed.uid).get()).data();
      if (!profile) throw new Error("Missing seeded lifter");
      const email = `workout-capture-${browserName}-${Date.now()}@tropos.test`;
      const password = TEST_USER.password;
      const { uid } = await auth.createUser({
        email,
        password,
        emailVerified: true,
      });
      try {
        await users.doc(uid).set({ ...profile, uid, email });
        await runCapture({ email, password });
      } finally {
        await db.recursiveDelete(users.doc(uid));
        await auth.deleteUser(uid);
      }
    } finally {
      await deleteApp(app);
    }
  },
});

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

  test("each part, both themes", async ({ page, lifter }) => {
    await prepare(page);
    await signInAsTestUser(page, lifter);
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

  test("a session from Start, filmed", async ({ browser, baseURL, lifter }) => {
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
    await signInAsTestUser(page, lifter);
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

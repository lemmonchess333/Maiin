/**
 * The screens of the app on troposfit.com (`src/website/screens/`): light,
 * at an iPhone 16's 393 x 852 and three times its pixels.
 *
 * One person's app, and the site's own example runner's: the plan, the
 * weights and the paces are the ones the site's words were printed from
 * (`e2e/helpers/websiteAccount.ts`), on the days of the told week in
 * February 2027. Everyone else in them is made up.
 *
 * Each frame is saved as `screenshots/website-<name>.png`;
 * `scripts/website/siteScreens.ts` writes the site's files from them.
 *
 * Run it with TZ=UTC, as every spec that moves the day. The run's map needs
 * tiles.openfreemap.org: without it the frame shows the map's own note, and
 * the script refuses to publish it.
 */
import { test, expect, type Page } from "@playwright/test";
import { emulatorActive } from "../helpers/emulator";
import { settleFullPageHeight } from "../helpers/settleHeight";
import { settleImages } from "../helpers/settleImages";
import {
  exampleSeason,
  makeExampleAccount,
  openExample,
  removeExample,
  type ExampleAccount,
  type ExampleOptions,
} from "../helpers/websiteAccount";

test.use({
  viewport: { width: 393, height: 852 },
  deviceScaleFactor: 3,
  isMobile: true,
  hasTouch: true,
  locale: "en-GB",
  timezoneId: "UTC",
  colorScheme: "light",
  ...(process.env.PW_CHROMIUM
    ? { launchOptions: { executablePath: process.env.PW_CHROMIUM } }
    : {}),
});

const MONDAY = "2027-02-08";
const FRIDAY = "2027-02-12";
const SATURDAY = "2027-02-13";

test.describe("the website's app screens", () => {
  test.skip(!emulatorActive, "needs the Firebase emulator");
  test.describe.configure({ timeout: 240_000 });
  let account: ExampleAccount | null = null;

  test.beforeAll(() => {
    test.setTimeout(240_000);
    exampleSeason();
  });
  test.afterEach(async () => {
    if (account) await removeExample(account);
    account = null;
  });

  async function open(
    page: Page,
    tag: string,
    date: string,
    options?: ExampleOptions
  ) {
    account = await makeExampleAccount(tag, date, options);
    await openExample(page, account);
  }

  async function shoot(page: Page, name: string) {
    await expect(page.locator("[data-sonner-toast]")).toHaveCount(0, {
      timeout: 15_000,
    });
    await still(page, name);
  }

  async function still(page: Page, name: string) {
    await expect(page.locator("html")).not.toHaveClass(/\bdark\b/);
    await expect(
      page.locator(".ds-skeleton:visible, .animate-pulse:visible")
    ).toHaveCount(0, { timeout: 30_000 });
    await settleImages(page);
    await page.screenshot({
      path: `screenshots/website-${name}.png`,
      animations: "disabled",
    });
  }

  /** The page at its top once it has stopped growing. */
  async function atTop(page: Page) {
    await settleFullPageHeight(page, { timeoutMs: 10_000, stableForMs: 1_500 });
    await page.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" }));
  }

  test("home-today", async ({ page }) => {
    await open(page, "home", MONDAY, { meals: 1 });
    await expect(
      page.getByRole("button", { name: "Start workout", exact: true })
    ).toBeVisible({ timeout: 30_000 });
    await atTop(page);
    await shoot(page, "home-today");
  });

  test("train-week", async ({ page }) => {
    await open(page, "train", MONDAY);
    await page.goto("program");
    await expect(
      page.getByRole("button", { name: "Start workout", exact: true })
    ).toBeVisible({ timeout: 30_000 });
    await atTop(page);
    await shoot(page, "train-week");
  });

  test("food-day", async ({ page }) => {
    await open(page, "food", FRIDAY, { meals: 3 });
    await page.goto("food");
    await expect(page.getByText("Today’s log")).toBeVisible({
      timeout: 30_000,
    });
    // Drawn once the days before today have been read, as the week above is.
    await expect(page.getByText("What fits today?")).toBeVisible({
      timeout: 30_000,
    });
    await atTop(page);
    // The empty field's words change every few seconds; the site's say it is
    // a line to type a meal into.
    await expect(page.getByPlaceholder("Describe a meal")).toBeVisible({
      timeout: 15_000,
    });
    await shoot(page, "food-day");
  });

  test("run-detail", async ({ page }) => {
    await open(page, "run", SATURDAY, { doneToday: true });
    const run = exampleSeason().runs.find((r) => r.date === SATURDAY)!;
    await page.goto(`run/${run.id}`);
    await expect(page.locator(".maplibregl-marker").first()).toBeVisible({
      timeout: 60_000,
    });
    await atTop(page);
    await shoot(page, "run-detail");
  });

  test("set-log", async ({ page }) => {
    await open(page, "sets", MONDAY);
    await page.goto("program");
    const start = page.getByRole("button", {
      name: "Start workout",
      exact: true,
    });
    await expect(start).toBeVisible({ timeout: 30_000 });
    await start.click();
    const log = page.getByRole("button", { name: /^Log (set|warm-up)\b/ });
    await expect(log).toBeVisible({ timeout: 15_000 });
    const endRest = page.getByRole("button", {
      name: "Skip rest",
      exact: true,
    });
    const warmups = await page
      .getByRole("button", { name: /^Warm-up \d+\. Change set type$/ })
      .count();
    for (let set = 1; set <= warmups + 2; set++) {
      await log.click();
      await page.waitForTimeout(500);
      if (await endRest.isVisible()) await endRest.click();
    }
    await expect(
      page
        .locator('[data-set-active="true"]')
        .getByRole("button", { name: /^Set 3\. Change set type$/ })
    ).toBeVisible();
    // The sets above took seconds and take ten minutes in a gym, so the
    // session's running time is moved on to match.
    const now = await page.evaluate(() => Date.now());
    await page.clock.setFixedTime(now + (10 * 60 + 40) * 1000);
    await expect(page.getByText("Undo", { exact: true })).toHaveCount(0, {
      timeout: 15_000,
    });
    await expect(page.getByText(/^1\d:\d\d$/).first()).toBeVisible({
      timeout: 15_000,
    });
    await shoot(page, "set-log");
  });

  test("race-day", async ({ page }) => {
    await open(page, "race", FRIDAY);
    await page.goto("program?tab=run");
    await page
      .getByRole("button", { name: /Race pacing & fuell?ing/ })
      .click({ timeout: 30_000 });
    await expect(page.getByRole("dialog")).toBeVisible();
    await page.waitForTimeout(1_200);
    await shoot(page, "race-day");
  });

  test("muscle-map", async ({ page }) => {
    await open(page, "muscle", FRIDAY, { doneToday: true });
    await page.goto("history?view=lifting");
    const card = page.getByRole("heading", { name: /muscle/i }).first();
    await expect(card).toBeVisible({ timeout: 30_000 });
    await atTop(page);
    // The page's own scroll, twice: the cards above it can still grow once.
    for (let pass = 0; pass < 2; pass++) {
      await card.evaluate((el) =>
        window.scrollBy({
          top: el.getBoundingClientRect().top - 76,
          behavior: "instant",
        })
      );
      await page.waitForTimeout(1_200);
    }
    await shoot(page, "muscle-map");
  });

  test("circle, challenge, league", async ({ page }) => {
    await open(page, "people", FRIDAY, {
      people: true,
      doneToday: true,
    });
    await page.goto("league");
    await expect(page.getByText("Priya")).toBeVisible({ timeout: 30_000 });
    await atTop(page);
    await shoot(page, "league");

    await page.goto("social?tab=together");
    await atTop(page);
    await page
      .getByRole("button", { name: /February Mileage/ })
      .first()
      .click();
    await expect(page.getByRole("dialog")).toContainText("Priya Nair", {
      timeout: 15_000,
    });
    await page.waitForTimeout(1_000);
    await shoot(page, "challenge");

    await page.goto("social?tab=together");
    await page
      .getByRole("button", { name: /Riverside runners/ })
      .first()
      .click();
    await expect(page.getByRole("dialog")).toContainText("Saturday long run", {
      timeout: 15_000,
    });
    await page.waitForTimeout(1_000);
    await shoot(page, "circle");
  });

  test("import-count", async ({ page }) => {
    await open(page, "import", SATURDAY, { doneToday: true });
    await page.goto("settings/account");
    await page
      .getByRole("button", { name: /Import & export data/ })
      .click({ timeout: 30_000 });
    const input = page
      .locator('input[type="file"][accept*="text/csv"]')
      .first();
    await input.setInputFiles({
      name: "workouts.csv",
      mimeType: "text/csv",
      buffer: Buffer.from(historyCsv(214)),
    });
    await expect(page.getByText("Imported 214 workouts")).toBeVisible({
      timeout: 60_000,
    });
    await page
      .getByText("Import", { exact: true })
      .first()
      .evaluate((el) =>
        window.scrollTo({
          top: el.getBoundingClientRect().top + window.scrollY - 312,
          behavior: "instant",
        })
      );
    await page.waitForTimeout(400);
    await still(page, "import-count");
  });
});

/** A lifter's file from before Tropos, in the shape another app exports. */
function historyCsv(workouts: number): string {
  const rows = [
    "title,start_time,end_time,exercise_title,set_type,weight_kg,reps",
  ];
  for (let i = 0; i < workouts; i++) {
    const day = new Date(Date.UTC(2025, 0, 2 + Math.floor(i * 3.3)))
      .toISOString()
      .slice(0, 10);
    for (const [name, kg] of [
      ["Squat (Barbell)", 30 + Math.floor(i / 12) * 2.5],
      ["Bench Press (Barbell)", 20 + Math.floor(i / 20) * 2.5],
    ] as const)
      for (let set = 0; set < 3; set++)
        rows.push(
          `Full body,${day} 18:00:00,${day} 18:50:00,${name},normal,${kg},8`
        );
  }
  return rows.join("\n");
}

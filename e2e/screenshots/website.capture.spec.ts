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
const TUESDAY = "2027-02-09";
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
    await expect(page.locator('[class*="animate-pulse"]:visible')).toHaveCount(
      0,
      { timeout: 30_000 }
    );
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
    await expect(page.getByText(/^Food log/).first()).toBeVisible({
      timeout: 30_000,
    });
    await atTop(page);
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

  test("muscle-map", async ({ page }) => {
    await open(page, "muscle", FRIDAY, { doneToday: true });
    await page.goto("history?view=lifting");
    await atTop(page);
    await shoot(page, "muscle-map");
  });

  test("together", async ({ page }) => {
    await open(page, "together", TUESDAY, { people: true });
    await page.goto("social?tab=together");
    await atTop(page);
    await shoot(page, "circle");
    await page.goto("league");
    await atTop(page);
    await shoot(page, "league");
  });
});

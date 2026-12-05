/**
 * The workout focus lab (`/dev/workout-focus`), for the owner to set beside
 * the live lift as it is (`app-store.capture.spec.ts`, "03 workout"). Each
 * step opens part-way through the session (`?at=`), in both themes, and a
 * last test walks the session through from Start, filmed.
 */
import { test, expect, type Page } from "@playwright/test";
import { signInAsTestUser } from "../helpers/auth";
import { emulatorActive } from "../helpers/emulator";

/** The Auth emulator's own warning strip sits over the foot of the screen,
 *  where the button is. */
async function hideEmulatorBanner(page: import("@playwright/test").Page) {
  await page.addStyleTag({
    content: ".firebase-emulator-warning { display: none !important; }",
  });
}
import { settleImages } from "../helpers/settleImages";

test.use({ viewport: { width: 393, height: 852 }, deviceScaleFactor: 2 });

const STEPS = ["", "set", "rest", "best", "next", "done"] as const;

async function theme(page: Page, dark: boolean) {
  await page.evaluate(
    (value) => document.documentElement.classList.toggle("dark", value),
    dark
  );
}

async function open(page: Page, at: string) {
  await page.goto(`dev/workout-focus${at ? `?at=${at}` : ""}`);
  await expect(page.getByRole("tablist", { name: "Exercises" })).toBeVisible({
    timeout: 20_000,
  });
  await hideEmulatorBanner(page);
  // The account's own theme is applied once its profile loads; a theme set
  // before then is undone.
  await page.waitForTimeout(1500);
}

test.describe("workout focus lab", () => {
  test.skip(!emulatorActive, "emulator capture only");
  test.describe.configure({ timeout: 120_000 });

  test("each step, both themes", async ({ page }) => {
    await signInAsTestUser(page);
    for (const at of STEPS) {
      await open(page, at);
      for (const dark of [true, false]) {
        await theme(page, dark);
        await settleImages(page);
        await page.waitForTimeout(700);
        await page.screenshot({
          animations: "disabled",
          path: `screenshots/workout-focus-${at || "start"}-${dark ? "dark" : "light"}.png`,
        });
      }
    }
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
    await signInAsTestUser(page);
    await open(page, "");
    await theme(page, true);
    await settleImages(page);
    await page.waitForTimeout(800);
    const button = page.getByRole("button", { name: /Start workout/ });
    await button.click();
    // The 3, 2, 1, then the first set.
    await expect(page.getByRole("button", { name: /^Log set 1/ })).toBeVisible({
      timeout: 6_000,
    });
    await page.waitForTimeout(600);
    await page.getByRole("button", { name: "More weight" }).click();
    await page.waitForTimeout(400);
    await page.getByRole("button", { name: /^Log set 1/ }).click();
    await page.waitForTimeout(1800);
    await page.getByRole("button", { name: "Skip rest" }).click();
    await page.waitForTimeout(900);
    await page.getByRole("button", { name: /^Log set 2/ }).click();
    await page.waitForTimeout(1200);
    await page.getByRole("button", { name: "Skip rest" }).click();
    await page.waitForTimeout(700);
    for (const n of [3, 4]) {
      await page
        .getByRole("button", { name: new RegExp(`^Log set ${n}`) })
        .click();
      await page.waitForTimeout(900);
      if (n === 3)
        await page.getByRole("button", { name: "Skip rest" }).click();
      await page.waitForTimeout(500);
    }
    // The row's last set: the rest says what is next, and its button goes.
    await page.getByRole("button", { name: /^Next: Lat Pulldown/ }).click();
    await page.waitForTimeout(1500);
    // A swipe back to the row, and forward again.
    const section = page.getByRole("region", { name: "Lat Pulldown" });
    const box = await section.boundingBox();
    if (box) {
      await page.mouse.move(box.x + box.width * 0.2, box.y + box.height * 0.4);
      await page.mouse.down();
      await page.mouse.move(box.x + box.width * 0.8, box.y + box.height * 0.4, {
        steps: 12,
      });
      await page.mouse.up();
      await page.waitForTimeout(1200);
    }
    await page.getByRole("tab", { name: /^Lat Pulldown/ }).click();
    await page.waitForTimeout(1500);
    await context.close();
  });
});

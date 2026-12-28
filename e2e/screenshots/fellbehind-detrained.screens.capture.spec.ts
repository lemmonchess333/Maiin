/**
 * FellBehindSheet — detrained register capture (Run15 voice packet).
 *
 * The one #1877 surface that shipped without film: when the layoff
 * classifier says `detrained`, the fell-behind sheet must drop the
 * missed-runs scoreboard for the welcome-back register. The plan has
 * already eased this week for the return (#3929), so the sheet says so and
 * offers the race's move, never a rebuild of an eased week. Staged by
 * scripts/seed-fellbehind-capture.ts — a race_prep user with the cron's
 * `pendingFellBehindPrompt` set and a 32-day run gap ending 3 days ago,
 * so Home opens the sheet and useProgram's layoff read classifies
 * `detrained` exactly as production would.
 *
 * The spec asserts the REGISTER before shooting: the welcome-back copy
 * and the race's move must both be visible, so a regression to the
 * scoreboard register fails the capture rather than silently filming
 * the wrong sheet.
 */
import { test, expect, type Page } from "@playwright/test";
import { signInAsTestUser } from "../helpers/auth";
import { emulatorActive } from "../helpers/emulator";

test.use({
  viewport: { width: 393, height: 852 },
  ...(process.env.PW_CHROMIUM
    ? { launchOptions: { executablePath: process.env.PW_CHROMIUM } }
    : {}),
});

test.describe("fell-behind detrained screenshots", () => {
  test.skip(
    !emulatorActive,
    "needs the Firebase emulator (auth-emulator project)"
  );

  test.beforeEach(async ({ page }) => {
    await page.addInitScript(() => {
      document.addEventListener("DOMContentLoaded", () => {
        const style = document.createElement("style");
        style.textContent =
          ".firebase-emulator-warning{display:none !important}";
        document.head.appendChild(style);
      });
    });
    await signInAsTestUser(page, {
      email: "fellbehind-capture@tropos.test",
      password: "test-password-123",
    });
  });

  async function shootBoth(page: Page, name: string) {
    await page.evaluate(() =>
      document.documentElement.classList.remove("dark")
    );
    await page.waitForTimeout(300);
    await page.screenshot({
      animations: "disabled",
      path: `screenshots/${name}-light.png`,
    });
    await page.evaluate(() => document.documentElement.classList.add("dark"));
    await page.waitForTimeout(300);
    await page.screenshot({
      animations: "disabled",
      path: `screenshots/${name}-dark.png`,
    });
  }

  test("detrained register — light + dark", async ({ page }) => {
    test.setTimeout(120_000);

    // Home mounts the sheet from pendingFellBehindPrompt; the layoff
    // read lands async, so wait for the DETRAINED register specifically
    // (the standard register would show "Realign my plan" instead).
    // A marathon in six weeks from an 8 km long run is past what the plan can
    // build to, so moving the race leads. The seeded plan was built today, so
    // a rebuild would give the same week and is not offered (D3).
    await expect(page.getByText("This week is already easier")).toBeVisible({
      timeout: 25_000,
    });
    await expect(
      page.getByRole("button", { name: /move my race/i })
    ).toBeVisible({ timeout: 10_000 });
    await expect(
      page.getByRole("button", { name: /rebuild my plan/i })
    ).toBeHidden();
    // The scoreboard must NOT be present in this register.
    await expect(page.getByText(/0 of 3 runs/i)).not.toBeVisible();

    await page.waitForTimeout(500);
    await shootBoth(page, "fellbehind-detrained");
  });
});

/**
 * A Circle's week (393px, light + dark): its row on Together, then its
 * sheet.
 *
 * Signs in as the DEDICATED circles-capture user (seed-circles-capture.ts)
 * — not the shared e2e user, whose circle-less state the "circles
 * cold-start" capture depends on. The seeded Circle has four people in
 * it: one who trained today, one who has asked for a push, and one whose
 * days are switched off.
 *
 * Same rig conventions as home.screens.capture.spec.ts: mobile
 * viewport, best-effort triggers with SHORT timeouts, one spec file =
 * fresh browser context (avoids the drained-webchannel starvation).
 */
import { test, type Page } from "@playwright/test";
import { signInAsTestUser } from "../helpers/auth";
import { emulatorActive } from "../helpers/emulator";

test.use({
  viewport: { width: 393, height: 852 },
  ...(process.env.PW_CHROMIUM
    ? { launchOptions: { executablePath: process.env.PW_CHROMIUM } }
    : {}),
});

const CAPTURE_USER = {
  email: "circles-capture@tropos.test",
  password: "test-password-123",
};

test.describe("circle week screenshots", () => {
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
    await signInAsTestUser(page, CAPTURE_USER);
  });

  async function shoot(page: Page, name: string) {
    await page.screenshot({
      animations: "disabled",
      path: `screenshots/${name}.png`,
      fullPage: true,
    });
  }

  async function shootLightDark(page: Page, name: string) {
    await page.evaluate(() =>
      document.documentElement.classList.remove("dark")
    );
    await page.waitForTimeout(400);
    await shoot(page, `${name}-light`);
    await page.evaluate(() => document.documentElement.classList.add("dark"));
    await page.waitForTimeout(350);
    await shoot(page, `${name}-dark`);
    await page.evaluate(() =>
      document.documentElement.classList.remove("dark")
    );
  }

  test("circle row and sheet — light + dark", async ({ page }) => {
    test.setTimeout(120_000);
    await page.goto("social?tab=together");
    await page
      .getByRole("navigation", { name: /main navigation/i })
      .waitFor({ state: "visible", timeout: 20000 });

    /* The seeded circle's row, once its week is in it: its name is the tap
       target, and its one next step is a cheer. */
    const list = page.getByRole("list", { name: "Your circles" });
    await list
      .getByRole("button", { name: "Cheer", exact: true })
      .waitFor({ state: "visible", timeout: 20000 });
    await list.scrollIntoViewIfNeeded();
    await page.waitForTimeout(600);
    await shootLightDark(page, "circles-row");

    await list
      .getByRole("button", { name: /autumn strength crew/i })
      .click({ timeout: 4000 });
    const sheet = page.getByRole("dialog");
    await sheet
      .getByRole("button", { name: "Cheer Maya Chen on" })
      .waitFor({ state: "visible", timeout: 15000 });
    await page.waitForTimeout(900);
    await shootLightDark(page, "circles-detail");
  });
});

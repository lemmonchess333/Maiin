import { test, expect, type Page } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { openSignInForm, TEST_USER } from "./helpers/auth";
import { emulatorActive } from "./helpers/emulator";
import { emulatorAdmin } from "./helpers/realCallables";

/**
 * A scanned barcode on the smallest phone with text at twice its size.
 *
 * The result's close button shares a row with the product's picture and
 * name, and the panel for a product with no nutrition is taller than the
 * screen. Only a browser can say whether the name is whole, the log button
 * is on screen and the panel's heading can be reached.
 *
 * The rig has no network, so the barcodes are answered here, in the shape
 * Open Food Facts answers them.
 */

// Chromium's fake camera, so the scanner opens as it does on a phone.
test.use({
  permissions: ["camera"],
  launchOptions: {
    args: [
      "--use-fake-device-for-media-stream",
      "--use-fake-ui-for-media-stream",
    ],
    ...(process.env.PW_CHROMIUM
      ? { executablePath: process.env.PW_CHROMIUM }
      : {}),
  },
  viewport: { width: 320, height: 693 },
});

const FLAPJACK = "5000112637922";
const PARTY_RINGS = "5012345678900";

const PRODUCTS: Record<string, object> = {
  [FLAPJACK]: { product_name: "Corner shop flapjack", nutriments: {} },
  [PARTY_RINGS]: {
    product_name: "Party Rings",
    brands: "Fox’s",
    serving_size: "6 g",
    nutriments: {
      "energy-kcal_100g": 459,
      proteins_100g: 5,
      carbohydrates_100g: 76,
      fat_100g: 15,
    },
  },
};

async function doubleTheText(page: Page) {
  await page.evaluate(() => {
    document.documentElement.style.fontSize = "200%";
  });
}

async function scan(page: Page, code: string) {
  await page.getByRole("button", { name: "Scan a meal" }).click();
  await page.getByRole("button", { name: "Barcode", exact: true }).click();
  await page.getByRole("button", { name: "Type the number" }).click();
  await page.getByRole("textbox", { name: "Barcode number" }).fill(code);
  await page.getByRole("button", { name: "Look up" }).click();
}

test.describe("a scanned barcode at 320 px with text at 200%", () => {
  test.skip(!emulatorActive, "Requires the local Auth/Firestore emulators");
  test.setTimeout(120_000);

  test("keeps the heading, the name and the buttons in reach", async ({
    page,
  }) => {
    const { auth, db } = emulatorAdmin();
    const baseline = await auth.getUserByEmail(TEST_USER.email);
    const seed = (await db.doc(`users/${baseline.uid}`).get()).data();
    expect(seed?.onboardingComplete).toBe(true);
    const email = `scan-large-${randomUUID()}@tropos.test`;
    const user = await auth.createUser({
      email,
      password: TEST_USER.password,
      emailVerified: true,
    });
    const profile = db.doc(`users/${user.uid}`);
    try {
      await profile.set({ ...seed, uid: user.uid, email });
      await page.emulateMedia({ reducedMotion: "reduce" });
      await page.route("https://world.openfoodfacts.org/**", (route) => {
        const code = Object.keys(PRODUCTS).find((c) =>
          route.request().url().includes(c)
        );
        return route.fulfill({
          status: 200,
          contentType: "application/json",
          headers: { "Access-Control-Allow-Origin": "*" },
          body: JSON.stringify(
            code ? { status: 1, product: PRODUCTS[code] } : { status: 0 }
          ),
        });
      });
      await page.addInitScript(() =>
        document.addEventListener("DOMContentLoaded", () => {
          const style = document.createElement("style");
          style.textContent =
            ".firebase-emulator-warning{display:none!important}";
          document.head.append(style);
        })
      );
      await page.goto("./");
      await openSignInForm(page);
      await page.locator("#login-email").fill(email);
      await page.locator("#login-password").fill(TEST_USER.password);
      await page.locator('button[type="submit"]').first().click();
      const nav = page.getByRole("navigation", {
        name: "Main navigation",
        exact: true,
      });
      await expect(nav).toBeVisible({ timeout: 20_000 });
      await nav.getByRole("link", { name: "Food", exact: true }).click();
      await expect(
        page.getByRole("textbox", { name: "What did you eat", exact: true })
      ).toBeVisible();
      await doubleTheText(page);

      await scan(page, FLAPJACK);
      const panel = page.getByTestId("scan-failure");
      const heading = panel.getByText("No nutrition for this product");
      await expect(heading).toBeVisible({ timeout: 20_000 });
      await heading.scrollIntoViewIfNeeded();
      const top = await heading.evaluate((n) => n.getBoundingClientRect().top);
      expect.soft(top, "the panel's heading, scrolled to").toBeGreaterThan(0);

      await panel.getByRole("button", { name: "Scan again" }).click();
      await page.getByRole("button", { name: "Type the number" }).click();
      await page
        .getByRole("textbox", { name: "Barcode number" })
        .fill(PARTY_RINGS);
      await page.getByRole("button", { name: "Look up" }).click();
      const sheet = page.getByTestId("scan-result-sheet");
      const name = sheet.getByRole("heading", { name: "Party Rings" });
      await expect(name).toBeVisible({ timeout: 20_000 });
      const cut = await name.evaluate((n) => n.scrollWidth - n.clientWidth);
      expect.soft(cut, "px of the name cut off").toBeLessThanOrEqual(0);
      const right = await page
        .getByRole("button", { name: /^Log to / })
        .evaluate((n) => n.getBoundingClientRect().right);
      expect
        .soft(right, "the log button's right edge")
        .toBeLessThanOrEqual(320);

      await sheet.getByRole("button", { name: "Close sheet" }).click();
      await expect(sheet).toHaveCount(0);
      expect((await profile.collection("meals").get()).size).toBe(0);
    } finally {
      await db.recursiveDelete(profile).catch(() => undefined);
      await auth.deleteUser(user.uid);
    }
  });
});

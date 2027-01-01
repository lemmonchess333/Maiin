/**
 * Logging food the three ways a free account can: an online search, a
 * typed barcode, and Your usual.
 *
 * Open Food Facts is answered here. The rig has no network, and a live
 * search would make the diary depend on a third party's day.
 */
import { test, expect, type Page } from "@playwright/test";
import { emulatorActive } from "../helpers/emulator";
import {
  deleteAccount,
  nextWeekday,
  noon,
  openJourney,
  openTab,
  pageErrors,
  plusDays,
  setUpPlan,
  signUp,
  type JourneyAccount,
} from "../helpers/journey";
import { resetNodeClock } from "../helpers/nodeClock";
import { emulatorAdmin } from "../helpers/realCallables";
import { FOOD, TABS } from "../../src/test/journeyScreens";

test.use({
  permissions: ["camera"],
  launchOptions: {
    args: [
      "--use-fake-device-for-media-stream",
      "--use-fake-ui-for-media-stream",
    ],
  },
});

const OATS = {
  product_name: "Porridge Oats",
  brands: ["Mornflake"],
  serving_size: "40 g",
  nutriments: {
    "energy-kcal_100g": 375,
    proteins_100g: 11,
    carbohydrates_100g: 60,
    fat_100g: 8,
  },
};

const BARCODE = "5012345678900";
const BARCODE_PRODUCT = {
  product_name: "Party Rings",
  brands: "Fox’s",
  serving_size: "6 g",
  nutriments: {
    "energy-kcal_100g": 459,
    proteins_100g: 5,
    carbohydrates_100g: 76,
    fat_100g: 15,
  },
};

async function stubOff(page: Page): Promise<void> {
  await page.route("https://search.openfoodfacts.org/**", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      headers: { "Access-Control-Allow-Origin": "*" },
      body: JSON.stringify({ count: 1, hits: [OATS] }),
    })
  );
  await page.route("https://world.openfoodfacts.org/**", (route) => {
    const hit = route.request().url().includes(BARCODE);
    return route.fulfill({
      status: 200,
      contentType: "application/json",
      headers: { "Access-Control-Allow-Origin": "*" },
      body: JSON.stringify(
        hit ? { status: 1, product: BARCODE_PRODUCT } : { status: 0 }
      ),
    });
  });
}

async function mealCount(uid: string): Promise<number> {
  return (await emulatorAdmin().db.collection(`users/${uid}/meals`).get()).size;
}

test("search, barcode and Your usual each save a meal", async ({ page }) => {
  test.skip(!emulatorActive, "needs the local emulators");
  test.setTimeout(10 * 60_000);
  const start = nextWeekday(1);
  let account: JourneyAccount | null = null;
  try {
    await openJourney(page, start);
    await stubOff(page);
    account = await signUp(page, "launch-food");
    await setUpPlan(page, {
      aim: "Get stronger",
      activity: "Strength first",
      liftDays: "3",
      liftMinutes: "60 min",
      equipment: "Full gym",
      experience: "Some experience",
      weightKg: 80,
      heightCm: 178,
      sex: "Male",
      birthYear: 1995,
    });
    // Usual hides once that slot is already logged today, so it goes first.
    // Noon on the journey's Monday is lunch.
    const { db, Timestamp } = emulatorAdmin();
    for (const daysAgo of [1, 2, 3]) {
      const day = plusDays(start, -daysAgo);
      await db.doc(`users/${account.uid}/meals/usual-lunch-${daysAgo}`).set({
        date: day,
        meal: "lunch",
        foodName: "Oats and berries",
        createdAt: Timestamp.fromDate(noon(day)),
        confidence: "manual",
        totalCalories: 420,
        totalProtein: 20,
        totalCarbs: 50,
        totalFat: 15,
        items: [
          {
            name: "Oats and berries",
            portionSize: "80 g",
            calories: 420,
            protein: 20,
            carbs: 50,
            fat: 15,
          },
        ],
      });
    }

    await openTab(page, TABS.food);
    await expect(
      page.getByRole("textbox", { name: FOOD.composer, exact: true })
    ).toBeVisible({ timeout: 20_000 });
    await expect(page.getByText("Your usual at lunch")).toBeVisible({
      timeout: 20_000,
    });
    await page
      .getByRole("button", { name: FOOD.usualLog, exact: true })
      .click();
    await expect
      .poll(() => mealCount(account!.uid), { timeout: 20_000 })
      .toBe(4);
    await expect(page.getByText("Oats and berries").first()).toBeVisible();

    await page
      .getByRole("textbox", { name: FOOD.composer, exact: true })
      .fill("porridge oats");
    await page
      .getByRole("button", { name: FOOD.searchOnline("porridge oats") })
      .click();
    const oats = page.getByRole("button", {
      name: /^Porridge Oats Mornflake /,
    });
    await expect(oats).toBeVisible({ timeout: 10_000 });
    await oats.click();
    await page.getByRole("button", { name: FOOD.logFood, exact: true }).click();
    await expect
      .poll(() => mealCount(account!.uid), { timeout: 20_000 })
      .toBe(5);
    await expect(page.getByText("Porridge Oats").first()).toBeVisible();

    await page.getByRole("button", { name: FOOD.scan, exact: true }).click();
    await page.getByRole("button", { name: FOOD.barcode, exact: true }).click();
    await page
      .getByRole("button", { name: FOOD.typeNumber, exact: true })
      .click();
    await page
      .getByRole("textbox", { name: FOOD.barcodeNumber, exact: true })
      .fill(BARCODE);
    await page.getByRole("button", { name: FOOD.lookUp, exact: true }).click();
    await expect(
      page.getByRole("heading", { name: "Party Rings" })
    ).toBeVisible({ timeout: 20_000 });
    await page.getByRole("button", { name: FOOD.logTo }).click();
    await expect
      .poll(() => mealCount(account!.uid), { timeout: 20_000 })
      .toBe(6);
    await expect(page.getByText("Party Rings").first()).toBeVisible();
    expect(pageErrors(page), "no error on the page").toEqual([]);
  } finally {
    resetNodeClock();
    if (account) await deleteAccount(page, account);
  }
});

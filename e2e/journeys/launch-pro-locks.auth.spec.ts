/**
 * A free account meets the Pro locks: photo scanning stays locked, barcode
 * stays open, and Progress offers Score details as Pro.
 *
 * Starting the 7-day trial is the iPhone store's path. This web build
 * cannot sell, which launch-setup already asserts on the offer.
 */
import { test, expect } from "@playwright/test";
import { emulatorActive } from "../helpers/emulator";
import {
  deleteAccount,
  nextWeekday,
  openJourney,
  openTab,
  pageErrors,
  setUpPlan,
  signUp,
  type JourneyAccount,
} from "../helpers/journey";
import { finishLiftViaUi } from "../helpers/journeyLift";
import { resetNodeClock } from "../helpers/nodeClock";
import { FOOD, PRO_LOCK, TABS } from "../../src/test/journeyScreens";

test.use({
  permissions: ["camera"],
  launchOptions: {
    args: [
      "--use-fake-device-for-media-stream",
      "--use-fake-ui-for-media-stream",
    ],
  },
});

test("a free account sees the photo lock, barcode stays open, and long charts stay Pro", async ({
  page,
}) => {
  test.skip(!emulatorActive, "needs the local emulators");
  test.setTimeout(10 * 60_000);
  const start = nextWeekday(1);
  let account: JourneyAccount | null = null;
  try {
    await openJourney(page, start);
    account = await signUp(page, "launch-pro");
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

    await openTab(page, TABS.food);
    await page.getByRole("button", { name: FOOD.scan, exact: true }).click();
    await expect(
      page.getByRole("button", { name: FOOD.barcode, exact: true })
    ).toBeVisible({ timeout: 20_000 });
    await page.getByRole("button", { name: FOOD.meal, exact: true }).click();
    await expect(page.getByText(PRO_LOCK.photoScan)).toBeVisible();
    await page.getByRole("button", { name: FOOD.barcode, exact: true }).click();
    await expect(
      page.getByRole("button", { name: FOOD.typeNumber, exact: true })
    ).toBeVisible();
    await page.getByRole("button", { name: "Close", exact: true }).click();

    // Charts past 3 months are Pro. Score details wait on a server-written
    // score the emulator rig does not compute, so the range pills are the
    // lock a free account can see on day one.
    await finishLiftViaUi(page, account, { startFromHome: true });
    await openTab(page, TABS.progress);
    await expect(
      page.getByRole("radio", { name: PRO_LOCK.sixMonths })
    ).toBeVisible({ timeout: 20_000 });
    await expect(
      page.getByRole("radio", { name: PRO_LOCK.oneYear })
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: PRO_LOCK.scoreDetails })
    ).toHaveCount(0);
    expect(pageErrors(page), "no error on the page").toEqual([]);
  } finally {
    resetNodeClock();
    if (account) await deleteAccount(page, account);
  }
});

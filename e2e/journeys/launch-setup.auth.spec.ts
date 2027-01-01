/**
 * Signed-out first-week setup for a lifter, a runner and both, through
 * the plan reveal, Save your plan, the trial offer and Home.
 *
 * Existing journeys already walk this path and dismiss the offer. These
 * three stop on the reveal and the offer so a rename or a skipped screen
 * fails here, on a pull request, rather than weeks into a nightly plan.
 */
import { test, expect, type Page } from "@playwright/test";
import { emulatorActive } from "../helpers/emulator";
import {
  deleteAccount,
  nextWeekday,
  openJourney,
  pageErrors,
  programme,
  setUpPlan,
  signUp,
  type JourneyAccount,
  type SetupAnswers,
} from "../helpers/journey";
import { resetNodeClock } from "../helpers/nodeClock";
import { emulatorAdmin } from "../helpers/realCallables";
import {
  HOME,
  PLAN_REVEAL,
  SETUP,
  TRIAL_OFFER,
  WORKOUT,
} from "../../src/test/journeyScreens";

const BODY = {
  weightKg: 75,
  heightCm: 175,
  sex: "Female" as const,
  birthYear: 1995,
};

async function expectReveal(
  page: Page,
  detail: RegExp | null,
  lifting: boolean
): Promise<void> {
  await expect(
    page.getByRole("heading", { name: PLAN_REVEAL.week, level: 1 })
  ).toBeVisible({ timeout: 20_000 });
  if (detail) {
    await expect(page.getByText(detail).first()).toBeVisible({
      timeout: 20_000,
    });
  }
  await expect(
    page.getByRole("region", { name: PLAN_REVEAL.weekRegion })
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: SETUP.saveNext, exact: true })
  ).toBeVisible();
  if (lifting) {
    await expect(
      page.getByRole("region", { name: PLAN_REVEAL.lifting })
    ).toBeVisible();
  } else {
    await expect(
      page.getByRole("region", { name: PLAN_REVEAL.lifting })
    ).toHaveCount(0);
  }
}

async function expectTrialOffer(page: Page): Promise<void> {
  await expect(page.getByText(TRIAL_OFFER.kicker, { exact: true })).toBeVisible(
    { timeout: 20_000 }
  );
  await expect(
    page.getByRole("heading", { name: TRIAL_OFFER.trialTitle, level: 1 })
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: TRIAL_OFFER.continue, exact: true })
  ).toBeVisible();
  await expect(page.getByText(/7 days free/)).toBeVisible();
  await expect(
    page.getByRole("button", { name: TRIAL_OFFER.notNow, exact: true })
  ).toBeVisible();
}

async function walk(
  page: Page,
  tag: string,
  answers: SetupAnswers,
  reveal: { detail: RegExp | null; lifting: boolean }
): Promise<JourneyAccount> {
  await openJourney(page, nextWeekday(1));
  const account = await signUp(page, tag);
  await setUpPlan(page, answers, {
    onReveal: () => expectReveal(page, reveal.detail, reveal.lifting),
    onTrialOffer: () => expectTrialOffer(page),
  });
  await expect(
    page.getByRole("heading", { name: HOME.heading, level: 1 })
  ).toBeVisible();
  const profile = (
    await emulatorAdmin().db.doc(`users/${account.uid}`).get()
  ).data();
  expect(profile?.onboardingComplete).toBe(true);
  expect(pageErrors(page), "no error on the page").toEqual([]);
  return account;
}

test.describe("signed-out setup through the plan reveal", () => {
  test.skip(!emulatorActive, "needs the local emulators");
  test.setTimeout(8 * 60_000);

  test("a lifter sees the first week, saves the plan, and reaches Home", async ({
    page,
  }) => {
    let account: JourneyAccount | null = null;
    try {
      account = await walk(
        page,
        "launch-lift",
        {
          aim: "Get stronger",
          activity: "Strength first",
          liftDays: "3",
          liftMinutes: "60 min",
          equipment: "Full gym",
          experience: "Some experience",
          ...BODY,
        },
        { detail: /^\d+ lifts, built from your answers\.$/, lifting: true }
      );
      const plan = await programme(account.uid);
      expect(plan.workouts?.length).toBeGreaterThan(0);
      await expect(
        page.getByRole("button", { name: WORKOUT.start, exact: true })
      ).toBeVisible({ timeout: 20_000 });
    } finally {
      resetNodeClock();
      if (account) await deleteAccount(page, account);
    }
  });

  test("a runner sees the first week, saves the plan, and reaches Home", async ({
    page,
  }) => {
    let account: JourneyAccount | null = null;
    try {
      account = await walk(
        page,
        "launch-run",
        {
          aim: "Support my running",
          activity: "Running first",
          runner: "Regular runner",
          ...BODY,
        },
        { detail: /^\d+ runs, built from your answers\.$/, lifting: false }
      );
      const plan = await programme(account.uid);
      expect(plan.runDays?.length).toBeGreaterThan(0);
    } finally {
      resetNodeClock();
      if (account) await deleteAccount(page, account);
    }
  });

  test("a hybrid sees lifts and runs, saves the plan, and reaches Home", async ({
    page,
  }) => {
    let account: JourneyAccount | null = null;
    try {
      account = await walk(
        page,
        "launch-hybrid",
        {
          aim: "Build muscle",
          activity: "Run + strength",
          liftDays: "3",
          liftMinutes: "45 min",
          runner: "Regular runner",
          ...BODY,
        },
        { detail: null, lifting: true }
      );
      const plan = await programme(account.uid);
      expect(plan.workouts?.length).toBeGreaterThan(0);
      expect(plan.runDays?.length).toBeGreaterThan(0);
      await expect(
        page.getByRole("region", { name: "Your first week" })
      ).toBeVisible({ timeout: 20_000 });
    } finally {
      resetNodeClock();
      if (account) await deleteAccount(page, account);
    }
  });
});

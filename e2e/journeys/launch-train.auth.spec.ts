/**
 * Day-one training after setup: Home offers today's session, a lift is
 * logged and saved, and a planned run is started and finished.
 *
 * The longer journeys already do this on the nightly rig. These two keep
 * the same helpers and stop on day one, so a pull request can run them.
 */
import { test, expect } from "@playwright/test";
import { emulatorActive } from "../helpers/emulator";
import {
  deleteAccount,
  moveDay,
  nextWeekday,
  openJourney,
  openTab,
  pageErrors,
  passTime,
  programme,
  setUpPlan,
  signUp,
  type JourneyAccount,
} from "../helpers/journey";
import { finishLiftViaUi, savedWorkout } from "../helpers/journeyLift";
import { plannedSize } from "../helpers/journeyRun";
import { resetNodeClock } from "../helpers/nodeClock";
import { emulatorAdmin } from "../helpers/realCallables";
import { RUN, TABS, WORKOUT } from "../../src/test/journeyScreens";

test.describe("Home, a lift and a run on day one", () => {
  test.skip(!emulatorActive, "needs the local emulators");
  test.setTimeout(10 * 60_000);

  test("Home starts today's lift, and the saved session marks the day done", async ({
    page,
  }) => {
    const start = nextWeekday(1);
    let account: JourneyAccount | null = null;
    try {
      await openJourney(page, start);
      account = await signUp(page, "launch-log-lift");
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
      await expect(
        page.getByRole("button", { name: WORKOUT.start, exact: true })
      ).toBeVisible({ timeout: 20_000 });
      await finishLiftViaUi(page, account, { startFromHome: true });
      const saved = await savedWorkout(account, start);
      expect(saved.exercises.length).toBeGreaterThan(0);
      const plan = await programme(account.uid);
      expect(plan.workouts?.some((day) => day.completed)).toBe(true);
      expect(pageErrors(page), "no error on the page").toEqual([]);
    } finally {
      resetNodeClock();
      if (account) await deleteAccount(page, account);
    }
  });

  test("Home starts today's run, and the treadmill save lands once", async ({
    page,
  }) => {
    const start = nextWeekday(1);
    let account: JourneyAccount | null = null;
    try {
      await openJourney(page, start);
      account = await signUp(page, "launch-log-run");
      await setUpPlan(page, {
        aim: "Support my running",
        activity: "Running first",
        runner: "Regular runner",
        weightKg: 70,
        heightCm: 175,
        sex: "Female",
        birthYear: 1995,
      });
      const planned = (await programme(account.uid)).runDays
        ?.filter((run) => run.date !== undefined && run.date >= start)
        .sort((a, b) => a.date!.localeCompare(b.date!))[0];
      expect(planned, "the plan has a run this week").toBeTruthy();
      if (planned!.date !== start) await moveDay(page, planned!.date!);
      await openTab(page, TABS.home);
      await page
        .getByRole("button", { name: RUN.homeStart, exact: true })
        .click();
      await page
        .getByRole("dialog", { name: RUN.coachQuestion })
        .getByRole("button", { name: RUN.coachStart, exact: true })
        .click();
      await page
        .getByRole("button", { name: RUN.gpsTreadmill, exact: true })
        .click();
      const distance = page.getByRole("textbox", { name: RUN.distance });
      await expect(distance).toBeVisible();
      const minutes = Math.max(1, Math.round(plannedSize(planned!).minutes));
      await passTime(page, minutes);
      await expect(
        page.getByRole("timer", { name: RUN.elapsedTime })
      ).toHaveText(new RegExp(`^${minutes}:\\d\\d$`));
      const km = plannedSize(planned!).km;
      await distance.fill(String(km > 0 ? km : 5));
      await page
        .getByRole("button", { name: RUN.saveTreadmill, exact: true })
        .click();
      const footer = page.getByTestId("summary-footer");
      await footer.getByRole("button", { name: RUN.save, exact: true }).click();
      const done = footer.getByRole("button", { name: RUN.done, exact: true });
      await expect(done).toBeVisible({ timeout: 20_000 });
      const runs = emulatorAdmin().db.collection(`users/${account.uid}/runs`);
      await expect
        .poll(async () => (await runs.get()).size, {
          timeout: 20_000,
          message: "the locally accepted run did not sync exactly once",
        })
        .toBe(1);
      await done.click();
      expect(pageErrors(page), "no error on the page").toEqual([]);
    } finally {
      resetNodeClock();
      if (account) await deleteAccount(page, account);
    }
  });
});

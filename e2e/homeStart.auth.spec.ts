import { test, expect, type Page } from "@playwright/test";
import { initializeApp, deleteApp } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getFirestore, Timestamp } from "firebase-admin/firestore";
import type {
  ProgramState,
  WorkoutDay,
} from "../src/features/program/programTypes";
import { localWeekKey } from "../src/lib/dateHelpers";
import { signInAsTestUser, TEST_USER } from "./helpers/auth";
import { emulatorActive } from "./helpers/emulator";
import { setsToDo } from "./helpers/workoutScreen";

/**
 * Home's Today card has two actions (DS3): Start begins the session, and
 * the rest of the card opens the day in Train to look it over. Start is a
 * deep link (`/program?day=N&start=1`) that Train acts on once, so this is
 * the only place the whole chain runs: the card, the link, Train's effect,
 * the session screen, and the link being consumed.
 *
 * The day is chosen to be the hard case. Home resolves a lift by weekday
 * and Train's rotation cursor is the first unfinished day (ADR-0002), so
 * with Monday's session missed, Wednesday's card is session 2 while Train
 * would call session 1 next. Start must open the day the card showed.
 */
test.use({ viewport: { width: 393, height: 852 }, timezoneId: "UTC" });

function exercise(
  name: string,
  exerciseId: string,
  i: number,
  movementCategory: "horizontal_push" | "knee_dominant" = "horizontal_push"
) {
  return {
    name,
    exerciseId,
    instanceId: `home-start-${i}`,
    movementCategory,
    sets: 3,
    reps: 8,
    weight: 30,
    progressionType: "double",
    lastSuccessfulWeight: 30,
    lastAttemptedWeight: 30,
    consecutiveFailures: 0,
    plateauCount: 0,
    performanceHistory: [],
    lastPerformance: null,
  };
}

/** A new account whose Home, on a Wednesday, offers Session 1 (see above),
 *  signed in. The returned cleanup deletes it. */
async function lifterOnWednesday(
  page: Page,
  appName: string,
  options: { lowerBodyLead?: boolean } = {}
): Promise<{
  cleanup: () => Promise<void>;
  seedHardRunYesterday: () => Promise<void>;
}> {
  const app = initializeApp({ projectId: "demo-tropos" }, appName);
  const auth = getAuth(app);
  const db = getFirestore(app);
  const user = await auth.createUser({
    email: `${appName}-${Date.now()}@tropos.test`,
    password: TEST_USER.password,
  });
  const userRef = db.collection("users").doc(user.uid);
  const cleanup = async () => {
    await page.close();
    await db.recursiveDelete(userRef);
    await auth.deleteUser(user.uid);
    await deleteApp(app);
  };
  let wednesday: Date;
  try {
    wednesday = new Date();
    wednesday.setUTCDate(
      wednesday.getUTCDate() + ((3 - wednesday.getUTCDay() + 7) % 7)
    );
    wednesday.setUTCHours(12, 0, 0, 0);
    // Session 1 (Monday's) is still open, so Train's cursor sits on it.
    const workouts: WorkoutDay[] = [
      {
        dayName: "Session 1",
        dayType: options.lowerBodyLead ? "legs" : "push",
        completed: false,
        skipped: false,
        exercises: [
          options.lowerBodyLead
            ? exercise("Barbell Squat", "squat", 0, "knee_dominant")
            : exercise("Bench Press", "bench_press", 0),
        ],
      },
      {
        dayName: "Session 2",
        dayType: "legs",
        completed: false,
        skipped: false,
        exercises: [exercise("Squat", "squat", 1, "knee_dominant")],
      },
    ] as WorkoutDay[];
    await userRef
      .collection("programState")
      .doc("current")
      .set({
        goal: "recomp",
        currentPhase: "base",
        weekNumber: 1,
        splitType: "upper_lower",
        workouts,
        updatedAt: wednesday.getTime(),
        liftWeekKey: localWeekKey(wednesday),
        programSchemaVersion: 3,
        settings: { autoProgression: true, smallPlates: false },
        weekHistory: [],
      } satisfies ProgramState);
    const seedUser = await auth.getUserByEmail(TEST_USER.email);
    const seedProfile = await db.collection("users").doc(seedUser.uid).get();
    await userRef.set({
      ...seedProfile.data(),
      uid: user.uid,
      darkMode: true,
      weekScheduleVersion: 1,
      // Lifts on Monday (day 1) and Wednesday (day 3), rest otherwise.
      // Wednesday is the week's second lift day, but Session 1 is still
      // open, so Home shows Session 1, as Train does (ADR-0002).
      weekSchedule: Array.from({ length: 7 }, (_, day) => ({
        day,
        type: day === 1 || day === 3 ? "lift" : "rest",
      })),
    });
    await page.emulateMedia({ colorScheme: "dark", reducedMotion: "reduce" });
    await page.clock.setFixedTime(wednesday);
    await signInAsTestUser(page, {
      email: user.email!,
      password: TEST_USER.password,
    });
  } catch (error) {
    await cleanup();
    throw error;
  }
  const seedHardRunYesterday = async () => {
    const tuesday = new Date(wednesday);
    tuesday.setUTCDate(tuesday.getUTCDate() - 1);
    const tuesdayKey = tuesday.toISOString().slice(0, 10);
    await userRef
      .collection("runs")
      .doc("tuesday-tempo")
      .set({
        date: tuesdayKey,
        completedAt: Timestamp.fromDate(tuesday),
        distance: 5000,
        duration: 1800,
        activityType: "tempo",
        avgPace: 360,
      });
  };
  return { cleanup, seedHardRunYesterday };
}

test.describe("Home's Today card", () => {
  test.skip(!emulatorActive, "Requires the local Firebase emulators.");

  test("Start opens the session the card shows; the card itself only previews it", async ({
    page,
  }, testInfo) => {
    const { cleanup } = await lifterOnWednesday(
      page,
      `home-start-${testInfo.retry}`
    );
    try {
      const training = page.getByLabel("Today’s training", { exact: true });
      await expect(training).toContainText("Session 1", { timeout: 20_000 });

      // The card is the preview: it opens the day and starts nothing.
      await training
        .getByRole("button", { name: "Open Session 1 in Train" })
        .click();
      await expect(page).toHaveURL(/\/program\?day=0$/);
      await expect(
        page.getByRole("heading", { name: "Session 1", exact: true })
      ).toBeVisible({ timeout: 15_000 });
      await expect(page.getByLabel("Close workout")).toHaveCount(0);

      // Start begins that same day.
      await page.goBack();
      await training.getByRole("button", { name: "Start workout" }).click();
      const close = page.getByLabel("Close workout");
      await expect(close).toBeVisible({ timeout: 15_000 });
      // The session's top bar names its day; Close sits at its end, grouped
      // with Finish. Train's own page for day 1 sits underneath, so a bare
      // "Bench Press" anywhere on screen would pass whichever day the session
      // had opened.
      await expect(close.locator("../..")).toContainText("Session 1");
      // The full session: a warm-up set, then the bench's 3 planned sets.
      await expect(setsToDo(page)).toHaveCount(4);
      // It covers the screen to its foot. Train draws it inside a stack
      // whose spacing once came off its height, and Train's list showed
      // under the Log button (pinnedLayers.test.ts).
      const layer = await page.locator("[data-workout-bar]").evaluate((bar) => {
        const box = bar.closest(".fixed.inset-0")?.getBoundingClientRect();
        return box ? [box.top, box.bottom] : null;
      });
      expect(layer).toEqual([0, 852]);
      // The link is consumed, so a refresh or Back lands on the day.
      await expect(page).toHaveURL(/\/program\?day=0$/);

      await close.click();
      await page.reload();
      await expect(
        page.getByRole("heading", { name: "Session 1", exact: true })
      ).toBeVisible({ timeout: 15_000 });
      await expect(page.getByLabel("Close workout")).toHaveCount(0);
    } finally {
      await cleanup();
    }
  });

  test("Signal-only readiness stays quiet on normal days, and a hard run yesterday offers the easier session", async ({
    page,
  }, testInfo) => {
    const { cleanup, seedHardRunYesterday } = await lifterOnWednesday(
      page,
      `home-easier-${testInfo.retry}`,
      { lowerBodyLead: true }
    );
    try {
      const training = page.getByLabel("Today’s training", { exact: true });
      await expect(training).toContainText("Session 1", { timeout: 20_000 });
      await expect(
        training.getByRole("button", { name: "Start workout" })
      ).toBeVisible();
      // Signal-only readiness: no daily Good/Tired/Rough survey above Start.
      await expect(
        training.getByRole("group", { name: "How do you feel today?" })
      ).toHaveCount(0);
      await expect(training).not.toContainText("Ready");
      await expect(training).not.toContainText("Steady");

      // Objective cross-sport fatigue: hard run yesterday before a leg day.
      await seedHardRunYesterday();
      await expect(training).toContainText("Steady", { timeout: 20_000 });
      await expect(
        training.getByRole("button", { name: "Start workout" })
      ).toBeVisible();
      await training
        .getByRole("button", { name: /^Go easier today · / })
        .click();
      const close = page.getByLabel("Close workout");
      await expect(close).toBeVisible({ timeout: 15_000 });
      await expect(close.locator("../..")).toContainText("Session 1");
      // Easier: the squat's 3 planned work sets are 2, after its warm-up
      // set (the full session has 4 sets).
      await expect(setsToDo(page)).toHaveCount(3);
      // Both parts of the link are consumed.
      await expect(page).toHaveURL(/\/program\?day=0$/);
    } finally {
      await cleanup();
    }
  });
});

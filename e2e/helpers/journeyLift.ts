/**
 * A journey's lift sessions: through the workout screen where the journey
 * looks at it, and through the app's own engine where the session only has
 * to have happened.
 */
import { expect, type Page } from "@playwright/test";
import { nextUpIndex } from "../../src/features/program/nextUpCursor";
import type { ProgramState } from "../../src/features/program/programTypes";
import {
  applySessionProgression,
  sessionPrescription,
  toSessionProgression,
} from "../../src/features/program/sessionCompletion";
import type { LoggedSet } from "../../src/features/program/workoutSetRecord";
import { stripUndefined } from "../../src/lib/firestoreGuards";
import {
  markDayDone,
  storeSessionProgression,
  workoutCompletionDayIdentity,
} from "../../src/lib/workoutCompletion";
import type { WorkoutDay } from "../../src/features/program/programTypes";
import type { WorkoutExercise } from "../../src/lib/savedWorkouts";
import { openTab, programme, type JourneyAccount } from "./journey";
import { journeyLiftTotals, journeyWorkoutExercises } from "./journeyLiftDoc";
import { liftWeekDayNames } from "../../src/lib/liftDayLabel";
import {
  TABS,
  TRAIN,
  WORKOUT,
  trainRowText,
} from "../../src/test/journeyScreens";
import { emulatorAdmin } from "./realCallables";

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** Open Train and select `dayIndex`'s lift on the unified week strip (or its
 *  "Also this week" overflow chip when today is a run/rest day). */
async function selectLiftOnTrain(
  page: Page,
  state: ProgramState,
  dayIndex: number
): Promise<void> {
  await openTab(page, TABS.train);
  const week = page.getByRole("tablist", { name: TRAIN.trainingWeek });
  await expect(week).toBeVisible({ timeout: 20_000 });
  const title = liftWeekDayNames(state.workouts.map((w) => w.dayName))[
    dayIndex
  ];
  if (!title) return;
  const tab = week
    .getByRole("tab", { name: new RegExp(`\\b${escapeRegex(title)}\\b`) })
    .first();
  if (await tab.isVisible()) {
    if ((await tab.getAttribute("aria-selected")) !== "true") {
      await tab.click();
    }
    return;
  }
  const overflow = page
    .getByRole("button", { name: title, exact: true })
    .first();
  if (await overflow.isVisible()) {
    await overflow.click();
  }
}

/** Train shows `day`'s session as the plan holds it: each exercise's name,
 *  and its sets, reps and weight (`trainRowText`). Only text on screen
 *  counts: a card above the session can name the same lift inside a
 *  closed Read more. */
export async function expectTrainShowsSession(
  page: Page,
  day: WorkoutDay,
  state?: ProgramState,
  dayIndex?: number
): Promise<void> {
  if (state && dayIndex !== undefined && dayIndex >= 0) {
    await selectLiftOnTrain(page, state, dayIndex);
  } else {
    await openTab(page, TABS.train);
  }
  for (const exercise of day.exercises) {
    await expect(
      page
        .getByText(exercise.name, { exact: true })
        .filter({ visible: true })
        .first(),
      `Train shows ${exercise.name}`
    ).toBeVisible();
    await expect(
      page
        .getByText(trainRowText(exercise), { exact: true })
        .filter({ visible: true })
        .first(),
      `Train shows ${exercise.name} as the plan holds it`
    ).toBeVisible();
  }
}

/** The workout saved on `day` from the workout screen. */
export async function savedWorkout(
  account: JourneyAccount,
  day: string
): Promise<{ exercises: WorkoutExercise[] }> {
  const snapshot = await emulatorAdmin()
    .db.collection(`users/${account.uid}/workouts`)
    .where("date", "==", day)
    .get();
  const fromScreen = snapshot.docs.filter(
    (doc) => !doc.id.startsWith("programme-journey-")
  );
  expect(fromScreen.length, `one workout saved on ${day}`).toBe(1);
  return fromScreen[0].data() as { exercises: WorkoutExercise[] };
}

/**
 * Today's session on the workout screen, every set as planned: Start
 * workout on Train (the session up next), each set marked complete as it
 * comes, warm-ups included, then Save workout and Done. Returns once the
 * plan has the session done.
 */
export async function finishLiftViaUi(
  page: Page,
  account: JourneyAccount,
  {
    startFromHome = false,
    interruptOnce = false,
  }: {
    startFromHome?: boolean;
    interruptOnce?: boolean;
  } = {}
): Promise<number> {
  const state = await programme(account.uid);
  const dayIndex = nextUpIndex(state);
  expect(dayIndex, "no session left to do this week").toBeGreaterThanOrEqual(0);
  if (startFromHome) {
    await openTab(page, TABS.home);
  } else {
    await selectLiftOnTrain(page, state, dayIndex);
  }
  await page
    .getByRole("button", { name: WORKOUT.start, exact: true })
    .filter({ visible: true })
    .first()
    .click();
  // A session longer than the person's chosen length asks which to run.
  const close = page.getByRole("button", { name: WORKOUT.close });
  const full = page.getByRole("button", { name: WORKOUT.fullSession });
  await expect(close.or(full).first()).toBeVisible({ timeout: 20_000 });
  if (await full.isVisible()) await full.click();
  await expect(close).toBeVisible();

  if (interruptOnce) {
    // Closing after a performed set keeps a local draft. Home must offer
    // Resume, and finishing this draft must save one workout, not start a
    // second session.
    await page.getByRole("button", { name: WORKOUT.logSet }).click();
    await close.click();
    await openTab(page, TABS.home);
    const resume = page
      .getByRole("button", { name: /^Resume / })
      .filter({ visible: true })
      .first();
    await expect(
      resume,
      "Home offers Resume for the interrupted workout draft"
    ).toBeVisible({ timeout: 20_000 });
    // Multi-sport accounts keep the "Your first week" checklist card; a draft
    // must not mark its lift task done. Single-sport accounts omit the card (#3864).
    if (
      await page
        .getByRole("heading", { name: "Your first week" })
        .isVisible()
        .catch(() => false)
    ) {
      await expect(
        page.getByRole("button", { name: /Finish your first workout/ }),
        "a draft has not completed the first-week task"
      ).toBeVisible();
    }
    expect(
      (
        await emulatorAdmin()
          .db.collection(`users/${account.uid}/workouts`)
          .get()
      ).size,
      "a draft has not persisted a workout"
    ).toBe(0);
    await resume.click();
    await expect(close).toBeVisible({ timeout: 20_000 });
  }

  const save = page.getByRole("button", { name: WORKOUT.save, exact: true });
  // The screen's one button, whatever it offers: Log set, Next exercise,
  // then Finish workout. Each press changes what it says, or moves to the
  // next exercise, or opens the review. Undo sits beside it in the same
  // bar for a few seconds after each set (#3833), so it is left out: two
  // buttons made every press here a strict-mode error.
  const bar = page
    .locator("[data-workout-bar]")
    .getByRole("button")
    .and(page.locator(`:not([aria-label="${WORKOUT.undoSet}"])`));
  const exercise = page.getByRole("heading", { level: 2 }).first();
  // Read without waiting: the last set opens the review, which takes the
  // bar and the heading away, and a read that waited for them would
  // outlast the poll.
  const words = async () => (await bar.allTextContents()).join();
  const name = async () => (await exercise.allTextContents()).join();
  for (let taps = 0; taps < 200 && !(await save.isVisible()); taps++) {
    await expect(save.or(bar)).toBeVisible();
    if (await save.isVisible()) break;
    const said = await words();
    const on = await name();
    await bar.click();
    await expect
      .poll(
        async () =>
          (await save.isVisible()) ||
          (await words()) !== said ||
          (await name()) !== on
      )
      .toBe(true);
  }
  await save.click();
  const done = page.getByRole("button", { name: WORKOUT.done, exact: true });
  await expect(done).toBeVisible({ timeout: 20_000 });
  await done.click();
  await expect
    .poll(
      async () => (await programme(account.uid)).workouts[dayIndex]?.completed,
      {
        message: "the saved session never marked its day done",
      }
    )
    .toBe(true);
  return dayIndex;
}

/** Each set of a session as planned, done. */
function asPlanned(
  exercises: readonly { sets: number; reps: number; weight: number }[]
): LoggedSet[][] {
  return exercises.map((ex) =>
    Array.from({ length: ex.sets }, () => ({
      weight: ex.weight,
      reps: ex.reps,
      completed: true,
      type: "working",
    }))
  );
}

/**
 * The session up next, done on `day` with every set as planned, saved the
 * way the workout screen's Finish saves it: the app's prescription and
 * progression steps (`sessionPrescription`, `applySessionProgression`,
 * `markDayDone`), the workout and the plan in one transaction, and the
 * record a later correction reads. It skips the screen and the client's
 * transaction (ADR-0008), so a journey still finishes a session on the
 * screen every week (`finishLiftViaUi`).
 *
 * Run it with the page settled: the app writes the plan on load, and a
 * write of its own in flight would race this one.
 */
export async function fastForwardLift(
  account: JourneyAccount,
  day: string
): Promise<number> {
  const { db, Timestamp } = emulatorAdmin();
  const profile = (await db.doc(`users/${account.uid}`).get()).data() ?? {};
  const planRef = db.doc(`users/${account.uid}/programState/current`);
  return db.runTransaction(async (transaction) => {
    const state = (await transaction.get(planRef)).data() as ProgramState;
    const dayIndex = nextUpIndex(state);
    if (dayIndex < 0) throw new Error("no session left to do this week");
    const planned = state.workouts[dayIndex];
    const completionId = `journey-${day}-w${state.weekNumber}-${dayIndex}`;
    const workoutId = `programme-${completionId}`;
    // Train hands the workout screen the stored day as its baseline.
    const prescription = sessionPrescription(
      planned,
      completionId,
      planned.exercises
    );
    const setLogs = asPlanned(prescription.exercises);
    const progression = toSessionProgression({
      completionId,
      date: day,
      prescription,
      setLogs,
    })!;
    const progressed = applySessionProgression(state, dayIndex, progression);
    const exercises = journeyWorkoutExercises(prescription.exercises, setLogs);
    const totals = journeyLiftTotals(exercises, {
      durationMinutes: 0,
      bodyweightKg: profile.weightKg ?? 0,
    });
    transaction.set(
      planRef,
      stripUndefined({
        ...markDayDone(progressed, dayIndex, workoutId),
        updatedAt: Date.now(),
      })
    );
    transaction.set(
      db.doc(`users/${account.uid}/workouts/${workoutId}`),
      stripUndefined({
        date: day,
        exercises,
        totalCalories: totals.totalCalories,
        burnContext: { bodyweightKg: profile.weightKg ?? 0 },
        durationMinutes: totals.durationMinutes,
        totalVolume: totals.tonnageKg,
        notes: `${prescription.dayName ?? planned.dayName} — Programme Week ${state.weekNumber}`,
        createdAt: Timestamp.now(),
        source: "programme",
        completionId,
        programmeCompletion: {
          context: {
            weekNumber: state.weekNumber,
            dayIndex,
            dayIdentity: workoutCompletionDayIdentity(planned) ?? "",
            trainingBlockId: state.trainingBlock?.id,
            progression: storeSessionProgression(progression),
          },
          policy: {
            goal: state.goal,
            settings: state.settings,
            trainingBlock: state.trainingBlock,
          },
          committedExercises: progressed.workouts[dayIndex].exercises.filter(
            (exercise, index) => exercise !== planned.exercises[index]
          ),
        },
      })
    );
    return dayIndex;
  });
}

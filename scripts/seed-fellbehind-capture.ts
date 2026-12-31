#!/usr/bin/env node
/**
 * Seed for the FellBehindSheet DETRAINED capture (Run15 voice packet).
 *
 * Provisions a dedicated user whose state makes the detrained register
 * reachable on Home, all three legs staged the way production stages them:
 *
 *   1. race_prep profile + programState built by the REAL planBuilder —
 *      the exact call Onboarding makes — so nothing here is a hand-rolled
 *      shape that drifts from what the app writes.
 *   2. `pendingFellBehindPrompt` overlaid on the programState doc, the
 *      same field the weeklyFellBehindCheck cron writes.
 *   3. A run history with a detraining-length gap that ended recently
 *      (last run ~35 days ago, one comeback run 3 days ago) so
 *      fetchRecentLayoff classifies `detrained` via the re-entry window.
 *
 * A separate user (not the e2e/rich fixtures) because those captures
 * depend on RECENT run history — the gap staged here would corrupt them.
 *
 * Same emulator-only safety gate as every other seed.
 */
import { initializeApp, getApps } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getFirestore, Timestamp } from "firebase-admin/firestore";
import { assertEmulatorEnvOrExit } from "../e2e/helpers/emulator";
import { layoffFromRuns } from "../src/features/program/layoffDetection";
import { buildPlan } from "../src/features/program/planBuilder";
import {
  addLocalDays,
  localDateString,
  localWeekKey,
} from "../src/lib/dateHelpers";
import { seededHealthConsent } from "../e2e/helpers/healthConsent";

assertEmulatorEnvOrExit();

if (getApps().length === 0) {
  initializeApp({ projectId: "demo-tropos" });
}
const auth = getAuth();
const db = getFirestore();

export const FELLBEHIND_CAPTURE_USER = {
  email: "fellbehind-capture@tropos.test",
  password: "test-password-123",
  displayName: "Detrained Dana",
};

async function ensureUser(): Promise<string> {
  try {
    const existing = await auth.getUserByEmail(FELLBEHIND_CAPTURE_USER.email);
    return existing.uid;
  } catch {
    const created = await auth.createUser({
      email: FELLBEHIND_CAPTURE_USER.email,
      password: FELLBEHIND_CAPTURE_USER.password,
      emailVerified: true,
      displayName: FELLBEHIND_CAPTURE_USER.displayName,
    });
    return created.uid;
  }
}

async function run() {
  const uid = await ensureUser();
  const base = db.collection("users").doc(uid);
  const now = new Date();
  const today = localDateString(now);

  // Build the plan from the same 32-day gap Home will read. On Monday
  // through Wednesday the comeback was last week, outside the window
  // in which rebuiltOnReturn automatically eases a newly opened plan.
  const recentRuns = [
    { ago: 35, km: 8 },
    { ago: 3, km: 4 },
  ].map(({ ago, km }) => {
    const at = addLocalDays(now, -ago);
    at.setHours(9, 0, 0, 0);
    return {
      date: localDateString(at),
      distance: km * 1000,
      duration: km * 360,
      avgPace: 360,
      elevationGain: 12,
      calories: Math.round(km * 60),
      activityType: "freerun",
      completedAt: Timestamp.fromDate(at),
      createdAt: Timestamp.fromDate(at),
    };
  });

  // ── The REAL plan build, exactly as Onboarding calls it. ──
  const raceTargetDate = localDateString(addLocalDays(now, 42));
  const plan = buildPlan({
    primaryGoal: "hypertrophy",
    nutritionPhase: "recomp",
    experience: "intermediate",
    bodyweightKg: 72,
    sex: "female",
    liftDays: 3,
    preferredSplit: "auto",
    runMode: "race_prep",
    weeklyRunDays: 3,
    raceGoal: { distance: "marathon", targetDate: raceTargetDate },
    equipment: "full_gym",
    injuries: [],
    currentDate: today,
    recentRuns,
    recentLayoff: layoffFromRuns(recentRuns, today),
    preserveHistory: false,
  } as Parameters<typeof buildPlan>[0]);

  // ── Profile: cold-start base + the plan's own profileUpdates. ──
  await base.set(
    {
      uid,
      displayName: FELLBEHIND_CAPTURE_USER.displayName,
      photoURL: null,
      athleteType: "Hybrid",
      weightKg: 72,
      heightCm: 168,
      age: 29,
      sex: "female",
      weeklyMealsTarget: 10,
      preferredWeightUnit: "kg",
      preferredHeightUnit: "cm",
      darkMode: false,
      onboardingComplete: true,
      // Agreed to the storing of health details (Priv1 call 1), so the
      // account opens on the app rather than on the agreement.
      healthDataConsent: seededHealthConsent(),
      subscriptionTier: "free",
      targetCalories: 2100,
      targetProtein: 130,
      ...plan.profileUpdates,
    },
    { merge: true }
  );

  // ── programState: the built plan + the cron's fell-behind flag. ──
  const lastMonday = localWeekKey(addLocalDays(now, -7));
  await base
    .collection("programState")
    .doc("current")
    .set({
      ...plan.programState,
      pendingFellBehindPrompt: {
        weekKey: lastMonday,
        completedRatio: 0,
        realRunCount: 0,
        weeklyTarget: 3,
      },
    });

  // ── Runs: a 32-day gap ending 3 days ago → `detrained` via the
  //    re-entry window (gap ≥ 21d, comeback within 21d). Both runs are
  //    volume-eligible so the layoff read sees them. ──
  for (const [i, saved] of recentRuns.entries()) {
    await base.collection("runs").doc(`fellbehind-r${i}`).set(saved);
  }

  console.log(
    `[seed-fellbehind] ready: ${FELLBEHIND_CAPTURE_USER.email} (uid ${uid})\n` +
      `  race ${raceTargetDate}, prompt week ${lastMonday}, ` +
      `runs ${recentRuns.map((r) => r.date).join(" + ")} — ` +
      `weekKey anchor ${localWeekKey(now)}`
  );
}

run().then(
  () => process.exit(0),
  (err) => {
    console.error("[seed-fellbehind] failed:", err);
    process.exit(1);
  }
);

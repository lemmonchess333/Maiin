/**
 * Integration tests for the configurePlan + completeOnboarding
 * callables against the Firestore emulator. Pins the spec v7
 * Cloud-Function required-tests gates:
 *
 *   - completeOnboarding rejects malformed payload (invalid status)
 *   - completeOnboarding writes profile + programState atomically
 *   - configurePlan rejects payload missing schema versions
 *   - configurePlan refuses a save with no baseline (Compat1)
 *
 * (The unauthenticated rejection path is unit-tested in
 *  ../planWriteCallables.test.js — that runs without an emulator.)
 *
 * Gated on FIRESTORE_EMULATOR_HOST so `npm test` from `functions/`
 * still passes when run outside the emulator (matches the pattern
 * used by ../integration/rateLimiter.test.js).
 *
 * To run locally:
 *   firebase emulators:start --only firestore
 *   FIRESTORE_EMULATOR_HOST=127.0.0.1:8080 \
 *     GCLOUD_PROJECT=demo-tropos \
 *     npm test --prefix functions
 *
 * CI runs this via the emulator-tests workflow.
 */

import { describe, it, expect, beforeAll, beforeEach } from "vitest";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { HEALTH_DATA_CONSENT_VERSION } = require("../../lib/healthConsent");

const EMULATOR_HOST = process.env.FIRESTORE_EMULATOR_HOST;
const suite = EMULATOR_HOST ? describe : describe.skip;

let admin;
let configurePlan;
let completeOnboarding;
let db;

const TEST_UID = "u-cfgplan-1";

function validWeekSchedule() {
  return [
    { day: 0, type: "rest" },
    { day: 1, type: "lift" },
    { day: 2, type: "run" },
    { day: 3, type: "lift" },
    { day: 4, type: "run" },
    { day: 5, type: "rest" },
    { day: 6, type: "lift" },
  ];
}

function validProgramState(overrides = {}) {
  return {
    programSchemaVersion: 2,
    goal: "recomp",
    currentPhase: "Hypertrophy",
    weekNumber: 1,
    splitType: "full_body",
    workouts: [],
    updatedAt: Date.now(),
    settings: { autoProgression: true, smallPlates: true },
    weekHistory: [],
    runDays: [
      {
        id: "runday_2026-05-10_2_easy_30",
        date: "2026-05-12",
        weekKey: "2026-05-10",
        templateId: "easy_30",
        status: "planned",
      },
    ],
    runPlan: { mode: "starter", stage: 1, stageWeekKey: "2026-05-11" },
    ...overrides,
  };
}

function validProfileUpdates(overrides = {}) {
  return {
    weekSchedule: validWeekSchedule(),
    weekScheduleVersion: 1,
    weeklyWorkoutsTarget: 3,
    weeklyRunDaysTarget: 2,
    weeklyRunsTarget: 2,
    runMode: "starter",
    primaryGoal: "hypertrophy",
    ...overrides,
  };
}

/** A plan save as the app sends it: built on the plan and profile stored
 *  now (`baseProgramState`, null with no plan, and `baseProfile`). Every
 *  save carries them, and one without is refused (Compat1). */
async function onStored(payload) {
  const user = db.collection("users").doc(TEST_UID);
  const [profile, plan] = await Promise.all([
    user.get(),
    user.collection("programState").doc("current").get(),
  ]);
  const stored = profile.data() || {};
  return {
    baseProgramState: plan.exists ? plan.data() : null,
    baseProfile: Object.fromEntries(
      Object.keys(payload.profileUpdates || {})
        .filter((key) => stored[key] !== undefined)
        .map((key) => [key, stored[key]])
    ),
    ...payload,
  };
}

// Bootstrap the entire functions module separately from the unchanged
// emulator cleanup and assertion deadlines.
beforeAll(() => {
  if (!EMULATOR_HOST) return;
  // Require index BEFORE touching admin.initializeApp() ourselves.
  // index.js calls admin.initializeApp() at module load (line 5);
  // doing our own init first would trigger a double-init error
  // ("The default Firebase app already exists") because the second
  // call inside index.js doesn't pass an app name. Once index has
  // loaded, admin.apps.length > 0 so any later guarded re-init
  // we attempt is a no-op.
  const idx = require("../../index");
  configurePlan = idx.configurePlan;
  completeOnboarding = idx.completeOnboarding;
  admin = require("../../lib/adminSdk");
  db = admin.firestore();
}, 30_000);

// Firestore emulator under CI load occasionally returns
// batch.commit() success a few milliseconds before the
// just-written doc is visible to a fresh .get() from the same
// client. Diagnosed via [DEBUG-cfg] logs on CI run 26028363406:
// every projectId / path / writeResultCount matched, the only
// variable was timing (~30ms between commit success and first
// successful read on the run where logs were present, < that on
// the run where they weren't). Production Firestore is strongly
// consistent — this defensive poll only matters against the
// emulator. Three attempts at 50ms intervals = 150ms ceiling, which
// is still under the 30s vitest timeout by a large margin.
// Defensive read with retry. The Firestore emulator occasionally
// has a commit→read race where a doc just written via batch.commit()
// isn't yet visible to a subsequent .get() against the same ref.
// (See c7016e9 for the full diagnosis — Heisenbug only against
// the emulator, production is strongly consistent.)
//
// 10 attempts × 100ms = 1000ms ceiling. Original budget was
// 3 × 50ms = 150ms; that was enough until the auto-merge wave (PR
// #698-era) ran multiple PR CI jobs in parallel and the
// emulator-under-load latency exceeded 150ms. 1000ms is still well
// under the 30s vitest timeout.
async function getDocSettled(ref, attempts = 10) {
  for (let i = 0; i < attempts - 1; i++) {
    const doc = await ref.get();
    if (doc.exists) return doc;
    await new Promise((r) => setTimeout(r, 100));
  }
  return ref.get();
}

async function clearTestUserState() {
  // Wipe rate-limit entries for both callables so each test starts
  // unthrottled. configurePlan + onboarding use distinct action
  // keys, but clearing both is cheap and avoids cross-test bleed.
  await db
    .collection("rateLimits")
    .doc(`${TEST_UID}_configurePlan`)
    .delete()
    .catch(() => {});
  await db
    .collection("rateLimits")
    .doc(`${TEST_UID}_onboarding`)
    .delete()
    .catch(() => {});
  // Wipe user + programState so atomic-write assertions can
  // observe a fresh write.
  const userRef = db.collection("users").doc(TEST_UID);
  await userRef
    .collection("programState")
    .doc("current")
    .delete()
    .catch(() => {});
  await userRef
    .collection("public")
    .doc("profile")
    .delete()
    .catch(() => {});
  await userRef.delete().catch(() => {});
  // Clear any deletion ledger / tombstone the freeze tests seed.
  await db
    .collection("accountDeletionRequests")
    .doc(TEST_UID)
    .delete()
    .catch(() => {});
  await db
    .collection("deletedAccounts")
    .doc(TEST_UID)
    .delete()
    .catch(() => {});
}

// Seed a COMPLETED deletion (non-active status) + a live tombstone, i.e.
// the post-deletion window the tombstone-freeze packet closes.
async function seedCompletedDeletionTombstone(uid) {
  await db.collection("accountDeletionRequests").doc(uid).set({
    uid,
    status: "completed",
    operationId: "op-completed",
  });
  await db
    .collection("deletedAccounts")
    .doc(uid)
    .set({
      uid,
      expiresAt: Date.now() + 90 * 24 * 60 * 60 * 1000,
    });
}

suite("configurePlan — emulator integration", () => {
  beforeEach(async () => {
    await clearTestUserState();
  });

  it("stores recurring availability with its plan and clears it explicitly", async () => {
    const user = db.collection("users").doc(TEST_UID);
    await user.set({
      ...validProfileUpdates(),
      runTimeLimits: { sessionMinutes: 90, longRunMinutes: 120 },
    });
    const programState = validProgramState();
    programState.runDays = [
      {
        id: "time-fit",
        dayIndex: 0,
        date: "2026-09-13",
        weekKey: "2026-09-07",
        templateId: "long_8k",
        type: "long",
        status: "planned",
        timeLimit: { minutes: 45, originalTemplateId: "long_12k" },
      },
    ];
    const limits = { sessionMinutes: 30, longRunMinutes: 45 };
    await configurePlan.run(
      await onStored({
        profileUpdates: { ...validProfileUpdates(), runTimeLimits: limits },
        programState,
        weekSchedule: validWeekSchedule(),
      }),
      { auth: { uid: TEST_UID } }
    );
    expect((await user.get()).data().runTimeLimits).toEqual(limits);
    expect(
      (await user.collection("programState").doc("current").get()).data()
        .runDays[0].timeLimit
    ).toEqual({ minutes: 45, originalTemplateId: "long_12k" });
    await db.collection("rateLimits").doc(`${TEST_UID}_configurePlan`).delete();
    await configurePlan.run(
      await onStored({
        profileUpdates: { ...validProfileUpdates(), runTimeLimits: null },
        programState,
        weekSchedule: validWeekSchedule(),
      }),
      { auth: { uid: TEST_UID } }
    );
    expect((await user.get()).data().runTimeLimits).toBeNull();
  });

  it("persists planning preferences and the explained run dose in the same transaction", async () => {
    const user = db.collection("users").doc(TEST_UID);
    await user.set(validProfileUpdates());
    const runningBaseline = {
      version: 1,
      experience: "building",
      weeklyMinutes: 60,
      longestRunMinutes: 20,
      confirmedAt: "2026-09-13",
      source: "self_reported",
    };
    const preferences = {
      runningBaseline,
      nonRaceGoal: { kind: "minutes", target: 90 },
      liftTimeBudgetMinutes: 45,
    };
    const programState = validProgramState();
    const trainingBasis = {
      originalTemplateId: "long_12k",
      confirmedAt: "2026-09-13",
      reason: "experience",
    };
    programState.runDays = [
      {
        id: "baseline-run",
        dayIndex: 0,
        date: "2026-09-13",
        weekKey: "2026-09-07",
        templateId: "easy_20",
        type: "easy",
        status: "planned",
        trainingBasis,
      },
    ];
    await configurePlan.run(
      await onStored({
        profileUpdates: { ...validProfileUpdates(), ...preferences },
        programState,
        weekSchedule: validWeekSchedule(),
      }),
      { auth: { uid: TEST_UID } }
    );
    const stored = (await user.get()).data();
    for (const [key, value] of Object.entries(preferences))
      expect(stored[key]).toEqual(value);
    expect(
      (await user.collection("programState").doc("current").get()).data()
        .runDays[0].trainingBasis
    ).toEqual(trainingBasis);
    await db.collection("rateLimits").doc(`${TEST_UID}_configurePlan`).delete();
    await configurePlan.run(
      await onStored({
        profileUpdates: {
          ...validProfileUpdates(),
          runningBaseline: null,
          nonRaceGoal: null,
          liftTimeBudgetMinutes: null,
        },
        programState,
        weekSchedule: validWeekSchedule(),
      }),
      { auth: { uid: TEST_UID } }
    );
    const cleared = (await user.get()).data();
    for (const key of Object.keys(preferences)) expect(cleared[key]).toBeNull();
  });

  /* A plan save is sent the race goal whole. Merged, a goal moved off a
     listed race kept that race's link, and the public "Training for" chip
     kept naming the race. */
  const london = {
    distance: "marathon",
    targetDate: "2027-04-25",
    eventName: "London Marathon",
    eventSpaceId: "london-marathon",
    targetTimeS: 14400,
  };
  const racePlan = (raceGoal) => ({
    profileUpdates: validProfileUpdates({ runMode: "race_prep", raceGoal }),
    programState: validProgramState({
      runPlan: { mode: "race_prep", raceGoal },
    }),
    weekSchedule: validWeekSchedule(),
  });
  async function seedLondon() {
    const user = db.collection("users").doc(TEST_UID);
    const publicRef = user.collection("public").doc("profile");
    await user.set(
      validProfileUpdates({ runMode: "race_prep", raceGoal: london })
    );
    await publicRef.set({
      uid: TEST_UID,
      trainingForSpaceId: "london-marathon",
    });
    return { user, publicRef };
  }

  it("stores a new race goal whole and takes the old race's chip off", async () => {
    const { user, publicRef } = await seedLondon();
    const own = { distance: "10k", targetDate: "2026-12-20" };
    await configurePlan.run(
      {
        baseProgramState: null,
        baseProfile: validProfileUpdates({
          runMode: "race_prep",
          raceGoal: london,
        }),
        ...racePlan(own),
      },
      { auth: { uid: TEST_UID } }
    );
    expect((await user.get()).data().raceGoal).toEqual(own);
    expect((await publicRef.get()).data().trainingForSpaceId).toBeNull();
  });

  it("keeps the chip while the goal links to its race, and drops it with the goal", async () => {
    const { user, publicRef } = await seedLondon();
    await configurePlan.run(await onStored(racePlan(london)), {
      auth: { uid: TEST_UID },
    });
    expect((await user.get()).data().raceGoal).toEqual(london);
    expect((await publicRef.get()).data().trainingForSpaceId).toBe(
      "london-marathon"
    );

    await db.collection("rateLimits").doc(`${TEST_UID}_configurePlan`).delete();
    await configurePlan.run(
      await onStored({
        profileUpdates: validProfileUpdates({ raceGoal: null }),
        programState: validProgramState(),
        weekSchedule: validWeekSchedule(),
      }),
      { auth: { uid: TEST_UID } }
    );
    expect((await user.get()).data().raceGoal).toBeNull();
    expect((await publicRef.get()).data().trainingForSpaceId).toBeNull();
  });

  it("onboarding again with another race takes the old race's chip off", async () => {
    const { user, publicRef } = await seedLondon();
    const own = { distance: "half", targetDate: "2026-11-29" };
    await completeOnboarding.run(
      {
        profileData: {
          ...validProfileUpdates({ runMode: "race_prep", raceGoal: own }),
          weightKg: 72,
          heightCm: 180,
          birthYear: 1998,
          sex: "male",
          activityLevel: "active",
        },
        programState: validProgramState({
          runPlan: { mode: "race_prep", raceGoal: own },
        }),
        weekSchedule: validWeekSchedule(),
        healthDataConsent: { version: HEALTH_DATA_CONSENT_VERSION },
      },
      { auth: { uid: TEST_UID } }
    );
    expect((await getDocSettled(user)).data().raceGoal).toEqual(own);
    expect((await publicRef.get()).data().trainingForSpaceId).toBeNull();
  });

  it("refuses a save with no baseline, which only a client from before it sent", async () => {
    const user = db.collection("users").doc(TEST_UID);
    await user.set(validProfileUpdates());
    await expect(
      configurePlan.run(
        {
          profileUpdates: validProfileUpdates({ primaryGoal: "strength" }),
          programState: validProgramState(),
          weekSchedule: validWeekSchedule(),
        },
        { auth: { uid: TEST_UID } }
      )
    ).rejects.toMatchObject({
      code: "invalid-argument",
      message: "A valid plan baseline is required.",
    });
    expect((await user.get()).data()).toEqual(validProfileUpdates());
    expect(
      (await user.collection("programState").doc("current").get()).exists
    ).toBe(false);
  });

  it("rejects payload missing programSchemaVersion (invalid-argument)", async () => {
    const ps = validProgramState();
    delete ps.programSchemaVersion;
    await expect(
      configurePlan.run(
        await onStored({
          profileUpdates: validProfileUpdates(),
          programState: ps,
          weekSchedule: validWeekSchedule(),
        }),
        { auth: { uid: TEST_UID } }
      )
    ).rejects.toMatchObject({ code: "invalid-argument" });
  });

  it("rejects payload missing weekScheduleVersion (invalid-argument)", async () => {
    const upd = validProfileUpdates();
    delete upd.weekScheduleVersion;
    await expect(
      configurePlan.run(
        await onStored({
          profileUpdates: upd,
          programState: validProgramState(),
          weekSchedule: validWeekSchedule(),
        }),
        { auth: { uid: TEST_UID } }
      )
    ).rejects.toMatchObject({ code: "invalid-argument" });
  });

  it("rejects payload missing profileUpdates entirely (invalid-argument)", async () => {
    await expect(
      configurePlan.run(
        await onStored({
          programState: validProgramState(),
          weekSchedule: validWeekSchedule(),
        }),
        { auth: { uid: TEST_UID } }
      )
    ).rejects.toMatchObject({ code: "invalid-argument" });
  });

  it("rejects a tombstoned account with account-deleted and writes NOTHING", async () => {
    await seedCompletedDeletionTombstone(TEST_UID);
    await expect(
      configurePlan.run(
        await onStored({
          profileUpdates: validProfileUpdates(),
          programState: validProgramState(),
          weekSchedule: validWeekSchedule(),
        }),
        { auth: { uid: TEST_UID } }
      )
    ).rejects.toMatchObject({
      code: "failed-precondition",
      details: { errorCode: "account-deleted", uid: TEST_UID },
    });
    // The guard runs before the rate-limit write AND before the Admin
    // batch — no rate-limit, user, or programState doc should exist.
    const rl = await db
      .collection("rateLimits")
      .doc(`${TEST_UID}_configurePlan`)
      .get();
    expect(rl.exists).toBe(false);
    const userDoc = await db.collection("users").doc(TEST_UID).get();
    expect(userDoc.exists).toBe(false);
    const psDoc = await db
      .collection("users")
      .doc(TEST_UID)
      .collection("programState")
      .doc("current")
      .get();
    expect(psDoc.exists).toBe(false);
  });

  it("rejects an actively-deleting account with account-deleting", async () => {
    await db.collection("accountDeletionRequests").doc(TEST_UID).set({
      uid: TEST_UID,
      status: "running",
      operationId: "op-running",
    });
    await expect(
      configurePlan.run(
        await onStored({
          profileUpdates: validProfileUpdates(),
          programState: validProgramState(),
          weekSchedule: validWeekSchedule(),
        }),
        { auth: { uid: TEST_UID } }
      )
    ).rejects.toMatchObject({
      code: "failed-precondition",
      details: { errorCode: "account-deleting", uid: TEST_UID },
    });
  });
});

suite("completeOnboarding — emulator integration", () => {
  beforeEach(async () => {
    await clearTestUserState();
  });

  it("rejects malformed payload — runDay with invalid status (invalid-argument)", async () => {
    const ps = validProgramState();
    // "moved" is intentionally NOT a valid status per the spec —
    // moves live in metadata (movedFromDate/movedToDate).
    ps.runDays = [{ ...ps.runDays[0], status: "moved" }];
    await expect(
      completeOnboarding.run(
        {
          profileData: {
            ...validProfileUpdates(),
            weightKg: 70,
            heightCm: 175,
            birthYear: 1996,
            sex: "male",
            activityLevel: "moderate",
          },
          programState: ps,
          weekSchedule: validWeekSchedule(),
          healthDataConsent: { version: HEALTH_DATA_CONSENT_VERSION },
        },
        { auth: { uid: TEST_UID } }
      )
    ).rejects.toMatchObject({ code: "invalid-argument" });
  });

  it("writes profile + programState atomically on valid payload", async () => {
    // Spec gate: completeOnboarding must commit profile +
    // programState together. We assert both documents exist
    // after a single successful call, with the fields we sent
    // visible. The CF uses a Firestore transaction internally; an
    // uncommitted second write would leave programState absent.
    const result = await completeOnboarding.run(
      {
        profileData: {
          ...validProfileUpdates(),
          weightKg: 72,
          heightCm: 180,
          birthYear: 1998,
          sex: "male",
          activityLevel: "active",
          displayName: "Integration Test User",
        },
        programState: validProgramState(),
        weekSchedule: validWeekSchedule(),
        healthDataConsent: { version: HEALTH_DATA_CONSENT_VERSION },
      },
      { auth: { uid: TEST_UID } }
    );
    expect(result).toEqual({ success: true });

    // Profile doc — should exist with ownership-forced fields.
    const userDoc = await getDocSettled(db.collection("users").doc(TEST_UID));
    expect(userDoc.exists).toBe(true);
    const userData = userDoc.data();
    expect(userData.uid).toBe(TEST_UID);
    expect(userData.subscriptionTier).toBe("free");
    expect(userData.onboardingComplete).toBe(true);
    expect(Array.isArray(userData.weekSchedule)).toBe(true);
    expect(userData.weekSchedule.length).toBe(7);
    expect(userData.weekScheduleVersion).toBe(1);
    // No trial is granted at onboarding (Sub1a pin 3): the free tier,
    // with nothing that would make checkout refuse the card trial.
    expect(userData.trialExpiresAt ?? null).toBeNull();
    expect(userData.hasUsedTrial ?? null).toBeNull();

    // programState doc — committed in the same batch.
    const psDoc = await getDocSettled(
      db
        .collection("users")
        .doc(TEST_UID)
        .collection("programState")
        .doc("current")
    );
    expect(psDoc.exists).toBe(true);
    const psData = psDoc.data();
    expect(psData.programSchemaVersion).toBe(2);
    expect(Array.isArray(psData.runDays)).toBe(true);
    expect(psData.runDays[0].status).toBe("planned");
  });

  /* The tier is billing's. completeOnboarding wrote "free" over whatever
     an existing profile held, so a setup run again (a direct call today, a
     "start over" flow tomorrow) downgraded a Pro account until the next
     store sync. configurePlan already leaves it alone. */
  it("keeps the tier an existing profile already has", async () => {
    await db
      .collection("users")
      .doc(TEST_UID)
      .set({ uid: TEST_UID, subscriptionTier: "pro" });
    const result = await completeOnboarding.run(
      {
        profileData: {
          ...validProfileUpdates(),
          weightKg: 72,
          heightCm: 180,
          birthYear: 1998,
          sex: "male",
          activityLevel: "active",
          subscriptionTier: "free",
        },
        programState: validProgramState(),
        weekSchedule: validWeekSchedule(),
        healthDataConsent: { version: HEALTH_DATA_CONSENT_VERSION },
      },
      { auth: { uid: TEST_UID } }
    );
    expect(result).toMatchObject({ success: true });
    const userDoc = await getDocSettled(db.collection("users").doc(TEST_UID));
    expect(userDoc.data().subscriptionTier).toBe("pro");
    expect(userDoc.data().onboardingComplete).toBe(true);
  });

  /* The app's own copy of the public profile is best-effort; one that
     failed showed "Athlete" to everyone. */
  it("mirrors the name to the public profile, which the app's copy can miss", async () => {
    const onboard = (profileData) =>
      completeOnboarding.run(
        {
          profileData: {
            ...validProfileUpdates(),
            weightKg: 72,
            heightCm: 180,
            birthYear: 1998,
            sex: "male",
            activityLevel: "active",
            ...profileData,
          },
          programState: validProgramState(),
          weekSchedule: validWeekSchedule(),
          healthDataConsent: { version: HEALTH_DATA_CONSENT_VERSION },
        },
        { auth: { uid: TEST_UID } }
      );
    const publicRef = db
      .collection("users")
      .doc(TEST_UID)
      .collection("public")
      .doc("profile");

    // No public profile at all: sign-up's batch failed.
    await onboard({ displayName: "Myles Kennedy" });
    expect((await getDocSettled(publicRef)).data()).toMatchObject({
      uid: TEST_UID,
      displayName: "Myles Kennedy",
      displayNameLower: "myles kennedy",
      currentStreak: 0,
      longestStreak: 0,
    });

    // One already there keeps what onboarding does not set, and a setup
    // with no name leaves the name alone.
    await clearTestUserState();
    await publicRef.set({
      uid: TEST_UID,
      displayName: "Myles Kennedy",
      photoURL: "https://lh3.googleusercontent.com/a/x",
      currentStreak: 5,
    });
    await onboard({ displayName: undefined });
    expect((await getDocSettled(publicRef)).data()).toMatchObject({
      displayName: "Myles Kennedy",
      photoURL: "https://lh3.googleusercontent.com/a/x",
      currentStreak: 5,
    });
  });

  /* A new runner's first weeks count from the day setup finished
     (`profileNewRunnerUntil`), and setup can finish weeks after sign-up:
     the profile keeps both days. */
  it("stamps the day setup finished, and keeps the day the account began", async () => {
    const signedUp = admin.firestore.Timestamp.fromMillis(
      Date.now() - 14 * 24 * 60 * 60 * 1000
    );
    await db
      .collection("users")
      .doc(TEST_UID)
      .set({ uid: TEST_UID, onboardingComplete: false, createdAt: signedUp });
    const before = Date.now();
    await completeOnboarding.run(
      {
        profileData: {
          ...validProfileUpdates(),
          weightKg: 72,
          heightCm: 180,
          birthYear: 1998,
          sex: "male",
          activityLevel: "active",
        },
        programState: validProgramState(),
        weekSchedule: validWeekSchedule(),
        healthDataConsent: { version: HEALTH_DATA_CONSENT_VERSION },
      },
      { auth: { uid: TEST_UID } }
    );
    const userData = (
      await getDocSettled(db.collection("users").doc(TEST_UID))
    ).data();
    expect(userData.createdAt.toMillis()).toBe(signedUp.toMillis());
    expect(userData.onboardingCompletedAt).toBeInstanceOf(
      admin.firestore.Timestamp
    );
    // Within a minute of the call: the emulator's clock is this machine's.
    expect(
      Math.abs(userData.onboardingCompletedAt.toMillis() - before)
    ).toBeLessThan(60_000);
  });

  it("stamps version 2 on the first commit, never from profileData", async () => {
    const userRef = db.collection("users").doc(TEST_UID);
    const signedUp = admin.firestore.Timestamp.fromMillis(
      Date.now() - 14 * 24 * 60 * 60 * 1000
    );
    await userRef.set({
      uid: TEST_UID,
      onboardingComplete: false,
      createdAt: signedUp,
    });
    const before = Date.now();
    const result = await completeOnboarding.run(
      {
        profileData: {
          ...validProfileUpdates(),
          weightKg: 72,
          heightCm: 180,
          birthYear: 1998,
          sex: "male",
          activityLevel: "active",
          // Neither server-owned field can be injected through profileData.
          activationJourneyVersion: 1,
          onboardingCompletedAt: signedUp,
        },
        programState: validProgramState(),
        weekSchedule: validWeekSchedule(),
        healthDataConsent: { version: HEALTH_DATA_CONSENT_VERSION },
      },
      { auth: { uid: TEST_UID } }
    );
    expect(result).toEqual({ success: true });
    const saved = (await getDocSettled(userRef)).data();
    expect(saved.createdAt.toMillis()).toBe(signedUp.toMillis());
    expect(saved.activationJourneyVersion).toBe(2);
    expect(saved.onboardingCompletedAt).toBeInstanceOf(
      admin.firestore.Timestamp
    );
    expect(
      Math.abs(saved.onboardingCompletedAt.toMillis() - before)
    ).toBeLessThan(60_000);
  });

  it("refuses a second setup: the first timestamp and version stay", async () => {
    const userRef = db.collection("users").doc(TEST_UID);
    const request = () => ({
      profileData: {
        ...validProfileUpdates(),
        weightKg: 72,
        heightCm: 180,
        birthYear: 1998,
        sex: "male",
        activityLevel: "active",
      },
      programState: validProgramState(),
      weekSchedule: validWeekSchedule(),
      healthDataConsent: { version: HEALTH_DATA_CONSENT_VERSION },
    });
    const actor = { auth: { uid: TEST_UID } };

    // A second setup is refused, so it cannot move the first one's clock.
    expect(await completeOnboarding.run(request(), actor)).toEqual({
      success: true,
    });
    const first = (await getDocSettled(userRef)).data();
    await expect(
      completeOnboarding.run(request(), actor)
    ).rejects.toMatchObject({ code: "already-exists" });
    const afterRetry = (await getDocSettled(userRef)).data();
    expect(afterRetry.onboardingCompletedAt.toMillis()).toBe(
      first.onboardingCompletedAt.toMillis()
    );
    expect(afterRetry.activationJourneyVersion).toBe(2);

    // An account set up before App1, stamped 1 for the comparison group,
    // is refused a second setup and keeps its stamp for the report.
    await userRef.set({ activationJourneyVersion: 1 }, { merge: true });
    const comparison = (await getDocSettled(userRef)).data();
    await expect(
      completeOnboarding.run(request(), actor)
    ).rejects.toMatchObject({ code: "already-exists" });
    const comparisonAfterRetry = (await getDocSettled(userRef)).data();
    expect(comparisonAfterRetry.onboardingCompletedAt.toMillis()).toBe(
      comparison.onboardingCompletedAt.toMillis()
    );
    expect(comparisonAfterRetry.activationJourneyVersion).toBe(1);
  });

  it("rejects a tombstoned account with account-deleted and recreates NOTHING", async () => {
    await seedCompletedDeletionTombstone(TEST_UID);
    await expect(
      completeOnboarding.run(
        {
          profileData: {
            ...validProfileUpdates(),
            weightKg: 70,
            heightCm: 175,
            birthYear: 1996,
            sex: "male",
            activityLevel: "moderate",
          },
          programState: validProgramState(),
          weekSchedule: validWeekSchedule(),
          healthDataConsent: { version: HEALTH_DATA_CONSENT_VERSION },
        },
        { auth: { uid: TEST_UID } }
      )
    ).rejects.toMatchObject({
      code: "failed-precondition",
      details: { errorCode: "account-deleted", uid: TEST_UID },
    });
    const userDoc = await db.collection("users").doc(TEST_UID).get();
    expect(userDoc.exists).toBe(false);
    const psDoc = await db
      .collection("users")
      .doc(TEST_UID)
      .collection("programState")
      .doc("current")
      .get();
    expect(psDoc.exists).toBe(false);
  });
});

suite("configurePlan — concurrent edits", () => {
  beforeEach(clearTestUserState);
  it("preserves a newer completion and unrelated profile fields", async () => {
    const base = validProgramState();
    const baseProfile = validProfileUpdates();
    const current = {
      ...base,
      sessionMinutes: 45,
      workouts: [
        {
          dayName: "Push",
          dayType: "push",
          completed: true,
          completedWorkoutId: "saved",
          exercises: [],
        },
      ],
    };
    const user = db.doc(`users/${TEST_UID}`);
    const program = user.collection("programState").doc("current");
    await user.set({ ...baseProfile, displayName: "Latest name" });
    await program.set(current);
    await configurePlan.run(
      {
        baseProgramState: base,
        baseProfile,
        profileUpdates: baseProfile,
        weekSchedule: validWeekSchedule(),
        programState: {
          ...base,
          settings: { autoProgression: false, smallPlates: true },
        },
      },
      { auth: { uid: TEST_UID } }
    );
    expect((await program.get()).data()).toMatchObject({
      workouts: current.workouts,
      sessionMinutes: 45,
      settings: { autoProgression: false, smallPlates: true },
    });
    expect((await user.get()).data().displayName).toBe("Latest name");
  });

  it("rejects a conflicting rebuild without applying its profile half", async () => {
    const base = validProgramState();
    const baseProfile = validProfileUpdates();
    const user = db.doc(`users/${TEST_UID}`);
    const program = user.collection("programState").doc("current");
    const current = {
      ...base,
      workouts: [
        { dayName: "Push", dayType: "push", completed: true, exercises: [] },
      ],
    };
    await user.set(baseProfile);
    await program.set(current);
    await expect(
      configurePlan.run(
        {
          baseProgramState: base,
          baseProfile,
          profileUpdates: { ...baseProfile, primaryGoal: "strength" },
          weekSchedule: validWeekSchedule(),
          programState: {
            ...base,
            workouts: [
              {
                dayName: "New plan",
                dayType: "push",
                completed: false,
                exercises: [],
              },
            ],
          },
        },
        { auth: { uid: TEST_UID } }
      )
    ).rejects.toMatchObject({ code: "failed-precondition" });
    expect((await program.get()).data()).toEqual(current);
    expect((await user.get()).data()).toEqual(baseProfile);
  });
});

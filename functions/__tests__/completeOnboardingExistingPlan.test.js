/**
 * Setup builds a plan only for an account whose setup is not finished
 * (A6). The app reads the account from the server before it sends, and
 * keeps a plan it finds; `completeOnboarding` holds the same rule, for a
 * profile copy from before the plan and for two phones finishing at once.
 * It refuses with `already-exists`, which the app takes as "keep the
 * plan", and writes nothing. A programme stored without a finished setup
 * is rebuilt, so that account can get out of setup.
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { HEALTH_DATA_CONSENT_VERSION } = require("../lib/healthConsent");
process.env.GCLOUD_PROJECT ||= "demo-tropos";

const admin = require("../lib/adminSdk");
const rateLimiter = require("../rateLimiter");
const accountDeletionLocks = require("../lib/accountDeletionLocks");
const { memoryFirestore } = require("./helpers/memoryFirestore.cjs");
const { setupPlan } = require("./helpers/setupPlan.cjs");
const { completeOnboarding } = require("../index");

const realIsRateLimited = rateLimiter.isRateLimited;
const realActorLock = accountDeletionLocks.assertCallableActorNotDeleting;
const uid = "setup-once-user";
const actor = { auth: { uid } };
const userPath = `users/${uid}`;
const programPath = `users/${uid}/programState/current`;
const publicPath = `users/${uid}/public/profile`;

function request(name, programState = { splitType: "full_body" }) {
  const plan = setupPlan();
  return {
    weekSchedule: plan.weekSchedule,
    profileData: {
      displayName: name,
      weightKg: 70,
      heightCm: 175,
      birthYear: 1990,
      sex: "female",
      activityLevel: "moderate",
      primaryGoal: "strength",
      weekScheduleVersion: 1,
    },
    programState: { ...plan.programState, ...programState },
    healthDataConsent: { version: HEALTH_DATA_CONSENT_VERSION },
  };
}

let db;
beforeEach(() => {
  db = memoryFirestore();
  let timestampCalls = 0;
  Object.defineProperty(admin, "firestore", {
    value: Object.assign(() => db, admin.firestore, {
      FieldValue: {
        serverTimestamp: () => `SERVER_TS_${++timestampCalls}`,
        delete: () => "DELETE",
      },
    }),
    configurable: true,
    writable: true,
  });
  rateLimiter.isRateLimited = async () => false;
  accountDeletionLocks.assertCallableActorNotDeleting = async () => {};
});

afterEach(() => {
  delete admin.firestore;
  rateLimiter.isRateLimited = realIsRateLimited;
  accountDeletionLocks.assertCallableActorNotDeleting = realActorLock;
});

/** Every document under the account, as stored. */
function stored() {
  return [...db.data.entries()].filter(([path]) => path.startsWith(userPath));
}

describe("completeOnboarding on an account that already has a plan", () => {
  it("builds the plan for an account made at sign-up, with none yet", async () => {
    db.data.set(userPath, { uid, onboardingComplete: false });
    await expect(
      completeOnboarding.run(request("Robin"), actor)
    ).resolves.toMatchObject({ success: true });
    expect(db.data.get(userPath)).toMatchObject({
      onboardingComplete: true,
      displayName: "Robin",
    });
    expect(db.data.get(programPath)).toMatchObject({ splitType: "full_body" });
  });

  it("refuses one whose setup is finished, and writes nothing", async () => {
    db.data.set(userPath, {
      uid,
      onboardingComplete: true,
      displayName: "Sam",
      primaryGoal: "hypertrophy",
    });
    db.data.set(programPath, { splitType: "upper_lower" });
    db.data.set(publicPath, { uid, displayName: "Sam" });
    const before = stored();
    await expect(
      completeOnboarding.run(request("Robin"), actor)
    ).rejects.toMatchObject({
      code: "already-exists",
      message: "This account already has a plan.",
    });
    expect(stored()).toEqual(before);
  });

  it("rebuilds a programme stored beside a profile whose setup is not finished", async () => {
    // A programme with no finished setup on its profile (old or
    // hand-written data): setup builds it again and finishes, so the
    // account reaches Home instead of being sent back to setup.
    db.data.set(userPath, { uid, onboardingComplete: false });
    db.data.set(programPath, { splitType: "upper_lower" });
    await expect(
      completeOnboarding.run(request("Robin"), actor)
    ).resolves.toMatchObject({ success: true });
    expect(db.data.get(userPath)).toMatchObject({
      onboardingComplete: true,
      displayName: "Robin",
    });
    expect(db.data.get(programPath)).toEqual({
      ...setupPlan().programState,
      splitType: "full_body",
    });
  });

  it("of two phones finishing setup, keeps the plan of the first", async () => {
    await completeOnboarding.run(
      request("Robin", { splitType: "full_body" }),
      actor
    );
    const first = stored();
    await expect(
      completeOnboarding.run(
        request("Robin", { splitType: "upper_lower" }),
        actor
      )
    ).rejects.toMatchObject({ code: "already-exists" });
    expect(stored()).toEqual(first);
    expect(db.data.get(programPath)).toMatchObject({ splitType: "full_body" });
  });
});

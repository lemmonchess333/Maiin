import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { HEALTH_DATA_CONSENT_VERSION } = require("../lib/healthConsent");
process.env.GCLOUD_PROJECT ||= "demo-tropos";

const admin = require("../lib/adminSdk");
const rateLimiter = require("../rateLimiter");
const accountDeletionLocks = require("../lib/accountDeletionLocks");
const { memoryFirestore } = require("./helpers/memoryFirestore.cjs");
const { setupPlan, setupProfile } = require("./helpers/setupPlan.cjs");
const { completeOnboarding } = require("../index");

const realIsRateLimited = rateLimiter.isRateLimited;
const realActorLock = accountDeletionLocks.assertCallableActorNotDeleting;
const actor = { auth: { uid: "activation-user-v2" } };
const path = "users/activation-user-v2";

function request(platform) {
  return {
    ...setupPlan(),
    ...(platform === undefined ? {} : { onboardingPlatform: platform }),
    profileData: setupProfile({ sex: "male", athleteType: "Runner" }),
    // Setup's agreement to store health details (Priv1 call 1).
    healthDataConsent: { version: HEALTH_DATA_CONSENT_VERSION },
  };
}

let db;
let timestampCalls;
beforeEach(() => {
  db = memoryFirestore();
  timestampCalls = 0;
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

/* App1 (whole-app grill Q27): every new account is stamped with the one
   journey, 2, which the activation report counts. The comparison group,
   its share and its switch are gone, and the app sends no version. */
describe("completeOnboarding activation journey", () => {
  it("stamps every new account 2, with no comparison group", async () => {
    // Uids XB1's hash once put in the comparison group, and a config that
    // once switched v2 off: neither decides anything now.
    db.data.set("system/config", {
      activationJourneyV2Enabled: false,
      activationComparisonPercent: 100,
    });
    for (const uid of ["cohort-0", "cohort-1", "cohort-2"]) {
      expect(
        await completeOnboarding.run(request("ios"), { auth: { uid } })
      ).toEqual({ success: true });
      expect(db.data.get(`users/${uid}`).activationJourneyVersion).toBe(2);
      expect(db.data.get(`users/${uid}`).onboardingPlatform).toBe("ios");
    }
  });

  it("stamps 2 whatever the request says, with its platform when given", async () => {
    // A version in the request decides nothing: the app sends none.
    expect(
      await completeOnboarding.run(
        { ...request(), activationJourneyVersion: 1 },
        actor
      )
    ).toEqual({ success: true });
    expect(db.data.get(path).activationJourneyVersion).toBe(2);
    expect(db.data.get(path).onboardingPlatform).toBeUndefined();

    const other = { auth: { uid: "activation-user-platform" } };
    await completeOnboarding.run(request("web"), other);
    expect(
      db.data.get("users/activation-user-platform").onboardingPlatform
    ).toBe("web");
  });

  it("stamps the first setup's timestamp, sport, platform and launch numbers", async () => {
    expect(await completeOnboarding.run(request("ios"), actor)).toEqual({
      success: true,
    });
    const first = db.data.get(path);
    expect(first.activationJourneyVersion).toBe(2);
    expect(first.onboardingPlatform).toBe("ios");
    expect(first.onboardingSport).toBe("runner");
    expect(first.onboardingCompletedAt).toMatch(/^SERVER_TS_/);
    // App1 Q17: this account's launch numbers are kept from here.
    expect(first.launchMilestones).toEqual({});
  });

  it("refuses a second setup, so nothing it stamped moves", async () => {
    await completeOnboarding.run(request("ios"), actor);
    const kept = {
      firstSession: { atMs: 1, kind: "run", daysSinceSetup: 0 },
    };
    db.data.set(path, { ...db.data.get(path), launchMilestones: kept });
    const first = db.data.get(path);
    const retry = request("web");
    retry.profileData.athleteType = "Lifter";
    await expect(completeOnboarding.run(retry, actor)).rejects.toMatchObject({
      code: "already-exists",
    });
    expect(db.data.get(path)).toEqual(first);
  });

  it("refuses an account set up before, whatever it was stamped", async () => {
    for (const [uid, stamped] of [
      ["activation-user-comparison", 1],
      ["activation-user-unstamped", undefined],
    ]) {
      const before = {
        uid,
        onboardingComplete: true,
        onboardingCompletedAt: "SETUP_BEFORE",
        ...(stamped === undefined ? {} : { activationJourneyVersion: stamped }),
      };
      db.data.set(`users/${uid}`, before);
      await expect(
        completeOnboarding.run(request("ios"), { auth: { uid } })
      ).rejects.toMatchObject({ code: "already-exists" });
      expect(db.data.get(`users/${uid}`)).toEqual(before);
    }
  });

  it("refuses a setup with no week schedule, which only a client from before v7 sent", async () => {
    const { weekSchedule: _none, ...withoutSchedule } = request("ios");
    await expect(
      completeOnboarding.run({ ...withoutSchedule, programState: {} }, actor)
    ).rejects.toMatchObject({ code: "invalid-argument" });
    expect(db.data.has(path)).toBe(false);
  });

  it("rejects an invalid platform and commits no profile", async () => {
    await expect(
      completeOnboarding.run(request("tablet"), actor)
    ).rejects.toMatchObject({ code: "invalid-argument" });
    expect(db.data.has(path)).toBe(false);
  });
});

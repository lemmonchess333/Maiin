/**
 * Setup is not saved without the agreement to store health details (Priv1
 * call 1, owner 2026-11-21).
 *
 * Setup asks before its first body question, and sends the answer beside
 * the plan as `healthDataConsent: { version }`. `completeOnboarding`
 * refuses a setup without it, with a sentence the app shows as it is, and
 * writes nothing; with it, the account carries `{ at, version }`, the time
 * being the server's, whatever the request said.
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
process.env.GCLOUD_PROJECT ||= "demo-tropos";

const admin = require("../lib/adminSdk");
const rateLimiter = require("../rateLimiter");
const accountDeletionLocks = require("../lib/accountDeletionLocks");
const healthConsent = require("../lib/healthConsent");
const { memoryFirestore } = require("./helpers/memoryFirestore.cjs");
const { setupPlan } = require("./helpers/setupPlan.cjs");
const { completeOnboarding, configurePlan } = require("../index");

const realIsRateLimited = rateLimiter.isRateLimited;
const realActorLock = accountDeletionLocks.assertCallableActorNotDeleting;
const actor = { auth: { uid: "consent-user" } };
const path = "users/consent-user";
const planPath = `${path}/programState/current`;
const year = new Date().getUTCFullYear();
const pause = { kind: "ill", since: "2026-12-21", askedWeek: "2026-12-21" };
const runsOff = [{ from: pause.since, until: "2026-12-25", lifts: true }];
const paused = { runPlan: { mode: "rolling", pause } };
const pauseDetails = [
  ["an active pause", paused],
  ["a previous illness", { runsOff }],
  [
    "a return from illness",
    { runPlan: { mode: "rolling", comingBack: { pausedFrom: pause.since } } },
  ],
  [
    "a return after pain",
    { runPlan: { mode: "rolling", comingBack: { fromPain: true } } },
  ],
];

function request(extra) {
  return {
    profileData: {
      weightKg: 70,
      heightCm: 175,
      birthYear: year - 30,
      sex: "female",
      activityLevel: "moderate",
      weekScheduleVersion: 1,
    },
    ...setupPlan(),
    ...extra,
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

describe("completeOnboarding and the health-data agreement", () => {
  it("lets build 38 finish setup but records only the v1 answer", async () => {
    await completeOnboarding.run(
      request({ healthDataConsent: { version: 1, at: "device" } }),
      actor
    );
    const stored = db.data.get(path);
    expect(stored.onboardingComplete).toBe(true);
    expect(stored.healthDataConsent).toEqual({
      version: 1,
      at: expect.stringMatching(/^SERVER_TS_/),
    });
    expect(
      healthConsent.hasCurrentHealthConsent(stored.healthDataConsent)
    ).toBe(false);
  });

  it("keeps an earlier v2 agreement and its date when build 38 finishes setup", async () => {
    const agreed = { at: "agreed-on-other-device", version: 2 };
    db.data.set(path, { healthDataConsent: agreed });
    await completeOnboarding.run(
      request({ healthDataConsent: { version: 1 } }),
      actor
    );
    expect(db.data.get(path)).toMatchObject({
      onboardingComplete: true,
      healthDataConsent: agreed,
    });
  });

  it.each(pauseDetails)(
    "refuses a v1 setup containing %s before writing either document",
    async (_case, detail) => {
      await expect(
        completeOnboarding.run(
          request({
            healthDataConsent: { version: 1 },
            programState: { ...setupPlan().programState, ...detail },
          }),
          actor
        )
      ).rejects.toMatchObject({
        code: "failed-precondition",
        details: { reason: healthConsent.HEALTH_CONSENT_REQUIRED },
      });
      expect(db.data.has(path)).toBe(false);
      expect(db.data.has(planPath)).toBe(false);
    }
  );

  it("stores the agreement with the server's time and the wording's version", async () => {
    await expect(
      completeOnboarding.run(
        request({
          healthDataConsent: {
            version: healthConsent.HEALTH_DATA_CONSENT_VERSION,
          },
        }),
        actor
      )
    ).resolves.toMatchObject({ success: true });
    const stored = db.data.get(path);
    expect(stored.onboardingComplete).toBe(true);
    expect(stored.healthDataConsent).toEqual({
      at: expect.stringMatching(/^SERVER_TS_/),
      version: healthConsent.HEALTH_DATA_CONSENT_VERSION,
    });
  });

  it("keeps the server's time over one the request sends", async () => {
    await completeOnboarding.run(
      request({
        healthDataConsent: {
          version: healthConsent.HEALTH_DATA_CONSENT_VERSION,
          at: "2020-01-01T00:00:00Z",
        },
      }),
      actor
    );
    // The extra key does not make the agreement unacceptable, and the
    // request's date is not the one stored.
    expect(db.data.get(path).healthDataConsent.at).toMatch(/^SERVER_TS_/);
  });

  it("does not take an agreement smuggled in with the profile", async () => {
    await expect(
      completeOnboarding.run(
        request({
          profileData: {
            ...request().profileData,
            healthDataConsent: {
              version: healthConsent.HEALTH_DATA_CONSENT_VERSION,
              at: "2020-01-01T00:00:00Z",
            },
          },
        }),
        actor
      )
    ).rejects.toMatchObject({ code: "failed-precondition" });
    expect(db.data.has(path)).toBe(false);
  });

  it.each([
    ["no agreement", undefined],
    ["an empty one", {}],
    ["an unknown old wording", { version: 0 }],
    ["a legacy version as text", { version: "1" }],
    ["a fractional version", { version: 1.5 }],
    [
      "a wording this server does not know",
      { version: healthConsent.HEALTH_DATA_CONSENT_VERSION + 1 },
    ],
    [
      "a version as text",
      { version: String(healthConsent.HEALTH_DATA_CONSENT_VERSION) },
    ],
    ["a bare yes", true],
  ])("refuses setup with %s, and saves nothing", async (_case, consent) => {
    await expect(
      completeOnboarding.run(request({ healthDataConsent: consent }), actor)
    ).rejects.toMatchObject({
      code: "failed-precondition",
      message: healthConsent.HEALTH_CONSENT_REQUIRED_MESSAGE,
      details: { reason: healthConsent.HEALTH_CONSENT_REQUIRED },
    });
    expect(db.data.has(path)).toBe(false);
    expect(db.data.has(`${path}/programState/current`)).toBe(false);
  });
});

describe("configurePlan with both app versions", () => {
  function rebuild(base, changed, extra = {}) {
    return configurePlan.run(
      {
        ...setupPlan(),
        baseProgramState: base,
        programState: { ...setupPlan().programState, ...changed },
        baseProfile: {},
        profileUpdates: { weekScheduleVersion: 1 },
        ...extra,
      },
      actor
    );
  }

  it("still lets a v1 runner rebuild a normal plan after a gap in the log", async () => {
    const agreed = { at: "old", version: 1 };
    db.data.set(path, { healthDataConsent: agreed });
    const runPlan = { mode: "rolling", comingBack: { daysOff: 21 } };
    await rebuild(null, { runPlan });
    expect(db.data.get(planPath).runPlan).toEqual(runPlan);
    expect(db.data.get(path).healthDataConsent).toEqual(agreed);
  });

  it.each(pauseDetails)(
    "checks the stored answer before saving %s, even if the request claims v2",
    async (_case, detail) => {
      const profile = { healthDataConsent: { at: "old", version: 1 } };
      db.data.set(path, profile);
      await expect(
        rebuild(null, detail, {
          healthDataConsent: { version: 2 },
          supportsTrainingPause: true,
          baseProfile: { healthDataConsent: { version: 2 } },
        })
      ).rejects.toMatchObject({
        code: "failed-precondition",
        details: { reason: healthConsent.HEALTH_CONSENT_REQUIRED },
      });
      expect(db.data.get(path)).toEqual(profile);
      expect(db.data.has(planPath)).toBe(false);
    }
  );

  it("keeps a pause despite an old rebuild using the latest baseline", async () => {
    const base = { ...setupPlan().programState, ...paused };
    db.data.set(path, { healthDataConsent: { at: "current", version: 2 } });
    db.data.set(planPath, base);
    await expect(rebuild(base, {})).rejects.toMatchObject({
      code: "failed-precondition",
    });
    expect(db.data.get(planPath)).toEqual(base);
    expect(db.data.get(path).weekScheduleVersion).toBeUndefined();
  });

  it("lets a current plan finish a pause and ignores the previous transition stamp", async () => {
    db.data.set(path, { healthDataConsent: { at: "current", version: 2 } });
    const base = { ...setupPlan().programState, ...paused };
    db.data.set(planPath, { ...base, planTransitionAt: { _seconds: 11 } });
    await rebuild(
      { ...base, planTransitionAt: { seconds: 11 } },
      { runsOff, planTransitionAt: "not a server timestamp" },
      { supportsTrainingPause: true }
    );
    expect(db.data.get(planPath).runsOff).toEqual(runsOff);
    expect(db.data.get(planPath)).not.toHaveProperty("runPlan");
    expect(db.data.get(planPath)).not.toHaveProperty("planTransitionAt");
  });

  it.each([{}, { runsOff: [] }, { runsOff: "invalid" }])(
    "retains past days off when a rebuild sends %j",
    async (replacement) => {
      db.data.set(path, { healthDataConsent: { at: "current", version: 2 } });
      const base = { ...setupPlan().programState, runsOff };
      db.data.set(planPath, base);
      await rebuild(base, { weekNumber: 4, ...replacement });
      expect(db.data.get(planPath)).toMatchObject({ weekNumber: 4, runsOff });
    }
  );
});

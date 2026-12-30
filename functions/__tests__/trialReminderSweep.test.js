/**
 * trialReminderSweep — the hourly email before a trial's first payment
 * (Sub1, STATUS 2026-10-06), driven whole over an in-memory Firestore with
 * RevenueCat, Auth and Resend faked.
 *
 * The invariants, most costly first:
 *   - A due reminder is sent once, to the address the person signs in
 *     with, and marked; the next run sends nothing.
 *   - RevenueCat is read again first: a trial cancelled or converted since
 *     the last webhook gets no email.
 *   - A failed send is not marked, so the next hour tries again.
 *   - A deleting account gets nothing, and RevenueCat is not called for it.
 *   - No address reaches the logs.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);

/* firebase-functions/v1 needs a project id to construct triggers. */
process.env.GCLOUD_PROJECT = process.env.GCLOUD_PROJECT || "tropos-unit-test";

const { memoryFirestore } = require("./helpers/memoryFirestore.cjs");
const tr = require("../lib/trialReminder");
const { trialReminderSweep, _internals } = require("../trialReminders");
const admin = require("../lib/adminSdk");
const {
  runHour,
  runSweep,
  LOOKBACK_MS,
  RENEWAL_CHECK_HOUR_UTC,
  RENEWAL_LOOKBACK_MS,
  SEND_WITHOUT_REFRESH_MS,
} = _internals;
const { syncUser } = require("../revenueCat");

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const MONTHLY = "com.tropos.app.pro.monthly";
const ENDS_AT = Date.parse("2026-10-04T12:00:00Z");
const ADDRESS = "someone@privaterelay.appleid.com";

/** A user in a 7-day trial ending Sunday 4 October, reminded 1 October. */
function inTrial(overrides = {}) {
  return {
    subscriptionTier: "pro",
    timezone: "Europe/London",
    subscriptionTrial: {
      ...tr.planTrialRecord({
        stored: null,
        trial: {
          productId: MONTHLY,
          store: "app_store",
          startedAtMs: ENDS_AT - 7 * DAY,
          endsAtMs: ENDS_AT,
          willRenew: true,
        },
        timeZone: "Europe/London",
        reportedPrice: {
          productId: MONTHLY,
          amount: 3.99,
          currencyCode: "GBP",
          display: "£3.99",
        },
      }),
      ...overrides,
    },
  };
}

const REMINDER_AT = Date.parse(inTrial().subscriptionTrial.reminderAt);
const CANCEL_BY = Date.parse(inTrial().subscriptionTrial.cancelBy);
const DUE = REMINDER_AT + 5 * 60_000;

let db;
let sent;
let refreshed;
let logs;

function deps(overrides = {}) {
  return {
    db,
    nowMs: DUE,
    logger: {
      log: (...args) => logs.push(["log", ...args]),
      warn: (...args) => logs.push(["warn", ...args]),
      error: (...args) => logs.push(["error", ...args]),
    },
    shouldProceed: async () => true,
    refresh: async (uid) => {
      refreshed.push(uid);
    },
    getEmail: async () => ADDRESS,
    sendEmail: async (message) => {
      sent.push(message);
    },
    ...overrides,
  };
}

const trialOf = (uid) => db.data.get(`users/${uid}`).subscriptionTrial;

/** RevenueCat, re-read, now says this about alice's trial. */
const rewrite = (trial) => async (uid) => {
  refreshed.push(uid);
  const user = db.data.get(`users/${uid}`);
  db.data.set(`users/${uid}`, { ...user, subscriptionTrial: trial });
};

beforeEach(() => {
  db = memoryFirestore({ "users/alice": inTrial() });
  sent = [];
  refreshed = [];
  logs = [];
});

describe("trialReminderSweep", () => {
  it("emails a due reminder once, to the sign-in address, and marks it", async () => {
    expect(await runSweep(deps())).toEqual({ emailed: 1 });
    expect(refreshed).toEqual(["alice"]);
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({
      to: ADDRESS,
      subject: "Reminder: your Tropos Pro trial ends on Sunday 4 October",
    });
    expect(sent[0].text).toContain("£3.99");
    expect(sent[0].html).toContain("<!doctype html>");
    expect(trialOf("alice").reminderEmailedAt).toBe(
      new Date(DUE).toISOString()
    );

    expect(await runSweep(deps({ nowMs: DUE + HOUR }))).toEqual({ sent: 1 });
    expect(sent).toHaveLength(1);
  });

  it("sends nothing before the reminder's instant, or after the last moment to cancel", async () => {
    expect(await runSweep(deps({ nowMs: REMINDER_AT - 1 }))).toEqual({});
    expect(await runSweep(deps({ nowMs: CANCEL_BY }))).toEqual({ late: 1 });
    expect(sent).toEqual([]);
    expect(
      await runSweep(deps({ nowMs: REMINDER_AT + LOOKBACK_MS + 1 }))
    ).toEqual({});
  });

  it("sends nothing when RevenueCat now says the trial was cancelled or converted", async () => {
    const cancelled = { ...inTrial().subscriptionTrial, willRenew: false };
    expect(await runSweep(deps({ refresh: rewrite(cancelled) }))).toEqual({
      cancelled: 1,
    });
    db = memoryFirestore({ "users/alice": inTrial() });
    expect(await runSweep(deps({ refresh: rewrite(null) }))).toEqual({
      none: 1,
    });
    expect(sent).toEqual([]);
  });

  it("waits for RevenueCat while there is time, and sends without it when there is not", async () => {
    const down = async () => {
      throw Object.assign(new Error("down"), { code: "network" });
    };
    expect(await runSweep(deps({ refresh: down }))).toEqual({
      "revenuecat-unavailable": 1,
    });
    expect(sent).toEqual([]);

    const close = CANCEL_BY - SEND_WITHOUT_REFRESH_MS + 1;
    expect(await runSweep(deps({ refresh: down, nowMs: close }))).toEqual({
      emailed: 1,
    });
    expect(sent).toHaveLength(1);
  });

  it("leaves a deleting account alone, without calling RevenueCat", async () => {
    expect(await runSweep(deps({ shouldProceed: async () => false }))).toEqual({
      "account-deleting": 1,
    });
    expect(refreshed).toEqual([]);
    expect(sent).toEqual([]);
  });

  it("sends nothing to an account without an address", async () => {
    expect(await runSweep(deps({ getEmail: async () => null }))).toEqual({
      "no-email": 1,
    });
    expect(trialOf("alice").reminderEmailedAt).toBeNull();
  });

  it("does not mark a failed send, so the next hour tries again, and logs no address", async () => {
    const failing = async () => {
      throw new Error(
        `Resend send failed (422): {"message":"Invalid \`to\` field: ${ADDRESS}"}`
      );
    };
    expect(await runSweep(deps({ sendEmail: failing }))).toEqual({ failed: 1 });
    expect(trialOf("alice").reminderEmailedAt).toBeNull();
    expect(JSON.stringify(logs)).not.toContain(ADDRESS);
    expect(JSON.stringify(logs)).toContain("[address]");

    expect(await runSweep(deps({ nowMs: DUE + HOUR }))).toEqual({ emailed: 1 });
  });

  it("marks only the trial it reminded about", async () => {
    const replaced = {
      ...inTrial().subscriptionTrial,
      endsAt: new Date(ENDS_AT + 30 * DAY).toISOString(),
    };
    const sendThenReplace = async (message) => {
      sent.push(message);
      const user = db.data.get("users/alice");
      db.data.set("users/alice", { ...user, subscriptionTrial: replaced });
    };
    expect(await runSweep(deps({ sendEmail: sendThenReplace }))).toEqual({
      emailed: 1,
    });
    expect(trialOf("alice").reminderEmailedAt).toBeNull();
  });

  it("reminds each person whose reminder is due, and only them", async () => {
    db = memoryFirestore({
      "users/alice": inTrial(),
      "users/bob": inTrial({ reminderAt: new Date(DUE + DAY).toISOString() }),
      "users/carol": { subscriptionTier: "free" },
      "users/dan": inTrial({ willRenew: false }),
    });
    expect(await runSweep(deps())).toEqual({ emailed: 1, cancelled: 1 });
    expect(sent).toHaveLength(1);
    expect(refreshed).toEqual(["alice"]);
  });

  it("sends a deterministic Resend idempotencyKey and stops cleanly at the time limit", async () => {
    await runSweep(deps());
    expect(sent[0].idempotencyKey).toBe(
      `trialReminder/alice/${new Date(ENDS_AT).toISOString()}`
    );

    db = memoryFirestore({
      "users/alice": inTrial(),
      "users/bob": inTrial(),
    });
    sent = [];
    let tick = 0;
    const outcomes = await runSweep(
      deps({
        clock: () => (tick++ === 0 ? 0 : 10_000),
        timeLimitMs: 1_000,
      })
    );
    expect(outcomes).toEqual({ "stopped-at-time-limit": 1 });
    expect(sent).toHaveLength(0);
  });
});

/* RevenueCat gives a renewal's message up after about 80 minutes. The
   account then holds an end date in the past and reads as Free, with the
   renewal paid, until RevenueCat is read again. */
describe("renewals RevenueCat could not tell us about", () => {
  const RUN =
    Date.parse("2026-10-09T00:00:00Z") + RENEWAL_CHECK_HOUR_UTC * HOUR;
  const ENDED = new Date(RUN - 5 * HOUR).toISOString();
  const RENEWED = new Date(RUN + 25 * DAY).toISOString();

  const subscriberOf = (record = {}) => ({
    subscriptionTier: "pro",
    subscriptionSource: "ios_iap",
    subscriptionExpiresAt: record.expiresAt ?? ENDED,
    revenueCat: {
      entitlementActive: true,
      productId: MONTHLY,
      store: "app_store",
      expiresAt: ENDED,
      willRenew: true,
      syncedAtMs: RUN - 30 * DAY,
      ...record,
    },
  });
  /** RevenueCat's own record of a subscription that ends then. */
  const subscriber = (endsAt) => ({
    request_date_ms: RUN,
    subscriber: {
      entitlements: {
        pro: { expires_date: endsAt, product_identifier: MONTHLY },
      },
      subscriptions: {
        [MONTHLY]: {
          expires_date: endsAt,
          store: "app_store",
          period_type: "normal",
        },
      },
      non_subscriptions: {},
    },
  });
  /** The real sync, with RevenueCat answering this end date. */
  const syncedTo = (endsAt) => async (uid) => {
    refreshed.push(uid);
    await syncUser({
      db,
      uid,
      apiKey: "key",
      logger: { log() {}, warn() {}, error() {} },
      fetchImpl: async () => ({
        ok: true,
        json: async () => subscriber(endsAt),
      }),
    });
  };
  const at = (nowMs, overrides = {}) =>
    runHour(deps({ nowMs, refresh: syncedTo(RENEWED), ...overrides }));

  it("moves a renewed account's end date on, once", async () => {
    db = memoryFirestore({ "users/alice": subscriberOf() });
    expect(await at(RUN)).toEqual({ "renewals:read": 1, "renewals:error": 0 });
    expect(db.data.get("users/alice")).toMatchObject({
      subscriptionTier: "pro",
      subscriptionExpiresAt: RENEWED,
    });
    expect(await at(RUN + DAY)).toEqual({
      "renewals:read": 0,
      "renewals:error": 0,
    });
    expect(refreshed).toEqual(["alice"]);
  });

  it("records one that did end, and does not read it again", async () => {
    db = memoryFirestore({ "users/alice": subscriberOf() });
    await at(RUN, { refresh: syncedTo(ENDED) });
    expect(db.data.get("users/alice")).toMatchObject({
      subscriptionTier: "free",
      revenueCat: { entitlementActive: false },
    });
    await at(RUN + DAY, { refresh: syncedTo(ENDED) });
    expect(refreshed).toEqual(["alice"]);
  });

  it("looks once a day, and only at a record active and renewing whose date has just gone by", async () => {
    db = memoryFirestore({
      "users/cancelled": subscriberOf({ willRenew: false }),
      "users/unknown": subscriberOf({ willRenew: null }),
      "users/ended": subscriberOf({ entitlementActive: false }),
      "users/current": subscriberOf({ expiresAt: RENEWED }),
      "users/old": subscriberOf({
        expiresAt: new Date(RUN - RENEWAL_LOOKBACK_MS - 1).toISOString(),
      }),
      "users/free": { subscriptionTier: "free" },
    });
    expect(await at(RUN)).toEqual({ "renewals:read": 0, "renewals:error": 0 });
    db.data.set("users/alice", subscriberOf());
    for (let hour = 1; hour < 24; hour += 1)
      expect(await at(RUN + hour * HOUR)).toEqual({});
    expect(refreshed).toEqual([]);
    await at(RUN + DAY);
    expect(refreshed).toEqual(["alice"]);
  });

  it("leaves a deleting account alone, and one that can't be read for tomorrow", async () => {
    db = memoryFirestore({
      "users/alice": subscriberOf(),
      "users/bob": subscriberOf(),
      "users/leaving": subscriberOf(),
    });
    const refresh = async (uid) => {
      if (uid === "alice") throw new Error(`no answer for ${ADDRESS}`);
      await syncedTo(RENEWED)(uid);
    };
    const shouldProceed = async (_db, uid) => uid !== "leaving";
    expect(await at(RUN, { refresh, shouldProceed })).toEqual({
      "renewals:read": 1,
      "renewals:error": 1,
    });
    expect(refreshed).toEqual(["bob"]);
    expect(JSON.stringify(logs)).not.toContain(ADDRESS);
    await at(RUN + DAY, { shouldProceed });
    expect(refreshed).toEqual(["bob", "alice"]);
  });

  it("never costs the hour its reminders", async () => {
    db = memoryFirestore({ "users/alice": subscriberOf() });
    const users = db.collection("users");
    const broken = {
      ...db,
      collection: () => ({
        ...users,
        where: (field, ...rest) => {
          if (field === "revenueCat.expiresAt") throw new Error("no index");
          return users.where(field, ...rest);
        },
      }),
    };
    expect(await at(RUN, { db: broken })).toEqual({
      "renewals:error": 1,
    });
  });

  it("stops at its time limit", async () => {
    db = memoryFirestore({
      "users/alice": subscriberOf(),
      "users/bob": subscriberOf(),
    });
    let now = 0;
    const refresh = async (uid) => {
      refreshed.push(uid);
      now += 10_000;
    };
    await at(RUN, { refresh, clock: () => now, timeLimitMs: 5_000 });
    expect(refreshed).toEqual(["alice"]);
  });

  /* Everything above calls the sweep's parts. This is the job as the
     schedule runs it, on the real clock, database, key and fetch it takes. */
  describe("the scheduled job", () => {
    const key = process.env.REVENUECAT_REST_KEY;

    beforeEach(() => {
      vi.useFakeTimers({ toFake: ["Date"] });
      db = memoryFirestore({ "users/alice": subscriberOf() });
      const real = admin.firestore;
      Object.defineProperty(admin, "firestore", {
        value: Object.assign(() => db, real),
        configurable: true,
      });
      process.env.REVENUECAT_REST_KEY = "unit-test";
    });
    afterEach(() => {
      vi.useRealTimers();
      vi.unstubAllGlobals();
      delete admin.firestore;
      if (key === undefined) delete process.env.REVENUECAT_REST_KEY;
      else process.env.REVENUECAT_REST_KEY = key;
    });

    it("reads the renewals RevenueCat never told it of, once a day", async () => {
      const fetch = vi.fn(async () => ({
        ok: true,
        json: async () => subscriber(RENEWED),
      }));
      vi.stubGlobal("fetch", fetch);

      vi.setSystemTime(RUN - HOUR);
      await trialReminderSweep.run({}, {});
      expect(db.data.get("jobRuns/trialReminderSweep")).toMatchObject({
        lastOutcome: "ok",
        lastSummary: {},
      });
      expect(fetch).not.toHaveBeenCalled();

      vi.setSystemTime(RUN);
      await trialReminderSweep.run({}, {});
      expect(fetch).toHaveBeenCalledTimes(1);
      expect(String(fetch.mock.calls[0][0])).toContain("alice");
      expect(db.data.get("users/alice")).toMatchObject({
        subscriptionTier: "pro",
        subscriptionExpiresAt: RENEWED,
      });
      expect(db.data.get("jobRuns/trialReminderSweep")).toMatchObject({
        lastOutcome: "ok",
        lastSummary: { "renewals:read": 1, "renewals:error": 0 },
      });
    });
  });
});

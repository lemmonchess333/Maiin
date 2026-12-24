/**
 * webSubscriptionSweep — the hourly emails for Pro bought on troposfit.com,
 * driven whole over an in-memory Firestore with RevenueCat, Auth and Resend
 * faked.
 *
 * The invariants, most costly first:
 *   - Each email goes once, and one that failed goes the next hour.
 *   - RevenueCat is read again first, so nobody who has just cancelled is
 *     told they are about to be charged.
 *   - The end of a subscription is confirmed inside a day even when
 *     RevenueCat cannot be read.
 *   - A deleting account gets nothing.
 *   - The owner hears once about an account paying twice, and no address of
 *     the person's reaches that email or the logs.
 */
import { describe, it, expect, beforeEach } from "vitest";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);

/* firebase-functions/v1 needs a project id to construct triggers. */
process.env.GCLOUD_PROJECT = process.env.GCLOUD_PROJECT || "tropos-unit-test";

const { memoryFirestore } = require("./helpers/memoryFirestore.cjs");
const web = require("../lib/webSubscription");
const { WEB_PRODUCT_ID } = require("../lib/trialReminder");
const { _internals } = require("../webSubscriptionEmails");
const { runSweep, WAIT_FOR_REFRESH_MS } = _internals;

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const ZONE = "Europe/London";
const BOUGHT = Date.parse("2026-12-24T15:30:00Z");
const ENDS = Date.parse("2027-12-24T15:30:00Z");
const iso = (ms) => new Date(ms).toISOString();
const ADDRESS = "someone@privaterelay.appleid.com";
const OWNER = "support@troposfit.com";

function record(overrides = {}, { stored = null, nowMs = BOUGHT + HOUR } = {}) {
  const subscriptions = web.readSubscriptions({
    request_date_ms: nowMs,
    subscriber: {
      subscriptions: {
        [WEB_PRODUCT_ID]: {
          store: "rc_billing",
          is_sandbox: false,
          period_type: "normal",
          purchase_date: iso(BOUGHT),
          expires_date: iso(ENDS),
          ...overrides,
        },
      },
    },
  });
  return web.planWebSubscription({
    stored,
    subscriptions,
    nowMs,
    timeZone: ZONE,
  });
}
const confirmed = () =>
  web.markSent(record(), "confirmation", { sentAtMs: BOUGHT, timeZone: ZONE });

let db;
let sent;
let refreshed;
let logs;
const stored = () => db.data.get("users/ana").webSubscription;
const put = (webSubscription) =>
  db.data.set("users/ana", { timezone: ZONE, webSubscription });

function run(nowMs, overrides = {}) {
  const logger = {};
  for (const level of ["log", "warn", "error"])
    logger[level] = (...args) => logs.push([level, ...args]);
  return runSweep({
    db,
    nowMs,
    logger,
    shouldProceed: async () => true,
    refresh: async (uid) => {
      refreshed.push(uid);
    },
    getEmail: async () => ADDRESS,
    sendEmail: async (message) => {
      sent.push(message);
    },
    ownerEmail: OWNER,
    ...overrides,
  });
}

beforeEach(() => {
  db = memoryFirestore();
  sent = [];
  refreshed = [];
  logs = [];
  put(confirmed());
});

describe("webSubscriptionSweep", () => {
  it("reads nothing while nothing is due", async () => {
    expect(await run(BOUGHT + 100 * DAY)).toEqual({});
    expect(refreshed).toEqual([]);
  });

  it("sends the two reminders a year, each once", async () => {
    const early = Date.parse("2027-11-24T10:20:00Z");
    expect(await run(early)).toEqual({ reminderEarly: 1 });
    expect(sent[0]).toMatchObject({
      to: ADDRESS,
      subject:
        "Reminder: Tropos Pro renews on Friday 24 December 2027 for £39.99",
    });
    expect(await run(early + HOUR)).toEqual({});
    expect(await run(Date.parse("2027-12-15T10:20:00Z"))).toEqual({
      reminderLate: 1,
    });
    expect(sent[1].subject).toMatch(/^Second reminder: /);
    expect(stored().nextNoticeAt).toBeNull();
  });

  it("sends a confirmation the purchase could not", async () => {
    put(record());
    expect(await run(BOUGHT + HOUR)).toEqual({ confirmation: 1 });
    expect(stored().sent.confirmation).toBe(iso(BOUGHT + HOUR));
  });

  it("does not remind someone who has just cancelled: it says that it is ending", async () => {
    const at = Date.parse("2027-11-24T10:20:00Z");
    const outcomes = await run(at, {
      refresh: async () =>
        put(
          record(
            { unsubscribe_detected_at: iso(at - 60_000) },
            { stored: confirmed(), nowMs: at }
          )
        ),
    });
    expect(outcomes).toEqual({ cancelled: 1 });
    expect(sent[0].subject).toBe(
      "Your Tropos Pro subscription will end on Friday 24 December 2027"
    );
  });

  it("tries again next hour when the email fails, and logs no address", async () => {
    put(record());
    const failing = async () => {
      throw new Error(`could not reach ${ADDRESS}`);
    };
    expect(await run(BOUGHT + HOUR, { sendEmail: failing })).toEqual({
      failed: 1,
    });
    expect(stored().sent.confirmation).toBeNull();
    expect(JSON.stringify(logs)).not.toContain(ADDRESS);
    expect(await run(BOUGHT + 2 * HOUR)).toEqual({ confirmation: 1 });
  });

  it("waits for RevenueCat for half a day, then goes on what it last said", async () => {
    const at = BOUGHT + 40 * DAY;
    put(
      record(
        { unsubscribe_detected_at: iso(at) },
        { stored: confirmed(), nowMs: at }
      )
    );
    const down = async () => {
      throw new Error("503");
    };
    expect(await run(at + HOUR, { refresh: down })).toEqual({
      "revenuecat-unavailable": 1,
    });
    expect(sent).toEqual([]);
    expect(
      await run(at + WAIT_FOR_REFRESH_MS + HOUR, { refresh: down })
    ).toEqual({ cancelled: 1 });
  });

  it("says that an unpaid subscription is over only on a fresh read", async () => {
    const unpaid = { billing_issues_detected_at: iso(ENDS) };
    const failed = record(unpaid, { stored: confirmed(), nowMs: ENDS + HOUR });
    const over = ENDS + 31 * DAY + HOUR;
    put(failed);
    expect(await run(ENDS + 20 * DAY)).toEqual({});
    // Days without RevenueCat: a late payment would make it false.
    const down = async () => {
      throw new Error("503");
    };
    expect(await run(over + 3 * DAY, { refresh: down })).toEqual({
      "revenuecat-unavailable": 1,
    });
    expect(sent).toEqual([]);
    expect(await run(over + 4 * DAY)).toEqual({ lapsed: 1 });
    expect(await run(over + 5 * DAY)).toEqual({});

    // Paid on the last day, and the webhook never came.
    put(failed);
    sent = [];
    const paidAt = ENDS + 30 * DAY;
    const outcomes = await run(over, {
      refresh: async () =>
        put(
          record(
            {
              purchase_date: iso(paidAt),
              expires_date: iso(paidAt + 366 * DAY),
            },
            { stored: failed, nowMs: over }
          )
        ),
    });
    expect(outcomes).toEqual({ renewed: 1 });
    expect(sent[0].subject).toMatch(/^Tropos Pro has renewed: /);
  });

  it("gives up on an email whose time has passed, and stops looking at it", async () => {
    put({ ...record(), nextNoticeAt: iso(BOUGHT) });
    expect(await run(BOUGHT + 20 * DAY)).toEqual({ "nothing-due": 1 });
    expect(sent).toEqual([]);
    expect(stored().nextNoticeAt).toBe("2027-11-24T10:00:00.000Z");
  });

  it("sends nothing to an account being deleted or without an address", async () => {
    put(record());
    expect(
      await run(BOUGHT + HOUR, { shouldProceed: async () => false })
    ).toEqual({
      "account-deleting": 1,
    });
    expect(refreshed).toEqual([]);
    expect(await run(BOUGHT + HOUR, { getEmail: async () => null })).toEqual({
      "no-email": 1,
    });
    expect(sent).toEqual([]);
  });

  it("tells the owner once about an account paying twice", async () => {
    db.data.set("users/ana", {
      email: ADDRESS,
      billingConflict: {
        key: "app_store+rc_billing@x",
        stores: ["app_store", "rc_billing"],
        detectedAt: iso(BOUGHT),
        alertAt: iso(BOUGHT),
        alertedAt: null,
      },
    });
    expect(await run(BOUGHT + HOUR)).toEqual({ "owner-told": 1 });
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({
      to: OWNER,
      subject: "Someone is paying for Pro twice",
    });
    expect(sent[0].text).toContain("the App Store and troposfit.com");
    expect(sent[0].text).toContain("RevenueCat customer: ana");
    expect(JSON.stringify(sent[0])).not.toContain(ADDRESS);
    expect(await run(BOUGHT + 2 * HOUR)).toEqual({});
  });
});

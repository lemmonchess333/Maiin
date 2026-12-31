/**
 * The hourly run's two notices (trialReminders.js sendNotices), driven whole:
 * RevenueCat's snapshots go through syncUser into an in-memory Firestore, and
 * the sweep reads what they planned. Auth and Resend are faked.
 *
 * The invariants, most costly first:
 *   - One email for one event, though the webhook repeats, two runs overlap
 *     or a run dies between sending and marking.
 *   - A failed send is tried again the next hour, and stops once it is too
 *     late to be of use, with an error the morning's check reports.
 *   - A deleting account gets nothing, and RevenueCat is not called for it.
 *   - RevenueCat is read again first: renewal turned back on, or a refund,
 *     since the last webhook changes what is sent.
 *   - No address reaches the logs.
 */
import { describe, it, expect, beforeEach } from "vitest";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);

/* firebase-functions/v1 needs a project id to construct triggers. */
process.env.GCLOUD_PROJECT = process.env.GCLOUD_PROJECT || "tropos-unit-test";

const { memoryFirestore } = require("./helpers/memoryFirestore.cjs");
const { failuresIn } = require("../lib/jobRuns");
const { runHour, sendNotices, SEND_WITHOUT_REFRESH_MS } =
  require("../trialReminders")._internals;
const { syncUser } = require("../revenueCat");

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const MONTHLY = "com.tropos.app.pro.monthly";
const START = Date.parse("2027-01-08T14:30:00Z");
const TRIAL_END = START + 7 * DAY;
const ADDRESS = "someone@example.com";
const iso = (ms) => new Date(ms).toISOString();

let db;
let sent;
let refreshed;
let logs;
/** What RevenueCat says of alice now. */
let truth;

const inTrial = { periodType: "trial", start: START, end: TRIAL_END };
const paid = {
  periodType: "normal",
  start: TRIAL_END,
  end: TRIAL_END + 31 * DAY,
};

const sync = (at, uid = "alice") =>
  syncUser({
    db,
    uid,
    apiKey: "key",
    logger: { warn: () => {}, log: () => {} },
    fetchImpl: async () => ({
      ok: true,
      json: async () => ({
        request_date_ms: at,
        subscriber: {
          entitlements: {
            pro: {
              expires_date: iso(truth.end),
              product_identifier: MONTHLY,
            },
          },
          subscriptions: {
            [MONTHLY]: {
              store: "app_store",
              is_sandbox: false,
              ownership_type: "PURCHASED",
              period_type: truth.periodType,
              purchase_date: iso(truth.start),
              expires_date: iso(truth.end),
              unsubscribe_detected_at: truth.offAt ? iso(truth.offAt) : null,
              refunded_at: truth.refundedAt ? iso(truth.refundedAt) : null,
              billing_issues_detected_at: null,
            },
          },
        },
      }),
    }),
  });

function deps(nowMs, overrides = {}) {
  const log =
    (level) =>
    (...args) =>
      logs.push([level, ...args]);
  return {
    db,
    nowMs,
    logger: { log: log("log"), warn: log("warn"), error: log("error") },
    shouldProceed: async () => true,
    refresh: async (uid) => {
      refreshed.push(uid);
      await sync(nowMs, uid);
    },
    getEmail: async () => ADDRESS,
    sendEmail: async (message) => {
      sent.push(message);
    },
    manageUrl: "https://example.com/settings/account",
    ...overrides,
  };
}

const notices = () => db.data.get("users/alice").subscriptionNotices;

/** Alice's trial converts, and the webhook says so five minutes later. */
async function convert() {
  truth = inTrial;
  await sync(START);
  truth = paid;
  await sync(TRIAL_END + 5 * 60_000);
}
/** Alice turns renewal off two days into the paid month. */
const OFF = TRIAL_END + 2 * DAY;
async function cancel() {
  truth = paid;
  await sync(OFF - HOUR);
  truth = { ...paid, offAt: OFF };
  await sync(OFF + 60_000);
}

beforeEach(() => {
  db = memoryFirestore({
    "users/alice": { subscriptionTier: "free", timezone: "Europe/London" },
  });
  sent = [];
  refreshed = [];
  logs = [];
});

describe("the hourly run's notices", () => {
  it("sends the 14 days to cancel once, and marks it", async () => {
    await convert();
    const now = TRIAL_END + 30 * 60_000;
    expect(await runHour(deps(now))).toEqual({ "renewal:emailed": 1 });
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({
      to: ADDRESS,
      subject:
        "Your Tropos Pro subscription is continuing: you have 14 days to cancel",
      idempotencyKey: `renewalNotice/alice/${iso(TRIAL_END)}`,
    });
    expect(notices().renewal).toMatchObject({
      dueAt: null,
      claimedAt: null,
      emailedAt: iso(now),
    });
    // The webhook again, and the hours after.
    await sync(now + 1000);
    expect(await runHour(deps(now + HOUR))).toEqual({});
    expect(await runHour(deps(now + 2 * HOUR))).toEqual({});
    expect(sent).toHaveLength(1);
  });

  it("confirms each cancelling once, and again after it was turned back on", async () => {
    await cancel();
    const now = OFF + 30 * 60_000;
    expect(await runHour(deps(now))).toEqual({ "cancellation:emailed": 1 });
    expect(sent[0].subject).toBe(
      "Cancellation confirmed: Tropos Pro ends on Monday 15 February"
    );
    await sync(now + 1000);
    expect(await runHour(deps(now + HOUR))).toEqual({});

    truth = paid;
    await sync(OFF + DAY);
    truth = { ...paid, offAt: OFF + 2 * DAY };
    await sync(OFF + 2 * DAY + 1000);
    await runHour(deps(OFF + 2 * DAY + 10 * 60_000));
    expect(sent.map((m) => m.idempotencyKey)).toEqual([
      `cancellationNotice/alice/${iso(OFF)}`,
      `cancellationNotice/alice/${iso(OFF + 2 * DAY)}`,
    ]);
  });

  it("sends one email when two runs overlap", async () => {
    await cancel();
    const now = OFF + 30 * 60_000;
    let second;
    const first = await sendNotices(
      deps(now, {
        sendEmail: async (message) => {
          // Another run starts while this one is sending.
          second ??= await sendNotices(deps(now + 60_000));
          sent.push(message);
        },
      })
    );
    expect(first).toEqual({ "cancellation:emailed": 1 });
    expect(second).toEqual({ "cancellation:in-flight": 1 });
    expect(sent).toHaveLength(1);
  });

  it("sends one email when two runs read the same notice before either claims it", async () => {
    await cancel();
    const now = OFF + 30 * 60_000;
    let second;
    const first = await sendNotices(
      deps(now, {
        getEmail: async () => {
          second ??= await sendNotices(deps(now));
          return ADDRESS;
        },
      })
    );
    expect(second).toEqual({ "cancellation:emailed": 1 });
    expect(first).toEqual({ "cancellation:in-flight": 1 });
    expect(sent).toHaveLength(1);
  });

  it("sends with the same key after a run that died before marking", async () => {
    await cancel();
    const now = OFF + 30 * 60_000;
    await expect(
      sendNotices(
        deps(now, {
          sendEmail: async (message) => {
            sent.push(message);
            db.failures.set("update:users/alice", new Error("killed"));
          },
        })
      )
    ).resolves.toEqual({ "cancellation:error": 1 });
    db.failures.clear();
    expect(notices().cancellation.emailedAt).toBeNull();
    // Resend knows the key, and answers without a second email.
    expect(
      await sendNotices(
        deps(now + HOUR, {
          sendEmail: async (message) => {
            expect(message.idempotencyKey).toBe(sent[0].idempotencyKey);
            throw Object.assign(new Error("conflict"), { status: 409 });
          },
        })
      )
    ).toEqual({ "cancellation:emailed": 1 });
    expect(notices().cancellation.emailedAt).toBe(iso(now + HOUR));
  });

  it("tries a failed send again the next hour, and says it failed", async () => {
    await cancel();
    const now = OFF + 30 * 60_000;
    const failing = deps(now, {
      sendEmail: async () => {
        throw Object.assign(new Error(`no route to ${ADDRESS}`), {
          status: 503,
        });
      },
    });
    const outcome = await runHour(failing);
    expect(outcome).toEqual({ "cancellation:error": 1 });
    expect(failuresIn(outcome)).toBe(1);
    expect(notices().cancellation).toMatchObject({
      claimedAt: null,
      emailedAt: null,
    });
    expect(JSON.stringify(logs)).not.toContain(ADDRESS);
    expect(await runHour(deps(now + HOUR))).toEqual({
      "cancellation:emailed": 1,
    });
  });

  it("gives up on an address refused for good, but not on a refused key", async () => {
    await cancel();
    const refuse = (status) => ({
      sendEmail: async () => {
        throw Object.assign(new Error("refused"), { status });
      },
    });
    const now = OFF + 30 * 60_000;
    expect(await sendNotices(deps(now, refuse(403)))).toEqual({
      "cancellation:error": 1,
    });
    expect(notices().cancellation.dueAt).not.toBeNull();
    expect(await sendNotices(deps(now + HOUR, refuse(422)))).toEqual({
      "cancellation:failed": 1,
    });
    expect(notices().cancellation).toMatchObject({
      dueAt: null,
      emailedAt: null,
    });
  });

  it("stops for the hour at Resend's limit, and leaves the rest due", async () => {
    await cancel();
    db.data.set("users/bob", structuredClone(db.data.get("users/alice")));
    let calls = 0;
    const outcome = await sendNotices(
      deps(OFF + 30 * 60_000, {
        sendEmail: async () => {
          calls += 1;
          throw Object.assign(new Error("too many"), { status: 429 });
        },
      })
    );
    expect(calls).toBe(1);
    expect(outcome).toEqual({ "cancellation:error": 1 });
    expect(notices().cancellation).toMatchObject({ claimedAt: null });
    expect(notices().cancellation.dueAt).not.toBeNull();
  });

  it("gives up once it is too late, and says so", async () => {
    await cancel();
    const outcome = await sendNotices(deps(OFF + 4 * DAY));
    expect(outcome).toEqual({ "cancellation:error": 1 });
    expect(sent).toEqual([]);
    expect(notices().cancellation).toMatchObject({
      dueAt: null,
      emailedAt: null,
    });
    expect(logs.map(([level]) => level)).toContain("error");
    expect(await sendNotices(deps(OFF + 4 * DAY + HOUR))).toEqual({});
  });

  it("reads RevenueCat first: turned back on since, nothing is sent", async () => {
    await cancel();
    truth = paid;
    expect(await sendNotices(deps(OFF + 30 * 60_000))).toEqual({
      "cancellation:none": 1,
    });
    expect(refreshed).toEqual(["alice"]);
    expect(sent).toEqual([]);
  });

  it("reads RevenueCat first: refunded since, it is the refund that is confirmed", async () => {
    await convert();
    const refundedAt = TRIAL_END + 10 * 60_000;
    truth = { ...paid, end: refundedAt, refundedAt };
    const now = TRIAL_END + 30 * 60_000;
    // The 14-day email would say an ended subscription is continuing.
    expect(await sendNotices(deps(now))).toEqual({ "renewal:over": 1 });
    expect(await sendNotices(deps(now + HOUR))).toEqual({
      "cancellation:emailed": 1,
    });
    expect(sent).toHaveLength(1);
    expect(sent[0].text).toContain("when Apple refunded your payment");
  });

  it("waits for RevenueCat, but not past half a day", async () => {
    await cancel();
    const down = {
      refresh: async () => {
        throw new Error("http-503");
      },
    };
    const heard = OFF + 60_000;
    expect(await sendNotices(deps(heard + HOUR, down))).toEqual({
      "cancellation:revenuecat-unavailable": 1,
    });
    expect(
      await sendNotices(deps(heard + SEND_WITHOUT_REFRESH_MS, down))
    ).toEqual({ "cancellation:emailed": 1 });
  });

  it("sends nothing to a deleting account, and asks RevenueCat nothing", async () => {
    await cancel();
    expect(
      await sendNotices(
        deps(OFF + 30 * 60_000, { shouldProceed: async () => false })
      )
    ).toEqual({ "cancellation:account-deleting": 1 });
    expect(refreshed).toEqual([]);
    expect(sent).toEqual([]);
  });

  it("asks once about an account with no address", async () => {
    await cancel();
    const nobody = { getEmail: async () => null };
    expect(await sendNotices(deps(OFF + HOUR, nobody))).toEqual({
      "cancellation:no-email": 1,
    });
    expect(await sendNotices(deps(OFF + 2 * HOUR, nobody))).toEqual({});
  });

  it("goes on past one account's failure, and can't fail the reminders", async () => {
    await cancel();
    db.data.set("users/aaron", structuredClone(db.data.get("users/alice")));
    const outcome = await sendNotices(
      deps(OFF + 30 * 60_000, {
        getEmail: async (uid) => {
          if (uid === "aaron") throw new Error(`lookup ${ADDRESS}`);
          return ADDRESS;
        },
      })
    );
    expect(outcome).toEqual({
      "cancellation:error": 1,
      "cancellation:emailed": 1,
    });
    expect(JSON.stringify(logs)).not.toContain(ADDRESS);

    const users = db.collection.bind(db);
    let queries = 0;
    const broken = {
      ...db,
      collection: (name) => {
        // The reminders' own query is the run's first.
        queries += 1;
        if (queries > 1) throw new Error("query failed");
        return users(name);
      },
    };
    expect(await runHour(deps(OFF + 5 * HOUR, { db: broken }))).toMatchObject({
      "notices:error": 1,
    });
  });

  it("stops at its time limit and leaves the rest for the next hour", async () => {
    await cancel();
    db.data.set("users/bob", structuredClone(db.data.get("users/alice")));
    let t = 0;
    const outcome = await sendNotices(
      deps(OFF + 30 * 60_000, { clock: () => (t += 60), timeLimitMs: 100 })
    );
    expect(outcome).toEqual({
      "cancellation:emailed": 1,
      "cancellation:stopped-at-time-limit": 1,
    });
    expect(sent).toHaveLength(1);
  });
});

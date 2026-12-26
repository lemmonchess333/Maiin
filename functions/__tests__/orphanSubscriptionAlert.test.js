/**
 * A subscription bought on troposfit.com whose Tropos account has gone
 * (lib/orphanSubscriptionAlert.js), driven through the real deletion, the
 * real webhook and the retry job, with Firestore in memory.
 *
 * The invariants, most costly first:
 *   - The owner is told, whatever fails on the way: what is owed is written
 *     before the account's record goes, and kept until the email has gone.
 *   - A payment taken later for an account that no longer exists tells them
 *     too, however long ago it was deleted.
 *   - Neither is said twice, or said of a subscription that can't charge.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);

/* firebase-functions/v1 needs a project id to construct triggers. */
process.env.GCLOUD_PROJECT = process.env.GCLOUD_PROJECT || "tropos-unit-test";

const { memoryFirestore } = require("./helpers/memoryFirestore.cjs");
const { deleteAccount } = require("../accountDeletion");
const { retryBilling } = require("../lib/accountDeletionRetry");
const { handleWebhook } = require("../revenueCat")._internals;
const admin = require("../lib/adminSdk");
const jobRuns = require("../lib/jobRuns");
const { resumeAccountDeletions } = require("../index");

const now = Date.parse("2027-12-28T12:00:00Z");
const MINUTE = 60_000;
const DAY = 86_400_000;
const iso = (ms) => new Date(ms).toISOString();
const logger = { log: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() };

let sendEmail;
beforeEach(() => {
  sendEmail = vi.fn().mockResolvedValue(undefined);
  for (const said of Object.values(logger)) said.mockClear();
});

const queued = (db) =>
  [...db.data.keys()].filter((path) =>
    path.startsWith("accountDeletionBilling/")
  );
const runJob = (firestore, at = now + 5 * MINUTE) =>
  retryBilling({ firestore, logger, now: at, sendEmail });

describe("deleting an account with a website subscription", () => {
  const setup = (user) => ({
    firestore: memoryFirestore({ "users/alice": user }),
    auth: { deleteUser: vi.fn() },
    storageBucket: { deleteFiles: vi.fn() },
    uid: "alice",
    logger,
    now,
  });
  const renewing = {
    webSubscription: { status: "renewing", endsAt: iso(now + 300 * DAY) },
  };

  it("tells the owner which customer to cancel, once the account has gone", async () => {
    const ctx = setup(renewing);
    await deleteAccount(ctx);
    expect(ctx.firestore.data.has("users/alice")).toBe(false);
    await runJob(ctx.firestore);
    expect(sendEmail).toHaveBeenCalledOnce();
    const email = sendEmail.mock.calls[0][0];
    expect(email.to).toBe("support@troposfit.com");
    expect(email.text).toContain("RevenueCat customer: alice");
    expect(email.text).toMatch(/cancel the subscription/);
    // RevenueCat's own email before a renewal may still reach them.
    expect(email.text).not.toMatch(/nothing else/);
    expect(email.idempotencyKey).toContain("alice");
    expect(queued(ctx.firestore)).toEqual([]);
    await runJob(ctx.firestore, now + DAY);
    expect(sendEmail).toHaveBeenCalledOnce();
  });

  it("keeps what is owed until the email goes", async () => {
    const ctx = setup(renewing);
    await deleteAccount(ctx);
    sendEmail.mockRejectedValueOnce(
      new Error("Resend refused support@troposfit.com")
    );
    await runJob(ctx.firestore);
    expect(queued(ctx.firestore)).toHaveLength(1);
    expect(JSON.stringify(logger.warn.mock.calls)).not.toContain("@");
    await runJob(ctx.firestore, now + DAY);
    expect(sendEmail).toHaveBeenCalledTimes(2);
    expect(queued(ctx.firestore)).toEqual([]);
  });

  it("does not erase the account when it can't write down what is owed", async () => {
    const ctx = setup(renewing);
    ctx.firestore.failures.set(
      "set:accountDeletionBilling/web_alice",
      new Error("outage")
    );
    await expect(deleteAccount(ctx)).rejects.toThrow("outage");
    expect(ctx.firestore.data.has("users/alice")).toBe(true);
    expect(ctx.auth.deleteUser).not.toHaveBeenCalled();
  });

  it("says it once for a deletion that takes several attempts", async () => {
    const ctx = setup(renewing);
    ctx.firestore.failures.set("recursiveDelete:users/alice", new Error("no"));
    await expect(deleteAccount(ctx)).rejects.toThrow("no");
    await runJob(ctx.firestore);
    ctx.firestore.failures.clear();
    await deleteAccount({ ...ctx, now: now + DAY });
    await runJob(ctx.firestore, now + 2 * DAY);
    expect(ctx.auth.deleteUser).toHaveBeenCalledOnce();
    expect(sendEmail).toHaveBeenCalledOnce();
  });

  it("tells the owner beside a Stripe cancellation, and each settles by itself", async () => {
    const ctx = setup({ ...renewing, stripeSubscriptionId: "sub_1" });
    const cancel = vi.fn().mockRejectedValue(new Error("Stripe is down"));
    await deleteAccount({ ...ctx, cancelStripeSubscription: cancel });
    await retryBilling({
      firestore: ctx.firestore,
      logger,
      now: now + DAY,
      cancel,
      sendEmail,
    });
    expect(sendEmail).toHaveBeenCalledOnce();
    expect(cancel).toHaveBeenCalledTimes(2);
    expect(queued(ctx.firestore)).toEqual(["accountDeletionBilling/alice"]);
  });

  it.each([
    [
      "a renewal refused 5 days ago",
      { webSubscription: { status: "billing", endsAt: iso(now - 5 * DAY) } },
      1,
    ],
    [
      "a renewal that has not arrived yet",
      { webSubscription: { status: "ended", endsAt: iso(now - DAY) } },
      1,
    ],
    [
      "a renewal refused 40 days ago",
      { webSubscription: { status: "billing", endsAt: iso(now - 40 * DAY) } },
      0,
    ],
    [
      "one already cancelled",
      { webSubscription: { status: "cancelled", endsAt: iso(now + DAY) } },
      0,
    ],
    [
      "a refunded one",
      { webSubscription: { status: "refunded", endsAt: iso(now + DAY) } },
      0,
    ],
    ["an App Store subscription", { subscriptionSource: "ios_iap" }, 0],
  ])("for %s", async (_, user, times) => {
    const ctx = setup(user);
    await deleteAccount(ctx);
    await runJob(ctx.firestore);
    expect(sendEmail).toHaveBeenCalledTimes(times);
  });
});

describe("a website payment for an account that has gone", () => {
  const renewal = (overrides = {}) => ({
    type: "RENEWAL",
    id: "evt-1",
    app_user_id: "alice",
    store: "RC_BILLING",
    environment: "PRODUCTION",
    ...overrides,
  });
  async function deliver(db, event) {
    const res = {
      status(code) {
        res.code = code;
        return res;
      },
      json() {
        return res;
      },
    };
    await handleWebhook(
      {
        method: "POST",
        headers: { authorization: "s" },
        body: { event },
      },
      res,
      {
        db,
        webhookAuth: "s",
        apiKey: "k",
        fetchImpl: vi.fn(async () => ({ ok: false, status: 500 })),
        serverTimestamp: () => "T",
        logger,
      }
    );
    return res.code;
  }

  it.each([
    [
      "while its deletion is remembered",
      { "deletedAccounts/alice": { uid: "alice", deletedAt: now } },
    ],
    // The record of a deletion goes after 90 days; the renewal comes in a year.
    ["a year later, when nothing remembers it", {}],
  ])("tells the owner once, %s", async (_, seed) => {
    const db = memoryFirestore(seed);
    expect(await deliver(db, renewal())).toBe(200);
    expect(await deliver(db, renewal())).toBe(200);
    await runJob(db, Date.now() + MINUTE);
    expect(sendEmail).toHaveBeenCalledOnce();
    const { subject, text } = sendEmail.mock.calls[0][0];
    expect(subject).toMatch(/charged/);
    expect(text).toContain("RevenueCat customer: alice");
    expect(text).toMatch(/Refund the payment/);
    expect(queued(db)).toEqual([]);
  });

  it("asks RevenueCat to send the event again when it can't write it down", async () => {
    const db = memoryFirestore();
    db.failures.set("set:accountDeletionBilling/charge_evt-1", new Error("no"));
    expect(await deliver(db, renewal())).toBe(500);
    db.failures.clear();
    expect(await deliver(db, renewal())).toBe(200);
    expect(queued(db)).toHaveLength(1);
  });

  it("says when no real card was charged", async () => {
    const db = memoryFirestore();
    await deliver(db, renewal({ environment: "SANDBOX" }));
    await runJob(db, Date.now() + MINUTE);
    expect(sendEmail.mock.calls[0][0].text).toContain("sandbox purchase");
  });

  it.each([
    [
      "an App Store renewal, which only the person can stop",
      { store: "APP_STORE" },
    ],
    ["a website subscription that ended", { type: "EXPIRATION" }],
    ["one that was cancelled", { type: "CANCELLATION" }],
  ])("says nothing about %s", async (_, overrides) => {
    const db = memoryFirestore();
    expect(await deliver(db, renewal(overrides))).toBe(200);
    expect(queued(db)).toEqual([]);
  });

  it("says nothing about an account that is there", async () => {
    const db = memoryFirestore({ "users/alice": {} });
    await deliver(db, renewal());
    expect(queued(db)).toEqual([]);
  });
});

/** The job as it is deployed: every test above hands retryBilling its own
 *  sender, so only this one fails if index.js stops giving it one. */
describe("the five-minute job", () => {
  const { recordJobRun } = jobRuns;
  const stand = (name, value) =>
    Object.defineProperty(admin, name, { value, configurable: true });

  afterEach(() => {
    for (const name of ["firestore", "auth", "storage"]) delete admin[name];
    jobRuns.recordJobRun = recordJobRun;
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it("emails the owner through Resend, and lets the task go", async () => {
    const db = memoryFirestore({
      "accountDeletionBilling/web_alice": {
        alert: "deleted",
        uid: "alice",
        sandbox: false,
        nextAttemptAt: new Date(0),
      },
    });
    stand("firestore", () => db);
    stand("auth", () => ({}));
    stand("storage", () => ({ bucket: () => ({}) }));
    jobRuns.recordJobRun = (_db, _name, job) => job();
    vi.stubEnv("RESEND_API_KEY", "re_test_key");
    const fetched = vi.fn().mockResolvedValue({ ok: true });
    vi.stubGlobal("fetch", fetched);

    await resumeAccountDeletions.run({});

    expect(fetched).toHaveBeenCalledOnce();
    const [url, init] = fetched.mock.calls[0];
    expect(new URL(url).host).toBe("api.resend.com");
    const email = JSON.parse(init.body);
    expect(email.to).toContain("support@troposfit.com");
    expect(email.text).toContain("RevenueCat customer: alice");
    expect(queued(db)).toEqual([]);
  });
});

/**
 * getWebAccount, and a purchase on troposfit.com reaching the account
 * (lib/webSubscription.js through revenueCat.js), driven whole: the real
 * handlers, deletion lock and limiter, an in-memory Firestore, and
 * RevenueCat, Auth and Resend faked.
 *
 * The invariants, most costly first:
 *   - Nobody who already has Pro, or has no Tropos account to put it on, is
 *     told otherwise, so nobody is sold it twice or loses it.
 *   - Pro always turns on, whatever happens to the email.
 *   - The confirmation goes before Pro does, once.
 *   - A sandbox purchase is not Pro for anyone who is not on the list.
 *   - RevenueCat down is "try again", never "you have nothing".
 */
import { describe, it, expect, beforeEach } from "vitest";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);

/* firebase-functions/v1 needs a project id to construct triggers. */
process.env.GCLOUD_PROJECT = process.env.GCLOUD_PROJECT || "tropos-unit-test";

const { memoryFirestore } = require("./helpers/memoryFirestore.cjs");
const { WEB_PRODUCT_ID } = require("../lib/trialReminder");
const { _internals } = require("../revenueCat");
const {
  handleWebAccount,
  handleSync,
  SUBSCRIBERS_API,
  WEB_ACCOUNT_RATE_LIMIT,
} = _internals;

const DAY = 86_400_000;
const NOW = Date.now();
const iso = (ms) => new Date(ms).toISOString();
const ADDRESS = "someone@privaterelay.appleid.com";
const APPLE_YEARLY = "com.tropos.app.pro.yearly";

const purchase = (store, overrides = {}) => ({
  store,
  is_sandbox: false,
  period_type: "normal",
  ownership_type: "PURCHASED",
  purchase_date: iso(NOW - 60_000),
  original_purchase_date: iso(NOW - 60_000),
  expires_date: iso(NOW + 365 * DAY),
  grace_period_expires_date: null,
  unsubscribe_detected_at: null,
  billing_issues_detected_at: null,
  refunded_at: null,
  ...overrides,
});

/** RevenueCat's answer with `pro` behind the first subscription given. */
function subscriber(subscriptions, atMs = NOW) {
  const [productId] = Object.keys(subscriptions);
  const first = subscriptions[productId];
  return {
    request_date_ms: atMs,
    subscriber: {
      subscriptions,
      entitlements: first
        ? {
            pro: {
              expires_date: first.expires_date,
              grace_period_expires_date: null,
              product_identifier: productId,
              purchase_date: first.purchase_date,
            },
          }
        : {},
    },
  };
}

let db;
let answer;
let fetched;
let sent;
let logs;
let tierWhenSent;

function deps(overrides = {}) {
  const logger = {};
  for (const level of ["log", "info", "warn", "error"])
    logger[level] = (...args) => logs.push([level, ...args]);
  return {
    db,
    apiKey: "sk_rest",
    logger,
    fetchImpl: async (url) => {
      fetched.push(url);
      if (answer instanceof Error) throw answer;
      return {
        ok: true,
        status: 200,
        json: async () => structuredClone(answer),
      };
    },
    confirm: {
      getEmail: async () => ADDRESS,
      sendEmail: async (message) => {
        tierWhenSent = user().subscriptionTier;
        sent.push(message);
      },
    },
    ...overrides,
  };
}
const as = (uid = "ana") => ({ auth: { uid } });
const user = (uid = "ana") => db.data.get(`users/${uid}`);
const ask = (overrides) => handleWebAccount(as(), deps(overrides));

beforeEach(() => {
  db = memoryFirestore({ "users/ana": { timezone: "Europe/London" } });
  answer = subscriber({ [WEB_PRODUCT_ID]: purchase("rc_billing") });
  fetched = [];
  sent = [];
  logs = [];
  tierWhenSent = undefined;
});

describe("getWebAccount", () => {
  it("asks a signed-out caller to sign in, and reads nothing", async () => {
    await expect(handleWebAccount({}, deps())).rejects.toMatchObject({
      code: "unauthenticated",
    });
    expect(fetched).toEqual([]);
  });

  it("says when there is no Tropos account to put Pro on, without asking RevenueCat", async () => {
    db = memoryFirestore();
    await expect(ask()).resolves.toEqual({
      hasProfile: false,
      tier: "free",
      source: "none",
    });
    expect(fetched).toEqual([]);
    expect(sent).toEqual([]);
  });

  it("answers for a free account", async () => {
    answer = subscriber({});
    await expect(ask()).resolves.toEqual({
      hasProfile: true,
      tier: "free",
      source: "none",
    });
    expect(fetched).toEqual([SUBSCRIBERS_API + "ana"]);
  });

  it("turns a purchase into Pro and describes it", async () => {
    await expect(ask()).resolves.toEqual({
      hasProfile: true,
      tier: "pro",
      source: "web",
      period: "yearly",
      willRenew: true,
      expiresAt: iso(NOW + 365 * DAY),
    });
    expect(user()).toMatchObject({
      subscriptionTier: "pro",
      subscriptionSource: "stripe",
      webSubscription: { productId: WEB_PRODUCT_ID, status: "renewing" },
    });
  });

  it("says who bills an Apple subscriber, and emails them nothing", async () => {
    answer = subscriber({ [APPLE_YEARLY]: purchase("app_store") });
    await expect(ask()).resolves.toMatchObject({
      tier: "pro",
      source: "app_store",
    });
    expect(sent).toEqual([]);
    expect(user()).not.toHaveProperty("webSubscription");
  });

  it("sees two subscriptions, keeps the fact, and warns once", async () => {
    answer = subscriber({
      [APPLE_YEARLY]: purchase("app_store"),
      [WEB_PRODUCT_ID]: purchase("rc_billing"),
    });
    await expect(ask()).resolves.toMatchObject({ source: "web", second: true });
    expect(user().billingConflict).toMatchObject({
      stores: ["app_store", "rc_billing"],
      alertedAt: null,
    });
    await ask();
    expect(
      logs.filter(([, m]) => m === "revenueCat.double_payment")
    ).toHaveLength(1);
  });

  it("says whether RevenueCat's own link can stop the website's payment", async () => {
    const PORTAL =
      "https://api.revenuecat.com/rcbilling/v1/customerportal/tx_1/portal";
    const APPLE = "https://apps.apple.com/account/subscriptions";
    const refused = purchase("rc_billing", {
      expires_date: iso(NOW - 4 * DAY),
      billing_issues_detected_at: iso(NOW - 4 * DAY),
      unsubscribe_detected_at: iso(NOW - 4 * DAY),
    });
    const stopped = { unsubscribe_detected_at: iso(NOW - DAY) };
    const told = async (link, subscriptions) => {
      answer = subscriber(subscriptions);
      answer.subscriber.management_url = link;
      return ask();
    };
    const here = { [WEB_PRODUCT_ID]: purchase("rc_billing") };
    expect(await told(PORTAL, here)).toMatchObject({ portal: true });
    // Pro is on from an App Store year that was cancelled and still runs, so
    // the one link there is goes to Apple.
    const beside = await told(APPLE, {
      [APPLE_YEARLY]: purchase("app_store", stopped),
      [WEB_PRODUCT_ID]: refused,
    });
    expect(beside).toMatchObject({
      tier: "pro",
      source: "web",
      payment: "failed",
    });
    for (const [link, subscriptions] of [
      [APPLE, { ...here, [APPLE_YEARLY]: purchase("app_store", stopped) }],
      [null, { [WEB_PRODUCT_ID]: refused }],
      [APPLE, { [APPLE_YEARLY]: purchase("app_store") }],
    ])
      expect(await told(link, subscriptions)).not.toHaveProperty("portal");
    expect(beside).not.toHaveProperty("portal");
  });

  it("does not turn Pro on for a sandbox purchase, except for a listed uid", async () => {
    const before = process.env.REVENUECAT_SANDBOX_UIDS;
    answer = subscriber({
      [WEB_PRODUCT_ID]: purchase("rc_billing", { is_sandbox: true }),
    });
    try {
      delete process.env.REVENUECAT_SANDBOX_UIDS;
      await expect(ask()).resolves.toMatchObject({ tier: "free" });
      expect(sent).toEqual([]);
      process.env.REVENUECAT_SANDBOX_UIDS = "ana";
      await expect(ask()).resolves.toMatchObject({
        tier: "pro",
        source: "web",
      });
    } finally {
      if (before === undefined) delete process.env.REVENUECAT_SANDBOX_UIDS;
      else process.env.REVENUECAT_SANDBOX_UIDS = before;
    }
  });

  it("asks to try again when RevenueCat cannot be read, and changes nothing", async () => {
    answer = new Error("socket hang up");
    await expect(ask()).rejects.toMatchObject({ code: "unavailable" });
    expect(user()).toEqual({ timezone: "Europe/London" });
  });

  it("refuses an account that is being deleted", async () => {
    db = memoryFirestore({
      "users/ana": {},
      "accountDeletionRequests/ana": { status: "running" },
    });
    await expect(ask()).rejects.toMatchObject({ code: "failed-precondition" });
    expect(fetched).toEqual([]);
  });

  it("is limited per person", async () => {
    answer = subscriber({});
    for (let i = 0; i < WEB_ACCOUNT_RATE_LIMIT.maxCalls; i++) await ask();
    await expect(ask()).rejects.toMatchObject({ code: "resource-exhausted" });
  });
});

describe("the confirmation email", () => {
  it("goes before Pro turns on, once, to the address they sign in with", async () => {
    await ask();
    expect(tierWhenSent).toBeUndefined();
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({
      to: ADDRESS,
      idempotencyKey: `webSubscription/ana/confirmation/${iso(NOW - 60_000)}`,
    });
    expect(sent[0].subject).toContain("You’ve subscribed to Tropos Pro");
    expect(user().webSubscription.sent.confirmation).toBe(iso(NOW));
    await ask();
    await handleSync(as(), deps());
    expect(sent).toHaveLength(1);
  });

  it("never holds Pro back: a failed one is left for the hourly sweep", async () => {
    const failing = {
      getEmail: async () => ADDRESS,
      sendEmail: async () => {
        throw new Error(`Resend refused ${ADDRESS}`);
      },
    };
    await expect(ask({ confirm: failing })).resolves.toMatchObject({
      tier: "pro",
    });
    const { sent: marks, nextNoticeAt } = user().webSubscription;
    expect(marks.confirmation).toBeNull();
    expect(Date.parse(nextNoticeAt)).toBeLessThanOrEqual(NOW);
    expect(JSON.stringify(logs)).not.toContain(ADDRESS);
  });

  it("counts as sent when the webhook sent the same one a moment earlier", async () => {
    const raced = {
      getEmail: async () => ADDRESS,
      sendEmail: async () => {
        throw Object.assign(new Error("409 invalid_idempotent_request"), {
          status: 409,
        });
      },
    };
    await ask({ confirm: raced });
    expect(user().webSubscription.sent.confirmation).toBe(iso(NOW));
  });

  it("starts nothing for a purchase that has already been refunded", async () => {
    const at = iso(NOW - 1000);
    answer = subscriber({
      [WEB_PRODUCT_ID]: purchase("rc_billing", {
        expires_date: at,
        refunded_at: at,
        unsubscribe_detected_at: at,
      }),
    });
    await expect(ask()).resolves.toMatchObject({
      tier: "free",
      source: "none",
    });
    expect(sent).toEqual([]);
  });
});

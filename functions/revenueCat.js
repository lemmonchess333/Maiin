// RevenueCat server side (ADR-0006, IAP slice 3 backend).
//
// The client's RevenueCat purchase path (src/lib/purchaseProvider.ts) calls
// `syncRevenueCatEntitlement` straight after a purchase and relies on
// `revenueCatWebhook` for everything after it: renewals, cancellations,
// expiry, refunds, billing grace, product changes, transfers. Both do the
// same thing: fetch the subscriber from RevenueCat's REST API and write what
// it says (decided in lib/revenueCatEntitlement.js). Neither trusts the
// event body for an entitlement, so a replayed or reordered delivery cannot
// grant or remove Pro on its own say-so. Both go through syncUser, which is
// where non-App-Store sandbox purchases are held to REVENUECAT_SANDBOX_UIDS.
//
// 1st-gen triggers, like every export here: firebase-functions/v1.
const functions = require("firebase-functions/v1");
const { defineSecret } = require("firebase-functions/params");
const admin = require("./lib/adminSdk");
const accountDeletionLocks = require("./lib/accountDeletionLocks");
const rateLimiter = require("./rateLimiter");
const { computeEffectiveTier } = require("./helpers");
const entitlement = require("./lib/revenueCatEntitlement");
const { readReportedPrice } = require("./lib/trialReminder");
const activationBilling = require("./lib/activationBilling");
const webSubscription = require("./lib/webSubscription");
const { sendWebSubscriptionNotice } = require("./lib/webSubscriptionNotice");
const orphanSubscriptionAlert = require("./lib/orphanSubscriptionAlert");
const { authEmail, redact } = require("./lib/authEmail");
const { sendViaResend } = require("./email/accountEmails");

// Secret Manager bindings (docs/iap/revenuecat-setup.md, Part C). A deploy
// that binds an unprovisioned secret fails, so both must exist before this
// file reaches main:
//   firebase functions:secrets:set REVENUECAT_WEBHOOK_AUTH
//   firebase functions:secrets:set REVENUECAT_REST_KEY
const REVENUECAT_WEBHOOK_AUTH = defineSecret("REVENUECAT_WEBHOOK_AUTH");
const REVENUECAT_REST_KEY = defineSecret("REVENUECAT_REST_KEY");
// Already provisioned and granted (email/accountEmails.js): the website's
// confirmation email goes before Pro turns on, from whichever of these
// functions hears of the purchase first.
const RESEND_API_KEY = defineSecret("RESEND_API_KEY");

// The DEFAULT_HTTP_CAP tier from index.js. CLAUDE.md makes a cap mandatory
// on every HTTP function; triggerMetadata.test.js pins this value.
const REVENUECAT_CAP = { maxInstances: 100 };

const SUBSCRIBERS_API = "https://api.revenuecat.com/v1/subscribers/";
const REST_TIMEOUT_MS = 10_000;

// Callers of the sync: the client calls once per purchase, so ten in ten
// minutes is an abuse bound, not a pacing rule.
const SYNC_RATE_LIMIT = {
  action: "revenueCatSync",
  maxCalls: 10,
  windowMs: 600_000,
};

/** A failure to read RevenueCat. `code` is fixed text, never a response body. */
class RevenueCatUnavailable extends Error {
  constructor(code) {
    super(code);
    this.code = code;
  }
}

/** GET /v1/subscribers/{uid}. Throws RevenueCatUnavailable on any failure. */
async function fetchSubscriber(uid, { apiKey, fetchImpl = fetch }) {
  if (!apiKey) throw new RevenueCatUnavailable("rest-key-missing");
  let response;
  try {
    response = await fetchImpl(SUBSCRIBERS_API + encodeURIComponent(uid), {
      method: "GET",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        Accept: "application/json",
      },
      redirect: "error",
      signal: AbortSignal.timeout(REST_TIMEOUT_MS),
    });
  } catch {
    throw new RevenueCatUnavailable("network");
  }
  if (!response.ok) throw new RevenueCatUnavailable(`http-${response.status}`);
  try {
    return await response.json();
  } catch {
    throw new RevenueCatUnavailable("invalid-json");
  }
}

/**
 * Re-read one user's entitlement from RevenueCat and write it.
 *
 * Never creates a user document: an App User ID with no `users/{uid}` is
 * reported as `no-user` before RevenueCat is called. The write runs in a
 * transaction so the staleness check and the write see the same document.
 *
 * App Store sandbox purchases count for any account; web and Play sandbox
 * purchases count only when the uid is on REVENUECAT_SANDBOX_UIDS. The
 * webhook and the callable both reach the plan through here, so the rule is
 * checked in one place for both.
 *
 * `reportedPrice` is the price the app sold the plan at, from the callable
 * only (readReportedPrice has checked it). RevenueCat does not hold a
 * trial's renewal price, and the trial reminder's email names it.
 *
 * Pro bought on the website is kept beside the entitlement too
 * (`webSubscription` and `billingConflict`, lib/webSubscription.js), from
 * every subscription in the same response. `confirm` is how a new purchase
 * there is confirmed by email before Pro turns on, as the UK's subscription
 * rules ask; a caller without it, and an email that fails, leave it to the
 * hourly sweep. It never holds Pro back.
 */
async function syncUser({
  db,
  uid,
  apiKey,
  fetchImpl,
  logger,
  reportedPrice = null,
  confirm = null,
}) {
  const userRef = db.collection("users").doc(uid);
  const before = await userRef.get();
  if (!before.exists) return { uid, result: "no-user" };

  const response = await fetchSubscriber(uid, { apiKey, fetchImpl });
  const snapshot = entitlement.readEntitlement(response);
  const sandboxAllowed = entitlement.isSandboxAllowedUid(uid);
  const subscriptions = webSubscription.readSubscriptions(response, {
    sandboxAllowed,
  });
  const confirmed = confirm
    ? await confirmWebPurchase({
        uid,
        userData: before.data() || {},
        subscriptions,
        nowMs: snapshot.syncedAtMs,
        confirm,
        logger,
      })
    : null;

  const outcome = await db.runTransaction(async (txn) => {
    const userSnap = await txn.get(userRef);
    if (!userSnap.exists) return { result: "no-user" };
    const userData = userSnap.data() || {};
    const plan = entitlement.planEntitlementWrite(userData, snapshot, {
      sandboxAllowed,
      reportedPrice,
    });
    const observation = activationBilling.revenueCatObservation(snapshot, plan);
    const firsts = activationBilling.nextBillingFirsts(
      userData.activationBillingFirsts,
      observation
    );
    if (firsts) {
      plan.write = { ...plan.write, activationBillingFirsts: firsts };
    }
    const web = planWebWrites({
      userData,
      subscriptions,
      stale: plan.result === "stale",
      planConflict: plan.conflict === true,
      nowMs: snapshot.syncedAtMs,
      confirmed,
    });
    if (web) plan.write = { ...plan.write, ...web };
    // No `updatedAt` beside it: the profile kept a write time nothing
    // read (App1 Q24).
    if (plan.write) {
      txn.set(userRef, plan.write, { merge: true });
    }
    const after = { ...userData, ...(plan.write || {}) };
    return {
      result: plan.result,
      conflict: plan.conflict,
      conflictReason: plan.conflictReason,
      doublePayment: web?.billingConflict?.stores ?? null,
      sandboxRefused: plan.sandboxRefused === true,
      tier: after.subscriptionTier || "free",
      expiresAt: after.subscriptionExpiresAt || null,
    };
  });

  if (outcome.sandboxRefused) {
    // A TestFlight tester who is not on the list, or someone attaching a
    // free purchase to this App User ID. The uid is enough to follow it up,
    // so no transaction or receipt id is logged.
    logger.warn("revenueCat.sandbox_refused", {
      uid,
      store: snapshot.store,
      productId: snapshot.productId,
      result: outcome.result,
    });
  }
  if (outcome.conflict) {
    // Same forensic breadcrumb as the Apple path. No automatic Stripe
    // cancel: Stripe is dormant (Sub4) and this path has no Stripe key.
    logger.warn("revenueCat.cross_platform_conflict", {
      uid,
      conflictReason: outcome.conflictReason,
    });
  }
  if (outcome.doublePayment) {
    // Kept as `billingConflict`; the hourly sweep tells the owner, who
    // refunds the website's payment (webSubscriptionEmails.js).
    logger.warn("revenueCat.double_payment", {
      uid,
      stores: outcome.doublePayment,
    });
  }
  return {
    uid,
    ...outcome,
    subscriptions,
    portal: opensWebPortal(readManagementUrl(response)),
  };
}

/** Email the confirmation of a new website purchase before it is granted.
 *  Returns the record it was about once it has gone, or null. Never throws:
 *  the hourly sweep sends one that failed. */
async function confirmWebPurchase({
  uid,
  userData,
  subscriptions,
  nowMs,
  confirm,
  logger,
}) {
  try {
    const timeZone = userData.timezone;
    const record = webSubscription.planWebSubscription({
      stored: userData.webSubscription,
      subscriptions,
      nowMs,
      timeZone,
    });
    const due = webSubscription.dueNotice(record, { nowMs, timeZone });
    if (due?.key !== "confirmation") return null;
    const outcome = await sendWebSubscriptionNotice({
      uid,
      notice: "confirmation",
      record,
      timeZone,
      nowMs,
      ...confirm,
    });
    return outcome === "emailed" ? record : null;
  } catch (err) {
    logger.warn("revenueCat.confirmation_not_sent", {
      uid,
      error: redact(err && err.message),
    });
    return null;
  }
}

/** The website subscription's part of the write, or null when nothing about
 *  it changed. A stale response says nothing new, so the only thing it may
 *  add is that the confirmation went. */
function planWebWrites({
  userData,
  subscriptions,
  stale,
  planConflict,
  nowMs,
  confirmed,
}) {
  const timeZone = userData.timezone;
  const stored = userData.webSubscription ?? null;
  let record = stale
    ? stored
    : webSubscription.planWebSubscription({
        stored,
        subscriptions,
        nowMs,
        timeZone,
      });
  if (
    record &&
    confirmed &&
    confirmed.startedAt === record.startedAt &&
    !record.sent.confirmation
  ) {
    record = webSubscription.markSent(record, "confirmation", {
      sentAtMs: nowMs,
      timeZone,
    });
  }
  const conflict = stale
    ? undefined
    : webSubscription.planBillingConflict({
        stored: userData.billingConflict,
        subscriptions,
        planConflict,
        storedSource: userData.subscriptionSource,
        nowMs,
      });
  const changed = !webSubscription.sameWebSubscription(stored, record);
  if (!changed && !conflict) return null;
  return {
    ...(changed ? { webSubscription: record } : {}),
    ...(conflict ? { billingConflict: conflict } : {}),
  };
}

/** The webhook, with its dependencies injected so it can be tested whole. */
async function handleWebhook(req, res, deps) {
  const {
    db,
    webhookAuth,
    apiKey,
    fetchImpl,
    serverTimestamp,
    logger,
    confirm,
  } = deps;
  if (req.method !== "POST") {
    res.status(405).json({ error: "Method not allowed" });
    return;
  }
  const header = req.headers && req.headers.authorization;
  if (!entitlement.isAuthorized(header, webhookAuth)) {
    logger.warn(
      "revenueCatWebhook: refused a request with a missing or wrong Authorization header"
    );
    res.status(401).json({ error: "Unauthorized" });
    return;
  }
  const event = req.body && req.body.event;
  if (!event || typeof event !== "object" || typeof event.type !== "string") {
    res.status(400).json({ error: "Missing event" });
    return;
  }
  // The dashboard's "send test event" uses a made-up App User ID.
  if (event.type === "TEST") {
    res.status(200).json({ ok: true });
    return;
  }

  // Replays are harmless (every sync re-reads RevenueCat), but a delivery
  // already processed skips the REST calls. Recorded after success, so a
  // delivery that failed part-way is retried rather than hidden. The
  // record holds no uid.
  const eventId =
    typeof event.id === "string" && /^[A-Za-z0-9._:-]{1,200}$/.test(event.id)
      ? event.id
      : null;
  const eventRef = eventId
    ? db.collection("revenueCatEvents").doc(eventId)
    : null;
  if (eventRef) {
    try {
      if ((await eventRef.get()).exists) {
        res.status(200).json({ ok: true, duplicate: true });
        return;
      }
    } catch (err) {
      logger.error("revenueCatWebhook: event lookup failed", {
        eventId,
        error: err.message,
      });
    }
  }

  try {
    const results = [];
    for (const uid of entitlement.uidsForEvent(event)) {
      // A deleting or deleted account gets no new writes. Log a minimised
      // record for operator review, as the Apple and Stripe webhooks do.
      if (
        !(await accountDeletionLocks.shouldSystemWriteProceed(
          db,
          uid,
          "revenueCatWebhook"
        ))
      ) {
        await accountDeletionLocks.recordPaymentEventPostDeletion(db, {
          provider: "revenuecat",
          externalTxnId:
            typeof event.original_transaction_id === "string"
              ? event.original_transaction_id
              : null,
          providerEventId: eventId,
          eventType: event.type,
          uid,
        });
        // The owner is told about a website payment, and cancels it.
        await orphanSubscriptionAlert.queueOrphanCharge({
          firestore: db,
          uid,
          event,
          eventId,
        });
        results.push("skipped-account-deleted");
        continue;
      }
      const synced = await syncUser({
        db,
        uid,
        apiKey,
        fetchImpl,
        logger,
        confirm,
      });
      if (synced.result === "no-user") {
        await orphanSubscriptionAlert.queueOrphanCharge({
          firestore: db,
          uid,
          event,
          eventId,
        });
      }
      logger.log(
        `revenueCatWebhook: ${event.type} for uid=${uid}: ${synced.result}`
      );
      results.push(synced.result);
    }
    if (eventRef) {
      await eventRef
        .set({ type: event.type, results, processedAt: serverTimestamp() })
        .catch((err) =>
          logger.error("revenueCatWebhook: event record failed", {
            eventId,
            error: err.message,
          })
        );
    }
    res.status(200).json({ ok: true });
  } catch (err) {
    // A non-200 makes RevenueCat retry the delivery, which re-reads the
    // subscriber from scratch.
    logger.error("revenueCatWebhook: sync failed", {
      eventId,
      type: event.type,
      error: err instanceof RevenueCatUnavailable ? err.code : err.message,
    });
    res.status(500).json({ error: "Sync failed" });
  }
}

/** The callable, with its dependencies injected so it can be tested whole.
 *  `data.price` is the price the app showed for the plan it just sold
 *  (`{ productId, amount, currencyCode, display }`); anything else in
 *  `data` is ignored, and a price that does not pass readReportedPrice is
 *  dropped rather than refused, so it can never fail a purchase. */
async function handleSync(context, deps, data = {}) {
  const { db, apiKey, fetchImpl, logger, confirm } = deps;
  if (!context || !context.auth || !context.auth.uid) {
    throw new functions.https.HttpsError(
      "unauthenticated",
      "Sign in to update your subscription."
    );
  }
  const uid = context.auth.uid;
  // Deletion lock first, then the limiter: the limiter writes
  // rateLimits/{uid}_…, and a deleting account gets no new writes.
  await accountDeletionLocks.assertCallableActorNotDeleting(db, uid);
  if (
    await rateLimiter.isRateLimited(
      db,
      uid,
      SYNC_RATE_LIMIT.action,
      SYNC_RATE_LIMIT.maxCalls,
      SYNC_RATE_LIMIT.windowMs
    )
  ) {
    throw new functions.https.HttpsError(
      "resource-exhausted",
      "Too many subscription checks. Try again in a few minutes."
    );
  }
  try {
    const synced = await syncUser({
      db,
      uid,
      apiKey,
      fetchImpl,
      logger,
      reportedPrice: readReportedPrice(data && data.price),
      confirm,
    });
    return {
      result: synced.result,
      tier: synced.tier || "free",
      expiresAt: synced.expiresAt || null,
    };
  } catch (err) {
    logger.warn("syncRevenueCatEntitlement: sync failed", {
      uid,
      error: err instanceof RevenueCatUnavailable ? err.code : err.message,
    });
    // The client tolerates this: the webhook lands the same write shortly.
    throw new functions.https.HttpsError(
      "unavailable",
      "Couldn't confirm the purchase yet. Pro will switch on shortly."
    );
  }
}

// Callers of the website's account check: once as a page opens, once more
// on the press, and five times over 30 seconds after paying.
const WEB_ACCOUNT_RATE_LIMIT = {
  action: "webAccount",
  maxCalls: 20,
  windowMs: 600_000,
};

/**
 * What troposfit.com may know about the signed-in person, before it offers
 * them Pro and after they have paid (`WebAccount`, lib/webSubscription.js
 * webAccountAnswer). It re-reads RevenueCat every time, and on the way
 * writes what it learns, so the page that says "Pro is on" is told so by
 * the same write the app reads. Nothing comes from the request.
 */
async function handleWebAccount(context, deps) {
  const { db, apiKey, fetchImpl, logger, confirm } = deps;
  if (!context || !context.auth || !context.auth.uid) {
    throw new functions.https.HttpsError(
      "unauthenticated",
      "Sign in to see your subscription."
    );
  }
  const uid = context.auth.uid;
  await accountDeletionLocks.assertCallableActorNotDeleting(db, uid);
  if (
    await rateLimiter.isRateLimited(
      db,
      uid,
      WEB_ACCOUNT_RATE_LIMIT.action,
      WEB_ACCOUNT_RATE_LIMIT.maxCalls,
      WEB_ACCOUNT_RATE_LIMIT.windowMs
    )
  ) {
    throw new functions.https.HttpsError(
      "resource-exhausted",
      "Too many subscription checks. Try again in a few minutes."
    );
  }
  let synced;
  try {
    synced = await syncUser({ db, uid, apiKey, fetchImpl, logger, confirm });
  } catch (err) {
    logger.warn("getWebAccount: sync failed", {
      uid,
      error: err instanceof RevenueCatUnavailable ? err.code : err.message,
    });
    throw new functions.https.HttpsError(
      "unavailable",
      "Couldn’t check your subscription. Try again."
    );
  }
  return webSubscription.webAccountAnswer({
    hasProfile: synced.result !== "no-user",
    // As the app reads it: a stored Pro past its end is not Pro.
    tier: computeEffectiveTier({
      subscriptionTier: synced.tier,
      subscriptionExpiresAt: synced.expiresAt,
    }),
    subscriptions: synced.subscriptions,
    portal: synced.portal,
  });
}

// Callers of the manage link: one per tap on Manage subscription.
const MANAGE_RATE_LIMIT = {
  action: "revenueCatManage",
  maxCalls: 10,
  windowMs: 600_000,
};

const NO_MANAGEMENT_URL =
  "There's no subscription on this account to manage here. A subscription bought in the App Store is managed in your iPhone's Settings, under your name, then Subscriptions.";

/** For somebody whose website subscription can still charge them when
 *  RevenueCat gave no link to it. Said on troposfit.com and in the app. */
const WEB_CANCEL_BY_EMAIL =
  "Write to support@troposfit.com and we’ll cancel the subscription you bought on the website.";

/** RevenueCat's link for managing the subscriber's subscription, https
 *  only, or null. For a purchase on the web (RevenueCat Billing) it is the
 *  customer portal, where they cancel or change their card. */
function readManagementUrl(response) {
  const url =
    response && response.subscriber && response.subscriber.management_url;
  if (typeof url !== "string" || !url) return null;
  try {
    const parsed = new URL(url);
    return parsed.protocol === "https:" ? parsed.toString() : null;
  } catch {
    return null;
  }
}

/** Whether a link opens RevenueCat's own portal, where a website purchase is
 *  cancelled, and not another store's page. */
function opensWebPortal(url) {
  if (!url) return false;
  const { hostname, username } = new URL(url);
  return webSubscription.PORTAL_HOSTS.has(hostname) && username === "";
}

/**
 * The web's Manage subscription (owner, 13 Nov 2026: web sales through
 * RevenueCat Billing on Stripe). The person's own subscriber is read from
 * RevenueCat and its management link returned; nothing comes from the
 * request. It replaces the never-built createStripeBillingPortal.
 *
 * RevenueCat gives one link for the whole customer: the store of the active
 * subscription that ends last, and none when nothing is active
 * (https://www.revenuecat.com/docs/api-v1/customers). So somebody paying
 * Apple as well would be sent to Apple's page to stop the website's
 * payment, and somebody whose renewal was refused gets nothing. While a
 * website subscription can still charge, only a link to the portal is
 * handed back, and otherwise the sentence that says who will cancel it.
 */
async function handleManagementUrl(context, deps) {
  const { db, apiKey, fetchImpl, logger } = deps;
  if (!context || !context.auth || !context.auth.uid) {
    throw new functions.https.HttpsError(
      "unauthenticated",
      "Sign in to manage your subscription."
    );
  }
  const uid = context.auth.uid;
  await accountDeletionLocks.assertCallableActorNotDeleting(db, uid);
  if (
    await rateLimiter.isRateLimited(
      db,
      uid,
      MANAGE_RATE_LIMIT.action,
      MANAGE_RATE_LIMIT.maxCalls,
      MANAGE_RATE_LIMIT.windowMs
    )
  ) {
    throw new functions.https.HttpsError(
      "resource-exhausted",
      "Too many requests. Try again in a few minutes."
    );
  }
  let response;
  try {
    response = await fetchSubscriber(uid, { apiKey, fetchImpl });
  } catch (err) {
    logger.warn("getSubscriptionManagementUrl: read failed", {
      uid,
      error: err instanceof RevenueCatUnavailable ? err.code : err.message,
    });
    throw new functions.https.HttpsError(
      "unavailable",
      "Couldn't open your subscription. Try again."
    );
  }
  const url = readManagementUrl(response);
  const webCharges = webSubscription
    .readSubscriptions(response, {
      sandboxAllowed: entitlement.isSandboxAllowedUid(uid),
    })
    .some(
      (s) =>
        webSubscription.WEB_STORES.has(s.store) && webSubscription.canCharge(s)
    );
  if (webCharges && !opensWebPortal(url)) {
    throw new functions.https.HttpsError(
      "failed-precondition",
      WEB_CANCEL_BY_EMAIL
    );
  }
  if (!url) {
    throw new functions.https.HttpsError(
      "failed-precondition",
      NO_MANAGEMENT_URL
    );
  }
  return { url };
}

function productionDeps() {
  return {
    db: admin.firestore(),
    webhookAuth: process.env.REVENUECAT_WEBHOOK_AUTH,
    apiKey: process.env.REVENUECAT_REST_KEY,
    fetchImpl: fetch,
    serverTimestamp: () => admin.firestore.FieldValue.serverTimestamp(),
    logger: functions.logger,
    confirm: { getEmail: authEmail, sendEmail: sendViaResend },
  };
}

// RevenueCat → Project → Integrations → Webhooks, with the Authorization
// header set to REVENUECAT_WEBHOOK_AUTH.
exports.revenueCatWebhook = functions
  // ⛔ NEVER add `enforceAppCheck: true` here. RevenueCat's servers call this
  // and cannot send an App Check token; the Authorization header is the
  // auth. See docs/app-check-rollout.md → "Never enforce".
  .runWith({
    ...REVENUECAT_CAP,
    secrets: [REVENUECAT_WEBHOOK_AUTH, REVENUECAT_REST_KEY, RESEND_API_KEY],
  })
  .https.onRequest((req, res) => handleWebhook(req, res, productionDeps()));

// Called by the client straight after a RevenueCat purchase
// (purchaseProvider.ts syncEntitlementBestEffort).
exports.syncRevenueCatEntitlement = functions
  .runWith({
    ...REVENUECAT_CAP,
    secrets: [REVENUECAT_REST_KEY, RESEND_API_KEY],
  })
  .https.onCall((data, context) => handleSync(context, productionDeps(), data));

// Called by troposfit.com's own checkout and account pages, signed in
// (src/website/account/webAccountApi.ts).
exports.getWebAccount = functions
  .runWith({
    ...REVENUECAT_CAP,
    secrets: [REVENUECAT_REST_KEY, RESEND_API_KEY],
  })
  .https.onCall((data, context) => handleWebAccount(context, productionDeps()));

// The web's Manage subscription (purchaseProvider.ts manageSubscription).
exports.getSubscriptionManagementUrl = functions
  .runWith({ ...REVENUECAT_CAP, secrets: [REVENUECAT_REST_KEY] })
  .https.onCall((data, context) =>
    handleManagementUrl(context, productionDeps())
  );

// The trial reminder's sweep re-reads RevenueCat through the same path
// before it emails anyone (trialReminders.js).
exports.syncUser = syncUser;
exports.RevenueCatUnavailable = RevenueCatUnavailable;

exports._internals = {
  REVENUECAT_CAP,
  SUBSCRIBERS_API,
  SYNC_RATE_LIMIT,
  RevenueCatUnavailable,
  fetchSubscriber,
  syncUser,
  handleWebhook,
  handleSync,
  WEB_ACCOUNT_RATE_LIMIT,
  handleWebAccount,
  MANAGE_RATE_LIMIT,
  NO_MANAGEMENT_URL,
  WEB_CANCEL_BY_EMAIL,
  readManagementUrl,
  handleManagementUrl,
};

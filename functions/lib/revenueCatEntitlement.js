/**
 * RevenueCat → user entitlement, the decisions without the I/O.
 *
 * ADR-0006 makes RevenueCat the entitlement source of truth for in-app
 * purchases: the `revenueCatWebhook` and the `syncRevenueCatEntitlement`
 * callable (functions/revenueCat.js) both fetch the subscriber from
 * RevenueCat's REST API and hand the response here. Deciding from that
 * snapshot, never from the webhook event's own fields, is what makes the
 * handlers safe to repeat and to run out of order: a duplicate delivery
 * re-reads the same truth, and an older snapshot never overwrites a newer
 * one (`syncedAtMs`, RevenueCat's own request time).
 *
 * Fields written to `users/{uid}`:
 *   - `subscriptionTier` / `subscriptionSource` / `subscriptionExpiresAt` —
 *     the shared contract every billing path writes, decided through
 *     `resolveSubscriptionUpdate` so this path cannot drift from the others.
 *   - `revenueCat` — a server-only map recording the last snapshot. It is how
 *     a later snapshot knows whether RevenueCat granted the Pro it may take
 *     away. Clients cannot write it: it is not in the rules allow-list. The
 *     app reads its `period`, `willRenew` and `periodType` to know when a
 *     yearly subscription renews (App1 Q56's "your year", src/lib/proReport.ts).
 *
 * App Store sandbox purchases (`app_store`, `mac_app_store`) grant Pro for any
 * account so App Review and TestFlight testers can test purchases on fresh
 * sign-ups; sandbox purchases from web (`rc_billing`, `stripe`, `paddle`) and
 * Play (`play_store`) still require the uid to be in REVENUECAT_SANDBOX_UIDS
 * (see OPEN_SANDBOX_STORES / getSandboxUidAllowlist).
 *
 * Pinned by functions/__tests__/revenueCatEntitlement.test.js.
 */

const crypto = require("crypto");
const trialReminder = require("./trialReminder");
const subscriptionNotices = require("./subscriptionNotices");
const {
  resolveSubscriptionUpdate,
  SOURCE_IOS_IAP,
  SOURCE_ANDROID_IAP,
  SOURCE_STRIPE,
} = require("./subscriptionReconciliation");

/** The RevenueCat entitlement that means Pro (docs/iap/revenuecat-setup.md). */
const ENTITLEMENT_ID = "pro";

/**
 * RevenueCat store → the platform `subscriptionSource` the rest of the app
 * reads. Stores missing here (promotional grants, Amazon) are recorded but
 * never change the tier: neither is a platform the app knows how to manage,
 * and a comp is granted in Firestore directly. The website's two checkouts,
 * RevenueCat Billing on Stripe and Paddle (owner, 13 Nov 2026), are the
 * web's `stripe` source: both are managed from the web app's Account.
 */
const STORE_SOURCES = Object.freeze({
  app_store: SOURCE_IOS_IAP,
  mac_app_store: SOURCE_IOS_IAP,
  play_store: SOURCE_ANDROID_IAP,
  stripe: SOURCE_STRIPE,
  rc_billing: SOURCE_STRIPE,
  paddle: SOURCE_STRIPE,
});

/**
 * Stores whose sandbox purchases grant Pro for any account without requiring
 * REVENUECAT_SANDBOX_UIDS (owner call, 14 December 2026). Only binaries signed
 * by Tropos's own Apple Developer team (App Review, TestFlight, Xcode) can
 * produce an Apple-verified sandbox receipt — production App Store downloads
 * cannot — and Apple auto-expires sandbox subscriptions after a few accelerated
 * renewals. Web sandbox links (`rc_billing`, `stripe`, `paddle`) and Play
 * (`play_store`) stay behind `REVENUECAT_SANDBOX_UIDS`.
 */
const OPEN_SANDBOX_STORES = Object.freeze(new Set(["app_store", "mac_app_store"]));

class RevenueCatResponseError extends Error {}

/**
 * The uids whose non-App-Store sandbox purchases (web sandbox checkout links,
 * Play licence testers) grant Pro. A web sandbox checkout link uses test cards
 * and costs nothing, so it must never unlock Pro for unlisted accounts.
 *
 * Provisioned like ADMIN_UIDS (functions/adminAuth.js): a plain environment
 * variable, not a secret, so no Secret Manager binding. Comma-separated,
 * whitespace tolerant:
 *
 *   # functions/.env
 *   REVENUECAT_SANDBOX_UIDS=uid1,uid2
 *
 * Both revenueCatWebhook and syncRevenueCatEntitlement read it, so both
 * functions need it. Read on every call, never at module load. Unset or
 * empty means no non-App-Store sandbox purchase grants Pro to anyone.
 */
function getSandboxUidAllowlist() {
  const raw = process.env.REVENUECAT_SANDBOX_UIDS || "";
  const list = String(raw)
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  return new Set(list);
}

/** Whether this uid's allow-listed sandbox purchases grant Pro. False for an
 *  empty list and for anything that is not a non-empty string. */
function isSandboxAllowedUid(uid) {
  if (typeof uid !== "string" || !uid) return false;
  return getSandboxUidAllowlist().has(uid);
}

function parseDateMs(value, field) {
  if (value === null) return null;
  const ms = typeof value === "string" ? Date.parse(value) : NaN;
  if (!Number.isFinite(ms)) {
    throw new RevenueCatResponseError(`unreadable ${field}`);
  }
  return ms;
}

/** The purchase record behind an entitlement: a subscription, else the
 *  latest one-time purchase of that product. */
function purchaseFor(subscriber, productId) {
  const subscription = subscriber.subscriptions && subscriber.subscriptions[productId];
  if (subscription && typeof subscription === "object") return subscription;
  const oneTime = subscriber.non_subscriptions && subscriber.non_subscriptions[productId];
  if (Array.isArray(oneTime) && oneTime.length > 0) return oneTime[oneTime.length - 1];
  return null;
}

/**
 * Read the `pro` entitlement out of a `GET /v1/subscribers/{id}` response.
 *
 * Active means non-expiring (`expires_date: null`), or expiring after the
 * snapshot was taken. A billing-issue grace period counts: RevenueCat keeps
 * the entitlement until `grace_period_expires_date`, so the effective expiry
 * is the later of the two. Refunds and revocations arrive as an expiry in
 * the past, so they read as inactive with no special case.
 *
 * `active` reads the expiry only. Whether a sandbox purchase counts depends
 * on whose it is, which planEntitlementWrite decides. A purchase is read as
 * production only when RevenueCat says so (`is_sandbox: false`), so a
 * missing or malformed flag cannot pass a free purchase off as a paid one.
 *
 * Throws RevenueCatResponseError on a response it cannot read rather than
 * guessing at an entitlement.
 */
function readEntitlement(response) {
  if (!response || typeof response !== "object") {
    throw new RevenueCatResponseError("response is not an object");
  }
  const syncedAtMs = Number(response.request_date_ms);
  const subscriber = response.subscriber;
  if (!Number.isFinite(syncedAtMs) || syncedAtMs <= 0 || !subscriber || typeof subscriber !== "object") {
    throw new RevenueCatResponseError("missing request_date_ms or subscriber");
  }
  const entitlement = subscriber.entitlements && subscriber.entitlements[ENTITLEMENT_ID];
  if (!entitlement || typeof entitlement !== "object") {
    return {
      present: false,
      active: false,
      expiresAtMs: null,
      productId: null,
      store: null,
      sandbox: false,
      syncedAtMs,
      trial: null,
      purchaseAtMs: null,
      periodType: null,
      ownershipType: null,
      willRenew: null,
      unsubscribedAtMs: null,
      refundedAtMs: null,
      billingIssueAtMs: null,
      currencyCode: null,
    };
  }
  if (!("expires_date" in entitlement)) {
    throw new RevenueCatResponseError("entitlement has no expires_date");
  }
  const expiresMs = parseDateMs(entitlement.expires_date, "expires_date");
  const graceMs =
    entitlement.grace_period_expires_date == null
      ? null
      : parseDateMs(entitlement.grace_period_expires_date, "grace_period_expires_date");
  const expiresAtMs = expiresMs === null ? null : Math.max(expiresMs, graceMs ?? expiresMs);
  const productId = typeof entitlement.product_identifier === "string" ? entitlement.product_identifier : null;
  const purchase = productId ? purchaseFor(subscriber, productId) : null;
  return {
    present: true,
    active: expiresAtMs === null || expiresAtMs > syncedAtMs,
    expiresAtMs,
    productId,
    store: purchase && typeof purchase.store === "string" ? purchase.store : null,
    sandbox: Boolean(purchase) && purchase.is_sandbox !== false,
    syncedAtMs,
    trial: readTrial(purchase, productId),
    purchaseAtMs: softDateMs(purchase?.purchase_date),
    periodType:
      typeof purchase?.period_type === "string"
        ? purchase.period_type.toLowerCase()
        : null,
    // "PURCHASED", or "FAMILY_SHARED" for a subscription someone else in
    // the family paid for.
    ownershipType:
      typeof purchase?.ownership_type === "string"
        ? purchase.ownership_type.toUpperCase()
        : null,
    // Renewal is off once RevenueCat has seen the person turn it off. Null
    // when there is no purchase to read it from.
    willRenew: purchase ? purchase.unsubscribe_detected_at == null : null,
    // What the two emails after a purchase turn on (lib/subscriptionNotices.js).
    unsubscribedAtMs: softDateMs(purchase?.unsubscribe_detected_at),
    refundedAtMs: softDateMs(purchase?.refunded_at),
    billingIssueAtMs: softDateMs(purchase?.billing_issues_detected_at),
    // RevenueCat's documentation of this response lists no price. Its SDKs
    // read one from it, so it is taken when it comes and never relied on.
    currencyCode: readCurrency(purchase?.price?.currency),
  };
}

function readCurrency(value) {
  return typeof value === "string" && /^[A-Z]{3}$/.test(value) ? value : null;
}

/** A date RevenueCat may or may not have sent, read without throwing. */
function softDateMs(value) {
  const ms = typeof value === "string" ? Date.parse(value) : NaN;
  return Number.isFinite(ms) ? ms : null;
}

/**
 * The free trial a purchase is in, or null: RevenueCat marks one with
 * `period_type: "trial"` (lowercase in the REST API; the SDKs spell it
 * TRIAL), and `unsubscribe_detected_at` is set while renewal is off. Only a
 * store that bills at the end of the trial counts. A date that cannot be
 * read means no trial rather than a failed sync: the entitlement matters
 * more than the reminder.
 */
function readTrial(purchase, productId) {
  if (!purchase || typeof purchase !== "object" || !productId) return null;
  if (String(purchase.period_type || "").toLowerCase() !== "trial") return null;
  if (!trialReminder.BILLED_STORES.has(purchase.store)) return null;
  const endsAtMs = softDateMs(purchase.expires_date);
  if (endsAtMs === null) return null;
  return {
    productId,
    store: purchase.store,
    startedAtMs: softDateMs(purchase.purchase_date),
    endsAtMs,
    willRenew: purchase.unsubscribe_detected_at == null,
  };
}

/** True when the stored Pro is the Pro RevenueCat granted last. Another
 *  billing path writing since (a different source) makes it not ours. */
function revenueCatOwnsPro(userData) {
  const stored = userData.revenueCat;
  return (
    userData.subscriptionTier === "pro" &&
    !!stored &&
    stored.entitlementActive === true &&
    typeof stored.store === "string" &&
    STORE_SOURCES[stored.store] !== undefined &&
    STORE_SOURCES[stored.store] === userData.subscriptionSource
  );
}

/**
 * Decide the merge-write for one user from one entitlement snapshot.
 *
 * `sandboxAllowed` is whether this user's sandbox purchases count
 * (isSandboxAllowedUid). Anything but `true` refuses them. `reportedPrice`
 * is the price the app sold the plan at (readReportedPrice), for the trial
 * reminder's email.
 *
 * Returns `{ write, result, conflict?, conflictReason?, sandboxRefused? }`.
 * `write` is the merge payload (null for nothing to write). `result` is a
 * fixed code for logs and the webhook's event record:
 *   granted | revoked | stale | lifetime | unsupported-store | not-ours
 * `sandboxRefused` is true when an unexpired sandbox purchase did not count.
 *
 * `subscriptionTrial` (lib/trialReminder.js) rides on the same write: the
 * trial a granted entitlement is in, or null once there is none. It is left
 * out when it has not changed, so a sync that changes nothing about the
 * trial does not rewrite it. `subscriptionNotices` (lib/subscriptionNotices.js),
 * the emails owed after a renewal or a cancellation, rides on it the same way.
 */
function planEntitlementWrite(userData, entitlement, { sandboxAllowed = false, reportedPrice = null } = {}) {
  const currencyCode = currencyFor(userData, entitlement, reportedPrice);
  const plan = planEntitlementBase(userData, entitlement, {
    sandboxAllowed,
    currencyCode,
  });
  if (plan.result === "stale") return withLatePrice(plan, userData, reportedPrice);
  if (!plan.write) return plan;
  const trial =
    plan.result === "granted"
      ? trialReminder.planTrialRecord({
          stored: userData.subscriptionTrial,
          trial: entitlement.trial ?? null,
          timeZone: userData.timezone,
          reportedPrice,
        })
      : null;
  const trialChanged = !trialReminder.sameRecord(
    userData.subscriptionTrial ?? null,
    trial
  );
  const observedTrial =
    !plan.sandboxRefused &&
    (plan.result === "granted" || plan.result === "revoked") &&
    (entitlement.trial != null || entitlement.periodType === "trial") &&
    userData.hasUsedTrial !== true;
  const notices = subscriptionNotices.planNotices({
    stored: userData.subscriptionNotices,
    previous: userData.revenueCat,
    entitlement,
    result: plan.result,
    sandboxRefused: plan.sandboxRefused === true,
    currencyCode,
    timeZone: userData.timezone,
  });
  const noticesChanged =
    notices !== undefined &&
    !subscriptionNotices.sameNotices(userData.subscriptionNotices, notices);
  if (!trialChanged && !observedTrial && !noticesChanged) return plan;
  return {
    ...plan,
    write: {
      ...plan.write,
      ...(trialChanged ? { subscriptionTrial: trial } : {}),
      ...(observedTrial ? { hasUsedTrial: true } : {}),
      ...(noticesChanged ? { subscriptionNotices: notices } : {}),
    },
  };
}

/**
 * What this person pays in, or null when nothing has said. RevenueCat's own
 * word first, then the price the app sold the plan at: this sync's, the one
 * kept with the trial (which goes when the trial converts, so it is copied
 * here before it does), or the last snapshot's for the same store.
 */
function currencyFor(userData, entitlement, reportedPrice) {
  if (entitlement.currencyCode) return entitlement.currencyCode;
  if (reportedPrice && reportedPrice.productId === entitlement.productId)
    return reportedPrice.currencyCode;
  const trial = userData.subscriptionTrial;
  if (trial && trial.price && trial.store === entitlement.store)
    return trial.price.currencyCode;
  const last = userData.revenueCat;
  return last && last.store === entitlement.store
    ? (last.currencyCode ?? null)
    : null;
}

/**
 * The app's sync and RevenueCat's webhook race after a purchase, and the
 * webhook's snapshot can land first and newer. The app's snapshot is then
 * stale and writes nothing, but the price it carries is still the only one
 * there is, so it goes onto the stored trial when the product matches.
 */
function withLatePrice(plan, userData, reportedPrice) {
  if (!reportedPrice) return plan;
  // A plan bought without a trial has no trial record to carry the price,
  // so its currency goes straight onto the snapshot's own.
  const record = userData.revenueCat;
  if (
    record.productId === reportedPrice.productId &&
    !record.currencyCode &&
    !userData.subscriptionTrial
  ) {
    return {
      ...plan,
      write: {
        revenueCat: { ...record, currencyCode: reportedPrice.currencyCode },
      },
    };
  }
  const stored = userData.subscriptionTrial;
  if (!stored || stored.productId !== reportedPrice.productId) return plan;
  const endsAtMs = Date.parse(stored.endsAt);
  if (!Number.isFinite(endsAtMs)) return plan;
  const startedAtMs = Date.parse(stored.startedAt);
  const trial = trialReminder.planTrialRecord({
    stored,
    trial: {
      productId: stored.productId,
      store: stored.store,
      startedAtMs: Number.isFinite(startedAtMs) ? startedAtMs : null,
      endsAtMs,
      willRenew: stored.willRenew === true,
    },
    timeZone: userData.timezone,
    reportedPrice,
  });
  if (trialReminder.sameRecord(stored, trial)) return plan;
  return { ...plan, write: { subscriptionTrial: trial } };
}

function planEntitlementBase(
  userData,
  entitlement,
  { sandboxAllowed, currencyCode }
) {
  const stored = userData.revenueCat;
  if (stored && Number(stored.syncedAtMs) > entitlement.syncedAtMs) {
    return { write: null, result: "stale" };
  }
  // App Store sandbox purchases (OPEN_SANDBOX_STORES) count for any account so
  // App Review and TestFlight testers work on fresh sign-ups. Non-App-Store
  // sandbox purchases (web sandbox checkout links, Play) require the uid to be
  // on REVENUECAT_SANDBOX_UIDS. A refused sandbox purchase counts as no
  // entitlement: it grants nothing, and like a lapse it takes away only Pro
  // that RevenueCat granted, so Pro from Stripe, a lifetime purchase or the
  // legacy Apple path stays.
  const sandboxStoreOpen =
    typeof entitlement.store === "string" &&
    OPEN_SANDBOX_STORES.has(entitlement.store);
  const sandboxRefused =
    entitlement.active &&
    entitlement.sandbox &&
    !sandboxStoreOpen &&
    sandboxAllowed !== true;
  const active = entitlement.active && !sandboxRefused;
  const refused = sandboxRefused ? { sandboxRefused: true } : {};
  const expiresAt =
    entitlement.expiresAtMs === null ? null : new Date(entitlement.expiresAtMs).toISOString();
  const record = {
    entitlementActive: active,
    productId: entitlement.productId,
    store: entitlement.store,
    expiresAt,
    sandbox: entitlement.sandbox,
    syncedAtMs: entitlement.syncedAtMs,
    // How often it renews, whether it will, and whether this period is a
    // trial: the app's "your year" recap shows only before a yearly
    // subscription's renewal (src/lib/proReport.ts yearRecapDue).
    period: entitlement.productId ? trialReminder.periodFor(entitlement.productId) : null,
    willRenew: entitlement.willRenew ?? null,
    periodType: entitlement.periodType ?? null,
    // When this period began and what it was paid in: how the next snapshot
    // tells a renewal from the same period read again, and whether the
    // buyer has the UK's 14 days (lib/subscriptionNotices.js).
    periodStartedAt:
      entitlement.purchaseAtMs === null
        ? null
        : new Date(entitlement.purchaseAtMs).toISOString(),
    currencyCode,
  };

  // A lifetime purchase is never touched by a subscription snapshot, the
  // same protection applySubscriptionToUser gives it.
  if (userData.planKind === "lifetime") {
    return { write: { revenueCat: record }, result: "lifetime", ...refused };
  }

  if (active) {
    const source = entitlement.store ? STORE_SOURCES[entitlement.store] : undefined;
    if (!source) {
      return { write: { revenueCat: record }, result: "unsupported-store" };
    }
    const { writeTier, writeSource, conflict, conflictReason } = resolveSubscriptionUpdate({
      currentTier: userData.subscriptionTier,
      currentSource: userData.subscriptionSource,
      incomingTier: "pro",
      incomingSource: source,
    });
    return {
      write: {
        subscriptionTier: writeTier,
        subscriptionSource: writeSource,
        subscriptionExpiresAt: expiresAt,
        revenueCat: record,
      },
      result: "granted",
      conflict,
      conflictReason,
    };
  }

  // Inactive. Take away only Pro that RevenueCat itself gave: Pro from
  // Stripe, from the legacy Apple path or granted by hand stays.
  if (!revenueCatOwnsPro(userData)) {
    return { write: { revenueCat: record }, result: "not-ours", ...refused };
  }
  const { writeTier, writeSource } = resolveSubscriptionUpdate({
    currentTier: userData.subscriptionTier,
    currentSource: userData.subscriptionSource,
    incomingTier: "free",
    incomingSource: userData.subscriptionSource,
  });
  return {
    write: {
      subscriptionTier: writeTier,
      subscriptionSource: writeSource,
      // A refused purchase's expiry is not this user's to keep, so none is
      // written, as when the entitlement is gone altogether.
      subscriptionExpiresAt: sandboxRefused ? null : expiresAt,
      revenueCat: record,
    },
    result: "revoked",
    ...refused,
  };
}

/**
 * Whether an App User ID can be a Firebase uid (ADR-0006: App User ID ===
 * uid). Anonymous RevenueCat ids and anything that is not a valid
 * Firestore document id are refused before any read.
 */
function isAppUserUid(id) {
  return (
    typeof id === "string" &&
    id.length > 0 &&
    id.length <= 128 &&
    !id.startsWith("$RCAnonymousID:") &&
    !id.includes("/") &&
    id !== "." &&
    id !== ".." &&
    !/^__.*__$/.test(id)
  );
}

/** The users one webhook event can change. A TRANSFER moves the purchase
 *  between App User IDs, so both sides are re-read. */
function uidsForEvent(event) {
  const ids =
    event.type === "TRANSFER"
      ? [
          ...(Array.isArray(event.transferred_from) ? event.transferred_from : []),
          ...(Array.isArray(event.transferred_to) ? event.transferred_to : []),
        ]
      : [event.app_user_id];
  return [...new Set(ids.filter(isAppUserUid))];
}

/**
 * Constant-time check of the webhook's Authorization header against the
 * configured secret. RevenueCat sends the header value exactly as set in
 * its dashboard, so both the bare secret and `Bearer <secret>` are
 * accepted. An empty or missing secret refuses everything: an
 * unprovisioned secret must not open the endpoint.
 */
function isAuthorized(header, secret) {
  if (typeof secret !== "string" || secret.length === 0) return false;
  if (typeof header !== "string" || header.length === 0) return false;
  const digest = (value) => crypto.createHash("sha256").update(value).digest();
  const given = digest(header);
  let match = false;
  for (const expected of [secret, `Bearer ${secret}`]) {
    match = crypto.timingSafeEqual(given, digest(expected)) || match;
  }
  return match;
}

module.exports = {
  ENTITLEMENT_ID,
  STORE_SOURCES,
  OPEN_SANDBOX_STORES,
  RevenueCatResponseError,
  getSandboxUidAllowlist,
  isSandboxAllowedUid,
  readEntitlement,
  planEntitlementWrite,
  revenueCatOwnsPro,
  isAppUserUid,
  uidsForEvent,
  isAuthorized,
};

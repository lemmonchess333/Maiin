/**
 * Pro bought by card on troposfit.com (RevenueCat Billing, `rc_billing`):
 * what the server keeps about it, which emails it owes and when, and what
 * the website may know. The decisions without the I/O.
 *
 * Read from the same `GET /v1/subscribers/{uid}` response as the
 * entitlement, but from every subscription in it, not only the one behind
 * `pro`: someone who pays Apple and pays here has two, and only one of them
 * is behind the entitlement.
 *
 * `users/{uid}.webSubscription`, written by the server alone beside the
 * entitlement (revenueCat.js syncUser):
 *   productId, period ("year")
 *   price            { amount, currencyCode } of the last payment
 *   startedAt        when this contract was made
 *   periodStartedAt  when the year they have paid for began
 *   endsAt           when it ends or renews
 *   status           renewing | cancelled | billing | refunded | ended
 *   cancelledAt, refundedAt, sandbox
 *   sent             the instant each email went, by notice, or null
 *   nextNoticeAt     the next instant an email is owed, or null; the hourly
 *                    sweep's query (webSubscriptionEmails.js)
 *
 * The emails are the ones the UK's subscription rules ask for (DMCC Act
 * 2024, Part 4 Chapter 2, from 1 January 2027):
 *   confirmation  the full information, in writing, before Pro turns on
 *   reminderEarly 30 days before a renewal
 *   reminderLate  9 days before it, inside the "7 to 10 days" the page says
 *   renewed       on the renewal day: 14 days to cancel for a refund
 *   cancelled     within 24 hours of cancelling, with the end date
 *   refunded      when the payment has been refunded and Pro has ended
 *   lapsed        when a renewal was never paid and RevenueCat has stopped
 *                 trying, which it says nothing about: the day is counted here
 *
 * Only a yearly plan is sold here. A monthly one would owe a reminder every
 * six months, which is not built: such a purchase grants Pro and is logged,
 * and gets no emails of ours.
 *
 * Pinned by functions/__tests__/webSubscription.test.js.
 */

const trialReminder = require("./trialReminder");
const { STORE_SOURCES, OPEN_SANDBOX_STORES } = require("./revenueCatEntitlement");
const { WEB_REFUND_DAYS } = require("./webPlanInformation");

const DAY_MS = 86_400_000;

/** The store whose emails Tropos owes: Tropos is the seller there. Paddle
 *  would be the seller of its own sales. */
const WEB_BILLING_STORE = "rc_billing";
/** Every store that is a card payment on the web, for the website's words. */
const WEB_STORES = new Set(["rc_billing", "stripe", "paddle"]);
const APPLE_STORES = new Set(["app_store", "mac_app_store"]);

/** The hosts RevenueCat's customer portal is reached on, where a purchase
 *  made here is cancelled. The website follows no other: its own list, with
 *  where each one comes from, is in src/website/account/webAccountApi.ts,
 *  held to this one by accountParts.test.ts. */
const PORTAL_HOSTS = new Set([
  "api.revenuecat.com",
  "billing.revenuecat.com",
  "pay.rev.cat",
]);

/** What the website sells, and what it costs, in pounds: RevenueCat's v1
 *  subscriber documents no price, and a reminder has to name one. Held to
 *  the site's own price by src/lib/__tests__/webPlanInformation.cross.test.ts. */
const WEB_YEARLY_PRICE = Object.freeze({ amount: 39.99, currencyCode: "GBP" });

const EARLY_REMINDER_DAYS = 30;
const LATE_REMINDER_DAYS = 9;
/** How long after its instant an email is still worth sending. */
const NOTICE_WINDOW_MS = WEB_REFUND_DAYS * DAY_MS;
/** RevenueCat retries a failed renewal for up to 30 days; a payment that
 *  lands inside that carries the same contract on, and none after it means
 *  that the contract is over. */
const BILLING_RECOVERY_MS = 31 * DAY_MS;

const NOTICES = Object.freeze([
  "confirmation",
  "renewed",
  "refunded",
  "cancelled",
  "lapsed",
  "reminderEarly",
  "reminderLate",
]);

function dateMs(value) {
  const ms = typeof value === "string" ? Date.parse(value) : NaN;
  return Number.isFinite(ms) ? ms : null;
}

function isoOrNull(ms) {
  return Number.isFinite(ms) ? new Date(ms).toISOString() : null;
}

/** The last payment's price when RevenueCat gives one, else null. The field
 *  is not in its documented v1 model, so it is read without trusting it. */
function readPrice(raw) {
  if (!raw || typeof raw !== "object") return null;
  const { amount, currency } = raw;
  if (typeof amount !== "number" || !Number.isFinite(amount) || amount <= 0)
    return null;
  if (typeof currency !== "string" || !/^[A-Z]{3}$/.test(currency)) return null;
  return { amount, currencyCode: currency };
}

/**
 * What is unsettled about a subscription's last renewal, or null:
 *   failed  the payment did not go through and is still being tried again
 *   due     the year has ended, nobody cancelled it and nothing has been
 *           refunded, so the renewal has not reached RevenueCat yet
 * Either one can still charge the card, whether or not Pro is on, so the
 * website must offer the way to cancel it and must not sell another. Apple
 * says so only while its grace period keeps Pro on: after that a person who
 * let it lapse may buy here.
 */
function openPayment({ store, status, active, endsAtMs, nowMs }) {
  if (active) return status === "billing" ? "failed" : null;
  if (!WEB_STORES.has(store) || nowMs - endsAtMs > BILLING_RECOVERY_MS)
    return null;
  if (status === "billing") return "failed";
  return status === "ended" ? "due" : null;
}

/** Whether a subscription (readSubscriptions) can still take a payment: it
 *  renews, or its last renewal is still being tried. */
function canCharge(subscription) {
  return subscription.willRenew || subscription.payment !== null;
}

/**
 * Every subscription in a subscriber response that counts for this person,
 * newest end first. RevenueCat keys them by product, one record a product,
 * which is why the website's product has its own identifier (WEB_PRODUCT_ID,
 * trialReminder.js): under the App Store's, one of two would hide the other.
 *
 * A sandbox purchase counts as it does for the entitlement: the App Store's
 * always, any other only for a uid on REVENUECAT_SANDBOX_UIDS. A record
 * whose dates cannot be read is left out rather than guessed at.
 */
function readSubscriptions(response, { sandboxAllowed = false } = {}) {
  const nowMs = Number(response && response.request_date_ms);
  const all = response && response.subscriber && response.subscriber.subscriptions;
  if (!Number.isFinite(nowMs) || !all || typeof all !== "object") return [];
  const out = [];
  for (const [productId, raw] of Object.entries(all)) {
    if (!raw || typeof raw !== "object") continue;
    if (STORE_SOURCES[raw.store] === undefined) continue;
    const endsAtMs = dateMs(raw.expires_date);
    const periodStartedAtMs = dateMs(raw.purchase_date);
    if (endsAtMs === null) continue;
    const sandbox = raw.is_sandbox !== false;
    if (sandbox && !OPEN_SANDBOX_STORES.has(raw.store) && sandboxAllowed !== true)
      continue;
    const graceMs = dateMs(raw.grace_period_expires_date);
    const active = Math.max(endsAtMs, graceMs ?? endsAtMs) > nowMs;
    const refundedAtMs = dateMs(raw.refunded_at);
    const cancelledAtMs = dateMs(raw.unsubscribe_detected_at);
    const billingIssue = dateMs(raw.billing_issues_detected_at) !== null;
    let status = active ? "renewing" : "ended";
    if (!active && refundedAtMs !== null) status = "refunded";
    // A failed renewal reads as unsubscribed too, and nobody cancelled.
    else if (billingIssue) status = "billing";
    else if (cancelledAtMs !== null) status = "cancelled";
    out.push({
      productId,
      store: raw.store,
      period: trialReminder.periodFor(productId),
      periodType: String(raw.period_type || "").toLowerCase(),
      periodStartedAtMs,
      endsAtMs,
      active,
      willRenew: active && status === "renewing",
      status,
      payment: openPayment({ store: raw.store, status, active, endsAtMs, nowMs }),
      cancelledAtMs,
      refundedAtMs,
      price: readPrice(raw.price),
      sandbox,
    });
  }
  return out.sort((a, b) => b.endsAtMs - a.endsAtMs);
}

/* ------------------------------ The record ----------------------------- */

function emptySent() {
  return Object.fromEntries(NOTICES.map((key) => [key, null]));
}

/** Whether `next`'s period carries on the contract in `stored`. A new
 *  period after a cancelled, refunded or finished one is a new purchase. */
function continues(stored, next) {
  if (!stored || stored.productId !== next.productId) return false;
  const before = dateMs(stored.periodStartedAt);
  if (before === null) return false;
  if (next.periodStartedAtMs <= before) return true;
  if (stored.status === "renewing") return true;
  // Read in the minutes between a year's end and its renewal it was stored
  // as "ended": nobody cancelled it, so the renewal carries it on, and the
  // person is owed the renewal's notice and not a new contract's.
  if (stored.status !== "billing" && stored.status !== "ended") return false;
  return next.periodStartedAtMs - (dateMs(stored.endsAt) ?? 0) <= BILLING_RECOVERY_MS;
}

/**
 * The `webSubscription` record for what RevenueCat reports now, or null when
 * the person has no web subscription, which includes one that has moved to
 * another account.
 *
 * Every key is written every time: the record goes out through a merging
 * set, which would keep an old contract's `sent` marks otherwise.
 *
 * A free trial is not a contract to confirm (none is sold on the web, and
 * the trial has its own reminder), so it keeps no record until it is paid.
 */
function planWebSubscription({ stored, subscriptions, nowMs, timeZone }) {
  const web = subscriptions.find(
    (s) =>
      s.store === WEB_BILLING_STORE &&
      s.periodType !== "trial" &&
      s.periodStartedAtMs !== null
  );
  if (!web) return null;
  const same = continues(stored, web);
  const samePeriod =
    same && dateMs(stored.periodStartedAt) === web.periodStartedAtMs;
  const sent = emptySent();
  if (same && stored.sent) {
    sent.confirmation = stored.sent.confirmation ?? null;
    if (samePeriod) {
      for (const key of [
        "renewed",
        "refunded",
        "lapsed",
        "reminderEarly",
        "reminderLate",
      ])
        sent[key] = stored.sent[key] ?? null;
      // Cancelled, turned back on and cancelled again is told again.
      if (stored.cancelledAt === isoOrNull(web.cancelledAtMs))
        sent.cancelled = stored.sent.cancelled ?? null;
    }
  }
  const record = {
    productId: web.productId,
    period: web.period,
    price: web.price ?? { ...WEB_YEARLY_PRICE },
    startedAt: same ? stored.startedAt : isoOrNull(web.periodStartedAtMs),
    periodStartedAt: isoOrNull(web.periodStartedAtMs),
    endsAt: isoOrNull(web.endsAtMs),
    status: web.status,
    cancelledAt: isoOrNull(web.cancelledAtMs),
    refundedAt: isoOrNull(web.refundedAtMs),
    sandbox: web.sandbox,
    sent,
  };
  return { ...record, nextNoticeAt: nextNoticeAt(record, { nowMs, timeZone }) };
}

/**
 * Whether an account's stored record says that a website subscription can
 * still charge its card: the contract renews, or its last renewal was
 * refused or has not arrived and is still inside the days RevenueCat tries
 * for. Without a contract of ours (Paddle's sales, a trial) it is read from
 * the entitlement. The app's copy, which warns before a deletion, is
 * src/lib/websiteSubscription.ts, held to this one by its cross-test.
 */
function storedCanCharge(user, nowMs) {
  if (!user) return false;
  const record = user.webSubscription;
  if (record && record.status === "renewing") return true;
  if (record && (record.status === "billing" || record.status === "ended")) {
    const due = dateMs(record.endsAt);
    if (due !== null && nowMs - due <= BILLING_RECOVERY_MS) return true;
  }
  const revenueCat = user.revenueCat;
  return (
    user.subscriptionTier === "pro" &&
    // A legacy Stripe Checkout one, which the deletion cancels itself.
    !user.stripeSubscriptionId &&
    !!revenueCat &&
    revenueCat.entitlementActive === true &&
    WEB_STORES.has(revenueCat.store) &&
    revenueCat.willRenew !== false &&
    revenueCat.period !== null
  );
}

/* ------------------------------ The emails ----------------------------- */

/** 10:00 in the person's zone, `days` before the day the year ends. */
function reminderInstant(endsAtMs, days, timeZone) {
  const zone = trialReminder.resolveTimeZone(timeZone);
  const day = trialReminder.addDays(
    trialReminder.localDateKey(endsAtMs, zone),
    -days
  );
  return trialReminder.instantAt(day, trialReminder.REMINDER_HOUR, zone);
}

/** Every email this record owes and has not sent, as `{ key, from, until }`
 *  in the order they would go. */
function owedNotices(record, timeZone) {
  if (!record || record.period !== "year") return [];
  const startedAt = dateMs(record.startedAt);
  const periodStartedAt = dateMs(record.periodStartedAt);
  const endsAt = dateMs(record.endsAt);
  if (startedAt === null || periodStartedAt === null || endsAt === null)
    return [];
  const owed = [];
  const add = (key, from, until = from + NOTICE_WINDOW_MS) => {
    if (from !== null && !(record.sent && record.sent[key]))
      owed.push({ key, from, until });
  };
  // Once it is refunded there is nothing left to confirm or remind about.
  if (record.status === "refunded") {
    add("refunded", dateMs(record.refundedAt));
    return owed;
  }
  add("confirmation", startedAt);
  if (periodStartedAt > startedAt) add("renewed", periodStartedAt);
  if (record.status === "cancelled") add("cancelled", dateMs(record.cancelledAt));
  if (record.status === "billing" || record.status === "ended")
    add("lapsed", endsAt + BILLING_RECOVERY_MS);
  if (record.status === "renewing") {
    const late = reminderInstant(endsAt, LATE_REMINDER_DAYS, timeZone);
    add("reminderEarly", reminderInstant(endsAt, EARLY_REMINDER_DAYS, timeZone), late);
    add("reminderLate", late, endsAt);
  }
  return owed;
}

/** The first email to send now, or null. */
function dueNotice(record, { nowMs, timeZone }) {
  return (
    owedNotices(record, timeZone).find(
      ({ from, until }) => from <= nowMs && nowMs < until
    ) ?? null
  );
}

/** When the sweep should next look at this record: the earliest email still
 *  worth sending. In the past when one is due now, null when none is left. */
function nextNoticeAt(record, { nowMs, timeZone }) {
  const open = owedNotices(record, timeZone).filter(({ until }) => nowMs < until);
  if (!open.length) return null;
  return new Date(Math.min(...open.map(({ from }) => from))).toISOString();
}

/** The record with `key` marked as sent, and its next instant worked out. */
function markSent(record, key, { sentAtMs, timeZone }) {
  const marked = {
    ...record,
    sent: { ...emptySent(), ...record.sent, [key]: new Date(sentAtMs).toISOString() },
  };
  return {
    ...marked,
    nextNoticeAt: nextNoticeAt(marked, { nowMs: sentAtMs, timeZone }),
  };
}

/** Whether two records say the same thing. Firestore returns a map's keys
 *  in its own order, so they are compared in one of ours. */
function sameWebSubscription(a, b) {
  const text = (value) =>
    JSON.stringify(value ?? null, (_key, v) =>
      v && typeof v === "object" && !Array.isArray(v)
        ? Object.fromEntries(Object.entries(v).sort(([x], [y]) => (x < y ? -1 : 1)))
        : v
    );
  return text(a) === text(b);
}

/* ---------------------------- Paying twice ----------------------------- */

/**
 * `users/{uid}.billingConflict`: Pro paid for in two places at once, one of
 * them the website, for the owner to refund. `alertAt` is when the owner is
 * to be told, and null once they have been.
 *
 * Two live subscriptions are proof. `planConflict` (resolveSubscriptionUpdate:
 * the stored Pro is another platform's) is kept as evidence too when the
 * response does not show the other one having ended.
 *
 * The same pair is recorded once; a later sync leaves it as it is.
 */
function planBillingConflict({ stored, subscriptions, planConflict, storedSource, nowMs }) {
  const live = subscriptions.filter((s) => s.active);
  const web = live.find((s) => WEB_STORES.has(s.store));
  if (!web) return undefined;
  const others = live.filter((s) => s !== web);
  let stores = null;
  if (others.length) stores = [web, ...others].map((s) => s.store).sort();
  else if (
    planConflict &&
    !subscriptions.some((s) => STORE_SOURCES[s.store] === storedSource)
  )
    stores = [web.store, String(storedSource)].sort();
  if (!stores) return undefined;
  const key = `${stores.join("+")}@${isoOrNull(web.periodStartedAtMs)}`;
  if (stored && stored.key === key) return undefined;
  const detectedAt = new Date(nowMs).toISOString();
  return { key, stores, detectedAt, alertAt: detectedAt, alertedAt: null };
}

/* ------------------------ What the website reads ----------------------- */

/**
 * The website's answer about the signed-in person (build spec 11.3):
 * `{ hasProfile, tier, source, period?, willRenew?, expiresAt?, trial?,
 *    payment?, portal?, second?, other? }`.
 *
 * The subscription described is the one that will go on charging them, then
 * the web's own, then the one that lasts longest. `source` is "none" beside
 * `tier: "pro"` for Pro that is neither Apple's nor the web's (a gift, a
 * lifetime purchase, Google Play): there is nothing here for it to manage,
 * and still nothing to sell.
 *
 * `payment` is a renewal that has not been paid yet (openPayment), and
 * `expiresAt` is then the day it was due. A web one is described even when
 * the tier is free: the card can still be charged, so that person needs the
 * way to cancel and must not be offered a second year.
 *
 * `portal` is true when the subscription described is the web's and
 * RevenueCat's link opens it. It gives one link for the whole customer, so
 * Pro being on does not mean there is one: with the App Store's running
 * longer it is Apple's, a refused renewal has none, and the page then names
 * another way to cancel instead of a button that would be refused.
 *
 * `second` is true while two of them will charge, one of them the web's.
 * `other` is then the App Store's, for its own price and date.
 */
function webAccountAnswer({
  hasProfile,
  tier,
  subscriptions = [],
  portal = false,
}) {
  if (!hasProfile) return { hasProfile: false, tier: "free", source: "none" };
  const pro = tier === "pro";
  const shown = subscriptions.filter((s) =>
    pro ? s.active || s.payment !== null : s.payment !== null && !s.active
  );
  const isWeb = (s) => WEB_STORES.has(s.store);
  const isApple = (s) => APPLE_STORES.has(s.store);
  const rank = (s) => (canCharge(s) ? 2 : 0) + (isWeb(s) ? 1 : 0);
  const [main] = [...shown].sort(
    (a, b) => rank(b) - rank(a) || b.endsAtMs - a.endsAtMs
  );
  let source = "none";
  if (main && isWeb(main)) source = "web";
  else if (main && isApple(main)) source = "app_store";
  const answer = { hasProfile: true, tier: pro ? "pro" : "free", source };
  if (source === "none") return answer;
  const about = (s) => ({
    ...(s.period
      ? { period: s.period === "year" ? "yearly" : "monthly" }
      : {}),
    expiresAt: isoOrNull(s.endsAtMs),
  });
  const charging = shown.filter(canCharge);
  const second = charging.length > 1 && charging.some(isWeb);
  const apple = charging.find(isApple);
  return {
    ...answer,
    ...about(main),
    willRenew: main.willRenew,
    ...(main.periodType === "trial" ? { trial: true } : {}),
    ...(main.payment ? { payment: main.payment } : {}),
    ...(portal && isWeb(main) ? { portal: true } : {}),
    ...(second ? { second: true } : {}),
    ...(second && apple ? { other: about(apple) } : {}),
  };
}

module.exports = {
  WEB_BILLING_STORE,
  WEB_STORES,
  PORTAL_HOSTS,
  WEB_YEARLY_PRICE,
  EARLY_REMINDER_DAYS,
  LATE_REMINDER_DAYS,
  NOTICES,
  canCharge,
  readSubscriptions,
  planWebSubscription,
  storedCanCharge,
  owedNotices,
  dueNotice,
  nextNoticeAt,
  markSent,
  sameWebSubscription,
  planBillingConflict,
  webAccountAnswer,
};

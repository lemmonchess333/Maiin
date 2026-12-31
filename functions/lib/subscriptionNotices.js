/**
 * The two emails a subscription owes a person after it starts, decided
 * without I/O: what happened, whether an email is due for it, and when.
 *
 *   renewal       The UK's 14-day cooling-off notice (Digital Markets,
 *                 Competition and Consumers Act 2024, section 266): due when
 *                 a free trial becomes a paid subscription, and when a plan
 *                 renews for 12 months or more. A monthly plan renewing for
 *                 another month never needs one, and a monthly plan needs
 *                 one once, when its trial converts.
 *   cancellation  The end-of-contract notice (section 261): due within 24
 *                 hours of someone turning renewal off, or of a refund
 *                 ending the subscription. It goes to everyone, wherever
 *                 they are: a confirmation is right for all of them.
 *
 * planEntitlementWrite (lib/revenueCatEntitlement.js) calls planNotices for
 * every RevenueCat snapshot it writes and keeps the answer on the profile as
 * `subscriptionNotices`, a server-only map. The hourly sweep in
 * functions/trialReminders.js sends what is due.
 *
 * Each notice is named by the instant of what it is about (`at`): the start
 * of the paid period, the moment renewal was turned off, or the refund.
 * RevenueCat reports the same instant however often it is asked, so a
 * webhook delivered twice plans the same notice, and turning renewal on and
 * off again is a new instant and a new email. `dueAt` is null once a notice
 * has been dealt with, or when it was never to be sent.
 *
 * Pinned by functions/__tests__/subscriptionNotices.test.js.
 */

const {
  BILLED_STORES,
  localDateKey,
  addDays,
  instantAt,
  periodFor,
} = require("./trialReminder");

const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;

/** The day the rules start. Nothing that happened before it is emailed
 *  about, so the first deploy sends no old news. */
const NOTICES_FROM_MS = Date.parse("2027-01-01T00:00:00.000Z");
/** The renewal day, then 14 days beginning with the day after it. */
const COOLING_OFF_DAYS = 14;
/** The 14 days are a UK right, so their dates are the UK's. */
const UK_TIMEZONE = "Europe/London";
const UK_TIMEZONES = new Set([
  "Europe/London",
  "Europe/Belfast",
  "GB",
  "GB-Eire",
]);
/** A cancellation is confirmed within a day of it. After that the sweep
 *  still tries, as late is better than never, and gives up after three. */
const CANCELLATION_LIMIT_MS = DAY_MS;
const CANCELLATION_GIVE_UP_MS = 3 * DAY_MS;
/** How long one run holds a notice it is sending. Longer than a run can
 *  last (nine minutes), shorter than the hour to the next. */
const CLAIM_MS = 30 * 60_000;
/** RevenueCat can mark renewal as off when a payment fails, at the moment
 *  it fails. Nobody cancelled, so nothing is confirmed. */
const BILLING_FAILURE_MS = 5 * 60_000;

const iso = (ms) => new Date(ms).toISOString();

/**
 * Whether the buyer has the UK's 14 days.
 *
 * RevenueCat's subscriber response names no country or storefront, so the
 * best signal is the currency they pay in. The App Store and Google Play
 * charge pounds only to accounts in their UK store, so there it settles the
 * question, wherever the person is today. The website charges pounds to
 * anyone it has no other price for, so a web buyer's phone must be in the
 * UK's time zone too. With no currency known, the time zone decides alone;
 * with neither, they are not told of a right they may not have.
 */
function isUkBuyer({ store, currencyCode, timeZone }) {
  const inUkZone = UK_TIMEZONES.has(timeZone);
  if (typeof currencyCode !== "string" || !currencyCode) return inUkZone;
  if (currencyCode !== "GBP") return false;
  return store === "rc_billing" || store === "paddle" ? inUkZone : true;
}

/** The first and last day to cancel, as UK dates, and when the last ends. */
function coolingOffDays(startedAtMs) {
  const first = localDateKey(startedAtMs, UK_TIMEZONE);
  const last = addDays(first, COOLING_OFF_DAYS);
  return { first, last, endsMs: instantAt(addDays(last, 1), 0, UK_TIMEZONE) };
}

/** Whether this account pays for the subscription. Someone it is shared
 *  with through Family Sharing neither paid nor cancelled: the notices are
 *  for the payer, whose own account hears of the same subscription. */
function isPayer(entitlement) {
  return (
    BILLED_STORES.has(entitlement.store) &&
    entitlement.ownershipType !== "FAMILY_SHARED"
  );
}

/** The last snapshot, when it was of a purchase from the same store. */
function sameStoreRecord(prev, entitlement) {
  return prev &&
    prev.store === entitlement.store &&
    prev.sandbox === entitlement.sandbox
    ? prev
    : null;
}

/**
 * Whether the period that has just started carries on what they had, rather
 * than being a purchase they made themselves: one with its own price shown
 * before it, and no 14-day notice to send.
 */
function carriesOn({ stored, prev, entitlement }) {
  const gapMs = entitlement.purchaseAtMs - Date.parse(prev.expiresAt);
  // Another plan: a switch that waited for the renewal date carries on, and
  // one made part-way through a period is a purchase.
  if (prev.productId !== entitlement.productId)
    return Math.abs(gapMs) <= DAY_MS;
  // The same plan after they had cancelled it: they bought it again, unless
  // it starts as the last one ends, when they had turned renewal back on.
  return !(stored && stored.cancellation) || gapMs <= 0;
}

function planRenewal({ stored, prev, entitlement, currencyCode, timeZone }) {
  const kept = (stored && stored.renewal) || null;
  const startMs = entitlement.purchaseAtMs;
  if (!prev || startMs === null || entitlement.periodType !== "normal")
    return kept;
  const at = iso(startMs);
  // Planned already, even if a snapshot since went back to the period before.
  if (kept && kept.at === at) return kept;

  const afterTrial = prev.periodType === "trial";
  const anotherYear =
    periodFor(entitlement.productId) === "year" &&
    Date.parse(prev.periodStartedAt) < startMs;
  if (!afterTrial && !anotherYear) return kept;
  if (startMs < NOTICES_FROM_MS) return kept;
  if (entitlement.syncedAtMs >= coolingOffDays(startMs).endsMs) return kept;
  if (!carriesOn({ stored, prev, entitlement })) return kept;
  if (!isUkBuyer({ store: entitlement.store, currencyCode, timeZone }))
    return kept;
  return {
    at,
    productId: entitlement.productId,
    store: entitlement.store,
    afterTrial,
    // The App Store can take a payment, and report the period it is for, up
    // to a day before that period starts. The 14 days start with it.
    dueAt: iso(Math.max(startMs, entitlement.syncedAtMs)),
    claimedAt: null,
    emailedAt: null,
  };
}

/** When the person turned renewal off, or null when they haven't. */
function turnedOffAtMs({ unsubscribedAtMs, billingIssueAtMs }) {
  if (unsubscribedAtMs === null) return null;
  const paymentFailed =
    billingIssueAtMs !== null &&
    Math.abs(unsubscribedAtMs - billingIssueAtMs) <= BILLING_FAILURE_MS;
  return paymentFailed ? null : unsubscribedAtMs;
}

function planCancellation({ stored, prev, entitlement }) {
  const kept = (stored && stored.cancellation) || null;
  const nowMs = entitlement.syncedAtMs;
  const endsAt =
    entitlement.expiresAtMs === null ? null : iso(entitlement.expiresAtMs);
  const notice = (atMs, kind, { due, renewalOn = false }) => ({
    at: iso(atMs),
    kind,
    productId: entitlement.productId,
    store: entitlement.store,
    endsAt,
    renewalOn,
    dueAt: due && atMs >= NOTICES_FROM_MS ? iso(nowMs) : null,
    claimedAt: null,
    emailedAt: null,
  });

  // A refund of the period they were in ends it there and then. RevenueCat
  // moves the expiry to match, so this is only ever read as inactive.
  const refundedAtMs = entitlement.refundedAtMs;
  if (
    !entitlement.active &&
    refundedAtMs !== null &&
    refundedAtMs >= (entitlement.purchaseAtMs ?? -Infinity)
  ) {
    return notice(refundedAtMs, "refunded", {
      due: true,
      renewalOn: entitlement.unsubscribedAtMs === null,
    });
  }

  // Renewal is on, or was turned back on: whatever was planned is untrue.
  // A lapse with nothing turned off is a failed payment the store may still
  // collect, and it tells them itself.
  const offAtMs = turnedOffAtMs(entitlement);
  if (offAtMs === null) return null;
  if (kept && kept.at === iso(offAtMs))
    return kept.dueAt === null ? kept : { ...kept, endsAt };
  // Known before notices were kept: the last snapshot already had it. With
  // no snapshot to go by (Pro restored to a new account), only a
  // cancellation from the last day is news.
  const known = prev
    ? prev.willRenew === false && offAtMs <= Number(prev.syncedAtMs)
    : nowMs - offAtMs > CANCELLATION_LIMIT_MS;
  return notice(
    offAtMs,
    entitlement.periodType === "trial" ? "trial-cancelled" : "renewal-off",
    { due: !known }
  );
}

/**
 * The `subscriptionNotices` map after one snapshot, or `undefined` to leave
 * what is stored alone.
 *
 * @param {object} args
 * @param {object} [args.stored] - the map as stored
 * @param {object} [args.previous] - the `revenueCat` record of the last snapshot
 * @param {object} args.entitlement - readEntitlement's
 * @param {string} args.result - planEntitlementWrite's
 * @param {boolean} [args.sandboxRefused]
 * @param {string|null} [args.currencyCode] - what they pay in, when known
 * @param {string} [args.timeZone] - the profile's
 */
function planNotices({
  stored,
  previous,
  entitlement,
  result,
  sandboxRefused = false,
  currencyCode = null,
  timeZone,
}) {
  // Nothing of theirs changed: Pro had already ended, or came from elsewhere.
  if (result === "not-ours") return undefined;
  const counts =
    (result === "granted" || result === "revoked") &&
    !sandboxRefused &&
    isPayer(entitlement);
  // A comped, lifetime or shared Pro, or none: nothing to renew or cancel.
  if (!counts)
    return stored ? { renewal: null, cancellation: null } : undefined;
  const args = {
    stored,
    prev: sameStoreRecord(previous, entitlement),
    entitlement,
    currencyCode,
    timeZone,
  };
  const renewal =
    result === "granted" ? planRenewal(args) : (stored?.renewal ?? null);
  const cancellation = planCancellation(args);
  return stored || renewal || cancellation
    ? { renewal, cancellation }
    : undefined;
}

const NOTICE_KEYS = [
  "at",
  "kind",
  "productId",
  "store",
  "afterTrial",
  "endsAt",
  "renewalOn",
  "dueAt",
  "claimedAt",
  "emailedAt",
];

/** Whether two maps say the same, so an unchanged one is not rewritten. */
function sameNotices(a, b) {
  if (!a || !b) return (a ?? null) === (b ?? null);
  return ["renewal", "cancellation"].every((name) => {
    const [x, y] = [a[name] ?? null, b[name] ?? null];
    if (!x || !y) return x === y;
    return NOTICE_KEYS.every((key) => (x[key] ?? null) === (y[key] ?? null));
  });
}

/**
 * Where one notice stands for the sweep at `nowMs`:
 *   "due"       send now
 *   "none"      nothing planned, or already dealt with
 *   "early"     the period it is about has not started
 *   "in-flight" another run is sending it
 *   "over"      the subscription it says is continuing has ended, or moved
 *               on to another period
 *   "late"      past the point of sending it
 *
 * @param {"renewal"|"cancellation"} name
 * @param {object} user - the profile
 */
function noticeStatus(name, user, nowMs) {
  const notice = user.subscriptionNotices && user.subscriptionNotices[name];
  const dueMs = Date.parse(notice && notice.dueAt);
  if (!Number.isFinite(dueMs)) return "none";
  if (nowMs < dueMs) return "early";
  if (nowMs - Date.parse(notice.claimedAt) < CLAIM_MS) return "in-flight";
  if (name === "renewal") {
    const record = user.revenueCat || {};
    if (
      record.entitlementActive !== true ||
      record.periodStartedAt !== notice.at
    )
      return "over";
    return nowMs >= coolingOffDays(Date.parse(notice.at)).endsMs
      ? "late"
      : "due";
  }
  return nowMs - dueMs >= CANCELLATION_GIVE_UP_MS ? "late" : "due";
}

module.exports = {
  NOTICES_FROM_MS,
  COOLING_OFF_DAYS,
  UK_TIMEZONE,
  CANCELLATION_LIMIT_MS,
  CANCELLATION_GIVE_UP_MS,
  CLAIM_MS,
  isUkBuyer,
  coolingOffDays,
  planNotices,
  sameNotices,
  noticeStatus,
};

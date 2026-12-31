/**
 * The email that reminds someone their free trial is about to turn into a
 * paid subscription (Sub1, STATUS 2026-10-06): subject, plain text and HTML
 * from a `subscriptionTrial` record (lib/trialReminder.js), without I/O.
 *
 * It says what the UK's subscription rules ask a reminder to say (DMCC Act
 * 2024, Schedule 23 Part 3, in force from January 2027), and nothing else,
 * so none of it is less prominent than something else in the same message:
 * that a payment is taken unless they cancel, its amount and date, the
 * payment after it, and how to cancel. The subject says it is a reminder.
 * Every date and time is the person's own, in the house's day-first and
 * 24-hour forms ("Saturday 10 October", "14:30").
 *
 * The price is the one the app showed when the trial started (RevenueCat
 * keeps no renewal price for a trial). Without it the email still names the
 * plan and points at the store's own subscription list, where the price is.
 *
 * Pinned by functions/__tests__/trialReminderEmail.test.js.
 */

const trialReminder = require("./trialReminder");
const {
  storeFor,
  formatDay,
  formatTime,
  formatDateKey,
  billingEmailHtml,
} = require("./billingEmail");

/**
 * The reminder for `trial`, in `timeZone`.
 *
 * @param {object} args
 * @param {object} args.trial - a `subscriptionTrial` record
 * @param {string} [args.timeZone] - the profile's IANA zone
 * @param {string} [args.appName]
 * @param {string} [args.manageUrl] - for a web trial: where it is managed
 * @returns {{ subject: string, text: string, html: string }}
 */
function buildTrialReminderEmail({
  trial,
  timeZone,
  appName = "Tropos",
  manageUrl,
}) {
  const zone = trialReminder.resolveTimeZone(timeZone);
  const endsAtMs = Date.parse(trial.endsAt);
  const cancelByMs = Date.parse(trial.cancelBy);
  const sentAtMs = Date.parse(trial.reminderAt);
  const reference = Number.isFinite(sentAtMs) ? sentAtMs : endsAtMs;
  const store = storeFor(trial.store, manageUrl);
  const period = trialReminder.periodFor(trial.productId);
  const price =
    trial.price && typeof trial.price.display === "string"
      ? trial.price.display
      : null;
  const product = `${appName} Pro`;

  const endDay = formatDay(endsAtMs, zone, reference);
  const cancelDeadline = `${formatTime(cancelByMs, zone)} on ${formatDay(cancelByMs, zone, reference)}`;
  const nextKey = trialReminder.nextPaymentDateKey(endsAtMs, period, zone);
  const nextPayment = nextKey
    ? ` The payment after that would be on ${formatDateKey(nextKey, zone, reference)}.`
    : "";

  let charge;
  if (price && period) {
    charge = `${store.charger} will charge you ${price} when the trial ends, for your first ${period} of Pro, and then ${price} every ${period}.${nextPayment}`;
  } else if (price) {
    charge = `${store.charger} will charge you ${price} when the trial ends, and again each time the subscription renews.`;
  } else if (period) {
    charge = `${store.charger} will start charging you for ${product} when the trial ends, at the ${period === "year" ? "yearly" : "monthly"} price you saw when you started the trial.${nextPayment}`;
  } else {
    charge = `${store.charger} will start charging you for ${product} when the trial ends, at the price you saw when you started the trial.`;
  }

  const subject = `Reminder: your ${product} trial ends on ${endDay}`;
  const paragraphs = [
    `Your free trial of ${product} ends on ${endDay} at ${formatTime(endsAtMs, zone)}.`,
    `Unless you cancel by ${cancelDeadline}, ${charge}`,
    `To cancel, ${store.steps}. Or go to ${store.url}`,
    "If you've already cancelled, there's nothing to do.",
  ];
  const footer = `You're getting this email because you started a free trial of ${product}. We send it once, two days before the last day to cancel.`;

  const text = [...paragraphs, footer].join("\n\n");
  const html = billingEmailHtml({
    appName,
    heading: `Your trial ends on ${endDay}`,
    paragraphs,
    footer,
    url: store.url,
  });
  return { subject, text, html };
}

module.exports = { buildTrialReminderEmail };

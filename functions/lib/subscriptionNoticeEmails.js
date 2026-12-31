/**
 * The words of the two emails after a purchase, from a notice
 * lib/subscriptionNotices.js planned: subject, plain text and HTML, no I/O.
 *
 * The 14-day email says what the UK's rules ask a cooling-off notice to say
 * and nothing else: the law wants it sent apart from any other information,
 * so it has no footer, no offer and no other news. The subscription is
 * continuing, there are 14 days to cancel without penalty, their first and
 * last day, how, and what happens to the money. Its dates are UK dates, as
 * the right is a UK one.
 *
 * The cancellation email's subject says what it is, and its first paragraph
 * the date Pro ends or ended, in the person's own time zone.
 *
 * Neither promises a refund Tropos does not make. The App Store takes the
 * payment and gives it back, so the email says where to ask Apple and what
 * Apple's own terms say it returns (apple.com/legal/internet-services/itunes/uk,
 * "Right of withdrawal applicable to Subscriptions", read on 31 December
 * 2026). Turning renewal off is not withdrawing, and the email says so: it
 * is the button people know, and it returns nothing.
 *
 * Pinned by functions/__tests__/subscriptionNoticeEmails.test.js.
 */

const { periodFor, resolveTimeZone } = require("./trialReminder");
const { UK_TIMEZONE, coolingOffDays } = require("./subscriptionNotices");
const { SUPPORT_EMAIL } = require("./updateEmailLayout");
const {
  storeFor,
  formatDay,
  formatTime,
  formatDateKey,
  billingEmailHtml,
} = require("./billingEmail");

const SHARE = "what you paid, less a share for the days you have had";

/** How someone uses their 14 days, and who gives the money back. */
function withdrawal(store) {
  if (store === "rc_billing") {
    return {
      how: `To cancel, write to ${SUPPORT_EMAIL} by the last day and say so. Turning off renewal isn’t the same: it only stops the next payment.`,
      money: `When you cancel this way, Pro ends. We refund ${SHARE}, within 14 days, to the card or account you paid with.`,
    };
  }
  if (store === "paddle") {
    return {
      how: `To cancel, use the link in the email from Paddle about this payment, or write to ${SUPPORT_EMAIL}, by the last day. Turning off renewal isn’t the same: it only stops the next payment.`,
      money: `When you cancel this way, Pro ends. Paddle took the payment, so the refund comes from Paddle: ${SHARE}, within 14 days.`,
    };
  }
  if (store === "play_store") {
    return {
      how: `To cancel, ask Google Play for a refund of this payment, or write to ${SUPPORT_EMAIL}, by the last day. Turning off renewal isn’t the same: it only stops the next payment.`,
      money: `When you cancel this way, Pro ends. Google Play took the payment, so the refund comes from Google Play: ${SHARE}, within 14 days.`,
    };
  }
  return {
    how: "To cancel, open the App Store on your iPhone and tap your photo or initials, then Apps & Purchase History, then Purchase History. Choose your Tropos subscription, then Withdraw Transaction. Turning off renewal in Subscriptions isn’t the same: it only stops the next payment.",
    money: `When you cancel this way, Pro ends. Apple took the payment, so the refund comes from Apple. Its terms say you get back ${SHARE}, within 14 days, the way you paid.`,
  };
}

function render({ appName, subject, heading, paragraphs, footer, url }) {
  return {
    subject,
    text: [...paragraphs, footer].filter(Boolean).join("\n\n"),
    html: billingEmailHtml({ appName, heading, paragraphs, footer, url }),
  };
}

/**
 * The 14-day email for a `renewal` notice.
 *
 * @returns {{ subject: string, text: string, html: string }}
 */
function buildRenewalEmail({ notice, appName = "Tropos" }) {
  const startedAtMs = Date.parse(notice.at);
  const { first, last } = coolingOffDays(startedAtMs);
  const day = (key) => formatDateKey(key, UK_TIMEZONE, startedAtMs);
  const product = `${appName} Pro`;
  const period = periodFor(notice.productId);
  const plan =
    period === "year" ? "yearly " : period === "month" ? "monthly " : "";
  const { how, money } = withdrawal(notice.store);
  return render({
    appName,
    subject: `Your ${product} subscription is continuing: you have 14 days to cancel`,
    heading: "You have 14 days to cancel",
    paragraphs: [
      notice.afterTrial
        ? `Your free trial of ${product} has ended, and your ${plan}subscription is continuing. It started on ${day(first)}.`
        : `Your ${product} subscription renewed on ${day(first)} and is continuing for another year.`,
      `You have 14 days to cancel it, without penalty and without giving a reason. The first day is ${day(first)} and the last is ${day(last)}.`,
      how,
      money,
    ],
  });
}

/**
 * The confirmation for a `cancellation` notice.
 *
 * @param {object} args
 * @param {object} args.notice
 * @param {string} [args.timeZone] - the profile's IANA zone
 * @param {number} args.nowMs - when it is sent: whether Pro ends or ended
 * @param {string} [args.manageUrl] - for a web purchase: where it is managed
 * @returns {{ subject: string, text: string, html: string }}
 */
function buildCancellationEmail({
  notice,
  timeZone,
  nowMs,
  appName = "Tropos",
  manageUrl,
}) {
  const zone = resolveTimeZone(timeZone);
  const product = `${appName} Pro`;
  const store = storeFor(notice.store, manageUrl);
  const endsAtMs = Date.parse(notice.endsAt);
  const over = notice.kind === "refunded" || endsAtMs <= nowMs;
  const verb = over ? "ended" : "ends";
  const day = formatDay(endsAtMs, zone, nowMs);
  const when = `${day} at ${formatTime(endsAtMs, zone)}`;

  const paragraphs = [];
  if (notice.kind === "refunded") {
    paragraphs.push(
      `Your ${product} subscription ended on ${when}, when ${store.charger} refunded your payment.`,
      notice.renewalOn
        ? `If Tropos is still active in your subscriptions, cancel it there too, so it doesn’t renew: ${store.steps}. Or go to ${store.url}`
        : "You won’t be charged again."
    );
  } else {
    const trial = notice.kind === "trial-cancelled";
    paragraphs.push(
      trial
        ? `You cancelled your free trial of ${product}. It ${verb} on ${when}.`
        : `You turned off renewal for ${product}. Your subscription ${verb} on ${when}.`,
      [
        ...(over ? [] : ["You keep Pro until then."]),
        trial ? "You won’t be charged." : "You won’t be charged again.",
      ].join(" ")
    );
    if (!over) {
      paragraphs.push(
        `If you didn’t mean to cancel, you can turn renewal back on before then: ${store.steps}. Or go to ${store.url}`
      );
    }
  }
  return render({
    appName,
    subject: `Cancellation confirmed: ${product} ${verb} on ${day}`,
    heading: "Your cancellation is confirmed",
    paragraphs,
    footer: `You’re getting this email because your ${product} subscription was cancelled. We send it once for each cancellation.`,
    url: store.url,
  });
}

module.exports = { buildRenewalEmail, buildCancellationEmail };

/**
 * The emails about Pro bought by card on troposfit.com: subject, plain text
 * and HTML from a `webSubscription` record (lib/webSubscription.js), without
 * I/O.
 *
 * Each says what the UK's subscription rules ask of it (DMCC Act 2024 and
 * SI 2026/1275, from 1 January 2027) before anything else, and its subject
 * says what it is:
 *   confirmation             section 257(9): the full information in writing
 *   reminderEarly, -Late     section 259 and Schedule 23 Part 3
 *   renewed                  section 266: the renewal cooling-off notice
 *   cancelled, refunded,
 *   lapsed                   section 261: the end of contract notice
 *
 * None of them sells anything. Every day is the person's own, in the
 * house's day-first form with the year, because most of them are a year off.
 *
 * Pinned by functions/__tests__/webSubscriptionEmail.test.js.
 */

const trialReminder = require("./trialReminder");
const { escapeHtml, formatDay } = require("./trialReminderEmail");
const {
  WEB_ACCOUNT_URL,
  SUPPORT_EMAIL,
  WEB_REFUND_DAYS,
  webPlanInformation,
} = require("./webPlanInformation");

const DAY_MS = 86_400_000;

/** The days and the price every one of these emails names. */
function facts({ record, timeZone, nowMs }) {
  const zone = trialReminder.resolveTimeZone(timeZone);
  // A reference in another year, so the year is always written.
  const day = (ms) => formatDay(ms, zone, 0);
  /** A local day moved by whole days or years, as an instant inside it. */
  const moved = (ms, { days = 0, years = 0 }) => {
    const key = years
      ? trialReminder.nextPaymentDateKey(ms, "year", zone)
      : trialReminder.addDays(trialReminder.localDateKey(ms, zone), days);
    return trialReminder.instantAt(key, 12, zone);
  };
  const periodStart = Date.parse(record.periodStartedAt);
  const ends = Date.parse(record.endsAt);
  return {
    paidOn: day(periodStart),
    endsOn: day(ends),
    cancelBy: day(moved(ends, { days: -1 })),
    nextAfter: day(moved(ends, { years: 1 })),
    // The law's 14 days run from the notice when the notice is late.
    refundBy: day(moved(Math.max(periodStart, nowMs), { days: WEB_REFUND_DAYS })),
    day,
    price: new Intl.NumberFormat("en-GB", {
      style: "currency",
      currency: record.price.currencyCode,
    }).format(record.price.amount),
  };
}

function confirmation({ record, facts: f, sellerAddress }) {
  return {
    subject: "You’ve subscribed to Tropos Pro: your confirmation",
    heading: "You’ve subscribed to Tropos Pro",
    rows: [
      ["Paid", `${f.price} on ${f.paidOn}`],
      ["Next payment", `${f.price} on ${f.endsOn}, unless you cancel before then`],
      ["Last day for a full refund", f.refundBy],
      ["To cancel", WEB_ACCOUNT_URL],
    ],
    paragraphs: [
      "Pro turns on for the account you paid from. If Tropos was already open on your iPhone, close it and open it again.",
    ],
    sections: webPlanInformation({ yearly: record.price.amount, sellerAddress }),
    footer:
      "Keep this email. It is the full information about your subscription, in writing.",
  };
}

function reminder({ facts: f, second }) {
  return {
    subject: `${second ? "Second reminder" : "Reminder"}: Tropos Pro renews on ${f.endsOn} for ${f.price}`,
    heading: `Tropos Pro renews on ${f.endsOn}`,
    paragraphs: [
      `Tropos will charge you ${f.price} on ${f.endsOn} for another year of Pro, unless you cancel before then. It is the same as your last payment, ${f.price}.`,
      `To stop it, cancel by the end of ${f.cancelBy}: sign in at ${WEB_ACCOUNT_URL} and open “Cancel, change card or get invoices”. Pro stays on until ${f.endsOn}.`,
      `If you don’t cancel, the least you will pay is ${f.price}. The payment after that would be ${f.price} on ${f.nextAfter}, and the same every year until you cancel.`,
      "If you’ve already cancelled, there’s nothing to do.",
    ],
    button: { label: "Manage or cancel", url: WEB_ACCOUNT_URL },
    footer:
      "You’re getting this because you pay for Tropos Pro by card on troposfit.com. We email you twice before each renewal: about 30 days before, and again 7 to 10 days before.",
  };
}

function renewed({ facts: f }) {
  return {
    subject: `Tropos Pro has renewed: you can cancel for a full refund until ${f.refundBy}`,
    heading: `You have ${WEB_REFUND_DAYS} days to change your mind`,
    rows: [
      ["Renewed", `${f.paidOn}, for another year`],
      ["Paid", f.price],
      ["You can cancel for a full refund", `From ${f.paidOn} to the end of ${f.refundBy}`],
      ["Next payment", `${f.price} on ${f.endsOn}, unless you cancel before then`],
    ],
    paragraphs: [
      `Your subscription is carrying on for another year. If you don’t want it to, you can cancel it without penalty until the end of ${f.refundBy} and get the full ${f.price} back. Nothing is taken off for the days you used Pro.`,
      `To do that, email ${SUPPORT_EMAIL} and say you want to cancel. Within ${WEB_REFUND_DAYS} days of your message we refund the card or wallet you paid with, and Pro turns off then.`,
      `To keep this year and stop the next payment instead, sign in at ${WEB_ACCOUNT_URL}. That refunds nothing by itself.`,
    ],
    footer:
      "You’re getting this because you pay for Tropos Pro by card on troposfit.com. We send it on the day it renews.",
  };
}

function cancelled({ record, facts: f, nowMs }) {
  const over = Date.parse(record.endsAt) <= nowMs;
  const inRefundDays =
    Date.parse(record.cancelledAt) - Date.parse(record.periodStartedAt) <=
    WEB_REFUND_DAYS * DAY_MS;
  return {
    subject: `Your Tropos Pro subscription ${over ? "ended" : "will end"} on ${f.endsOn}`,
    heading: `Your subscription ${over ? "ended" : "ends"} on ${f.endsOn}`,
    paragraphs: [
      over
        ? `You cancelled Tropos Pro, and it ended on ${f.endsOn}. You won’t be charged again.`
        : `You cancelled Tropos Pro. It stays on until ${f.endsOn}, and you won’t be charged again.`,
      ...(inRefundDays
        ? [
            `You cancelled within ${WEB_REFUND_DAYS} days of paying, so you can have the full ${f.price} back. Email ${SUPPORT_EMAIL} and say you want the refund. Pro turns off when we make it.`,
          ]
        : []),
      "Your workouts, runs and meals stay in your account, and Tropos goes on working without Pro.",
      ...(over
        ? []
        : [
            `If you cancelled by mistake, sign in at ${WEB_ACCOUNT_URL} before ${f.endsOn} and turn renewal back on.`,
          ]),
    ],
    footer: "We send this once, to confirm that your subscription is ending.",
  };
}

function refunded({ record, facts: f }) {
  const on = f.day(Date.parse(record.refundedAt));
  return {
    subject: `Your Tropos Pro subscription ended on ${on}`,
    heading: `Your subscription ended on ${on}`,
    paragraphs: [
      `We have refunded ${f.price} to the card or wallet you paid with. It can take a few days to arrive, depending on your bank.`,
      "Pro is off and you won’t be charged again.",
      "Your workouts, runs and meals stay in your account, and Tropos goes on working without Pro.",
      `If you didn’t ask for this, write to ${SUPPORT_EMAIL}.`,
    ],
    footer: "We send this once, to confirm that your subscription has ended.",
  };
}

/** `endsAt` is still the day the unpaid renewal was due. */
function lapsed({ record, facts: f }) {
  return {
    subject: "Your Tropos Pro subscription has ended",
    heading: "Your subscription has ended",
    paragraphs: [
      record.status === "billing"
        ? `The ${f.price} due on ${f.endsOn} for another year of Pro didn’t go through, and we have stopped trying. Your subscription is over, and you won’t be charged for it again.`
        : `Tropos Pro was due to renew on ${f.endsOn} and didn’t. Your subscription is over, and you won’t be charged for it again.`,
      "Your workouts, runs and meals stay in your account, and Tropos goes on working without Pro.",
      `If your bank shows a payment to us after ${f.endsOn}, write to ${SUPPORT_EMAIL}.`,
    ],
    footer: "We send this once, to confirm that your subscription has ended.",
  };
}

const BUILDERS = {
  confirmation,
  reminderEarly: (args) => reminder({ ...args, second: false }),
  reminderLate: (args) => reminder({ ...args, second: true }),
  renewed,
  cancelled,
  refunded,
  lapsed,
};

/**
 * The email `notice` owes for `record`.
 *
 * @param {object} args
 * @param {string} args.notice - one of webSubscription.js's NOTICES
 * @param {object} args.record - a `webSubscription` record
 * @param {string} [args.timeZone] - the profile's IANA zone
 * @param {number} args.nowMs - when it is sent
 * @param {string} [args.sellerAddress] - WEB_SELLER_ADDRESS
 * @returns {{ subject: string, text: string, html: string }}
 */
function buildWebSubscriptionEmail({
  notice,
  record,
  timeZone,
  nowMs,
  sellerAddress = "",
}) {
  const email = BUILDERS[notice]({
    record,
    nowMs,
    sellerAddress,
    facts: facts({ record, timeZone, nowMs }),
  });
  return {
    subject: email.subject,
    text: plainText(email),
    html: html(email),
  };
}

function plainText({ rows = [], paragraphs, sections = [], button, footer }) {
  return [
    ...(rows.length ? [rows.map(([k, v]) => `${k}: ${v}`).join("\n")] : []),
    ...paragraphs,
    ...(button ? [`${button.label}: ${button.url}`] : []),
    ...sections.flatMap(({ title, paragraphs: words, list = [] }) => [
      title.toUpperCase(),
      ...words,
      ...(list.length ? [list.map((item) => `- ${item}`).join("\n")] : []),
    ]),
    footer,
  ].join("\n\n");
}

const TEXT =
  "font-size:16px;line-height:1.5;color:#3a3846;margin:0 0 16px;text-align:left;overflow-wrap:anywhere;";

/** Escaped, with the two addresses these emails give made links. */
function linked(text) {
  return escapeHtml(text)
    .replaceAll(
      WEB_ACCOUNT_URL,
      `<a href="${WEB_ACCOUNT_URL}" style="color:#1c1b22;font-weight:600;">troposfit.com/account</a>`
    )
    .replaceAll(
      SUPPORT_EMAIL,
      `<a href="mailto:${SUPPORT_EMAIL}" style="color:#1c1b22;font-weight:600;">${SUPPORT_EMAIL}</a>`
    );
}

const paragraph = (text) => `<p style="${TEXT}">${linked(text)}</p>`;

function rowsHtml(rows) {
  if (!rows.length) return "";
  const cells = rows
    .map(
      ([label, value], i) =>
        `<tr><td style="padding:12px 0;${i ? "border-top:1px solid #e5e5ea;" : ""}"><div style="font-size:14px;line-height:1.4;color:#6b6b73;">${escapeHtml(label)}</div><div style="font-size:16px;line-height:1.4;font-weight:600;color:#1c1b22;overflow-wrap:anywhere;">${linked(value)}</div></td></tr>`
    )
    .join("");
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 20px;">${cells}</table>`;
}

function sectionsHtml(sections) {
  return sections
    .map(({ title, paragraphs, list = [] }) => {
      const items = list.length
        ? `<ul style="margin:0 0 16px;padding:0 0 0 20px;">${list
            .map(
              (item) =>
                `<li style="font-size:16px;line-height:1.5;color:#3a3846;margin:0 0 6px;">${escapeHtml(item)}</li>`
            )
            .join("")}</ul>`
        : "";
      return `<h2 style="font-size:18px;line-height:1.3;font-weight:700;color:#1c1b22;margin:28px 0 8px;text-align:left;">${escapeHtml(title)}</h2>${paragraphs.map(paragraph).join("")}${items}`;
    })
    .join("");
}

/** Inline styles, as email clients strip <style>. Ink on white, with no
 *  colour of its own to be turned over by a client's dark mode. */
function html({
  heading,
  rows = [],
  paragraphs,
  sections = [],
  button,
  footer,
}) {
  return `<!doctype html>
<html lang="en-GB">
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <title>${escapeHtml(heading)}</title>
  </head>
  <body style="margin:0;padding:0;background:#f2f2f5;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f2f2f5;">
      <tr><td align="center" style="padding:32px 12px;">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border-radius:20px;">
          <tr><td style="padding:28px 24px;">
            <div style="font-size:16px;font-weight:800;color:#1c1b22;">Tropos</div>
            <h1 style="font-size:26px;line-height:1.2;font-weight:800;color:#1c1b22;margin:20px 0 16px;text-align:left;">${escapeHtml(heading)}</h1>
            ${rowsHtml(rows)}
            ${paragraphs.map(paragraph).join("\n            ")}
            ${
              button
                ? `<p style="margin:24px 0;"><a href="${escapeHtml(button.url)}" style="display:inline-block;background:#1c1b22;color:#ffffff;font-size:16px;font-weight:700;text-decoration:none;padding:13px 22px;border-radius:14px;">${escapeHtml(button.label)}</a></p>`
                : ""
            }
            ${sectionsHtml(sections)}
            <p style="font-size:14px;line-height:1.5;color:#6b6b73;margin:24px 0 0;text-align:left;">${linked(footer)}</p>
          </td></tr>
        </table>
      </td></tr>
    </table>
  </body>
</html>`;
}

/**
 * To the owner, when one account pays for Pro in two places. It carries the
 * account's id, which is how RevenueCat finds the customer, and nothing
 * else about them.
 */
function buildDoublePaymentAlert({ uid, conflict }) {
  const NAMES = {
    app_store: "the App Store",
    mac_app_store: "the App Store",
    ios_iap: "the App Store",
    play_store: "Google Play",
    android_iap: "Google Play",
    rc_billing: "troposfit.com",
    stripe: "Stripe",
    paddle: "Paddle",
  };
  const places = conflict.stores.map((store) => NAMES[store] ?? store);
  const rows = [["RevenueCat customer", uid]];
  const lines = [
    `One account is paying for Pro in ${places.length} places: ${places.join(" and ")}.`,
    "Find the customer in RevenueCat. If both are paid for, refund the payment made on troposfit.com and cancel that subscription.",
    "Tropos can’t cancel or refund an App Store subscription. The person does that with Apple.",
  ];
  return {
    subject: "Someone is paying for Pro twice",
    text: [...rows.map(([k, v]) => `${k}: ${v}`), ...lines].join("\n\n"),
    html: html({
      heading: "Someone is paying for Pro twice",
      rows,
      paragraphs: lines,
      footer: "Sent once for each pair of subscriptions.",
    }),
  };
}

/**
 * To the owner, when a website subscription goes on charging for an account
 * that has gone (lib/orphanSubscriptionAlert.js). The account's id is how
 * RevenueCat finds the customer; nothing else about them is in it.
 */
function buildOrphanSubscriptionAlert({ alert, uid, sandbox }) {
  const charged = alert === "charged";
  const subject = charged
    ? "Someone was charged for Pro with no Tropos account"
    : "Cancel a subscription: its Tropos account was deleted";
  const lines = charged
    ? [
        "A payment was taken for a subscription bought on troposfit.com, and there is no Tropos account to use it. The account was deleted, or was never set up.",
        "Find the customer in RevenueCat. Refund the payment and cancel the subscription, so it doesn’t renew.",
      ]
    : [
        "Someone deleted their Tropos account, and the subscription they bought on troposfit.com can still charge their card.",
        "Find the customer in RevenueCat and cancel the subscription, unless they have done it already. If its last renewal was refused, check afterwards that the payment isn’t tried again.",
        "Tropos’s reminders before a renewal stop with the account, so nothing else tells them.",
      ];
  if (sandbox)
    lines.push("This is a sandbox purchase, so no real card is charged.");
  const rows = [["RevenueCat customer", uid]];
  const footer = `Sent once for each ${charged ? "payment" : "deleted account"}.`;
  return {
    subject,
    text: plainText({ rows, paragraphs: lines, footer }),
    html: html({ heading: subject, rows, paragraphs: lines, footer }),
  };
}

module.exports = {
  buildWebSubscriptionEmail,
  buildDoublePaymentAlert,
  buildOrphanSubscriptionAlert,
};

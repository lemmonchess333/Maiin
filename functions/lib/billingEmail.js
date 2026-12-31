/**
 * What the emails about a subscription share: who charges for it and where
 * it is managed, dates and times in the person's own zone, and the card
 * they are drawn on. No I/O.
 *
 * Used by the trial reminder (lib/trialReminderEmail.js) and the two notices
 * after it, the 14 days to cancel and the confirmation of a cancellation
 * (lib/subscriptionNoticeEmails.js), so one store's steps and one date can't
 * be written two ways. lib/updateEmailLayout.js takes `escapeHtml`.
 *
 * Pinned by functions/__tests__/trialReminderEmail.test.js and
 * subscriptionNoticeEmails.test.js.
 */

const STORES = Object.freeze({
  apple: {
    charger: "Apple",
    steps:
      "open Settings on your iPhone, tap your name, then Subscriptions, then Tropos",
    url: "https://apps.apple.com/account/subscriptions",
  },
  google: {
    charger: "Google Play",
    steps:
      "open the Google Play Store app, tap your profile picture, then Payments and subscriptions, then Subscriptions, then Tropos",
    url: "https://play.google.com/store/account/subscriptions",
  },
});

/** Who charges and where to cancel. A trial bought on the website
 *  (RevenueCat Billing) is charged by Tropos itself and cancelled from the
 *  web app's Settings, Account, Manage subscription, which opens the
 *  customer portal; every billing email RevenueCat sends links it too. */
function storeFor(store, manageUrl) {
  if (store === "paddle") {
    // Paddle is the seller of record: it takes the payment for Tropos.
    return {
      charger: "Paddle, which sells Tropos Pro for us,",
      steps:
        "sign in to Tropos on the web, open Settings, then Account, then Manage subscription, or use the link in any billing email from Paddle",
      url: manageUrl || "https://troposfit.com/settings/account",
    };
  }
  if (store === "rc_billing") {
    return {
      charger: "Tropos",
      steps:
        "sign in to Tropos on the web, open Settings, then Account, then Manage subscription, or use the link in any billing email from Tropos",
      url: manageUrl || "https://troposfit.com/settings/account",
    };
  }
  return store === "play_store" ? STORES.google : STORES.apple;
}

function escapeHtml(text) {
  return String(text)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/** Formatters by zone and shape: building one costs far more than using it. */
const FORMATS = new Map();

function format(timeZone, shape) {
  const key = `${timeZone}|${shape}`;
  if (!FORMATS.has(key)) {
    FORMATS.set(
      key,
      new Intl.DateTimeFormat(
        "en-GB",
        shape === "time"
          ? { timeZone, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }
          : {
              timeZone,
              weekday: "long",
              day: "numeric",
              month: "long",
              year: "numeric",
            }
      )
    );
  }
  return FORMATS.get(key);
}

/**
 * "Saturday 10 October", or "Saturday 2 January 2027" when the year is not
 * `referenceMs`'s. Built from the parts, because ICU versions differ on
 * whether a comma follows the weekday once a year is shown, and the house
 * form has none.
 */
function formatDay(ms, timeZone, referenceMs) {
  const parts = (at) =>
    Object.fromEntries(
      format(timeZone, "day")
        .formatToParts(at)
        .map((part) => [part.type, part.value])
    );
  const day = parts(ms);
  const words = [day.weekday, day.day, day.month];
  if (day.year !== parts(referenceMs).year) words.push(day.year);
  return words.join(" ");
}

/** "14:30". */
function formatTime(ms, timeZone) {
  return format(timeZone, "time").format(ms);
}

/** A local YYYY-MM-DD as "Tuesday 10 November", with the year when it is
 *  not `referenceMs`'s. Noon UTC on the day, read in UTC, so no zone moves
 *  it across midnight. */
function formatDateKey(dateKey, timeZone, referenceMs) {
  const [year, month, day] = dateKey.split("-").map(Number);
  const noon = Date.UTC(year, month - 1, day, 12);
  const words = formatDay(noon, "UTC", noon).split(" ");
  const referenceYear = Object.fromEntries(
    format(timeZone, "day")
      .formatToParts(referenceMs)
      .map((part) => [part.type, part.value])
  ).year;
  if (String(year) !== referenceYear) words.push(String(year));
  return words.join(" ");
}

/**
 * Inline styles, as email clients strip <style>: the same card as the
 * verification email (lib/verificationEmail.js). Everything is escaped, and
 * `url` becomes a link where a paragraph names it. `footer` is optional: the
 * 14-day email has none, as the law wants it to say nothing else.
 */
function billingEmailHtml({ appName, heading, paragraphs, footer, url }) {
  const body = paragraphs
    .map((paragraph) => {
      const words = escapeHtml(paragraph);
      const escaped = url
        ? words.replace(
            escapeHtml(url),
            `<a href="${escapeHtml(url)}" style="color:#6560C8;word-break:break-all;">${escapeHtml(url)}</a>`
          )
        : words;
      return `<p style="font-size:15px;line-height:1.5;color:#3a3846;margin:0 0 16px;text-align:left;">${escaped}</p>`;
    })
    .join("\n            ");
  const small = footer
    ? `
            <p style="font-size:12px;line-height:1.5;color:#8e8e93;margin:24px 0 0;text-align:left;">${escapeHtml(footer)}</p>`
    : "";
  return `<!doctype html>
<html>
  <body style="margin:0;padding:0;background:#f2f2f7;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f2f2f7;padding:32px 16px;">
      <tr><td align="center">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:440px;background:#ffffff;border-radius:16px;padding:32px;">
          <tr><td>
            <div style="font-size:12px;font-weight:800;letter-spacing:4px;color:#7B72E9;text-transform:uppercase;text-align:center;">${escapeHtml(appName)}</div>
            <h1 style="font-size:22px;font-weight:800;color:#1c1b22;margin:12px 0 20px;text-align:center;">${escapeHtml(heading)}</h1>
            ${body}${small}
          </td></tr>
        </table>
      </td></tr>
    </table>
  </body>
</html>`;
}

module.exports = {
  storeFor,
  escapeHtml,
  formatDay,
  formatTime,
  formatDateKey,
  billingEmailHtml,
};

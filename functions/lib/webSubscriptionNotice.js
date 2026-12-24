/**
 * Send one of the website subscription's emails to the person it is about.
 * Used by the sync, which confirms a purchase before Pro turns on, and by
 * the hourly sweep, which sends everything else and whatever failed.
 */
const { buildWebSubscriptionEmail } = require("./webSubscriptionEmail");

/**
 * Returns "emailed", or "no-email" for an account without an address.
 * Throws when the email could not be sent.
 *
 * The webhook and the website can both ask for a confirmation in the same
 * second. Resend sends one key once: the same request again is answered as
 * sent, and one whose words have changed since (a later day) is refused as
 * `invalid_idempotent_request`, which also means that the first one went.
 */
async function sendWebSubscriptionNotice({
  uid,
  notice,
  record,
  timeZone,
  nowMs,
  getEmail,
  sendEmail,
  sellerAddress = process.env.WEB_SELLER_ADDRESS || "",
}) {
  const to = await getEmail(uid);
  if (!to) return "no-email";
  const message = buildWebSubscriptionEmail({
    notice,
    record,
    timeZone,
    nowMs,
    sellerAddress,
  });
  const about = notice === "cancelled" ? record.cancelledAt : record.periodStartedAt;
  try {
    await sendEmail({
      to,
      ...message,
      idempotencyKey: `webSubscription/${uid}/${notice}/${about}`,
    });
  } catch (err) {
    const already =
      err &&
      err.status === 409 &&
      /invalid_idempotent_request/.test(String(err.message));
    if (!already) throw err;
  }
  return "emailed";
}

module.exports = { sendWebSubscriptionNotice };

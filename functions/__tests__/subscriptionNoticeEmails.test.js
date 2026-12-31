/**
 * lib/subscriptionNoticeEmails.js — the words of the 14-day email and the
 * confirmation of a cancellation.
 *
 * The invariants, most costly first:
 *   - The 14-day email says everything the UK's rules ask and nothing else:
 *     continuing, 14 days, no penalty, first and last day, how, the money.
 *   - It never promises a refund somebody else makes: Apple's is Apple's.
 *   - A confirmation's subject says it is one, with the date Pro ends or
 *     ended, in the person's own time zone.
 *   - Nothing reaches the HTML unescaped.
 */
import { describe, it, expect } from "vitest";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const {
  buildRenewalEmail,
  buildCancellationEmail,
} = require("../lib/subscriptionNoticeEmails");

const MONTHLY = "com.tropos.app.pro.monthly";
const YEARLY = "com.tropos.app.pro.yearly";

const renewal = (changes = {}) =>
  buildRenewalEmail({
    notice: {
      at: "2027-01-08T14:30:00.000Z",
      productId: MONTHLY,
      store: "app_store",
      afterTrial: true,
      ...changes,
    },
  });

describe("the 14-day email", () => {
  it("says it all for a monthly trial that converted, and nothing else", () => {
    const { subject, text } = renewal();
    expect(subject).toBe(
      "Your Tropos Pro subscription is continuing: you have 14 days to cancel"
    );
    expect(text.split("\n\n")).toEqual([
      "Your free trial of Tropos Pro has ended, and your monthly subscription is continuing. It started on Friday 8 January.",
      "You have 14 days to cancel it, without penalty and without giving a reason. The first day is Friday 8 January and the last is Friday 22 January.",
      "To cancel, open the App Store on your iPhone and tap your photo or initials, then Apps & Purchase History, then Purchase History. Choose your Tropos subscription, then Withdraw Transaction. Turning off renewal in Subscriptions isn’t the same: it only stops the next payment.",
      "When you cancel this way, Pro ends. Apple took the payment, so the refund comes from Apple. Its terms say you get back what you paid, less a share for the days you have had, within 14 days, the way you paid.",
    ]);
  });

  it("says a year renewed for another", () => {
    const { text } = renewal({ productId: YEARLY, afterTrial: false });
    expect(text.split("\n\n")[0]).toBe(
      "Your Tropos Pro subscription renewed on Friday 8 January and is continuing for another year."
    );
    expect(renewal({ productId: YEARLY }).text).toContain(
      "your yearly subscription is continuing"
    );
  });

  it("names the year when the last day is in the next one", () => {
    const { text } = renewal({ at: "2027-12-20T09:00:00.000Z" });
    expect(text).toContain(
      "The first day is Monday 20 December and the last is Monday 3 January 2028."
    );
  });

  it("has UK days, whatever the hour in UTC", () => {
    const { text } = renewal({ at: "2027-06-27T23:30:00.000Z" });
    expect(text).toContain("The first day is Monday 28 June");
  });

  it("carries no footer, offer or link: the law wants it apart from anything else", () => {
    const { html, text } = renewal();
    expect(html).not.toContain("font-size:12px;line-height:1.5");
    expect(html).not.toContain("<a ");
    expect(text).not.toMatch(/https?:/);
  });

  it("sends each store's buyer to who took the money, and promises only our own refund", () => {
    const text = (store) => renewal({ store }).text;
    expect(text("rc_billing")).toContain("write to support@troposfit.com");
    expect(text("rc_billing")).toContain("We refund what you paid");
    expect(text("paddle")).toContain("the refund comes from Paddle");
    expect(text("play_store")).toContain("the refund comes from Google Play");
    for (const store of ["app_store", "mac_app_store", "paddle", "play_store"])
      expect(text(store), store).not.toMatch(/\bwe (will )?refund/i);
  });

  it("escapes what goes into the HTML", () => {
    expect(renewal().html).toContain("Apps &amp; Purchase History");
  });
});

const NOW = Date.parse("2027-01-10T09:00:00Z");
const cancellation = (changes = {}, args = {}) =>
  buildCancellationEmail({
    notice: {
      at: "2027-01-10T08:20:00.000Z",
      kind: "renewal-off",
      productId: MONTHLY,
      store: "app_store",
      endsAt: "2027-02-08T14:30:00.000Z",
      renewalOn: false,
      ...changes,
    },
    timeZone: "Europe/London",
    nowMs: NOW,
    ...args,
  });

describe("the confirmation of a cancellation", () => {
  it("says so in the subject, with the date Pro ends first in the body", () => {
    const { subject, text, html } = cancellation();
    expect(subject).toBe(
      "Cancellation confirmed: Tropos Pro ends on Monday 8 February"
    );
    expect(text.split("\n\n")).toEqual([
      "You turned off renewal for Tropos Pro. Your subscription ends on Monday 8 February at 14:30.",
      "You keep Pro until then. You won’t be charged again.",
      "If you didn’t mean to cancel, you can turn renewal back on before then: open Settings on your iPhone, tap your name, then Subscriptions, then Tropos. Or go to https://apps.apple.com/account/subscriptions",
      "You’re getting this email because your Tropos Pro subscription was cancelled. We send it once for each cancellation.",
    ]);
    expect(html).toContain(
      'href="https://apps.apple.com/account/subscriptions"'
    );
  });

  it("says a cancelled trial charges nothing", () => {
    const { text } = cancellation({
      kind: "trial-cancelled",
      endsAt: "2027-01-15T14:30:00.000Z",
    });
    expect(text).toContain(
      "You cancelled your free trial of Tropos Pro. It ends on Friday 15 January at 14:30."
    );
    expect(text).toContain("You won’t be charged.");
    expect(text).not.toContain("charged again");
  });

  it("says ended when Pro is over by the time it goes", () => {
    const { subject, text } = cancellation({
      endsAt: "2027-01-10T08:59:00.000Z",
    });
    expect(subject).toBe(
      "Cancellation confirmed: Tropos Pro ended on Sunday 10 January"
    );
    expect(text).toContain(
      "Your subscription ended on Sunday 10 January at 08:59."
    );
    expect(text).not.toContain("You keep Pro");
    expect(text).not.toContain("turn renewal back on");
  });

  it("says who refunded, and warns when renewal is still on", () => {
    const refunded = {
      kind: "refunded",
      endsAt: "2027-01-10T08:00:00.000Z",
    };
    const off = cancellation(refunded);
    expect(off.subject).toBe(
      "Cancellation confirmed: Tropos Pro ended on Sunday 10 January"
    );
    expect(off.text).toContain(
      "Your Tropos Pro subscription ended on Sunday 10 January at 08:00, when Apple refunded your payment."
    );
    expect(off.text).toContain("You won’t be charged again.");
    const on = cancellation({ ...refunded, renewalOn: true });
    expect(on.text).not.toContain("You won’t be charged again.");
    expect(on.text).toContain("cancel it there too, so it doesn’t renew");
  });

  it("is in the person's own time zone, with the year when it is another", () => {
    const { subject, text } = cancellation(
      { endsAt: "2028-01-01T03:00:00.000Z" },
      { timeZone: "America/New_York" }
    );
    expect(subject).toContain("ends on Friday 31 December");
    expect(text).toContain("at 22:00");
    expect(
      cancellation({ endsAt: "2028-01-08T03:00:00.000Z" }).subject
    ).toContain("ends on Saturday 8 January 2028");
  });

  it("sends a web buyer to where their subscription is managed", () => {
    const { text } = cancellation(
      { store: "rc_billing" },
      { manageUrl: "https://example.com/settings/account" }
    );
    expect(text).toContain("https://example.com/settings/account");
    expect(text).not.toContain("on your iPhone");
  });
});

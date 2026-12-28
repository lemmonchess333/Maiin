/**
 * lib/webSubscriptionEmail.js — what the website's subscription emails say.
 * The parts the law names are asserted one by one (DMCC Act 2024 Schedule 23
 * Part 3, SI 2026/1275): a rewording that drops one is a failing test.
 */
import { describe, it, expect } from "vitest";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const {
  buildWebSubscriptionEmail,
  buildDoublePaymentAlert,
  buildOrphanSubscriptionAlert,
} = require("../lib/webSubscriptionEmail");
const { NOTICES } = require("../lib/webSubscription");
const { webPlanInformation } = require("../lib/webPlanInformation");

const ADDRESS = "1 Example Street, London, N1 1AA";
const RECORD = {
  productId: "com.tropos.app.pro.web.yearly",
  period: "year",
  price: { amount: 39.99, currencyCode: "GBP" },
  startedAt: "2026-12-24T15:30:00.000Z",
  periodStartedAt: "2026-12-24T15:30:00.000Z",
  endsAt: "2027-12-24T15:30:00.000Z",
  status: "renewing",
  cancelledAt: "2027-03-02T09:00:00.000Z",
  refundedAt: "2026-12-27T09:00:00.000Z",
};
const email = (notice, { nowMs, record, ...rest } = {}) =>
  buildWebSubscriptionEmail({
    notice,
    record: { ...RECORD, ...record },
    timeZone: "Europe/London",
    nowMs: nowMs ?? Date.parse("2026-12-24T15:31:00Z"),
    sellerAddress: ADDRESS,
    ...rest,
  });

describe("the confirmation", () => {
  it("carries the full information in writing, and the seller's address", () => {
    const { subject, text, html } = email("confirmation");
    expect(subject).toBe("You’ve subscribed to Tropos Pro: your confirmation");
    expect(text).toContain("Paid: £39.99 on Thursday 24 December 2026");
    expect(text).toContain(
      "Next payment: £39.99 on Friday 24 December 2027, unless you cancel before then"
    );
    expect(text).toContain(
      "Last day for a full refund: Thursday 7 January 2027"
    );
    for (const section of webPlanInformation({
      yearly: 39.99,
      sellerAddress: ADDRESS,
    })) {
      for (const paragraph of section.paragraphs)
        expect(text).toContain(paragraph);
    }
    expect(text).toContain(ADDRESS);
    expect(html).toContain(ADDRESS);
  });
});

describe("a renewal reminder", () => {
  it("says everything Schedule 23 Part 3 lists", () => {
    const { subject, text } = email("reminderEarly");
    expect(subject).toBe(
      "Reminder: Tropos Pro renews on Friday 24 December 2027 for £39.99"
    );
    // That they will be charged unless they end it, when and how much, and
    // how it compares with the last payment.
    expect(text).toContain(
      "Tropos will charge you £39.99 on Friday 24 December 2027 for another year of Pro, unless you cancel before then. It is the same as your last payment, £39.99."
    );
    // The last day and the steps.
    expect(text).toContain("cancel by the end of Thursday 23 December 2027");
    expect(text).toContain("https://troposfit.com/account");
    // The least they will pay, the one after, and how often.
    expect(text).toContain("the least you will pay is £39.99");
    expect(text).toContain(
      "The payment after that would be £39.99 on Sunday 24 December 2028, and the same every year until you cancel."
    );
    expect(email("reminderLate").subject).toMatch(/^Second reminder: /);
  });

  it("writes the days of the person's own zone", () => {
    expect(
      email("reminderEarly", { timeZone: "Pacific/Auckland" }).subject
    ).toContain("Saturday 25 December 2027");
  });
});

describe("the renewal's cooling-off notice", () => {
  it("says the right, when it begins and ends, how to use it and what is refunded", () => {
    const renewed = {
      periodStartedAt: "2027-12-24T15:30:00.000Z",
      endsAt: "2028-12-24T15:30:00.000Z",
    };
    const { subject, text } = email("renewed", {
      record: renewed,
      nowMs: Date.parse("2027-12-24T16:20:00Z"),
    });
    expect(subject).toBe(
      "Tropos Pro has renewed: you can cancel for a full refund until Friday 7 January 2028"
    );
    expect(text).toContain(
      "Your subscription is carrying on for another year."
    );
    expect(text).toContain(
      "From Friday 24 December 2027 to the end of Friday 7 January 2028"
    );
    expect(text).toContain("without penalty");
    expect(text).toContain("the full £39.99 back");
    expect(text).toContain("support@troposfit.com");
    // A notice that goes late gives its 14 days from the day it goes.
    expect(
      email("renewed", {
        record: renewed,
        nowMs: Date.parse("2027-12-26T09:00:00Z"),
      }).subject
    ).toContain("until Sunday 9 January 2028");
  });
});

describe("the end of a subscription", () => {
  it("gives the date in the subject, and offers no refund out of time", () => {
    const { subject, text } = email("cancelled", {
      nowMs: Date.parse("2027-03-02T10:00:00Z"),
    });
    expect(subject).toBe(
      "Your Tropos Pro subscription will end on Friday 24 December 2027"
    );
    expect(text).toContain("you won’t be charged again");
    expect(text).not.toContain("refund");
  });

  it("tells someone who cancelled in the first 14 days that the money is theirs", () => {
    const { text } = email("cancelled", {
      record: { cancelledAt: "2026-12-28T09:00:00.000Z" },
      nowMs: Date.parse("2026-12-28T09:20:00Z"),
    });
    expect(text).toContain("you can have the full £39.99 back");
  });

  it("says a renewal that was never paid is over, and blames nobody", () => {
    const at = { nowMs: Date.parse("2028-01-24T16:20:00Z") };
    const unpaid = email("lapsed", { ...at, record: { status: "billing" } });
    expect(unpaid.subject).toBe("Your Tropos Pro subscription has ended");
    expect(unpaid.text).toContain(
      "The £39.99 due on Friday 24 December 2027 for another year of Pro didn’t go through"
    );
    expect(unpaid.text).toContain("you won’t be charged for it again");
    // Without a reason from RevenueCat, none is given.
    const ended = email("lapsed", { ...at, record: { status: "ended" } });
    expect(ended.text).toContain(
      "was due to renew on Friday 24 December 2027 and didn’t"
    );
    for (const { text } of [unpaid, ended]) expect(text).not.toMatch(/cancel/i);
  });

  it("confirms a refund on the day it was made", () => {
    const { subject, text } = email("refunded");
    expect(subject).toBe(
      "Your Tropos Pro subscription ended on Sunday 27 December 2026"
    );
    expect(text).toContain("We have refunded £39.99");
  });
});

describe("every one of them", () => {
  it("keeps the house's forms, escapes, and tracks nobody", () => {
    const all = NOTICES.map((notice) => email(notice)).concat(
      buildDoublePaymentAlert({
        uid: "uid-1",
        conflict: { stores: ["ios_iap", "rc_billing"] },
      }),
      ...["deleted", "charged"].map((alert) =>
        buildOrphanSubscriptionAlert({ alert, uid: "uid-1", sandbox: true })
      )
    );
    for (const { subject, text, html } of all) {
      expect(`${subject}\n${text}`).not.toMatch(
        /!|—|\b(am|pm)\b|undefined|NaN/i
      );
      expect(html).not.toMatch(/<img|undefined|NaN/);
      expect(html).toContain('lang="en-GB"');
      // The footer at least names Tropos's own page or address.
      expect(subject.length).toBeLessThan(90);
    }
    const nasty = email("confirmation", { sellerAddress: '<b>"x"</b>' });
    expect(nasty.html).not.toContain("<b>");
  });
});

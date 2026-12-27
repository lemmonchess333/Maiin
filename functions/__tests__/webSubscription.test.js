/**
 * lib/webSubscription.js — which subscriptions someone has, which emails the
 * website's one owes and when, and what the website is told.
 *
 * The invariants, most costly first:
 *   - A person paying in two places is seen, whichever is behind `pro`.
 *   - Nobody is reminded of a payment that will not be taken.
 *   - A renewal is not taken for a new purchase, nor a new purchase for a
 *     renewal, so each gets its own notice once.
 *   - The website is only told "pro" when the server says so.
 */
import { describe, it, expect } from "vitest";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const web = require("../lib/webSubscription");
const { WEB_PRODUCT_ID } = require("../lib/trialReminder");

const DAY = 86_400_000;
const HOUR = 3_600_000;
const APPLE_YEARLY = "com.tropos.app.pro.yearly";
const ZONE = "Europe/London";
const BOUGHT = Date.parse("2026-12-24T15:30:00Z");
const ENDS = Date.parse("2027-12-24T15:30:00Z");
const iso = (ms) => (ms == null ? null : new Date(ms).toISOString());

const sub = (overrides = {}) => ({
  store: "rc_billing",
  is_sandbox: false,
  period_type: "normal",
  purchase_date: iso(BOUGHT),
  original_purchase_date: iso(BOUGHT),
  expires_date: iso(ENDS),
  grace_period_expires_date: null,
  unsubscribe_detected_at: null,
  billing_issues_detected_at: null,
  refunded_at: null,
  ...overrides,
});
const apple = (overrides = {}) =>
  sub({ store: "app_store", ownership_type: "PURCHASED", ...overrides });

const response = (subscriptions, nowMs = BOUGHT + HOUR) => ({
  request_date_ms: nowMs,
  subscriber: { subscriptions },
});
const read = (subscriptions, nowMs, options) =>
  web.readSubscriptions(response(subscriptions, nowMs), options);

/** The record after RevenueCat says `s` at `nowMs`. */
const record = (s, { stored = null, nowMs = BOUGHT + HOUR } = {}) =>
  web.planWebSubscription({
    stored,
    subscriptions: read({ [WEB_PRODUCT_ID]: s }, nowMs),
    nowMs,
    timeZone: ZONE,
  });
const due = (r, nowMs) =>
  web.dueNotice(r, { nowMs, timeZone: ZONE })?.key ?? null;
const sent = (r, key, sentAtMs) =>
  web.markSent(r, key, { sentAtMs, timeZone: ZONE });

/** A purchase whose confirmation has gone. */
const confirmed = () => sent(record(sub()), "confirmation", BOUGHT + HOUR);

describe("readSubscriptions", () => {
  it("reads every subscription, not only the one behind the entitlement", () => {
    const all = read({ [WEB_PRODUCT_ID]: sub(), [APPLE_YEARLY]: apple() });
    expect(all.map((s) => [s.store, s.active, s.willRenew, s.period])).toEqual([
      ["rc_billing", true, true, "year"],
      ["app_store", true, true, "year"],
    ]);
  });

  it("tells a cancelled, a failed, a refunded and a finished one apart", () => {
    const status = (o, nowMs) => read({ x: sub(o) }, nowMs)[0].status;
    const at = iso(BOUGHT + DAY);
    expect(status({ unsubscribe_detected_at: at })).toBe("cancelled");
    // RevenueCat marks a failed renewal as unsubscribed too.
    expect(
      status({ unsubscribe_detected_at: at, billing_issues_detected_at: at })
    ).toBe("billing");
    expect(
      status(
        { refunded_at: at, unsubscribe_detected_at: at, expires_date: at },
        BOUGHT + 2 * DAY
      )
    ).toBe("refunded");
    expect(status({}, ENDS + DAY)).toBe("ended");
  });

  it("counts a grace period, and a sandbox purchase only for a listed uid", () => {
    expect(
      read(
        { x: sub({ grace_period_expires_date: iso(ENDS + 7 * DAY) }) },
        ENDS + DAY
      )[0].active
    ).toBe(true);
    const sandbox = { x: sub({ is_sandbox: true }) };
    expect(read(sandbox)).toEqual([]);
    expect(read(sandbox, undefined, { sandboxAllowed: true })).toHaveLength(1);
    // A missing flag is a sandbox purchase, never a paid one.
    expect(read({ x: sub({ is_sandbox: undefined }) })).toEqual([]);
    expect(read({ x: apple({ is_sandbox: true }) })).toHaveLength(1);
  });

  it("leaves out what it cannot read", () => {
    expect(web.readSubscriptions(null)).toEqual([]);
    expect(
      web.readSubscriptions({ request_date_ms: 1, subscriber: {} })
    ).toEqual([]);
    expect(
      read({
        a: null,
        b: sub({ expires_date: "soon" }),
        c: sub({ store: "promotional" }),
      })
    ).toEqual([]);
  });
});

describe("planWebSubscription", () => {
  it("records a purchase, its price and what it owes first", () => {
    expect(record(sub())).toEqual({
      productId: WEB_PRODUCT_ID,
      period: "year",
      price: { amount: 39.99, currencyCode: "GBP" },
      startedAt: iso(BOUGHT),
      periodStartedAt: iso(BOUGHT),
      endsAt: iso(ENDS),
      status: "renewing",
      cancelledAt: null,
      refundedAt: null,
      sandbox: false,
      sent: Object.fromEntries(web.NOTICES.map((k) => [k, null])),
      nextNoticeAt: iso(BOUGHT),
    });
    expect(
      record(sub({ price: { amount: 44.99, currency: "GBP" } })).price
    ).toEqual({ amount: 44.99, currencyCode: "GBP" });
  });

  it("keeps none for an Apple subscriber, a trial, or one that has moved away", () => {
    const plan = (subscriptions) =>
      web.planWebSubscription({
        stored: confirmed(),
        subscriptions: read(subscriptions),
        nowMs: BOUGHT + HOUR,
      });
    expect(plan({ [APPLE_YEARLY]: apple() })).toBeNull();
    expect(
      plan({ [WEB_PRODUCT_ID]: sub({ period_type: "trial" }) })
    ).toBeNull();
    expect(plan({})).toBeNull();
  });

  it("carries the contract over a renewal, and starts it again for a new purchase", () => {
    const next = sub({
      purchase_date: iso(ENDS),
      expires_date: iso(ENDS + 366 * DAY),
    });
    const renewed = record(next, { stored: confirmed(), nowMs: ENDS + HOUR });
    expect(renewed.startedAt).toBe(iso(BOUGHT));
    expect(due(renewed, ENDS + HOUR)).toBe("renewed");

    // Cancelled, ran out, bought again: a new contract to confirm.
    const over = record(sub({ unsubscribe_detected_at: iso(BOUGHT + DAY) }), {
      stored: confirmed(),
      nowMs: BOUGHT + 2 * DAY,
    });
    const again = record(next, { stored: over, nowMs: ENDS + HOUR });
    expect(again.startedAt).toBe(iso(ENDS));
    expect(due(again, ENDS + HOUR)).toBe("confirmation");
  });

  it("takes a payment recovered inside RevenueCat's 30 days as the same contract", () => {
    const failed = record(
      sub({
        billing_issues_detected_at: iso(ENDS),
        unsubscribe_detected_at: iso(ENDS),
      }),
      { stored: confirmed(), nowMs: ENDS + HOUR }
    );
    expect(failed.status).toBe("billing");
    // Nobody cancelled, so nobody is told that they did.
    expect(due(failed, ENDS + HOUR)).toBeNull();
    const paid = (days) =>
      record(
        sub({
          purchase_date: iso(ENDS + days * DAY),
          expires_date: iso(ENDS + (days + 365) * DAY),
        }),
        { stored: failed, nowMs: ENDS + days * DAY + HOUR }
      ).startedAt;
    expect(paid(10)).toBe(iso(BOUGHT));
    expect(paid(60)).toBe(iso(ENDS + 60 * DAY));
  });

  it("still calls it a renewal when somebody looked between the year's end and the payment", () => {
    // Opening /account in that minute stores what RevenueCat says: ended.
    const between = record(sub(), {
      stored: confirmed(),
      nowMs: ENDS + 60_000,
    });
    expect(between.status).toBe("ended");
    const next = (days) =>
      record(
        sub({
          purchase_date: iso(ENDS + days * DAY),
          expires_date: iso(ENDS + (days + 365) * DAY),
        }),
        { stored: between, nowMs: ENDS + days * DAY + HOUR }
      );
    expect(next(0).startedAt).toBe(iso(BOUGHT));
    expect(due(next(0), ENDS + HOUR)).toBe("renewed");
    expect(next(60).startedAt).toBe(iso(ENDS + 60 * DAY));
  });

  it("says the same thing twice only when it is the same", () => {
    const r = confirmed();
    const shuffled = Object.fromEntries(Object.entries(r).reverse());
    expect(web.sameWebSubscription(r, shuffled)).toBe(true);
    expect(web.sameWebSubscription(r, { ...r, status: "cancelled" })).toBe(
      false
    );
    expect(web.sameWebSubscription(null, undefined)).toBe(true);
  });
});

describe("the emails it owes", () => {
  it("reminds 30 days before, and again inside the 7 to 10 days the page promises", () => {
    const r = confirmed();
    const notices = Object.fromEntries(
      web.owedNotices(r, ZONE).map((n) => [n.key, n])
    );
    expect(iso(notices.reminderEarly.from)).toBe("2027-11-24T10:00:00.000Z");
    expect(iso(notices.reminderLate.from)).toBe("2027-12-15T10:00:00.000Z");
    expect(r.nextNoticeAt).toBe("2027-11-24T10:00:00.000Z");
    // Whatever the hour the year ends at, and in any zone.
    for (const zone of [ZONE, "Pacific/Kiritimati", "Pacific/Midway"]) {
      for (let hour = 0; hour < 24; hour++) {
        const ends = Date.parse("2027-12-24T00:00:00Z") + hour * HOUR;
        const late = web
          .owedNotices({ ...r, endsAt: iso(ends) }, zone)
          .find((n) => n.key === "reminderLate").from;
        expect((ends - late) / DAY).toBeGreaterThan(8);
        expect((ends - late) / DAY).toBeLessThan(10);
      }
    }
  });

  it("sends each once, in order, through a year", () => {
    let r = record(sub());
    expect(due(r, BOUGHT)).toBe("confirmation");
    r = sent(r, "confirmation", BOUGHT);
    expect(due(r, BOUGHT + 100 * DAY)).toBeNull();
    expect(due(r, ENDS - 29 * DAY)).toBe("reminderEarly");
    r = sent(r, "reminderEarly", ENDS - 29 * DAY);
    expect(due(r, ENDS - 20 * DAY)).toBeNull();
    expect(due(r, ENDS - 8 * DAY)).toBe("reminderLate");
    r = sent(r, "reminderLate", ENDS - 8 * DAY);
    expect(r.nextNoticeAt).toBeNull();
    // Renewed: the reminders are owed again, for the next one.
    r = record(
      sub({ purchase_date: iso(ENDS), expires_date: iso(ENDS + 366 * DAY) }),
      {
        stored: r,
        nowMs: ENDS + HOUR,
      }
    );
    expect(due(r, ENDS + HOUR)).toBe("renewed");
    r = sent(r, "renewed", ENDS + HOUR);
    expect(due(r, ENDS + 337 * DAY)).toBe("reminderEarly");
  });

  it("does not remind someone who cancelled, and tells them it is ending", () => {
    const at = ENDS - 40 * DAY;
    const cancelled = record(sub({ unsubscribe_detected_at: iso(at) }), {
      stored: confirmed(),
      nowMs: at + HOUR,
    });
    expect(due(cancelled, at + HOUR)).toBe("cancelled");
    const told = sent(cancelled, "cancelled", at + HOUR);
    expect(due(told, ENDS - 29 * DAY)).toBeNull();
    expect(told.nextNoticeAt).toBeNull();

    // Turned back on, then cancelled again: reminded, then told again.
    const back = record(sub(), { stored: told, nowMs: at + DAY });
    expect(due(back, ENDS - 29 * DAY)).toBe("reminderEarly");
    const twice = record(sub({ unsubscribe_detected_at: iso(at + 2 * DAY) }), {
      stored: back,
      nowMs: at + 3 * DAY,
    });
    expect(due(twice, at + 3 * DAY)).toBe("cancelled");
  });

  it("says a renewal nobody paid is over, once RevenueCat has stopped trying", () => {
    const unpaid = {
      billing_issues_detected_at: iso(ENDS),
      unsubscribe_detected_at: iso(ENDS),
    };
    const failed = record(sub(unpaid), {
      stored: confirmed(),
      nowMs: ENDS + HOUR,
    });
    // Its 30 days of retries are still going, and it may yet be paid.
    expect(due(failed, ENDS + 30 * DAY)).toBeNull();
    expect(failed.nextNoticeAt).toBe(iso(ENDS + 31 * DAY));
    expect(due(failed, ENDS + 31 * DAY)).toBe("lapsed");
    const told = sent(failed, "lapsed", ENDS + 31 * DAY);
    expect(told.nextNoticeAt).toBeNull();
    // Reading RevenueCat again does not owe it twice.
    const again = record(sub(unpaid), { stored: told, nowMs: ENDS + 32 * DAY });
    expect(due(again, ENDS + 32 * DAY)).toBeNull();

    // The same for one that ran out with no reason given.
    const ended = record(sub(), { stored: confirmed(), nowMs: ENDS + HOUR });
    expect(ended.status).toBe("ended");
    expect(due(ended, ENDS + 31 * DAY)).toBe("lapsed");
  });

  it("says a refund and nothing else", () => {
    const at = BOUGHT + 3 * DAY;
    const refunded = record(
      sub({
        refunded_at: iso(at),
        unsubscribe_detected_at: iso(at),
        expires_date: iso(at),
      }),
      { stored: record(sub()), nowMs: at + HOUR }
    );
    expect(web.owedNotices(refunded, ZONE).map((n) => n.key)).toEqual([
      "refunded",
    ]);
  });

  it("stops trying once an email would be too late to be true", () => {
    const r = record(sub());
    expect(due(r, BOUGHT + 15 * DAY)).toBeNull();
    expect(
      web.nextNoticeAt(r, { nowMs: BOUGHT + 15 * DAY, timeZone: ZONE })
    ).toBe("2027-11-24T10:00:00.000Z");
    expect(due(confirmed(), ENDS)).toBeNull();
  });

  it("owes nothing for a period the website does not sell", () => {
    expect(
      web.owedNotices({ ...record(sub()), period: "month" }, ZONE)
    ).toEqual([]);
    expect(web.owedNotices({ ...record(sub()), startedAt: "x" }, ZONE)).toEqual(
      []
    );
    expect(web.owedNotices(null, ZONE)).toEqual([]);
  });
});

describe("planBillingConflict", () => {
  const plan = (subscriptions, more = {}) =>
    web.planBillingConflict({
      stored: null,
      subscriptions: read(subscriptions),
      planConflict: false,
      storedSource: undefined,
      nowMs: BOUGHT + HOUR,
      ...more,
    });

  it("records two live subscriptions once, whichever is behind the entitlement", () => {
    const both = { [WEB_PRODUCT_ID]: sub(), [APPLE_YEARLY]: apple() };
    const conflict = plan(both);
    expect(conflict).toEqual({
      key: `app_store+rc_billing@${iso(BOUGHT)}`,
      stores: ["app_store", "rc_billing"],
      detectedAt: iso(BOUGHT + HOUR),
      alertAt: iso(BOUGHT + HOUR),
      alertedAt: null,
    });
    expect(
      plan(both, { stored: { ...conflict, alertAt: null } })
    ).toBeUndefined();
  });

  it("records none for one subscription, or for two that are both Apple's", () => {
    expect(plan({ [WEB_PRODUCT_ID]: sub() })).toBeUndefined();
    expect(plan({ a: apple(), b: apple() })).toBeUndefined();
    const lapsed = apple({ expires_date: iso(BOUGHT - DAY) });
    expect(
      plan(
        { [WEB_PRODUCT_ID]: sub(), [APPLE_YEARLY]: lapsed },
        { planConflict: true, storedSource: "ios_iap" }
      )
    ).toBeUndefined();
  });

  it("keeps the entitlement's own conflict when the other one cannot be seen", () => {
    expect(
      plan(
        { [WEB_PRODUCT_ID]: sub() },
        { planConflict: true, storedSource: "ios_iap" }
      ).stores
    ).toEqual(["ios_iap", "rc_billing"]);
  });
});

describe("webAccountAnswer", () => {
  const answer = (subscriptions, tier = "pro", nowMs) =>
    web.webAccountAnswer({
      hasProfile: true,
      tier,
      subscriptions: read(subscriptions, nowMs),
    });

  it("says who is not set up, and who is free, whatever RevenueCat holds", () => {
    expect(web.webAccountAnswer({ hasProfile: false })).toEqual({
      hasProfile: false,
      tier: "free",
      source: "none",
    });
    expect(answer({ [WEB_PRODUCT_ID]: sub() }, "free")).toEqual({
      hasProfile: true,
      tier: "free",
      source: "none",
    });
  });

  it("describes Pro from the website, from Apple, and from neither", () => {
    expect(answer({ [WEB_PRODUCT_ID]: sub() })).toEqual({
      hasProfile: true,
      tier: "pro",
      source: "web",
      period: "yearly",
      willRenew: true,
      expiresAt: iso(ENDS),
    });
    expect(
      answer({
        "com.tropos.app.pro.monthly": apple({
          unsubscribe_detected_at: iso(BOUGHT),
        }),
      })
    ).toEqual({
      hasProfile: true,
      tier: "pro",
      source: "app_store",
      period: "monthly",
      willRenew: false,
      expiresAt: iso(ENDS),
    });
    expect(answer({})).toEqual({
      hasProfile: true,
      tier: "pro",
      source: "none",
    });
  });

  it("flags a second payment while both renew, and describes the one that goes on", () => {
    const off = { unsubscribe_detected_at: iso(BOUGHT) };
    const both = (w, a) =>
      answer({ [WEB_PRODUCT_ID]: sub(w), [APPLE_YEARLY]: apple(a) });
    expect(both({}, {})).toMatchObject({ source: "web", second: true });
    expect(both(off, {})).toMatchObject({
      source: "app_store",
      willRenew: true,
    });
    expect(both(off, {})).not.toHaveProperty("second");
    expect(both({}, off)).toMatchObject({ source: "web", willRenew: true });
    expect(both({}, off)).not.toHaveProperty("second");
  });

  const failed = {
    billing_issues_detected_at: iso(ENDS),
    unsubscribe_detected_at: iso(ENDS),
  };
  const web1 = (o) => ({ [WEB_PRODUCT_ID]: sub(o) });

  it("still describes a website year whose renewal has not been paid, with Pro on or off", () => {
    const grace = { ...failed, grace_period_expires_date: iso(ENDS + 7 * DAY) };
    expect(answer(web1(grace), "pro", ENDS + 2 * DAY)).toEqual({
      hasProfile: true,
      tier: "pro",
      source: "web",
      period: "yearly",
      expiresAt: iso(ENDS),
      willRenew: false,
      payment: "failed",
    });
    expect(answer(web1(failed), "free", ENDS + 2 * DAY)).toMatchObject({
      tier: "free",
      source: "web",
      payment: "failed",
    });
    // The minutes between a year's end and its renewal arriving.
    expect(answer(web1(), "free", ENDS + 60_000)).toMatchObject({
      source: "web",
      payment: "due",
    });
  });

  it("lets go of it once RevenueCat has stopped trying, or it was cancelled or refunded", () => {
    const nothing = { hasProfile: true, tier: "free", source: "none" };
    expect(answer(web1(failed), "free", ENDS + 32 * DAY)).toEqual(nothing);
    expect(
      answer(web1({ unsubscribe_detected_at: iso(BOUGHT) }), "free", ENDS + DAY)
    ).toEqual(nothing);
    expect(
      answer(web1({ refunded_at: iso(ENDS) }), "free", ENDS + DAY)
    ).toEqual(nothing);
    // An App Store one that lapsed does not keep anybody from buying here.
    expect(answer({ x: apple(failed) }, "free", ENDS + DAY)).toEqual(nothing);
  });

  it("counts an unpaid website year beside the App Store's as paying twice, with both dates", () => {
    const both = answer(
      {
        [WEB_PRODUCT_ID]: sub(failed),
        [APPLE_YEARLY]: apple({ expires_date: iso(ENDS + 90 * DAY) }),
      },
      "pro",
      ENDS + DAY
    );
    expect(both).toMatchObject({
      source: "web",
      second: true,
      expiresAt: iso(ENDS),
      other: { period: "yearly", expiresAt: iso(ENDS + 90 * DAY) },
    });
  });

  it("says when the App Store's free days are running", () => {
    expect(
      answer({ [APPLE_YEARLY]: apple({ period_type: "TRIAL" }) })
    ).toMatchObject({ source: "app_store", trial: true });
  });
});

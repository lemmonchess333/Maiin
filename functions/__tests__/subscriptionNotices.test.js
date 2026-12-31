/**
 * lib/subscriptionNotices.js — which subscription events owe a person an
 * email, driven through planEntitlementWrite the way production does it: one
 * RevenueCat snapshot after another over the same profile.
 *
 * The invariants, most costly first:
 *   - Nothing that happened before the notices shipped, or that an earlier
 *     snapshot already had, is ever due.
 *   - The 14-day notice is due when a trial converts and when a year renews,
 *     never when a month does, and only for a UK buyer.
 *   - A cancellation is due once: the same one read again changes nothing,
 *     and turning renewal on and off again is a new one.
 *   - A failed payment is not a cancellation.
 *   - Comped, shared and refused sandbox Pro owe nobody anything.
 */
import { describe, it, expect } from "vitest";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const rc = require("../lib/revenueCatEntitlement");
const sn = require("../lib/subscriptionNotices");

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const MONTHLY = "com.tropos.app.pro.monthly";
const YEARLY = "com.tropos.app.pro.yearly";
/** Friday 8 January 2027, 14:30 in London. */
const START = Date.parse("2027-01-08T14:30:00Z");
const TRIAL_END = START + 7 * DAY;
const iso = (ms) => new Date(ms).toISOString();

/** A subscriber as RevenueCat's REST API returns one. */
function response({
  at,
  start = START,
  end = TRIAL_END,
  periodType = "normal",
  productId = MONTHLY,
  store = "app_store",
  sandbox = false,
  ownership = "PURCHASED",
  offAt = null,
  refundedAt = null,
  billingAt = null,
  currency,
}) {
  const date = (ms) => (ms === null ? null : iso(ms));
  return {
    request_date_ms: at,
    subscriber: {
      entitlements: {
        pro: { expires_date: iso(end), product_identifier: productId },
      },
      subscriptions: {
        [productId]: {
          store,
          is_sandbox: sandbox,
          ownership_type: ownership,
          period_type: periodType,
          purchase_date: iso(start),
          expires_date: iso(end),
          unsubscribe_detected_at: date(offAt),
          refunded_at: date(refundedAt),
          billing_issues_detected_at: date(billingAt),
          ...(currency ? { price: { amount: 6.99, currency } } : {}),
        },
      },
    },
  };
}

/** One profile, taken through snapshots in turn. */
function account(profile = {}) {
  let user = {
    subscriptionTier: "free",
    timezone: "Europe/London",
    ...profile,
  };
  return {
    read(options, extra) {
      const plan = rc.planEntitlementWrite(
        user,
        rc.readEntitlement(response(options)),
        extra
      );
      user = { ...user, ...(plan.write || {}) };
      return plan;
    },
    change(fields) {
      user = { ...user, ...fields };
    },
    get user() {
      return user;
    },
    get renewal() {
      return user.subscriptionNotices?.renewal ?? null;
    },
    get cancellation() {
      return user.subscriptionNotices?.cancellation ?? null;
    },
  };
}

const trial = (options = {}) => ({
  at: START,
  periodType: "trial",
  ...options,
});
const month = (options = {}) => ({
  at: TRIAL_END + HOUR,
  start: TRIAL_END,
  end: TRIAL_END + 31 * DAY,
  ...options,
});

describe("the 14-day notice", () => {
  it("is due when a monthly trial turns into a paid subscription", () => {
    const a = account();
    a.read(trial());
    expect(a.renewal).toBeNull();
    a.read(month());
    expect(a.renewal).toEqual({
      at: iso(TRIAL_END),
      productId: MONTHLY,
      store: "app_store",
      afterTrial: true,
      dueAt: iso(TRIAL_END + HOUR),
      claimedAt: null,
      emailedAt: null,
    });
  });

  it("is not due again when the same period is read again", () => {
    const a = account();
    a.read(trial());
    a.read(month());
    const sent = { ...a.renewal, dueAt: null, emailedAt: iso(TRIAL_END) };
    a.change({ subscriptionNotices: { renewal: sent, cancellation: null } });
    const again = a.read(month({ at: TRIAL_END + 2 * HOUR }));
    expect(again.write).not.toHaveProperty("subscriptionNotices");
    expect(a.renewal).toEqual(sent);
  });

  it("is never due when a month renews", () => {
    const a = account();
    a.read(month());
    a.read(
      month({
        at: TRIAL_END + 31 * DAY + HOUR,
        start: TRIAL_END + 31 * DAY,
        end: TRIAL_END + 59 * DAY,
      })
    );
    expect(a.renewal).toBeNull();
  });

  const year = (n, options = {}) => ({
    productId: YEARLY,
    at: START + n * 365 * DAY + HOUR,
    start: START + n * 365 * DAY,
    end: START + (n + 1) * 365 * DAY,
    ...options,
  });

  it("is due each time a year renews, and not for the first year bought outright", () => {
    const a = account();
    a.read(year(0));
    expect(a.renewal).toBeNull();
    a.read(year(1));
    expect(a.renewal).toMatchObject({
      at: iso(START + 365 * DAY),
      afterTrial: false,
      emailedAt: null,
    });
    a.read(year(2));
    expect(a.renewal.at).toBe(iso(START + 730 * DAY));
  });

  it("is planned once for a period, though a snapshot goes back to the one before", () => {
    const a = account();
    a.read(year(0));
    a.read(year(1));
    const sent = { ...a.renewal, dueAt: null, emailedAt: iso(START) };
    a.change({ subscriptionNotices: { renewal: sent, cancellation: null } });
    a.read(year(0, { at: START + 365 * DAY + 2 * HOUR }));
    a.read(year(1, { at: START + 365 * DAY + 3 * HOUR }));
    expect(a.renewal).toEqual(sent);
  });

  it("waits for the period to start when the store reports it early", () => {
    const a = account();
    a.read(year(0));
    a.read(year(1, { at: START + 365 * DAY - 20 * HOUR }));
    expect(a.renewal.dueAt).toBe(iso(START + 365 * DAY));
    expect(sn.noticeStatus("renewal", a.user, START + 365 * DAY - HOUR)).toBe(
      "early"
    );
  });

  it("is not due for a first snapshot: Pro restored to an account", () => {
    const a = account();
    a.read(month());
    expect(a.renewal).toBeNull();
  });

  it("is not due when they cancelled and later bought it again", () => {
    const a = account();
    a.read(trial());
    a.read(trial({ at: START + DAY, offAt: START + DAY - HOUR }));
    a.read(trial({ at: TRIAL_END + HOUR, offAt: START + DAY - HOUR }));
    const again = TRIAL_END + 3 * DAY;
    a.read(month({ at: again + HOUR, start: again, end: again + 31 * DAY }));
    expect(a.renewal).toBeNull();
    expect(a.cancellation).toBeNull();
  });

  it("is due when they turned the trial back on and nobody told us", () => {
    const a = account();
    a.read(trial({ at: START + DAY, offAt: START + DAY - HOUR }));
    a.read(month());
    expect(a.renewal).toMatchObject({ afterTrial: true });
  });

  it("is due when a payment failed at the end of the trial and then went through", () => {
    const a = account();
    a.read(trial());
    const failed = { offAt: TRIAL_END, billingAt: TRIAL_END };
    a.read(trial({ at: TRIAL_END + HOUR, ...failed }));
    expect(a.cancellation).toBeNull();
    const paid = TRIAL_END + 2 * DAY;
    a.read(month({ at: paid + HOUR, start: paid, end: paid + 31 * DAY }));
    expect(a.renewal).toMatchObject({ at: iso(paid), afterTrial: true });
  });

  it("is due for a switch to yearly that waited for the renewal, not for one made mid-month", () => {
    const waited = account();
    waited.read(month());
    const next = TRIAL_END + 31 * DAY;
    waited.read(
      month({
        productId: YEARLY,
        at: next + HOUR,
        start: next,
        end: next + 365 * DAY,
      })
    );
    expect(waited.renewal).toMatchObject({ productId: YEARLY });

    const bought = account();
    bought.read(month());
    const mid = TRIAL_END + 10 * DAY;
    bought.read(
      month({
        productId: YEARLY,
        at: mid + HOUR,
        start: mid,
        end: mid + 365 * DAY,
      })
    );
    expect(bought.renewal).toBeNull();
  });

  it("is not due for a period that began before the rules, or whose 14 days are over", () => {
    const old = Date.parse("2026-12-31T23:00:00Z");
    const before = account();
    before.read(trial({ at: old - DAY, start: old - 7 * DAY, end: old }));
    before.read(month({ at: old + HOUR, start: old, end: old + 31 * DAY }));
    expect(before.renewal).toBeNull();

    const late = account();
    late.read(trial());
    late.read(month({ at: TRIAL_END + 15 * DAY }));
    expect(late.renewal).toBeNull();
  });

  describe("only for a UK buyer", () => {
    const PRICE = (currencyCode, productId = MONTHLY) => ({
      reportedPrice: { productId, amount: 6.99, currencyCode, display: "6.99" },
    });
    const converted = (profile, extra, options = {}) => {
      const a = account(profile);
      a.read(trial(options), extra);
      a.read(month(options));
      return a.renewal !== null;
    };

    it("takes the App Store's pounds as the UK, wherever the phone is", () => {
      expect(converted({ timezone: "Asia/Tokyo" }, PRICE("GBP"))).toBe(true);
    });

    it("takes any other currency as not the UK, even on a phone in London", () => {
      expect(converted({}, PRICE("EUR"))).toBe(false);
      expect(converted({}, undefined, { currency: "USD" })).toBe(false);
    });

    it("goes by the time zone when no price was ever reported", () => {
      expect(converted({})).toBe(true);
      expect(converted({ timezone: "America/New_York" })).toBe(false);
      expect(converted({ timezone: undefined })).toBe(false);
    });

    it("wants both on the web, where anyone can be charged pounds", () => {
      const web = { store: "rc_billing", currency: "GBP" };
      expect(converted({}, undefined, web)).toBe(true);
      expect(converted({ timezone: "Asia/Tokyo" }, undefined, web)).toBe(false);
    });

    it("remembers the currency for the year after, and forgets it with the store", () => {
      const a = account({ timezone: "Asia/Tokyo" });
      a.read(year(0), PRICE("GBP", YEARLY));
      expect(a.user.revenueCat.currencyCode).toBe("GBP");
      a.read(year(1));
      expect(a.renewal).not.toBeNull();
      a.read(year(2, { store: "play_store" }));
      expect(a.user.revenueCat.currencyCode).toBeNull();
    });

    it("keeps the currency when the app's own sync is the older one", () => {
      const a = account({ timezone: "Asia/Tokyo" });
      a.read(year(0, { at: START + HOUR }));
      const late = a.read(year(0, { at: START }), PRICE("GBP", YEARLY));
      expect(late.result).toBe("stale");
      expect(a.user.revenueCat).toMatchObject({
        currencyCode: "GBP",
        syncedAtMs: START + HOUR,
      });
    });
  });
});

describe("the cancellation", () => {
  const offAt = START + 2 * DAY;

  it("is due when someone cancels a trial, with the date Pro ends", () => {
    const a = account();
    a.read(trial());
    expect(a.cancellation).toBeNull();
    a.read(trial({ at: offAt + 60_000, offAt }));
    expect(a.cancellation).toEqual({
      at: iso(offAt),
      kind: "trial-cancelled",
      productId: MONTHLY,
      store: "app_store",
      endsAt: iso(TRIAL_END),
      renewalOn: false,
      dueAt: iso(offAt + 60_000),
      claimedAt: null,
      emailedAt: null,
    });
  });

  it("goes to everyone, not only the UK", () => {
    const a = account({ timezone: "America/New_York" });
    a.read(month({ currency: "USD" }));
    a.read(
      month({ at: TRIAL_END + DAY, offAt: TRIAL_END + DAY, currency: "USD" })
    );
    expect(a.cancellation).toMatchObject({ kind: "renewal-off" });
    expect(a.cancellation.dueAt).not.toBeNull();
  });

  const cancelledAndSent = () => {
    const a = account();
    a.read(month());
    a.read(month({ at: TRIAL_END + DAY, offAt: TRIAL_END + DAY }));
    a.change({
      subscriptionNotices: {
        renewal: null,
        cancellation: {
          ...a.cancellation,
          dueAt: null,
          emailedAt: iso(TRIAL_END + DAY),
        },
      },
    });
    return a;
  };

  it("is confirmed once: not when read again, and not when Pro then ends", () => {
    const a = cancelledAndSent();
    const sent = a.cancellation;
    a.read(month({ at: TRIAL_END + 2 * DAY, offAt: TRIAL_END + DAY }));
    a.read(month({ at: TRIAL_END + 32 * DAY, offAt: TRIAL_END + DAY }));
    expect(a.user.subscriptionTier).toBe("free");
    a.read(month({ at: TRIAL_END + 33 * DAY, offAt: TRIAL_END + DAY }));
    expect(a.cancellation).toEqual(sent);
  });

  it("is confirmed again when they turn renewal back on and off", () => {
    const a = cancelledAndSent();
    a.read(month({ at: TRIAL_END + 2 * DAY }));
    expect(a.cancellation).toBeNull();
    const again = TRIAL_END + 3 * DAY;
    a.read(month({ at: again + 1000, offAt: again }));
    expect(a.cancellation).toMatchObject({
      at: iso(again),
      dueAt: iso(again + 1000),
      emailedAt: null,
    });
  });

  it("is dropped when they turn it back on before the email went", () => {
    const a = account();
    a.read(month());
    a.read(month({ at: TRIAL_END + DAY, offAt: TRIAL_END + DAY }));
    a.read(month({ at: TRIAL_END + DAY + 60_000 }));
    expect(a.cancellation).toBeNull();
  });

  it("ignores an older snapshot that arrives late", () => {
    const a = account();
    a.read(month());
    a.read(month({ at: TRIAL_END + 2 * DAY }));
    const stale = a.read(
      month({ at: TRIAL_END + DAY, offAt: TRIAL_END + DAY })
    );
    expect(stale.result).toBe("stale");
    expect(a.cancellation).toBeNull();
  });

  it("is not due for one an earlier snapshot already had when this shipped", () => {
    const a = account();
    a.read(month({ offAt: TRIAL_END }));
    // As stored before there were notices.
    a.change({ subscriptionNotices: undefined });
    a.read(month({ at: TRIAL_END + 2 * HOUR, offAt: TRIAL_END }));
    expect(a.cancellation).toMatchObject({ at: iso(TRIAL_END), dueAt: null });
  });

  it("is not due for one made before the rules", () => {
    const old = Date.parse("2026-12-31T12:00:00Z");
    const a = account();
    a.read(month({ at: old - DAY, start: old - 10 * DAY }));
    a.read(month({ at: old + DAY, start: old - 10 * DAY, offAt: old }));
    expect(a.cancellation).toMatchObject({ at: iso(old), dueAt: null });
  });

  it("on a first snapshot is due only when it is from the last day", () => {
    const at = TRIAL_END + 10 * DAY;
    const fresh = account();
    fresh.read(month({ at, offAt: at - HOUR }));
    expect(fresh.cancellation.dueAt).not.toBeNull();
    const old = account();
    old.read(month({ at, offAt: at - 3 * DAY }));
    expect(old.cancellation.dueAt).toBeNull();
  });

  it("is due late when the news of it was lost until Pro ended", () => {
    const a = account();
    a.read(month());
    const at = TRIAL_END + 31 * DAY + HOUR;
    a.read(month({ at, offAt: TRIAL_END + 9 * DAY }));
    expect(a.user.subscriptionTier).toBe("free");
    expect(a.cancellation).toMatchObject({
      kind: "renewal-off",
      dueAt: iso(at),
    });
  });

  it("is not a failed payment, whether or not RevenueCat marks renewal off for it", () => {
    for (const offAt of [null, TRIAL_END + 31 * DAY + 1000]) {
      const a = account();
      a.read(month());
      a.read(
        month({
          at: TRIAL_END + 31 * DAY + HOUR,
          billingAt: TRIAL_END + 31 * DAY,
          offAt,
        })
      );
      expect(a.user.subscriptionTier).toBe("free");
      expect(a.cancellation).toBeNull();
    }
  });

  it("is due again when a refund ends what they had cancelled, and says if renewal is still on", () => {
    const refundedAt = TRIAL_END + 3 * DAY;
    const refunded = {
      at: refundedAt + 60_000,
      end: refundedAt,
      refundedAt,
    };
    const a = cancelledAndSent();
    a.read(month({ ...refunded, offAt: TRIAL_END + DAY }));
    expect(a.cancellation).toMatchObject({
      at: iso(refundedAt),
      kind: "refunded",
      endsAt: iso(refundedAt),
      renewalOn: false,
      emailedAt: null,
    });
    expect(a.cancellation.dueAt).not.toBeNull();

    const on = account();
    on.read(month());
    on.read(month(refunded));
    expect(on.cancellation).toMatchObject({
      kind: "refunded",
      renewalOn: true,
    });
    const first = on.cancellation;
    on.read(month({ ...refunded, at: refundedAt + HOUR, offAt: refundedAt }));
    expect(on.cancellation).toEqual(first);
  });
});

describe("who owes nothing", () => {
  const offAt = TRIAL_END + DAY;
  const both = (options, extra) => {
    const a = account();
    a.read(trial(options), extra);
    a.read(month(options), extra);
    a.read(month({ ...options, at: offAt, offAt }), extra);
    return a;
  };

  it("emails about a purchase the person pays for", () => {
    const a = both({});
    expect(a.renewal).not.toBeNull();
    expect(a.cancellation).not.toBeNull();
  });

  it.each([
    ["comped Pro", { store: "promotional" }],
    ["a store Tropos no longer sells through", { store: "stripe" }],
    ["Pro shared by someone in the family", { ownership: "FAMILY_SHARED" }],
    ["a refused web sandbox purchase", { store: "rc_billing", sandbox: true }],
  ])("sends neither for %s", (_, options) => {
    const a = both(options);
    expect(a.renewal).toBeNull();
    expect(a.cancellation).toBeNull();
  });

  it("confirms nothing when a refused sandbox purchase takes the place of a real one", () => {
    const a = account();
    a.read(month({ store: "rc_billing" }));
    const plan = a.read(
      month({ store: "rc_billing", sandbox: true, at: offAt, offAt })
    );
    expect(plan).toMatchObject({ result: "revoked", sandboxRefused: true });
    expect(a.cancellation).toBeNull();
  });

  it("treats a sandbox purchase that counts as a real one, as the reminder does", () => {
    expect(both({ sandbox: true }).cancellation).not.toBeNull();
    expect(
      both({ store: "rc_billing", sandbox: true }, { sandboxAllowed: true })
        .cancellation
    ).not.toBeNull();
  });

  it("sends neither to someone with lifetime Pro", () => {
    const a = account({ planKind: "lifetime", subscriptionTier: "pro" });
    a.read(trial());
    a.read(month({ offAt: TRIAL_END }));
    expect(a.user.subscriptionNotices).toBeUndefined();
  });
});

describe("coolingOffDays", () => {
  it("counts 14 days from the day after, as the guidance's example does", () => {
    // Renews on 1 January: the last day is 15 January.
    const days = sn.coolingOffDays(Date.parse("2027-01-01T09:00:00Z"));
    expect(days).toEqual({
      first: "2027-01-01",
      last: "2027-01-15",
      endsMs: Date.parse("2027-01-16T00:00:00Z"),
    });
  });

  it("uses UK days through a change of the clocks", () => {
    // 23:30 UTC on 27 June is already the 28th in London.
    expect(sn.coolingOffDays(Date.parse("2027-06-27T23:30:00Z"))).toEqual({
      first: "2027-06-28",
      last: "2027-07-12",
      endsMs: Date.parse("2027-07-12T23:00:00Z"),
    });
    expect(sn.coolingOffDays(Date.parse("2027-03-20T12:00:00Z")).endsMs).toBe(
      Date.parse("2027-04-03T23:00:00Z")
    );
  });
});

describe("noticeStatus", () => {
  const NOW = TRIAL_END + HOUR;
  const converted = () => {
    const a = account();
    a.read(trial());
    a.read(month());
    return a.user;
  };
  const withNotice = (user, name, changes) => ({
    ...user,
    subscriptionNotices: {
      ...user.subscriptionNotices,
      [name]: { ...user.subscriptionNotices[name], ...changes },
    },
  });

  it("holds a claimed notice for half an hour", () => {
    const user = converted();
    expect(sn.noticeStatus("renewal", user, NOW)).toBe("due");
    const claimed = withNotice(user, "renewal", { claimedAt: iso(NOW) });
    expect(sn.noticeStatus("renewal", claimed, NOW + 1000)).toBe("in-flight");
    expect(sn.noticeStatus("renewal", claimed, NOW + HOUR)).toBe("due");
  });

  it("drops a 14-day notice once its subscription has ended or moved on", () => {
    const user = converted();
    const with_ = (changes) => ({
      ...user,
      revenueCat: { ...user.revenueCat, ...changes },
    });
    expect(
      sn.noticeStatus("renewal", with_({ entitlementActive: false }), NOW)
    ).toBe("over");
    expect(
      sn.noticeStatus("renewal", with_({ periodStartedAt: iso(NOW) }), NOW)
    ).toBe("over");
  });

  it("gives a 14-day notice up after its last day, and a confirmation after three", () => {
    const user = converted();
    const { endsMs } = sn.coolingOffDays(TRIAL_END);
    expect(sn.noticeStatus("renewal", user, endsMs - 1)).toBe("due");
    expect(sn.noticeStatus("renewal", user, endsMs)).toBe("late");

    const a = account();
    a.read(month());
    a.read(month({ at: NOW + DAY, offAt: NOW + DAY }));
    const status = (ms) => sn.noticeStatus("cancellation", a.user, ms);
    expect(status(NOW + DAY)).toBe("due");
    expect(status(NOW + 3 * DAY)).toBe("due");
    expect(status(NOW + 4 * DAY)).toBe("late");
  });

  it("is none for a profile with nothing planned", () => {
    expect(sn.noticeStatus("renewal", {}, NOW)).toBe("none");
    expect(sn.noticeStatus("cancellation", converted(), NOW)).toBe("none");
  });
});

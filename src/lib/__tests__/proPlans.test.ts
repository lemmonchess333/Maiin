/**
 * Pro pricing — config contract tests.
 *
 * Pins the source-of-truth invariants the paywall flow depends on:
 *   - Both plan ids ("monthly" and "yearly") exist
 *   - Exactly one plan is marked recommended (DEFAULT_PLAN tracks it)
 *   - The recommended plan carries its saving so the marketing card
 *     ribbon renders
 *   - getCheckoutCtaLabel returns the "Start Pro · £X/<period>"
 *     shape both ProModal and Upgrade.tsx rely on
 *   - The renewal disclosure says what is charged, after the trial when
 *     there is one, and that it renews (App Store Guideline 3.1.2(c)),
 *     in Apple's current name for the account ("Apple Account")
 *   - Every figure is in the currency of the plan it is worked out from:
 *     on the App Store build that is the storefront's, never pounds
 */
import { describe, it, expect } from "vitest";
import {
  PRO_PLANS,
  DEFAULT_PLAN,
  TRIAL_DAYS,
  findPlan,
  getBilledPriceLine,
  getCheckoutCtaLabel,
  getRenewalDisclosure,
  getRenewalTerms,
  getInlinePriceSummary,
  localizePlans,
  yearlySavingPercent,
  type PlanId,
  type StorePrice,
  perMonthLabel,
} from "../proPlans";

/** An amount written the way this runtime writes `currency` — the store
 *  prices' figures follow the viewer's locale, like the app's other
 *  numbers (see src/test/localeGrouping.ts), so the expected string is
 *  built from the runtime rather than spelled for one locale. */
const money = (amount: number, currency: string) =>
  new Intl.NumberFormat(undefined, {
    style: "currency",
    currency,
    // The symbol the store's own "$39.99" has.
    currencyDisplay: "narrowSymbol",
  }).format(amount);

/** A pound plan by id, as the web shows it. */
const getPlan = (id: PlanId) => findPlan(PRO_PLANS, id);

const US_STOREFRONT: Record<PlanId, StorePrice> = {
  monthly: { priceString: "$4.99", price: 4.99, currencyCode: "USD" },
  yearly: { priceString: "$39.99", price: 39.99, currencyCode: "USD" },
};

describe("PRO_PLANS — shape", () => {
  it("has exactly two plans (monthly + yearly)", () => {
    expect(PRO_PLANS).toHaveLength(2);
    const ids = PRO_PLANS.map((p) => p.id).sort();
    expect(ids).toEqual(["monthly", "yearly"]);
  });

  it("exactly one plan is recommended", () => {
    const recommended = PRO_PLANS.filter((p) => p.recommended);
    expect(recommended).toHaveLength(1);
  });

  it("DEFAULT_PLAN matches the recommended plan", () => {
    const recommended = PRO_PLANS.find((p) => p.recommended);
    expect(DEFAULT_PLAN).toBe(recommended?.id);
  });

  it("recommended plan carries its saving, the pill on its card", () => {
    const recommended = PRO_PLANS.find((p) => p.recommended);
    expect(recommended?.savingsLabel).toBeTruthy();
  });

  it("recommended plan has a savingsLabel", () => {
    const recommended = PRO_PLANS.find((p) => p.recommended);
    expect(recommended?.savingsLabel).toBeTruthy();
  });

  it("the pound plans say they are pounds, written en-GB", () => {
    for (const plan of PRO_PLANS) {
      expect(plan.currencyCode).toBe("GBP");
      expect(plan.priceLocale).toBe("en-GB");
    }
  });
});

describe("findPlan", () => {
  it("returns the matching plan", () => {
    expect(findPlan(PRO_PLANS, "monthly").id).toBe("monthly");
    expect(findPlan(PRO_PLANS, "yearly")).toBe(PRO_PLANS[0]);
  });

  it("throws on unknown plan", () => {
    expect(() => findPlan(PRO_PLANS, "annual" as PlanId)).toThrow();
  });

  it("finds a plan in the list it is given, not in the pound list", () => {
    const plans = localizePlans(US_STOREFRONT);
    expect(findPlan(plans, "yearly").price).toBe("$39.99");
  });
});

describe("getCheckoutCtaLabel", () => {
  it("formats as 'Start Pro · <price>/<short-period>'", () => {
    expect(getCheckoutCtaLabel(getPlan("monthly"))).toBe(
      "Start Pro · £6.99/mo"
    );
    expect(getCheckoutCtaLabel(getPlan("yearly"))).toBe(
      "Start Pro · £39.99/yr"
    );
  });

  it("is priced from the plan it is handed (the App Store's price on iOS)", () => {
    const plans = localizePlans(US_STOREFRONT);
    expect(getCheckoutCtaLabel(findPlan(plans, "yearly"))).toBe(
      "Start Pro · $39.99/yr"
    );
  });

  it("the trial CTA is short enough for one line; the price line under it names the length", () => {
    expect(getCheckoutCtaLabel(getPlan("yearly"), true)).toBe(
      "Start free trial"
    );
    expect(getBilledPriceLine(getPlan("yearly"), true)).toMatch(
      `${TRIAL_DAYS} days free`
    );
    expect(TRIAL_DAYS).toBe(7);
  });
});

describe("getBilledPriceLine — what is billed, and from when", () => {
  it("with the trial, the trial and the price in one line", () => {
    expect(getBilledPriceLine(getPlan("yearly"), true)).toBe(
      "7 days free, then £39.99 a year"
    );
    expect(getBilledPriceLine(getPlan("monthly"), true)).toBe(
      "7 days free, then £6.99 a month"
    );
  });

  it("without the trial, the price and its period", () => {
    expect(getBilledPriceLine(getPlan("yearly"), false)).toBe("£39.99 a year");
    expect(getBilledPriceLine(getPlan("monthly"), false)).toBe("£6.99 a month");
  });
});

describe("getRenewalDisclosure", () => {
  it("iOS with the trial: what is charged after it, that it renews, where to cancel", () => {
    expect(
      getRenewalDisclosure(getPlan("yearly"), {
        platform: "ios",
        withTrial: true,
      })
    ).toBe(
      "7 days free, then £39.99 a year. Renews automatically until cancelled. Manage or cancel in your Apple Account subscriptions."
    );
  });

  it("iOS without the trial: the price, then the same renewal sentence", () => {
    expect(getRenewalDisclosure(getPlan("monthly"), { platform: "ios" })).toBe(
      "£6.99 a month. Renews automatically until cancelled. Manage or cancel in your Apple Account subscriptions."
    );
  });

  it("names the selected plan's period, so it flips with the selection", () => {
    expect(getRenewalDisclosure(getPlan("yearly"))).toContain("£39.99 a year");
    expect(getRenewalDisclosure(getPlan("monthly"))).toContain("£6.99 a month");
  });

  it("web: renews until cancelled, and can be cancelled any time", () => {
    expect(getRenewalDisclosure(getPlan("monthly"), { platform: "web" })).toBe(
      "£6.99 a month. Renews automatically until cancelled. Cancel any time."
    );
  });

  it("android falls through to the web wording", () => {
    expect(getRenewalTerms("android")).toBe(getRenewalTerms("web"));
  });

  it("says Apple Account, Apple's current name, never Apple ID", () => {
    const ios = getRenewalTerms("ios");
    expect(ios).toContain("Apple Account");
    expect(ios).not.toMatch(/Apple ID/);
  });
});

describe("getInlinePriceSummary", () => {
  it("both plans, from the list it is given", () => {
    expect(getInlinePriceSummary(PRO_PLANS)).toBe(
      "£6.99 a month or £39.99 a year"
    );
    expect(getInlinePriceSummary(localizePlans(US_STOREFRONT))).toBe(
      "$4.99 a month or $39.99 a year"
    );
  });
});

/* What the year comes to a month (owner, 24 December 2026), derived from
 * priceValue so it can never drift from the display price; pins the exact
 * string the paywall shows and that it undercuts the monthly price. */
describe("perMonthLabel", () => {
  it("says what the year comes to a month, and nothing on the monthly plan", () => {
    expect(perMonthLabel(getPlan("yearly"))).toBe("£3.33 a month");
    expect(perMonthLabel(getPlan("monthly"))).toBeNull();
  });

  it("the year undercuts the month in the month's own unit", () => {
    const yearly = getPlan("yearly");
    expect((yearly.priceValue * yearly.periodsPerYear) / 12).toBeLessThan(
      getPlan("monthly").priceValue
    );
  });

  it("is written in the plan's own currency", () => {
    const plans = localizePlans(US_STOREFRONT);
    expect(perMonthLabel(findPlan(plans, "yearly"))).toBe(
      `${money(39.99 / 12, "USD")} a month`
    );
  });

  it("is hidden (null), not guessed, when the currency cannot be written", () => {
    expect(
      perMonthLabel({ ...getPlan("yearly"), currencyCode: "" })
    ).toBeNull();
    expect(
      perMonthLabel({ ...getPlan("yearly"), priceValue: Number.NaN })
    ).toBeNull();
  });

  describe("wears the App Store's own symbol, whatever the phone would write", () => {
    /** The year on a phone set to British English, which writes a US price
     *  "US$3.33" and a Canadian one "CA$3.33". */
    const onBritishPhone = (priceString: string, currencyCode: string) =>
      perMonthLabel({
        ...findPlan(PRO_PLANS, "yearly"),
        price: priceString,
        currencyCode,
      });

    it.each([
      ["$39.99", "USD", "$3.33 a month"],
      ["$39.99", "CAD", "$3.33 a month"],
      ["US$39.99", "USD", "US$3.33 a month"],
      ["€39.99", "EUR", "€3.33 a month"],
      ["£39.99", "GBP", "£3.33 a month"],
      ["USD 39.99", "USD", "US$3.33 a month"],
    ])("%s in %s: %s", (price, currency, line) => {
      expect(onBritishPhone(price, currency)).toBe(line);
    });
  });
});

describe("PRO_PLANS — the order a picker shows them in", () => {
  it("the year first, and it is the plan chosen for you", () => {
    expect(PRO_PLANS.map((plan) => plan.id)).toEqual(["yearly", "monthly"]);
    expect(DEFAULT_PLAN).toBe("yearly");
  });
});

describe("localizePlans — the App Store's prices, in one currency", () => {
  it("takes Apple's string, number and currency for every plan", () => {
    const plans = localizePlans(US_STOREFRONT);
    expect(plans.map((p) => p.price)).toEqual(["$39.99", "$4.99"]);
    expect(plans.map((p) => p.priceValue)).toEqual([39.99, 4.99]);
    expect(plans.every((p) => p.currencyCode === "USD")).toBe(true);
    // Written the viewer's way, as Apple's own string is.
    expect(plans.every((p) => p.priceLocale === undefined)).toBe(true);
    // Everything that is not a price stays as authored.
    expect(plans.map((p) => p.id)).toEqual(PRO_PLANS.map((p) => p.id));
    expect(findPlan(plans, "yearly").recommended).toBe(true);
  });

  it("works the saving out from the store's own prices", () => {
    // $4.99 × 12 = $59.88 against $39.99: 33%, not the pound plans' 52%.
    const plans = localizePlans(US_STOREFRONT);
    expect(yearlySavingPercent(plans)).toBe(33);
    expect(findPlan(plans, "yearly").savingsLabel).toBe("Save 33%");
    expect(findPlan(plans, "monthly").savingsLabel).toBeUndefined();
  });

  it("claims no saving when the store's yearly price saves nothing", () => {
    const plans = localizePlans({
      monthly: { priceString: "€3.00", price: 3, currencyCode: "EUR" },
      yearly: { priceString: "€36.00", price: 36, currencyCode: "EUR" },
    });
    expect(findPlan(plans, "yearly").price).toBe("€36.00");
    expect(yearlySavingPercent(plans)).toBeNull();
    expect(findPlan(plans, "yearly").savingsLabel).toBeUndefined();
  });

  it("all or nothing: one plan missing from the store keeps both in pounds", () => {
    const plans = localizePlans({ yearly: US_STOREFRONT.yearly });
    expect(plans).toBe(PRO_PLANS);
    expect(plans.every((p) => p.price.startsWith("£"))).toBe(true);
  });

  it("all or nothing: two currencies, or an unusable price, keep the pounds", () => {
    expect(
      localizePlans({
        monthly: US_STOREFRONT.monthly,
        yearly: { priceString: "€39.99", price: 39.99, currencyCode: "EUR" },
      })
    ).toBe(PRO_PLANS);
    expect(
      localizePlans({
        ...US_STOREFRONT,
        monthly: { priceString: "$4.99", price: 0, currencyCode: "USD" },
      })
    ).toBe(PRO_PLANS);
    expect(
      localizePlans({
        ...US_STOREFRONT,
        monthly: { priceString: "", price: 4.99, currencyCode: "USD" },
      })
    ).toBe(PRO_PLANS);
    expect(
      localizePlans({
        ...US_STOREFRONT,
        yearly: { priceString: "$39.99", price: 39.99, currencyCode: "usd" },
      })
    ).toBe(PRO_PLANS);
  });

  it("no helper prints a pound figure for a storefront that is not in pounds", () => {
    const plans = localizePlans(US_STOREFRONT);
    const printed = [
      getInlinePriceSummary(plans),
      ...plans.flatMap((plan) => [
        plan.price,
        plan.savingsLabel ?? "",
        perMonthLabel(plan) ?? "",
        getCheckoutCtaLabel(plan),
        getBilledPriceLine(plan, true),
        getRenewalDisclosure(plan, { platform: "ios", withTrial: true }),
        getRenewalDisclosure(plan, { platform: "ios" }),
      ]),
    ];
    // Anchor: the figures are really there, in dollars.
    expect(printed.join(" ")).toContain("$39.99");
    expect(printed.filter((s) => s.includes("$")).length).toBeGreaterThan(10);
    expect(printed.join(" ")).not.toContain("£");
  });
});

/**
 * The two hand-written derivations the module says cannot drift.
 *
 * `priceValue` is documented as the reason "the maths can never drift from
 * the display string", and `perMonthLabel` as worked out from it. Both are true only while the
 * number and the STRING agree — and they are two hand-written fields on the
 * same object literal, bound by nothing. Edit `price` to "£4.99" and forget
 * `priceValue` and every existing test here still passes, while the paywall
 * shows £4.99 and works everything else out from £6.99.
 *
 * `savingsLabel` is the third copy of the same two numbers, and the one most
 * likely to be left behind: it reads as marketing copy rather than as a
 * derived figure. (On the App Store build it is recomputed from the store's
 * prices by `localizePlans`; the pound plans keep it authored, pinned here.)
 *
 * These are display-side only — the amount actually charged comes from the
 * Stripe price / Apple product id in `purchaseProvider.ts`, which this
 * module's header already flags as an operator sync step and no test can
 * reach. That makes the display side MORE worth pinning, not less: it is the
 * half a wrong number shows up on first.
 */
describe("PRO_PLANS — the derived copy cannot drift from the price", () => {
  /** The number a user reads on the card. */
  function displayedNumber(price: string): number {
    const m = price.match(/([\d.]+)/);
    expect(m, `no number in price string "${price}"`).toBeTruthy();
    return Number(m![1]);
  }

  it("every plan's price STRING and priceValue are the same number", () => {
    for (const plan of PRO_PLANS) {
      expect(
        displayedNumber(plan.price),
        `${plan.id}: card shows ${plan.price} but priceValue is ${plan.priceValue}`
      ).toBe(plan.priceValue);
    }
  });

  it("every price string carries the £ the copy assumes", () => {
    // getCheckoutCtaLabel and getInlinePriceSummary interpolate `price`
    // raw — a bare "3.99" would render "Start Pro · 3.99/mo".
    for (const plan of PRO_PLANS) {
      expect(plan.price.startsWith("£"), `${plan.id}: ${plan.price}`).toBe(
        true
      );
    }
  });

  it("periodsPerYear and periodPhrase agree with the billing frequency", () => {
    // perMonthLabel multiplies by periodsPerYear; a yearly plan with 12
    // would print the annual price as a month's. periodPhrase is
    // the disclosure's "£39.99 a year".
    for (const plan of PRO_PLANS) {
      const monthly = plan.billingFrequency === "monthly";
      expect(plan.periodsPerYear).toBe(monthly ? 12 : 1);
      expect(plan.periodPhrase).toBe(monthly ? "a month" : "a year");
    }
  });

  it("the savings label matches what the two prices actually save", () => {
    const monthly = getPlan("monthly");
    const yearly = getPlan("yearly");
    /* Computed from the DISPLAYED numbers, not from `priceValue`. A
       mutation run showed why: raising the monthly price string while
       leaving `priceValue` behind made the label wrong against what the
       user reads (£4.99×12 vs £39.99 is 42%, not 27%) while a
       priceValue-based check stayed happily green — it would have been
       consistent with the stale field rather than with the card. */
    const monthlyShown = displayedNumber(monthly.price);
    const yearlyShown = displayedNumber(yearly.price);
    const fullYear = monthlyShown * monthly.periodsPerYear;
    const actual = Math.round(((fullYear - yearlyShown) / fullYear) * 100);
    const claimed = Number(yearly.savingsLabel?.match(/(\d+)/)?.[1]);
    expect(
      claimed,
      `label says "${yearly.savingsLabel}" but £${monthlyShown}×${monthly.periodsPerYear} vs £${yearlyShown} is ${actual}%`
    ).toBe(actual);
    // And the function the App Store prices go through agrees with it.
    expect(yearlySavingPercent(PRO_PLANS)).toBe(actual);
  });

  it("the monthly figure is computed from the displayed price", () => {
    // Closes the loop: the label a user compares plans on is tied to the
    // number on the card, not to a second field that may have moved.
    const yearly = getPlan("yearly");
    const perMonth = displayedNumber(yearly.price) / 12;
    expect(perMonthLabel(yearly)).toBe(`£${perMonth.toFixed(2)} a month`);
  });
});

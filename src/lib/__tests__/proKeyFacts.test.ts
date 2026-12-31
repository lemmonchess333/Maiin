/**
 * proKeyFacts: the facts UK law wants together before the button that pays
 * (Annex A of the CMA's guidance on subscription contracts).
 *
 * The invariants, most costly first:
 *   - With a trial, the date and the amount of the first payment, and the
 *     last day to cancel for nothing.
 *   - That it renews, how often and how much, the least they pay, no
 *     minimum term, how and by when to cancel, a price going up, reminders,
 *     and the 14 days, for each plan with and without the trial.
 *   - What is only a UK buyer's is not said beside another currency.
 *
 * That the reminder's day is the server's is proKeyFacts.cross.test.ts.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { findPlan, localizePlans, PRO_PLANS } from "@/lib/proPlans";
import { proKeyFacts } from "@/lib/proKeyFacts";

/** Friday 8 January 2027, 14:30. */
const NOW = new Date(2027, 0, 8, 14, 30);

const said = (
  id: "monthly" | "yearly",
  options: { withTrial?: boolean; platform?: "web" | "ios" } = {},
  plans = PRO_PLANS
) => {
  const { steps, facts } = proKeyFacts({
    plan: findPlan(plans, id),
    platform: "ios",
    withTrial: false,
    now: NOW,
    ...options,
  });
  return {
    steps: steps.map(({ when, what }) => `${when}: ${what}`),
    facts: Object.fromEntries(facts.map(({ label, text }) => [label, text])),
  };
};

const CANCEL =
  "On your iPhone: Settings, your name, Subscriptions, Tropos. Do it at least 24 hours before the next payment.";
const PRICE = "Apple tells you first, so you can cancel before you pay it.";

describe("proKeyFacts", () => {
  it("says it all for the yearly plan with the trial", () => {
    expect(said("yearly", { withTrial: true })).toEqual({
      steps: [
        "Today: 7 days of Pro start. Nothing to pay.",
        "Tuesday 12 January: We email you a reminder.",
        "Thursday 14 January: Last day to cancel and pay nothing, by the time of day you start.",
        "Friday 15 January: First payment, £39.99, unless you’ve cancelled.",
      ],
      facts: {
        Renews: "£39.99 every year until you cancel. That is £3.33 a month.",
        "Least you pay":
          "Nothing if you cancel in the trial, £39.99 if you don’t.",
        "Minimum term":
          "None. If you cancel, Pro stays on to the end of the year you’ve paid for.",
        "To cancel": CANCEL,
        "If the price goes up": PRICE,
        "Renewal reminders":
          "Apple sends one about 5 weeks before each renewal, and one about a week before.",
        "14 days to change your mind":
          "In the UK you can also cancel within 14 days of starting the trial, the trial ending or a yearly renewal, and get your money back from Apple. After a trial or a renewal, that is less a share for the days you’ve had.",
      },
    });
  });

  it("says it all for the monthly plan with the trial", () => {
    const { steps, facts } = said("monthly", { withTrial: true });
    expect(steps[3]).toBe(
      "Friday 15 January: First payment, £6.99, unless you’ve cancelled."
    );
    expect(facts).toEqual({
      Renews: "£6.99 every month until you cancel.",
      "Least you pay":
        "Nothing if you cancel in the trial, £6.99 if you don’t.",
      "Minimum term":
        "None. If you cancel, Pro stays on to the end of the month you’ve paid for.",
      "To cancel": CANCEL,
      "If the price goes up": PRICE,
      "Renewal reminders": "Apple sends one every 6 months.",
      "14 days to change your mind":
        "In the UK you can also cancel within 14 days of starting the trial or the trial ending, and get your money back from Apple. After a trial, that is less a share for the days you’ve had.",
    });
  });

  it("without the trial, has no trial days and asks for the first period at once", () => {
    const yearly = said("yearly");
    expect(yearly.steps).toEqual([]);
    expect(yearly.facts["Least you pay"]).toBe("£39.99, for the first year.");
    expect(yearly.facts["14 days to change your mind"]).toBe(
      "In the UK you can also cancel within 14 days of subscribing or a yearly renewal, and get your money back from Apple. After a renewal, that is less a share for the days you’ve had."
    );
    const monthly = said("monthly");
    expect(monthly.facts["Least you pay"]).toBe("£6.99, for the first month.");
    expect(monthly.facts["14 days to change your mind"]).toBe(
      "In the UK you can also cancel within 14 days of subscribing, and get your money back from Apple."
    );
    expect(JSON.stringify([yearly, monthly])).not.toMatch(/trial/i);
  });

  it("sends someone who pays on the web to Tropos, not Apple", () => {
    for (const id of ["monthly", "yearly"] as const) {
      const { facts } = said(id, { platform: "web", withTrial: true });
      expect(facts["To cancel"]).toMatch(/^In Tropos: Settings, Account/);
      expect(facts["14 days to change your mind"]).toContain("from us");
      expect(JSON.stringify(facts)).not.toContain("Apple");
    }
  });

  it("says nothing that is only true in the UK beside a price in dollars", () => {
    const dollars = localizePlans({
      monthly: { priceString: "$6.99", price: 6.99, currencyCode: "USD" },
      yearly: { priceString: "$39.99", price: 39.99, currencyCode: "USD" },
    });
    for (const id of ["monthly", "yearly"] as const) {
      const words = said(id, { withTrial: true }, dollars);
      expect(JSON.stringify(words)).not.toMatch(/£|UK|14 days/);
      expect(words.facts).not.toHaveProperty("Renewal reminders");
      expect(words.facts.Renews).toContain("$");
    }
  });

  it("points to the Terms from the 14 days", () => {
    const { facts } = proKeyFacts({
      plan: findPlan(PRO_PLANS, "yearly"),
      platform: "ios",
      withTrial: true,
      now: NOW,
    });
    expect(
      facts.filter((fact) => fact.terms).map((fact) => fact.label)
    ).toEqual(["14 days to change your mind"]);
  });
});

describe("every screen with a button that pays", () => {
  const files = (dir: string): string[] =>
    readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
      const path = join(dir, entry.name);
      if (entry.isDirectory())
        return entry.name === "__tests__" ? [] : files(path);
      return path.endsWith(".tsx") ? [path] : [];
    });

  it("draws the key facts", () => {
    const selling = files("src").filter((path) =>
      /\bstartCheckout\(/.test(readFileSync(path, "utf8"))
    );
    expect(selling.length).toBeGreaterThanOrEqual(3);
    for (const path of selling)
      expect(readFileSync(path, "utf8"), path).toMatch(/<KeyFacts\b/);
  });
});

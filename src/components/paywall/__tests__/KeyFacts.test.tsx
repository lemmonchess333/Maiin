/**
 * KeyFacts: what someone reads before they pay for Pro, as one set. The
 * words are `proKeyFacts`; here, that all of them are on the screen at once
 * and that the link opens the Terms where they describe Pro.
 */
import { describe, expect, it } from "vitest";
import { render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import KeyFacts from "@/components/paywall/KeyFacts";
import { proKeyFacts } from "@/lib/proKeyFacts";
import { findPlan, localizePlans, PRO_PLANS } from "@/lib/proPlans";
import TermsOfService from "@/pages/TermsOfService";

const yearly = findPlan(PRO_PLANS, "yearly");

const show = (withTrial: boolean, plan = yearly) => {
  render(
    <MemoryRouter>
      <KeyFacts plan={plan} platform="ios" withTrial={withTrial} />
    </MemoryRouter>
  );
  return screen.getByRole("region", { name: "Key facts" });
};

describe("KeyFacts", () => {
  it.each([true, false])(
    "shows every fact at once, with nothing to open (trial: %s)",
    (withTrial) => {
      const card = show(withTrial);
      const { steps, facts } = proKeyFacts({
        plan: yearly,
        platform: "ios",
        withTrial,
        now: new Date(),
      });
      for (const { when, what } of steps)
        expect(card).toHaveTextContent(`${when}: ${what}`);
      for (const { label, text } of facts)
        expect(card).toHaveTextContent(`${label}: ${text}`);
      expect(within(card).queryByRole("button")).toBeNull();
      expect(card.querySelector("details")).toBeNull();
    }
  );

  it("draws the trial's days only when there is a trial", () => {
    const card = show(false);
    expect(within(card).queryByRole("list")).toBeNull();
  });

  it("links the 14 days to where the Terms describe Pro", () => {
    const card = show(true);
    const link = within(card).getByRole("link", {
      name: "Details in the Terms",
    });
    const [path, id] = link.getAttribute("href")!.split("#");
    expect(path).toBe("/terms");
    render(
      <MemoryRouter>
        <TermsOfService />
      </MemoryRouter>
    );
    expect(document.getElementById(id)).toHaveTextContent(
      "4. Subscriptions & Payments"
    );
  });

  it("has no link where there is no UK right to explain", () => {
    const [plan] = localizePlans({
      monthly: { priceString: "$6.99", price: 6.99, currencyCode: "USD" },
      yearly: { priceString: "$39.99", price: 39.99, currencyCode: "USD" },
    });
    expect(within(show(true, plan)).queryByRole("link")).toBeNull();
  });
});

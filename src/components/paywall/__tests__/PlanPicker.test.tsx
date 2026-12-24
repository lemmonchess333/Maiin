/**
 * PlanPicker — the plan cards' money: the price as the plans carry it, and
 * what the year comes to a month, worked out from that same price, in its
 * currency.
 *
 * A figure that cannot be written in the plan's currency is left off the
 * card rather than shown in pounds: the cards used to print a pound figure
 * under whatever price the App Store returned.
 */
import { describe, it, expect, vi, afterEach } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import PlanPicker from "../PlanPicker";
import { PRO_PLANS, localizePlans, type ProPlan } from "@/lib/proPlans";

afterEach(cleanup);

function renderPicker(plans: ProPlan[], onSelect = vi.fn()) {
  render(
    <PlanPicker plans={plans} selectedPlan="yearly" onSelect={onSelect} />
  );
  return screen.getAllByRole("radio");
}

/* A tint of the text colour is a grey fill in light, beside a white
   card: the chosen plan read as the one that could not be chosen. */
describe("PlanPicker — the chosen plan", () => {
  it("keeps the card's fill and takes the outline", () => {
    const [yearly, monthly] = renderPicker(PRO_PLANS);
    expect(yearly).toBeChecked();
    expect(yearly).toHaveClass("bg-card", "border-primary", "ring-primary");
    // On the page a card needs no line of its own, as setup's options do not.
    expect(monthly).toHaveClass(
      "bg-card",
      "border-transparent",
      "surface-flat"
    );
    expect(yearly.className).not.toMatch(/bg-primary\//);
    // One radio for the whole app: ticked on the chosen plan, an empty ring
    // on the other.
    expect(yearly.querySelector("svg")).toBeInTheDocument();
    expect(monthly.querySelector("svg")).toBeNull();
  });

  it("supports roving tabIndex and arrow-key navigation across plans", () => {
    const onSelect = vi.fn();
    const [yearly, monthly] = renderPicker(PRO_PLANS, onSelect);
    expect(yearly).toHaveAttribute("tabIndex", "0");
    expect(monthly).toHaveAttribute("tabIndex", "-1");

    yearly.focus();
    fireEvent.keyDown(yearly, { key: "ArrowDown" });
    expect(onSelect).toHaveBeenCalledWith("monthly");
    expect(document.activeElement).toBe(monthly);
  });

  it("renders the saving's pill inline without negative top overlap", () => {
    renderPicker(PRO_PLANS);
    const badge = screen.getByText("Save 63%");
    expect(badge.className).not.toContain("-top-");
    expect(badge.className).not.toContain("absolute");
  });
});

describe("PlanPicker — prices and what the year comes to a month", () => {
  it("the pound plans: the year first, its monthly figure and its saving", () => {
    const [yearly, monthly] = renderPicker(PRO_PLANS);
    expect(monthly.textContent).toContain("£8.99/month");
    // Its price is already a month's, so it says it once.
    expect(monthly.textContent).not.toContain("a month");
    expect(yearly.textContent).toContain("£39.99/year");
    expect(yearly.textContent).toContain("£3.33 a month");
    expect(yearly.textContent).toContain("Save 63%");
  });

  it("a store's plans: the monthly figure in the store's currency", () => {
    const [yearly, monthly] = renderPicker(
      localizePlans({
        monthly: { priceString: "€4.49", price: 4.49, currencyCode: "EUR" },
        yearly: { priceString: "€39.99", price: 39.99, currencyCode: "EUR" },
      })
    );
    expect(yearly.textContent).toContain("€39.99/year");
    expect(yearly.textContent).toMatch(/3[.,]33.*a month/);
    // €4.49 × 12 = €53.88 against €39.99.
    expect(yearly.textContent).toContain("Save 26%");
    expect(`${monthly.textContent}${yearly.textContent}`).not.toContain("£");
  });

  it("leaves the monthly figure off a card it cannot write, and keeps the price", () => {
    const unwritable = PRO_PLANS.map((p) =>
      p.id === "yearly" ? { ...p, currencyCode: "" } : p
    );
    const [yearly] = renderPicker(unwritable);
    expect(yearly.textContent).toContain("£39.99/year");
    expect(yearly.textContent).not.toContain("a month");
  });
});

/**
 * Section 4 of the Terms says how Pro bought on troposfit.com works, on
 * troposfit.com alone and only once the owner has turned its checkout on.
 * The iPhone app draws the same page and must not point at buying on the
 * web, so without the switch not a word of it is there.
 */
import { createRequire } from "node:module";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { WEB_REFUND_DAYS } from "@/lib/webPlanInformation";
import TermsOfService from "@/pages/TermsOfService";

const require = createRequire(import.meta.url);
const web = require("../../../functions/lib/webSubscription.js");

const HEADING = "Pro bought on troposfit.com";
const show = () =>
  render(
    <MemoryRouter>
      <TermsOfService />
    </MemoryRouter>
  );

afterEach(() => {
  cleanup();
  vi.unstubAllEnvs();
});

describe("the Terms on Pro bought on the website", () => {
  it("says nothing of it without the switch, as in the iPhone app", () => {
    for (const value of [undefined, "", "off"]) {
      vi.stubEnv("VITE_WEB_ACCOUNT", value);
      const { container } = show();
      expect(screen.queryByText(HEADING)).toBeNull();
      expect(container.textContent).not.toMatch(/by card|\/account|RevenueCat/);
      cleanup();
    }
  });

  it("says who sells it, the reminders, how to cancel and the refund, as the code does them", () => {
    vi.stubEnv("VITE_WEB_ACCOUNT", "on");
    const { container } = show();
    expect(
      screen.getByRole("heading", { level: 3, name: HEADING })
    ).toBeInTheDocument();
    const text = container.textContent!.replace(/\s+/g, " ");
    expect(text).toContain(`about ${web.EARLY_REMINDER_DAYS} days before`);
    expect(web.LATE_REMINDER_DAYS).toBeGreaterThanOrEqual(7);
    expect(web.LATE_REMINDER_DAYS).toBeLessThanOrEqual(10);
    expect(text).toContain("again 7 to 10 days before");
    expect(text).toContain(
      `within ${WEB_REFUND_DAYS} days of subscribing, and within ${WEB_REFUND_DAYS} days of each yearly renewal`
    );
    expect(
      screen.getByRole("link", { name: "troposfit.com/account" })
    ).toHaveAttribute("href", "/account");
    expect(
      screen.getByRole("link", { name: "the information page" })
    ).toHaveAttribute("href", "/pro/information");
    // Still one numbered list of sections, for the page's contents.
    expect(
      screen.getAllByRole("heading", { level: 2 }).map((h) => h.textContent)
    ).toContain("4. Subscriptions & Payments");
  });
});

/** Account's Pro row: the plan, and when it renews or ends. */
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { formatDayMonth, formatWeekdayDayMonth } from "@/utils/formatters";

let profile: Record<string, unknown> | null = null;
vi.mock("@/lib/auth", () => ({ useAuth: () => ({ profile }) }));
vi.mock("@/lib/subscription", () => ({
  useSubscription: () => ({
    tier: "pro",
    isInTrial: false,
    trialDaysLeft: 0,
    isPro: true,
  }),
}));

import SubscriptionCard from "../SubscriptionCard";

const inDays = (days: number) => new Date(Date.now() + days * 86_400_000);
const show = (record: Record<string, unknown>, over = {}) => {
  const expiresAt = inDays(10).toISOString();
  profile = {
    subscriptionTier: "pro",
    subscriptionExpiresAt: expiresAt,
    revenueCat: {
      entitlementActive: true,
      store: "app_store",
      period: "year",
      willRenew: true,
      expiresAt,
      ...record,
    },
    ...over,
  };
  render(
    <MemoryRouter>
      <SubscriptionCard />
    </MemoryRouter>
  );
};

afterEach(cleanup);

describe("SubscriptionCard", () => {
  it("names the plan and the day it renews", () => {
    show({});
    expect(
      screen.getByText(
        new RegExp(`^Yearly plan · Renews ${formatDayMonth(inDays(10))}`)
      )
    ).toBeInTheDocument();
  });

  it("says how long a cancelled plan lasts", () => {
    show({ willRenew: false, period: "month" });
    expect(
      screen.getByText(
        new RegExp(`^Monthly plan · Pro until ${formatDayMonth(inDays(10))}`)
      )
    ).toBeInTheDocument();
  });

  it("keeps the general line without a store purchase, and the trial's own words", () => {
    show({ store: "promotional" });
    expect(screen.getByText("All Pro features")).toBeInTheDocument();
    cleanup();
    show(
      { periodType: "trial" },
      {
        subscriptionTrial: {
          endsAt: inDays(10).toISOString(),
          willRenew: true,
        },
      }
    );
    expect(
      screen.getByText(`Free until ${formatWeekdayDayMonth(inDays(10))}`)
    ).toBeInTheDocument();
  });
});

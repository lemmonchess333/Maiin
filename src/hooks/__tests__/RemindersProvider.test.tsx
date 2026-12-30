/**
 * What the provider runs once for the whole signed-in app. Each hook has a
 * file of its own; this holds that the provider really mounts the ones
 * nothing else would notice were gone.
 */
import { beforeEach, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";

const sync = vi.fn(async () => true);
const trialReminder = vi.fn();
const priceReport = vi.fn();
vi.mock("@/lib/purchaseProvider", () => ({ syncMissedRenewal: () => sync() }));
vi.mock("@/lib/auth", () => ({
  useAuth: () => ({
    user: { uid: "u1" },
    profile: {
      subscriptionTier: "pro",
      revenueCat: {
        entitlementActive: true,
        willRenew: true,
        store: "app_store",
        expiresAt: new Date(Date.now() - 86_400_000).toISOString(),
      },
    },
  }),
}));
vi.mock("@/hooks/useReminderActivity", () => ({
  useReminderActivity: () => ({
    activity: { dateKey: "2026-10-10", workout: false, meals: [] },
    push: null,
    refreshKey: 0,
  }),
}));
vi.mock("@/hooks/useReminderProgramme", () => ({
  useReminderProgramme: () => ({}),
}));
vi.mock("@/hooks/useMealReminders", () => ({
  useMealRemindersInternal: () => ({}),
}));
vi.mock("@/hooks/useWorkoutReminders", () => ({
  useWorkoutRemindersInternal: () => ({}),
}));
vi.mock("@/hooks/useStreakReminder", () => ({
  useStreakReminderInternal: () => ({}),
}));
vi.mock("@/hooks/useReviewReminder", () => ({
  useReviewReminderInternal: () => ({}),
}));
vi.mock("@/hooks/useTrialReminder", () => ({
  useTrialReminderInternal: () => trialReminder(),
}));
vi.mock("@/hooks/useTrialPriceReport", () => ({
  useTrialPriceReport: () => priceReport(),
}));

import { RemindersProvider } from "../RemindersProvider";

beforeEach(() => {
  vi.clearAllMocks();
});

it("asks after a renewal the server never heard of, and reports a trial’s reminder and price", async () => {
  render(<RemindersProvider>the app</RemindersProvider>);
  expect(screen.getByText("the app")).toBeInTheDocument();
  await waitFor(() => expect(sync).toHaveBeenCalledTimes(1));
  expect(trialReminder).toHaveBeenCalled();
  expect(priceReport).toHaveBeenCalled();
});

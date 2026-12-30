/**
 * The Settings list says what is set, in one line a row: the name, and the
 * value at the right. A value is never a claim the list cannot back, so
 * Notifications reads "On" only when a reminder or a push can arrive, and Shoes counts only the pairs still in use.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { groupText } from "@/test/localeGrouping";

const state = vi.hoisted(() => ({
  permission: "granted" as string,
  streak: false,
  push: {} as Record<string, unknown>,
  shoes: [] as { retired: boolean }[],
  steps: "unavailable" as string,
  profile: {} as Record<string, unknown>,
  isPro: false,
}));
vi.mock("@/lib/notifications", () => ({
  getNotificationPermissionState: () => Promise.resolve(state.permission),
}));
vi.mock("@/hooks/RemindersProvider", () => {
  const off = () => ({ reminders: { enabled: false } });
  return {
    useMealReminders: off,
    useWorkoutReminders: off,
    useStreakReminder: () => ({ prefs: { enabled: state.streak } }),
    useReviewReminder: () => ({ prefs: { enabled: false } }),
  };
});
vi.mock("@/hooks/usePushSettings", () => ({
  usePushSettings: () => ({
    consent: { enabled: false, badge: false, challenges: false, ...state.push },
    loading: false,
    failed: false,
  }),
}));
vi.mock("@/hooks/useShoes", () => ({
  useShoes: () => ({ shoes: state.shoes, loading: false, error: null }),
}));
vi.mock("@/hooks/useSteps", () => ({
  useSteps: () => ({ status: state.steps, pending: false }),
}));
vi.mock("@/lib/auth", () => ({
  useAuth: () => ({
    user: { uid: "u1", email: "runner@tropos.test" },
    profile: { uid: "u1", displayName: "Runner", ...state.profile },
  }),
}));
vi.mock("@/lib/subscription", () => ({
  useSubscription: () => ({
    isInTrial: false,
    trialDaysLeft: 0,
    tier: state.isPro ? "pro" : "free",
    isPro: state.isPro,
  }),
}));
vi.mock("@/components/settings/SettingsAvatar", () => ({
  default: () => null,
}));
vi.mock("@/components/settings/SettingsOfflineBanner", () => ({
  default: () => null,
}));
vi.mock("@/lib/haptic", () => ({ haptic: vi.fn() }));

import SettingsIndex from "../SettingsIndex";
import { NOTIFICATION_CATEGORIES } from "@/lib/notificationPreferences";

// Vite defines this at build time; the unit suite does not.
vi.stubGlobal("__APP_VERSION__", "0.0.0-test");

function renderList() {
  render(
    <MemoryRouter initialEntries={["/settings"]}>
      <SettingsIndex />
    </MemoryRouter>
  );
}
const row = (name: RegExp) =>
  screen.findByRole("link", { name }, { timeout: 5000 });

beforeEach(() => {
  Object.assign(state, {
    permission: "granted",
    streak: false,
    push: {},
    shoes: [],
    steps: "unavailable",
    profile: {},
    isPro: false,
  });
});
afterEach(cleanup);

describe("the Settings list's values", () => {
  it("says Notifications are on only when a reminder can arrive", async () => {
    state.streak = true;
    renderList();
    expect(await row(/^NotificationsOn$/)).toBeInTheDocument();
    cleanup();

    state.permission = "denied";
    renderList();
    expect(await row(/^NotificationsOff$/)).toBeInTheDocument();
  });

  it("counts push, which carries props, comments and results", async () => {
    // Someone who turned on the monthly challenges alone.
    state.push = { enabled: true, challenges: true };
    renderList();
    expect(await row(/^NotificationsOn$/)).toBeInTheDocument();
    cleanup();

    // Push on with every kind it carries off: nothing arrives.
    state.push = { enabled: true };
    state.profile = {
      notificationPreferences: Object.fromEntries(
        NOTIFICATION_CATEGORIES.map((kind) => [kind, false])
      ),
    };
    renderList();
    expect(await row(/^NotificationsOff$/)).toBeInTheDocument();
  });

  it("says what a new account has not set up", async () => {
    renderList();
    expect(await row(/^Lift planNot set up$/)).toBeInTheDocument();
    expect(await row(/^Run planNot set up$/)).toBeInTheDocument();
    expect(await row(/^NutritionNot set up$/)).toBeInTheDocument();
    expect(await row(/^ShoesNone$/)).toBeInTheDocument();
    expect(await row(/^Apple HealthOn iPhone$/)).toBeInTheDocument();
  });

  it("names the calorie target in use, the learned one for Pro alone", async () => {
    state.profile = {
      targetCalories: 2300,
      adaptiveCapState: {
        // Stored before learned targets were floored.
        lastApplied: 1000,
        lastAppliedAt: "2026-05-01T00:00:00.000Z",
      },
    };
    const kcal = (n: number) => new RegExp(`^Nutrition${groupText(n)} kcal$`);
    renderList();
    expect(await row(kcal(2300))).toBeInTheDocument();
    cleanup();
    state.isPro = true;
    renderList();
    expect(await row(kcal(1200))).toBeInTheDocument();
  });

  /* Absent is on, as the rules read it: a new account approves its followers. */
  it("says who can follow", async () => {
    renderList();
    expect(await row(/^Social & privacyApproved only$/)).toBeInTheDocument();
    cleanup();
    state.profile = { approveFollowers: false };
    renderList();
    expect(await row(/^Social & privacyOpen to all$/)).toBeInTheDocument();
  });

  it("counts the pairs in use, not the retired ones", async () => {
    state.shoes = [{ retired: false }, { retired: true }];
    renderList();
    expect(await row(/^Shoes1 pair$/)).toBeInTheDocument();
  });

  it("gives each row one line", () => {
    renderList();
    for (const item of screen.getAllByRole("listitem"))
      expect(item.querySelector(".text-xs")).toBeNull();
  });
});

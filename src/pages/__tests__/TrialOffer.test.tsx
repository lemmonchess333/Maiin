/**
 * The trial offer that ends setup (Biz1 call 3, A6 call 2): one screen,
 * every way off it goes Home, one trial per account, and on the web build
 * the same screen with nothing to buy. Pins the names the journeys find it
 * by (`TRIAL_OFFER`).
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import {
  render,
  screen,
  fireEvent,
  cleanup,
  waitFor,
} from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { PRO_PLANS } from "@/lib/proPlans";

const h = vi.hoisted(() => ({
  profile: {} as Record<string, unknown>,
  onSale: false,
  ios: false,
  plans: null as unknown,
  startCheckout: vi.fn(),
  restore: vi.fn(),
}));

vi.mock("@/lib/auth", () => ({
  useAuth: () => ({
    user: { uid: "trial-uid", email: "t@example.com" },
    profile: h.profile,
  }),
}));
vi.mock("@/lib/purchaseProvider", () => ({
  canSellInThisBuild: () => h.onSale,
  isNativeIOS: () => h.ios,
  restorePurchases: () => h.restore(),
}));
vi.mock("@/hooks/useProPlanPrices", () => ({
  useProPlanPrices: () => ({ plans: h.plans, failed: false, retry: vi.fn() }),
}));
vi.mock("@/hooks/useStoreTrialEligibility", async (importOriginal) => ({
  ...(await importOriginal<
    typeof import("@/hooks/useStoreTrialEligibility")
  >()),
  useStoreTrialEligibility: () => null,
}));
vi.mock("@/hooks/useProCheckout", () => ({
  useProCheckout: () => ({
    loading: false,
    error: null,
    notice: null,
    startCheckout: h.startCheckout,
    requiresSignIn: false,
  }),
}));
vi.mock("@/lib/lifecycleAnalytics", () => ({ track: vi.fn() }));
vi.mock("@/lib/paywallAnalytics", () => ({ track: vi.fn() }));
vi.mock("@/lib/toast", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

import TrialOffer from "../TrialOffer";
import { track } from "@/lib/lifecycleAnalytics";
import { toast } from "@/lib/toast";
import { TRIAL_OFFER } from "@/test/journeyScreens";
import { PRO_FROM_DAY_ONE } from "@/components/paywall/proIncludesCopy";

function Where() {
  return <output aria-label="Current route">{useLocation().pathname}</output>;
}

const show = () =>
  render(
    <MemoryRouter initialEntries={["/trial-offer"]}>
      <Routes>
        <Route path="/trial-offer" element={<TrialOffer />} />
        <Route path="/" element={<p>Home</p>} />
      </Routes>
      <Where />
    </MemoryRouter>
  );

const atHome = () =>
  waitFor(() =>
    expect(screen.getByLabelText("Current route")).toHaveTextContent(/^\/$/)
  );

/** The iPhone build, with the App Store's plans in. */
function phone() {
  h.onSale = true;
  h.ios = true;
  h.plans = PRO_PLANS;
}

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  sessionStorage.clear();
  window.scrollTo = vi.fn();
  h.profile = {};
  h.onSale = false;
  h.ios = false;
  h.plans = PRO_PLANS;
});
afterEach(cleanup);

describe("the trial offer at the end of setup", () => {
  it("names what Pro does from the first day, and the trial", () => {
    phone();
    show();
    expect(screen.getByText(TRIAL_OFFER.kicker)).toBeInTheDocument();
    expect(
      screen.getByRole("heading", { name: "Try Pro free for 7 days" })
    ).toBeInTheDocument();
    for (const line of PRO_FROM_DAY_ONE)
      expect(screen.getByText(line)).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Start free trial" })
    ).toBeInTheDocument();
    // The price and its period sit under the button (Guideline 3.1.2).
    expect(
      screen.getByText("7 days free, then £39.99 a year.")
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Restore" })).toBeInTheDocument();
  });

  it("shows the product beside its words: a meal photo being read", () => {
    phone();
    show();
    const tile = screen.getByRole("img", {
      name: /^Sample: a meal photo of .+, read by Pro as \d+ kcal/,
    });
    const list = screen.getByRole("list", {
      name: "What Pro adds from your first day",
    });
    // One row: the photo, then the list, the photo as tall as the list.
    expect(tile.parentElement).toBe(list.parentElement);
    expect(tile.parentElement).toHaveClass("flex", "items-stretch");
    expect(
      tile.compareDocumentPosition(list) & Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy();
    // Where large text leaves the list no room, the photo gives way.
    expect(tile.className).toMatch(/@max-\[16em\]:hidden/);
    expect(tile.parentElement!.parentElement).toHaveClass("@container");
  });

  it("Not now goes Home", async () => {
    phone();
    show();
    fireEvent.click(screen.getByRole("button", { name: TRIAL_OFFER.notNow }));
    await atHome();
    expect(h.startCheckout).not.toHaveBeenCalled();
  });

  it("goes Home when the trial is started", async () => {
    phone();
    h.startCheckout.mockResolvedValue({ kind: "bought" });
    show();
    fireEvent.click(screen.getByRole("button", { name: "Start free trial" }));
    await atHome();
    expect(h.startCheckout).toHaveBeenCalledWith("yearly", {
      source: "onboarding",
      entryPoint: "upgrade",
      withTrial: true,
      fromTrialOffer: true,
    });
  });

  it.each([
    ["the store's sheet is closed", { kind: "cancelled" }],
    [
      "the purchase fails",
      { kind: "failed", message: "Couldn’t start checkout. Try again." },
    ],
  ])(
    "stays on the offer when %s so the person can switch plans or retry, with Not now enabled",
    async (_, outcome) => {
      phone();
      h.startCheckout.mockResolvedValue(outcome);
      show();
      fireEvent.click(screen.getByRole("button", { name: "Start free trial" }));
      await vi.waitFor(() => expect(h.startCheckout).toHaveBeenCalled());
      expect(screen.queryByTestId("home")).toBeNull();
      expect(
        screen.getByRole("button", { name: TRIAL_OFFER.notNow })
      ).toBeEnabled();
      fireEvent.click(screen.getByRole("button", { name: TRIAL_OFFER.notNow }));
      await atHome();
    }
  );

  it.each([
    ["half", "Your full half marathon plan beyond week 1"],
    ["marathon", "Your full marathon plan beyond week 1"],
    ["50k", "Your full 50K plan beyond week 1"],
    ["50mi", "Your full 50-mile race plan beyond week 1"],
    ["100k", "Your full 100K plan beyond week 1"],
  ] as const)(
    "adds the runner's %s race plan beyond week 1",
    (distance, expected) => {
      phone();
      h.profile = { ...h.profile, raceGoal: { distance } };
      show();
      expect(screen.getByText(expected)).toBeInTheDocument();
    }
  );

  it("a purchase waiting on approval goes Home and says so", async () => {
    phone();
    h.startCheckout.mockResolvedValue({ kind: "pending", pending: "approval" });
    show();
    fireEvent.click(screen.getByRole("button", { name: "Start free trial" }));
    await atHome();
    expect(toast.success).toHaveBeenCalledWith(
      expect.stringContaining("waiting for approval")
    );
  });

  it("on the web build, renders with nothing to buy, and Not now still goes Home", async () => {
    show();
    // Nothing on sale, so no trial is promised.
    expect(
      screen.getByRole("heading", { name: "Add Pro to your plan" })
    ).toBeInTheDocument();
    expect(
      screen.getByText(/Pro isn’t on sale in this version yet/)
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Start free trial" })
    ).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: TRIAL_OFFER.notNow }));
    await atHome();
  });

  it("with the website's checkout, sends its return on Home and stays while it has the window", async () => {
    h.onSale = true;
    h.startCheckout.mockResolvedValue({ kind: "redirected", url: "https://x" });
    show();
    fireEvent.click(screen.getByRole("button", { name: "Start free trial" }));
    await waitFor(() => expect(h.startCheckout).toHaveBeenCalled());
    expect(h.startCheckout.mock.calls[0][1]).toMatchObject({
      fromTrialOffer: true,
    });
    // The window has gone to the checkout: nothing more here.
    expect(screen.getByLabelText("Current route")).toHaveTextContent(
      "/trial-offer"
    );
  });

  /* The note that sends the website checkout's return Home is that one
     checkout's: on screen again, the offer has none away. */
  describe("the website checkout's note", () => {
    const NOTE = "tropos.trialOffer.webCheckout.trial-uid";

    it("goes when the offer is opened again", () => {
      sessionStorage.setItem(NOTE, "1");
      show();
      expect(screen.getByText(TRIAL_OFFER.kicker)).toBeInTheDocument();
      expect(sessionStorage.getItem(NOTE)).toBeNull();
    });

    it("goes when Back from the checkout restores the offer as it was", () => {
      show();
      // The checkout has the window, and the page is kept as it was.
      sessionStorage.setItem(NOTE, "1");
      window.dispatchEvent(
        Object.assign(new Event("pageshow"), { persisted: false })
      );
      expect(sessionStorage.getItem(NOTE)).toBe("1");
      window.dispatchEvent(
        Object.assign(new Event("pageshow"), { persisted: true })
      );
      expect(sessionStorage.getItem(NOTE)).toBeNull();
    });

    it("goes when the offer is left in the app", async () => {
      show();
      sessionStorage.setItem(NOTE, "1");
      fireEvent.click(screen.getByRole("button", { name: TRIAL_OFFER.notNow }));
      await atHome();
      expect(sessionStorage.getItem(NOTE)).toBeNull();
    });
  });

  it("one trial per account: an account that has had one goes Home unshown", async () => {
    h.profile = { hasUsedTrial: true };
    show();
    await atHome();
    expect(screen.queryByText(TRIAL_OFFER.kicker)).toBeNull();
    expect(track).not.toHaveBeenCalledWith("trial_offer_viewed");
  });

  it("a Pro account goes Home unshown", async () => {
    h.profile = { subscriptionTier: "pro" };
    show();
    await atHome();
  });

  it("sends trial_offer_viewed once for the account", () => {
    show();
    cleanup();
    show();
    expect(
      vi.mocked(track).mock.calls.filter(([e]) => e === "trial_offer_viewed")
    ).toHaveLength(1);
  });

  it("disables and deduplicates Restore while in flight and shows an error toast on rejection", async () => {
    phone();
    let rejectRestore!: (err: Error) => void;
    h.restore.mockImplementation(
      () =>
        new Promise((_, reject) => {
          rejectRestore = reject;
        })
    );
    show();
    const restoreBtn = screen.getByRole("button", { name: "Restore" });
    fireEvent.click(restoreBtn);
    fireEvent.click(restoreBtn);

    expect(screen.getByRole("button", { name: "Restoring…" })).toBeDisabled();
    await waitFor(() => expect(h.restore).toHaveBeenCalledTimes(1));

    rejectRestore(new Error("store unavailable"));
    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith(
        "Couldn’t restore purchases. Try again."
      )
    );
    expect(screen.getByRole("button", { name: "Restore" })).toBeEnabled();
  });
});

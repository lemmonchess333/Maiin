/**
 * ProModal — paywall behaviour tests.
 *
 * Pins the conversion-critical contract after the unification:
 *   - Renders visible copy (no white-on-white regression)
 *   - Plan tiles are a proper radiogroup with role=radio + aria-checked
 *   - Default-selected plan is the recommended plan (yearly)
 *   - initialPlan="monthly" opens with Monthly pre-selected
 *   - Tapping a tile updates aria-checked AND the CTA copy AND the
 *     disclosure copy
 *   - Checkout receives the selected plan (test-pinned both for
 *     the default and after a tile switch)
 *   - featureKey="adaptive_tdee" renders the registry's title
 *   - The trial CTA has its post-trial price directly beneath it, and the
 *     timeline names it (App Store Guideline 3.1.2)
 *   - No "unlimited" claim: Pro's photo scans are capped server-side
 *   - Restore-purchases is hidden on web, shown on native iOS
 *   - Checkout failure surfaces an inline role="alert" above the CTA
 *   - Close button has an accessible name and fires onClose
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import {
  render,
  screen,
  fireEvent,
  cleanup,
  waitFor,
  within,
} from "@testing-library/react";
import { addDays } from "date-fns";
import { MemoryRouter } from "react-router-dom";
import { DAILY_AI_LIMITS } from "@/lib/subscription";
import { formatWeekdayDayMonth } from "@/utils/formatters";

// Sub1a P1 — tests below vary `profile.hasUsedTrial` to exercise the
// trial vs no-trial CTA paths. The hoisted ref pattern (mirroring
// purchaseMock below) lets each test override the profile shape via
// authProfileMock.mockReturnValueOnce(...).
const authProfileMock = vi.fn<() => Record<string, unknown> | null>(() => null);
let signedIn = true;

vi.mock("@/lib/auth", () => ({
  useAuth: () => ({
    user: signedIn ? { uid: "test-uid", email: "test@example.com" } : null,
    profile: authProfileMock(),
    loading: false,
  }),
  useUid: () =>
    ({
      user: { uid: "test-uid", email: "test@example.com" },
      profile: authProfileMock(),
      loading: false,
    }).user?.uid ?? null,
}));

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const purchaseMock = vi.fn();
const restoreMock = vi.fn();
const isNativeIOSMock = vi.fn();
const canSellMock = vi.fn();

vi.mock("@/lib/purchaseProvider", () => ({
  purchase: (...args: unknown[]) => purchaseMock(...args),
  restorePurchases: (...args: unknown[]) => restoreMock(...args),
  isNativeIOS: () => isNativeIOSMock(),
  canSellInThisBuild: () => canSellMock(),
}));

// The App Store's answer on the trial: none on the web (null), and what a
// test says on the iPhone. `offersTrial` stays real.
const storeTrialMock = vi.fn<
  () => Record<
    "monthly" | "yearly",
    "eligible" | "ineligible" | "unknown"
  > | null
>(() => null);
vi.mock("@/hooks/useStoreTrialEligibility", async (importOriginal) => ({
  ...(await importOriginal<
    typeof import("@/hooks/useStoreTrialEligibility")
  >()),
  useStoreTrialEligibility: () => storeTrialMock(),
}));

// The person's own numbers, which the hook reads from Firestore.
vi.mock("@/hooks/useProExamples", async () => {
  const { NO_EXAMPLES } =
    await vi.importActual<typeof import("@/lib/proExamples")>(
      "@/lib/proExamples"
    );
  return { useProExamples: () => NO_EXAMPLES };
});

import ProModal from "../ProModal";
import { nothingScrolledTo } from "@/test/onScreen";
import { FREE_KEEPS } from "@/components/paywall/proIncludesCopy";
import { toast } from "sonner";
import { PENDING_MESSAGE } from "@/lib/checkoutFlow";

function renderModal(props: Parameters<typeof ProModal>[0]) {
  return render(
    <MemoryRouter initialEntries={["/upgrade"]}>
      <ProModal {...props} />
    </MemoryRouter>
  );
}

beforeEach(() => {
  purchaseMock.mockReset();
  restoreMock.mockReset();
  isNativeIOSMock.mockReset();
  authProfileMock.mockReset();
  // Default: web (most common case), in a build with the store.
  isNativeIOSMock.mockReturnValue(false);
  canSellMock.mockReset();
  canSellMock.mockReturnValue(true);
  // Sub1a P1 — default profile to a post-trial user so the
  // plan-priced "Start Pro · £X" CTA is the rendered baseline.
  // Pre-#P1 tests in this file all expect the priced CTA. Trial-
  // eligibility cycles explicitly set `hasUsedTrial: false` or
  // `null` to cover the trial path.
  authProfileMock.mockReturnValue({ hasUsedTrial: true });
  storeTrialMock.mockReturnValue(null);
});

afterEach(cleanup);

describe("ProModal — visible copy (no white-on-white regression)", () => {
  it("renders the visible hero title with text-foreground (not text-white)", () => {
    // The title appears twice in the rendered DOM: as the sr-only
    // Drawer.Title and as the visible h2 hero. Target the visible one by
    // filtering to the non-sr-only heading.
    renderModal({ onClose: () => {} });
    const headings = screen.getAllByRole("heading", {
      name: "Your calorie target, kept up to date",
    });
    const visible = headings.find((h) => !h.className.includes("sr-only"));
    expect(visible).toBeTruthy();
    expect(visible!.className).toContain("text-foreground");
    expect(visible!.className).not.toContain("text-white");
  });

  it("names the other jobs, a picture and a line each", () => {
    renderModal({ onClose: () => {} });
    const rows = within(
      screen.getByRole("list", { name: "Also in Pro" })
    ).getAllByRole("listitem");
    expect(rows.map((row) => row.querySelector("p")?.textContent)).toEqual([
      "Log a meal from a photo",
      "Charts beyond 3 months",
      "Readiness from your sleep",
      "Predicted race times",
      "Race your best run, live",
      "Long race plans",
    ]);
    // Free since Sub2 and 24 December 2026, so never sold.
    expect(screen.queryByText(/insights/i)).toBeNull();
    expect(screen.queryByText(/paces/i)).toBeNull();
  });

  it("states Pro's daily allowance rather than promising unlimited reads", () => {
    // The server stops Pro at DAILY_AI_LIMITS.pro reads a day, so "Unlimited" was a claim the product does not keep.
    const { container } = renderModal({ onClose: () => {} });
    expect(
      screen.getByText(
        `A photo, a label or your own words, up to ${DAILY_AI_LIMITS.pro} a day.`
      )
    ).toBeInTheDocument();
    expect(container.ownerDocument.body.textContent).not.toMatch(/unlimited/i);
  });
});

describe("ProModal — plan radiogroup", () => {
  it("renders the plan radiogroup with both plans", () => {
    renderModal({ onClose: () => {} });
    const group = screen.getByRole("radiogroup", { name: /billing plan/i });
    expect(group).toBeTruthy();
    const radios = screen.getAllByRole("radio");
    expect(radios).toHaveLength(2);
  });

  it("yearly is selected by default (recommended plan)", () => {
    renderModal({ onClose: () => {} });
    const radios = screen.getAllByRole("radio");
    const yearly = radios.find((r) => r.textContent?.includes("Yearly"));
    const monthly = radios.find((r) => r.textContent?.includes("Monthly"));
    expect(yearly?.getAttribute("aria-checked")).toBe("true");
    expect(monthly?.getAttribute("aria-checked")).toBe("false");
  });

  it("tapping Monthly updates aria-checked", () => {
    renderModal({ onClose: () => {} });
    const radios = screen.getAllByRole("radio");
    const monthly = radios.find((r) => r.textContent?.includes("Monthly"))!;
    fireEvent.click(monthly);
    expect(monthly.getAttribute("aria-checked")).toBe("true");
    const yearly = radios.find((r) => r.textContent?.includes("Yearly"))!;
    expect(yearly.getAttribute("aria-checked")).toBe("false");
  });

  it("CTA copy updates to reflect the selected plan's price", () => {
    renderModal({ onClose: () => {} });
    expect(screen.getByText("Start Pro · £39.99/yr")).toBeTruthy();
    const radios = screen.getAllByRole("radio");
    const monthly = radios.find((r) => r.textContent?.includes("Monthly"))!;
    fireEvent.click(monthly);
    expect(screen.getByText("Start Pro · £6.99/mo")).toBeTruthy();
  });

  it("draws checkout as the app's primary button, not a gradient", () => {
    renderModal({ onClose: () => {} });
    const cta = screen.getByRole("button", { name: "Start Pro · £39.99/yr" });
    // It was a purple-to-teal gradient (2026-09-29).
    // The app's filled button is the text colour (DS10).
    expect(cta.className).toContain("bg-foreground");
    expect(cta.getAttribute("style") ?? "").not.toMatch(/gradient/);
  });

  it("disclosure copy updates to reflect the selected plan's price and period", () => {
    renderModal({ onClose: () => {} });
    const keyFacts = screen.getByRole("region", { name: "Key facts" });
    expect(screen.getByText("£39.99 a year.")).toBeTruthy();
    expect(keyFacts).toHaveTextContent("Renews: £39.99 every year until");
    const radios = screen.getAllByRole("radio");
    const monthly = radios.find((r) => r.textContent?.includes("Monthly"))!;
    fireEvent.click(monthly);
    expect(screen.getByText("£6.99 a month.")).toBeTruthy();
    expect(keyFacts).toHaveTextContent("Renews: £6.99 every month until");
  });
});

describe("ProModal — initialPlan", () => {
  it("opens with Monthly pre-selected when initialPlan='monthly'", () => {
    renderModal({ onClose: () => {}, initialPlan: "monthly" });
    const radios = screen.getAllByRole("radio");
    const monthly = radios.find((r) => r.textContent?.includes("Monthly"));
    const yearly = radios.find((r) => r.textContent?.includes("Yearly"));
    expect(monthly?.getAttribute("aria-checked")).toBe("true");
    expect(yearly?.getAttribute("aria-checked")).toBe("false");
    expect(screen.getByText("Start Pro · £6.99/mo")).toBeTruthy();
  });

  it("opens with Yearly pre-selected when initialPlan='yearly'", () => {
    renderModal({ onClose: () => {}, initialPlan: "yearly" });
    const radios = screen.getAllByRole("radio");
    const yearly = radios.find((r) => r.textContent?.includes("Yearly"));
    expect(yearly?.getAttribute("aria-checked")).toBe("true");
  });

  it("falls back to DEFAULT_PLAN (yearly) when initialPlan is omitted", () => {
    renderModal({ onClose: () => {} });
    expect(screen.getByText("Start Pro · £39.99/yr")).toBeTruthy();
  });
});

describe("ProModal — feature-specific hero", () => {
  it("the AI-food gate shows the product, not a blurred stand-in", () => {
    renderModal({ onClose: vi.fn(), featureKey: "ai_food_logging" });
    const frame = screen.getByRole("img", { name: /^Sample: a meal photo/ });
    expect(frame).toBeInTheDocument();
    expect(screen.queryByText("Detected: Chicken & rice bowl")).toBeNull();
  });

  it.each([
    ["adaptive_tdee", "Sample: A target that moved"],
    ["adaptive_macros", "Sample: Same calories, two kinds of day"],
  ] as const)("the %s gate opens on its own picture", (featureKey, name) => {
    // Somebody whose macros would move, as the gate's own condition asks.
    authProfileMock.mockReturnValue({
      hasUsedTrial: true,
      primaryGoal: "general_fitness",
      weightKg: 75,
      targetCalories: 2600,
      targetProtein: 140,
    });
    renderModal({ onClose: vi.fn(), featureKey });
    expect(screen.getByRole("region", { name })).toBeInTheDocument();
    expect(
      screen.queryByRole("img", { name: /^Sample: a meal photo/ })
    ).toBeNull();
  });

  it("a job this person would get nothing from gives its title up with its place", () => {
    // No fat to move, so the macros are left out and the next job leads.
    authProfileMock.mockReturnValue({
      hasUsedTrial: true,
      primaryGoal: "lose_fat",
      weightKg: 85,
      targetCalories: 1500,
      targetProtein: 170,
    });
    renderModal({ onClose: vi.fn(), featureKey: "adaptive_macros" });
    expect(screen.queryByRole("heading", { name: /macros/i })).toBeNull();
    expect(
      screen.getAllByRole("heading", {
        name: "Your calorie target, kept up to date",
      }).length
    ).toBeGreaterThan(0);
  });

  it("stops what scrolls below the close button at every size", () => {
    renderModal({ onClose: vi.fn() });
    // The button is 0.5rem down and 2.75rem tall: 3.25rem, `min-h-13`.
    const header = screen.getByRole("button", {
      name: "Close upgrade modal",
    }).parentElement!;
    expect(header).toHaveClass("min-h-13");
  });

  it("renders the registry's title for featureKey='adaptive_tdee'", () => {
    renderModal({ onClose: () => {}, featureKey: "adaptive_tdee" });
    // Visible hero h2 should match the registry's `title` value —
    // pre-unification this used to silently fall back to the generic
    // "Upgrade to Pro" hero because the lookup key didn't match.
    const headings = screen.getAllByRole("heading", {
      name: "A calorie target that adapts is part of Pro",
    });
    const visible = headings.find((h) => !h.className.includes("sr-only"));
    expect(visible).toBeTruthy();
  });

  // Sub2 (Pro scope shrinkage): performance_engine + advanced_insights
  // removed from the registry. PI + insights are free for everyone;
  // a featureKey value of those strings would now fail at compile
  // time. The remaining Pro keys (adaptive_tdee covered above) carry
  // the registry-title contract.
});

describe("ProModal — checkout", () => {
  it("calls purchase() with the currently-selected plan on CTA tap", async () => {
    purchaseMock.mockResolvedValueOnce({ kind: "bought" });
    renderModal({ onClose: () => {} });
    fireEvent.click(screen.getByRole("button", { name: /Start Pro/ }));
    await waitFor(() => {
      expect(purchaseMock).toHaveBeenCalledTimes(1);
    });
    // First arg is plan id; remaining args carry uid, email, options.
    expect(purchaseMock.mock.calls[0][0]).toBe("yearly");
    expect(purchaseMock.mock.calls[0][1]).toBe("test-uid");
  });

  it("calls purchase() with monthly after the user switches plan", async () => {
    purchaseMock.mockResolvedValueOnce({ kind: "bought" });
    renderModal({ onClose: () => {} });
    const radios = screen.getAllByRole("radio");
    fireEvent.click(radios.find((r) => r.textContent?.includes("Monthly"))!);
    fireEvent.click(screen.getByRole("button", { name: /Start Pro/ }));
    await waitFor(() => {
      expect(purchaseMock).toHaveBeenCalledTimes(1);
    });
    expect(purchaseMock.mock.calls[0][0]).toBe("monthly");
  });

  it("surfaces an inline error when purchase() fails", async () => {
    purchaseMock.mockResolvedValueOnce({
      kind: "failed",
      message: "Card declined.",
    });
    renderModal({ onClose: () => {} });
    fireEvent.click(screen.getByRole("button", { name: /Start Pro/ }));
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("Card declined.");
  });

  it("a purchase the store took shows a note, not an error", async () => {
    purchaseMock.mockResolvedValueOnce({
      kind: "pending",
      pending: "entitlement",
    });
    renderModal({ onClose: () => {} });
    fireEvent.click(screen.getByRole("button", { name: /Start Pro/ }));
    const note = await screen.findByText(/The App Store has your purchase\./);
    expect(note.getAttribute("role")).toBe("status");
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("closes the modal as soon as a native purchase completes", async () => {
    purchaseMock.mockResolvedValueOnce({ kind: "bought" });
    const onClose = vi.fn();
    renderModal({ onClose });
    fireEvent.click(screen.getByRole("button", { name: /Start Pro/ }));
    await waitFor(() => {
      expect(onClose).toHaveBeenCalledTimes(1);
    });
  });

  it("closes the modal after Restore purchases succeeds on iOS", async () => {
    isNativeIOSMock.mockReturnValue(true);
    restoreMock.mockResolvedValueOnce({ success: true });
    const onClose = vi.fn();
    renderModal({ onClose });
    fireEvent.click(screen.getByRole("button", { name: "Restore purchases" }));
    await waitFor(() => {
      expect(onClose).toHaveBeenCalledTimes(1);
    });
  });

  it("keeps on the sheet where Pro is, when Restore finds it on another account", async () => {
    isNativeIOSMock.mockReturnValue(true);
    restoreMock.mockResolvedValueOnce({
      success: false,
      error: PENDING_MESSAGE["other-account"],
      otherAccount: true,
    });
    const onClose = vi.fn();
    renderModal({ onClose });
    fireEvent.click(screen.getByRole("button", { name: "Restore purchases" }));
    expect(
      await screen.findByText(PENDING_MESSAGE["other-account"])
    ).toHaveAttribute("role", "status");
    expect(toast.error).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
  });

  it("closes the modal if subscription turns Pro while it is open", async () => {
    authProfileMock.mockReturnValue({
      hasUsedTrial: true,
      subscriptionTier: "free",
    });
    const onClose = vi.fn();
    const { rerender } = renderModal({ onClose });
    expect(onClose).not.toHaveBeenCalled();

    authProfileMock.mockReturnValue({
      hasUsedTrial: true,
      subscriptionTier: "pro",
    });
    rerender(
      <MemoryRouter initialEntries={["/upgrade"]}>
        <ProModal onClose={onClose} />
      </MemoryRouter>
    );
    await waitFor(() => {
      expect(onClose).toHaveBeenCalledTimes(1);
    });
  });
});

describe("ProModal — Sub1a P1 trial CTA", () => {
  it("Cycle 5 (tracer): free user with hasUsedTrial=false sees 'Start free trial' CTA", () => {
    authProfileMock.mockReturnValue({ hasUsedTrial: false });
    renderModal({ onClose: () => {} });
    expect(
      screen.getByRole("button", { name: /Start free trial/ })
    ).toBeTruthy();
  });

  it("goes to the key facts before it buys, while they are below the fold", async () => {
    Element.prototype.scrollIntoView = vi.fn();
    nothingScrolledTo();
    try {
      authProfileMock.mockReturnValue({ hasUsedTrial: false });
      purchaseMock.mockResolvedValue({ kind: "cancelled" });
      renderModal({ onClose: () => {} });
      fireEvent.click(screen.getByRole("button", { name: "Continue" }));
      expect(screen.getByRole("heading", { name: "Key facts" })).toHaveFocus();
      expect(purchaseMock).not.toHaveBeenCalled();

      fireEvent.click(screen.getByRole("button", { name: "Start free trial" }));
      await waitFor(() => expect(purchaseMock).toHaveBeenCalledTimes(1));
    } finally {
      vi.unstubAllGlobals();
      Reflect.deleteProperty(Element.prototype, "scrollIntoView");
    }
  });

  it("signing in buys nothing, so it does not wait for the key facts", () => {
    nothingScrolledTo();
    signedIn = false;
    try {
      renderModal({ onClose: () => {} });
      expect(
        screen.getByRole("button", { name: "Sign in to start Pro" })
      ).toBeEnabled();
      expect(screen.queryByRole("button", { name: "Continue" })).toBeNull();
    } finally {
      signedIn = true;
      vi.unstubAllGlobals();
    }
  });

  it("the trial CTA has its price directly beneath it, as a label, not small print", () => {
    // Guideline 3.1.2: the amount billed at least as prominent as the
    // trial. The button names no price, so the next thing under it does.
    authProfileMock.mockReturnValue({ hasUsedTrial: false });
    renderModal({ onClose: () => {} });
    const cta = screen.getByRole("button", {
      name: "Start free trial",
    });
    const beneath = cta.nextElementSibling as HTMLElement;
    expect(beneath.textContent).toBe("7 days free, then £39.99 a year.");
    // The button label's own size and weight, in the text colour.
    for (const cls of ["text-base", "font-semibold"]) {
      expect(cta.className).toContain(cls);
      expect(beneath.className).toContain(cls);
    }
    expect(beneath.className).toContain("text-foreground");

    fireEvent.click(
      screen
        .getAllByRole("radio")
        .find((r) => r.textContent?.includes("Monthly"))!
    );
    expect(
      (
        screen.getByRole("button", { name: "Start free trial" })
          .nextElementSibling as HTMLElement
      ).textContent
    ).toBe("7 days free, then £6.99 a month.");
  });

  it("the trial's last step names what is then charged, and when", () => {
    authProfileMock.mockReturnValue({ hasUsedTrial: false });
    renderModal({ onClose: () => {} });
    const timeline = screen.getByRole("list", {
      name: "How your free trial works",
    });
    const day = formatWeekdayDayMonth(addDays(new Date(), 7));
    expect(timeline.textContent).toContain(
      `${day}: First payment, £39.99, unless you’ve cancelled.`
    );
  });

  it("the last day to cancel is the day before the trial ends", () => {
    // The App Store needs a trial cancelled at least 24 hours before it
    // ends, so "any time before then" was untrue on iPhone (Sub1).
    authProfileMock.mockReturnValue({ hasUsedTrial: false });
    renderModal({ onClose: () => {} });
    const steps = within(
      screen.getByRole("list", { name: "How your free trial works" })
    )
      .getAllByRole("listitem")
      .map((li) => li.textContent);
    expect(steps).toEqual([
      expect.stringMatching(/^Today: /),
      expect.stringMatching(/: We email you a reminder\.$/),
      `${formatWeekdayDayMonth(addDays(new Date(), 6))}: Last day to cancel and pay nothing, by the time of day you start.`,
      expect.stringMatching(/: First payment, /),
    ]);
    expect(steps.join(" ")).not.toMatch(/any time before then/);
  });

  it("offers the price, not the trial, to an Apple ID the App Store says has had it", () => {
    authProfileMock.mockReturnValue({ hasUsedTrial: false });
    storeTrialMock.mockReturnValue({
      monthly: "ineligible",
      yearly: "ineligible",
    });
    renderModal({ onClose: () => {} });
    expect(screen.getByRole("button", { name: /Start Pro/ })).toBeTruthy();
    expect(screen.queryByRole("button", { name: /free trial/i })).toBeNull();
  });

  it("after the onboarding free week — flag stamped or not — the CTA is the price, never a second trial", () => {
    authProfileMock.mockReturnValue({
      hasUsedTrial: false,
      trialExpiresAt: "2020-01-01T00:00:00.000Z",
    });
    renderModal({ onClose: () => {} });
    const ctaButton = screen.getByRole("button", { name: /Start Pro/ });
    expect(ctaButton.textContent).not.toMatch(/free/i);
    expect(screen.queryByRole("button", { name: /free trial/i })).toBeNull();
  });

  it("Cycle 6: user with hasUsedTrial=true sees standard 'Start Pro · £X/mo' CTA (no trial language)", () => {
    authProfileMock.mockReturnValue({ hasUsedTrial: true });
    renderModal({ onClose: () => {} });
    const ctaButton = screen.getByRole("button", { name: /Start Pro/ });
    expect(ctaButton).toBeTruthy();
    expect(ctaButton.textContent).not.toMatch(/free trial/i);
    expect(ctaButton.textContent).not.toMatch(/7-day/i);
  });

  it("Cycle 7: tapping the trial CTA passes withTrial=true to purchase()", async () => {
    authProfileMock.mockReturnValue({ hasUsedTrial: false });
    purchaseMock.mockResolvedValueOnce({ kind: "bought" });
    renderModal({ onClose: () => {} });
    fireEvent.click(screen.getByRole("button", { name: /Start free trial/ }));
    await waitFor(() => {
      expect(purchaseMock).toHaveBeenCalledTimes(1);
    });
    const callArgs = purchaseMock.mock.calls[0];
    // Signature: purchase(plan, uid, email, options)
    expect(callArgs[3]).toBeTruthy();
    expect((callArgs[3] as { withTrial?: boolean }).withTrial).toBe(true);
  });

  it("Cycle 8: tapping the no-trial CTA passes withTrial=false to purchase()", async () => {
    authProfileMock.mockReturnValue({ hasUsedTrial: true });
    purchaseMock.mockResolvedValueOnce({ kind: "bought" });
    renderModal({ onClose: () => {} });
    fireEvent.click(screen.getByRole("button", { name: /Start Pro/ }));
    await waitFor(() => {
      expect(purchaseMock).toHaveBeenCalledTimes(1);
    });
    const callArgs = purchaseMock.mock.calls[0];
    expect(callArgs[3]).toBeTruthy();
    expect((callArgs[3] as { withTrial?: boolean }).withTrial).toBe(false);
  });

  it("Cycle 8 guard: missing profile (cold-start) defaults to trial CTA (treats unknown as never-used)", () => {
    // Lock-out defence: if the profile hasn't loaded yet, surface
    // the more generous offer rather than silently downgrading. The
    // server-side `hasUsedTrial` check is authoritative — a stale
    // client offer can't bypass the lifetime-trial guard.
    authProfileMock.mockReturnValue(null);
    renderModal({ onClose: () => {} });
    expect(
      screen.getByRole("button", { name: /Start free trial/ })
    ).toBeTruthy();
  });
});

describe("ProModal — restore purchases visibility", () => {
  it("hides Restore purchases on web (where restore is a no-op)", () => {
    isNativeIOSMock.mockReturnValue(false);
    renderModal({ onClose: () => {} });
    expect(screen.queryByText("Restore purchases")).toBeNull();
  });

  it("shows Restore purchases on native iOS", () => {
    isNativeIOSMock.mockReturnValue(true);
    renderModal({ onClose: () => {} });
    expect(screen.getByText("Restore purchases")).toBeTruthy();
  });

  it("in a build that cannot sell, shows no plans, checkout or Restore", () => {
    isNativeIOSMock.mockReturnValue(true);
    canSellMock.mockReturnValue(false);
    const onClose = vi.fn();
    renderModal({ onClose });
    expect(screen.getByRole("note")).toHaveTextContent(
      "Pro isn’t on sale in this version yet."
    );
    expect(screen.queryByText(/£/)).toBeNull();
    expect(screen.queryByRole("button", { name: /Start/ })).toBeNull();
    expect(screen.queryByText("Restore purchases")).toBeNull();
    // What Pro does is still there, and the sheet closes.
    expect(
      screen.getByRole("list", { name: "Also in Pro" })
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(onClose).toHaveBeenCalled();
  });

  it("on iOS, says to cancel in the iPhone's Subscriptions", () => {
    isNativeIOSMock.mockReturnValue(true);
    renderModal({ onClose: () => {} });
    expect(screen.getByRole("region", { name: "Key facts" })).toHaveTextContent(
      "To cancel: On your iPhone: Settings, your name, Subscriptions, Tropos."
    );
    expect(screen.queryByText(/Apple ID/)).toBeNull();
  });
});

describe("ProModal — restoring purchases", () => {
  /* Apple can take several seconds to answer, and the sheet said nothing
     meanwhile: Buy and close stayed live, and a failure said nothing at
     all. Upgrade and the trial offer hold still the same way. */
  const openOnIPhone = () => {
    isNativeIOSMock.mockReturnValue(true);
    const onClose = vi.fn();
    renderModal({ onClose });
    return onClose;
  };
  beforeEach(() => {
    vi.mocked(toast.error).mockClear();
  });

  it("says so while it works, and holds Buy, the plans and closing until it ends", async () => {
    let answer!: (result: unknown) => void;
    restoreMock.mockImplementation(
      () => new Promise((resolve) => (answer = resolve))
    );
    const onClose = openOnIPhone();
    fireEvent.click(screen.getByRole("button", { name: "Restore purchases" }));
    const working = await screen.findByRole("button", { name: "Restoring…" });
    expect(working).toBeDisabled();
    expect(screen.getByRole("button", { name: /^Start Pro/ })).toBeDisabled();
    for (const plan of screen.getAllByRole("radio"))
      expect(plan).toBeDisabled();
    const close = screen.getByRole("button", { name: "Close upgrade modal" });
    expect(close).toBeDisabled();
    fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
    fireEvent.click(working);
    await waitFor(() => expect(restoreMock).toHaveBeenCalledTimes(1));
    expect(onClose).not.toHaveBeenCalled();

    answer({ success: true });
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
    expect(toast.error).not.toHaveBeenCalled();
  });

  it("says when it could not be asked, and lets go", async () => {
    restoreMock.mockRejectedValue(new Error("no connection"));
    const onClose = openOnIPhone();
    fireEvent.click(screen.getByRole("button", { name: "Restore purchases" }));
    await waitFor(() =>
      expect(vi.mocked(toast.error).mock.calls.map(([said]) => said)).toEqual([
        "Couldn’t restore purchases. Try again.",
      ])
    );
    expect(
      await screen.findByRole("button", { name: "Restore purchases" })
    ).toBeEnabled();
    expect(screen.getByRole("button", { name: /^Start Pro/ })).toBeEnabled();
    expect(onClose).not.toHaveBeenCalled();
  });
});

describe("ProModal — close button", () => {
  it("close button has an accessible name", () => {
    renderModal({ onClose: () => {} });
    expect(
      screen.getByRole("button", { name: /Close upgrade modal/i })
    ).toBeTruthy();
  });

  it("close button calls onClose", () => {
    const onClose = vi.fn();
    renderModal({ onClose });
    fireEvent.click(
      screen.getByRole("button", { name: /Close upgrade modal/i })
    );
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("fires paywall_viewed on open and reassures what Free keeps", async () => {
    const analytics = await import("@/lib/paywallAnalytics");
    const spy = vi.spyOn(analytics, "track");
    renderModal({ onClose: () => {}, featureKey: "adaptive_tdee" });
    expect(spy).toHaveBeenCalledWith("paywall_viewed", {
      source: "feature_gate",
      featureKey: "adaptive_tdee",
      platform: "web",
    });
    expect(screen.getByText(FREE_KEEPS)).toBeInTheDocument();
    spy.mockRestore();
  });
});

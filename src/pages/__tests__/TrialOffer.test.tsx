/**
 * The trial offer that ends setup (Biz1 call 3, A6 call 2): one screen,
 * every way off it goes Home, one trial per account, and on the web build
 * the same screen with nothing to buy. Pins the names the journeys find it
 * by (`TRIAL_OFFER`).
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import {
  act,
  render,
  screen,
  fireEvent,
  cleanup,
  waitFor,
} from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { PENDING_MESSAGE } from "@/lib/checkoutFlow";
import { PRO_PLANS } from "@/lib/proPlans";

const h = vi.hoisted(() => ({
  profile: {} as Record<string, unknown>,
  onSale: false,
  ios: false,
  plans: null as unknown,
  notice: null as string | null,
  startCheckout: vi.fn(),
  restore: vi.fn(),
  sayNotRestored: vi.fn(),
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
    notice: h.notice,
    startCheckout: h.startCheckout,
    sayNotRestored: h.sayNotRestored,
    requiresSignIn: false,
  }),
}));
vi.mock("@/lib/lifecycleAnalytics", () => ({ track: vi.fn() }));
vi.mock("@/lib/paywallAnalytics", () => ({ track: vi.fn() }));
vi.mock("@/lib/toast", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
// The plan card reads the plan just built through the one Firestore fake
// (ADR-0009).
vi.mock("firebase/firestore");
vi.mock("@/lib/firebase", () => ({ db: {} }));

import TrialOffer from "../TrialOffer";
import { track } from "@/lib/lifecycleAnalytics";
import { toast } from "@/lib/toast";
import { TRIAL_OFFER } from "@/test/journeyScreens";
import { nothingScrolledTo } from "@/test/onScreen";
import {
  FREE_KEEPS,
  PRO_JOB_LINES,
} from "@/components/paywall/proIncludesCopy";
import { TRIAL_OFFER_COPY } from "@/lib/trialOffer";
import { FREE_CHART_DAYS } from "@/lib/proExamples";
import { keepHyphens } from "@/utils/formatters";
import { trialPlanCard } from "@/lib/trialPlanCard";
import {
  nextWeekOf,
  pickFirstWeek,
  thisWeekOf,
  type FirstWeekInput,
} from "@/lib/firstWeekPicture";
import { localDateString } from "@/lib/dateHelpers";
import { resetFirestore, seedFirestore } from "@/test/firestoreHarness";
import { FREE_RUNNER, HYBRID, roll, setUpOn } from "@/test/firstWeekPlans";
import type { OnboardingDraft } from "@/lib/onboardingDraft";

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

/** Food targets with fat above its floor, so Pro has some to move. */
const EATS_ENOUGH = {
  primaryGoal: "general_fitness",
  weightKg: 75,
  targetCalories: 2600,
  targetProtein: 140,
};

/** An account whose plan setup has just built today, as the offer meets
 *  it: the profile signed in, the plan stored. */
function planBuilt(answers: Partial<OnboardingDraft> = {}): FirstWeekInput {
  const input = setUpOn(localDateString(new Date()), answers);
  // Setup works out the food targets too, which the macros line reads.
  h.profile = {
    ...EATS_ENOUGH,
    ...(input.profile as unknown as Record<string, unknown>),
  };
  seedFirestore({
    "users/trial-uid/programState/current": input.programState as never,
  });
  return input;
}

/** The card's words for that plan, as the week reads today. */
function wordsFor(input: FirstWeekInput) {
  const { week, which } = pickFirstWeek(
    thisWeekOf(input),
    nextWeekOf(input, roll)
  );
  return trialPlanCard({ ...input, week, which });
}

/** The three reasons beside the photo, as they read (`keepHyphens` puts a
 *  character that draws nothing after a hyphen). */
const reasonsShown = () =>
  Array.from(
    screen.getByRole("list", { name: "What Pro adds" }).querySelectorAll("li"),
    (li) => li.textContent!.replaceAll("\u2060", "")
  );

beforeEach(() => {
  vi.clearAllMocks();
  resetFirestore();
  localStorage.clear();
  sessionStorage.clear();
  window.scrollTo = vi.fn();
  h.profile = {};
  h.onSale = false;
  h.ios = false;
  h.plans = PRO_PLANS;
  h.notice = null;
});
afterEach(cleanup);

describe("the trial offer at the end of setup", () => {
  it("gives three reasons for Pro, and the trial", () => {
    phone();
    h.profile = { ...EATS_ENOUGH };
    show();
    expect(screen.getByText(TRIAL_OFFER.kicker)).toBeInTheDocument();
    expect(
      screen.getByRole("heading", { name: "Try Pro free for 7 days" })
    ).toBeInTheDocument();
    // While the plan is read, the macros line is said of it, as it is of
    // most plans once read (the plan card's test below).
    expect(reasonsShown()).toEqual([
      TRIAL_OFFER_COPY.meals,
      TRIAL_OFFER_COPY.planMacros,
      TRIAL_OFFER_COPY.target,
    ]);
    expect(
      screen.getByRole("button", { name: "Start free trial" })
    ).toBeInTheDocument();
    // The price and its period sit under the button (Guideline 3.1.2).
    expect(
      screen.getByText("7 days free, then £39.99 a year.")
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Restore" })).toBeInTheDocument();
  });

  it("offers no macro shift of nothing where there is no fat to move: the charts instead, and readiness as later", () => {
    phone();
    h.profile = {
      primaryGoal: "lose_fat",
      weightKg: 85,
      targetCalories: 1500,
      targetProtein: 170,
    };
    show();
    expect(screen.queryByText(TRIAL_OFFER_COPY.planMacros)).toBeNull();
    expect(screen.queryByText(PRO_JOB_LINES.training_macros)).toBeNull();
    expect(reasonsShown()).toEqual([
      TRIAL_OFFER_COPY.meals,
      TRIAL_OFFER_COPY.target,
      TRIAL_OFFER_COPY.charts,
    ]);
    // Readiness needs a watch and a week of nights: the small print's.
    expect(
      screen.getByText(/readiness from sleep in Apple Health/)
    ).toBeInTheDocument();
  });

  it("says what comes later as later, and sells no pace, which are free", () => {
    phone();
    const { container } = show();
    expect(container).toHaveTextContent(keepHyphens(TRIAL_OFFER_COPY.later));
    expect(TRIAL_OFFER_COPY.later).toMatch(/two weeks of meals and weigh-ins/);
    expect(container.textContent).not.toMatch(/paces|unlock/i);
  });

  it("says of the charts what is true: free shows 3 months, Pro the rest", () => {
    // A free account keeps drawing charts after 3 months.
    expect(FREE_CHART_DAYS).toBe(90);
    expect(TRIAL_OFFER_COPY.charts).toMatch(/past your last 3 months$/);
  });

  it("the reasons, the small print, then the plans: the order the owner chose", () => {
    phone();
    show();
    const order = [
      screen.getByTestId("trial-plan-card"),
      screen.getByRole("heading", { name: "Try Pro free for 7 days" }),
      screen.getByRole("list", { name: "What Pro adds" }),
      screen.getByText(/Pro adapts your target after about two weeks/),
      screen.getByRole("radiogroup"),
      screen.getByText(FREE_KEEPS),
      screen.getByRole("region", { name: "Key facts" }),
    ];
    for (const [i, el] of order.slice(1).entries())
      expect(
        order[i].compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING
      ).toBeTruthy();
    // The text sizes it was chosen at.
    expect(order[1].closest(".compact-type")).not.toBeNull();
  });

  it("says what stays free under the plans", () => {
    phone();
    show();
    expect(
      screen
        .getByRole("radiogroup")
        .compareDocumentPosition(screen.getByText(FREE_KEEPS)) &
        Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy();
  });

  it("shows the product beside its words: a meal photo being read", () => {
    phone();
    show();
    const tile = screen.getByRole("img", {
      name: /^Sample: a meal photo of .+, read by Pro as \d+ kcal/,
    });
    const list = screen.getByRole("list", {
      name: "What Pro adds",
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
    ["half", "half marathon"],
    ["marathon", "marathon"],
    ["50k", "50K"],
    ["50mi", "50-mile race"],
    ["100k", "100K"],
  ] as const)(
    "says when the runner's %s race plan needs Pro, outside the first day's list",
    (distance, race) => {
      phone();
      h.profile = { ...h.profile, raceGoal: { distance } };
      show();
      expect(
        screen.getByText(`From week 2, your ${race} plan is part of Pro.`)
      ).toBeInTheDocument();
      expect(
        screen.getByRole("list", { name: "What Pro adds" })
      ).not.toHaveTextContent(race);
    }
  );

  it("opens on the race plan's weeks, not a plate, where that plan waits on Pro today", async () => {
    phone();
    h.profile = {
      ...h.profile,
      raceGoal: { distance: "half" },
      racePlanFreeWeekUsed: true,
    };
    show();
    expect(
      screen.getByText("Your full half marathon plan")
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("img", { name: /^Sample: a meal photo/ })
    ).toBeNull();
    await waitFor(() =>
      expect(
        document.querySelector('[data-pro-lead="race_plan"]')
      ).not.toHaveAttribute("aria-busy")
    );
  });

  it("on a short screen the offer comes before the plan card, and only the price and the two buttons are pinned", () => {
    vi.stubGlobal("matchMedia", (query: string) => ({
      matches: query === "(max-height: 640px)",
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    }));
    phone();
    show();
    const heading = screen.getByRole("heading", {
      name: "Try Pro free for 7 days",
    });
    expect(
      heading.compareDocumentPosition(screen.getByTestId("trial-plan-card")) &
        Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy();
    const footer = document.querySelector("footer")!;
    expect(footer).toHaveTextContent("7 days free, then £39.99 a year.");
    expect(footer).toHaveTextContent("Not now");
    expect(footer).not.toHaveTextContent(/Renews/);
    expect(screen.getAllByText(/^Renews/)).toHaveLength(1);
    vi.unstubAllGlobals();
  });

  it("does not call a half marathon plan free, since only its first week is", () => {
    phone();
    h.profile = { ...h.profile, raceGoal: { distance: "half" } };
    show();
    expect(
      screen.getByText(/so does week 1 of your half marathon plan\./)
    ).toBeInTheDocument();
    expect(screen.queryByText(TRIAL_OFFER_COPY.lead)).toBeNull();
  });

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

  it("Pro on another account stays here with the sentence up", async () => {
    phone();
    h.notice = PENDING_MESSAGE["other-account"];
    h.startCheckout.mockResolvedValue({
      kind: "pending",
      pending: "other-account",
    });
    show();
    const start = screen.getByRole("button", { name: "Start free trial" });
    await act(async () => {
      fireEvent.click(start);
    });
    expect(h.startCheckout).toHaveBeenCalledTimes(1);
    expect(start).toBeInTheDocument();
    expect(screen.getByText(PENDING_MESSAGE["other-account"])).toHaveAttribute(
      "role",
      "status"
    );
    expect(toast.success).not.toHaveBeenCalled();
  });

  // UK law: the key facts are read before anything is bought, without a
  // step buying does not need. The button stays in place, so it goes there.
  describe("with the key facts still below the fold", () => {
    beforeEach(() => {
      Element.prototype.scrollIntoView = vi.fn();
    });
    afterEach(() => {
      vi.unstubAllGlobals();
      Reflect.deleteProperty(Element.prototype, "scrollIntoView");
    });

    it("the button takes you to them, and buys on the next tap", async () => {
      phone();
      h.startCheckout.mockResolvedValue({ kind: "cancelled" });
      nothingScrolledTo();
      show();
      expect(
        screen.queryByRole("button", { name: "Start free trial" })
      ).toBeNull();
      fireEvent.click(screen.getByRole("button", { name: "Continue" }));

      const facts = screen.getByRole("region", { name: "Key facts" });
      expect(vi.mocked(facts.scrollIntoView).mock.instances).toEqual([facts]);
      expect(screen.getByRole("heading", { name: "Key facts" })).toHaveFocus();
      expect(h.startCheckout).not.toHaveBeenCalled();

      await act(async () => {
        fireEvent.click(
          screen.getByRole("button", { name: "Start free trial" })
        );
      });
      expect(h.startCheckout).toHaveBeenCalledTimes(1);
    });

    it("scrolling to their last line is enough", () => {
      phone();
      const { reach } = nothingScrolledTo();
      show();
      expect(screen.getByRole("button", { name: "Continue" })).toBeVisible();
      reach(screen.getByText("14 days to change your mind:").parentElement!);
      expect(
        screen.getByRole("button", { name: "Start free trial" })
      ).toBeVisible();
      expect(screen.queryByRole("button", { name: "Continue" })).toBeNull();
    });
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

  it("stays when Restore turns nothing on, and hands why to the checkout", async () => {
    phone();
    const result = { success: false, error: "x", otherAccount: true };
    h.restore.mockResolvedValue(result);
    show();
    fireEvent.click(screen.getByRole("button", { name: "Restore" }));
    await waitFor(() => expect(h.sayNotRestored).toHaveBeenCalledWith(result));
    expect(screen.getByRole("button", { name: "Restore" })).toBeEnabled();
  });
});

describe("the plan card that opens the offer", () => {
  it("opens on the plan just built: its week, what it holds, the first session", async () => {
    phone();
    const input = planBuilt(HYBRID);
    const words = wordsFor(input);
    show();
    const card = screen.getByTestId("trial-plan-card");
    await waitFor(() =>
      expect(card).toHaveAttribute("data-plan-card", "ready")
    );
    expect(words).not.toBeNull();
    expect(card).toHaveTextContent(words!.title);
    expect(card).toHaveTextContent(words!.first!);
    // The kicker the journeys find the offer by is the card's.
    expect(card).toHaveTextContent(TRIAL_OFFER.kicker);
    // Its week, as Home and Progress draw it, at half height.
    expect(
      card.querySelectorAll("[data-dayone-session]").length
    ).toBeGreaterThan(0);
    // Pro's macros line is said of the plan above it.
    expect(screen.getByText(TRIAL_OFFER_COPY.planMacros)).toBeInTheDocument();
    expect(screen.queryByText(PRO_JOB_LINES.training_macros)).toBeNull();
    expect(screen.getByText(TRIAL_OFFER_COPY.lead)).toBeInTheDocument();
  });

  it("holds its place while the plan is read", () => {
    phone();
    planBuilt();
    show();
    const card = screen.getByTestId("trial-plan-card");
    expect(card).toHaveAttribute("data-plan-card", "loading");
    expect(card).toHaveTextContent(TRIAL_OFFER.kicker);
    // Seven bare days, no bar made up.
    expect(card.querySelectorAll("[data-dayone-session]")).toHaveLength(0);
    expect(card.querySelectorAll("[data-dayone-track]")).toHaveLength(7);
  });

  it("leaves the plain kicker for a person who runs freely, whose week holds no session", async () => {
    phone();
    planBuilt(FREE_RUNNER);
    show();
    await waitFor(() =>
      expect(screen.queryByTestId("trial-plan-card")).toBeNull()
    );
    expect(screen.getByText(TRIAL_OFFER.kicker)).toBeInTheDocument();
    // No plan's training days to speak of: the general line.
    expect(screen.getByText(PRO_JOB_LINES.training_macros)).toBeInTheDocument();
  });
});

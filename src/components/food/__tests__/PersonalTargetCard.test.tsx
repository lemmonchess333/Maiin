import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import FoodProOffer from "../FoodProOffer";
import { foodProPrompt } from "@/lib/foodProPrompt";
import { PersonalTargetOffer } from "../PersonalTargetCard";

const h = vi.hoisted(() => ({
  profile: {} as Record<string, unknown>,
  store: null as Record<string, string> | null,
  track: vi.fn(),
}));

vi.mock("@/lib/auth", () => ({
  useAuth: () => ({ user: { uid: "u1" }, profile: h.profile }),
  useUid: () => "u1",
  useUidForStorageKey: () => "u1",
}));
vi.mock("@/lib/haptic", () => ({ haptic: vi.fn() }));
vi.mock("@/lib/paywallAnalytics", () => ({ track: h.track }));
vi.mock("@/hooks/useStoreTrialEligibility", async (importOriginal) => ({
  ...(await importOriginal<
    typeof import("@/hooks/useStoreTrialEligibility")
  >()),
  useStoreTrialEligibility: () => h.store,
}));

function Where() {
  const location = useLocation();
  return <p data-testid="where">{location.pathname + location.search}</p>;
}

function renderOffer(personalTarget = 2340, currentTarget = 2500) {
  return render(
    <MemoryRouter initialEntries={["/food"]}>
      <Routes>
        <Route
          path="/food"
          element={
            <PersonalTargetOffer
              personalTarget={personalTarget}
              currentTarget={currentTarget}
              onDismiss={() => {}}
            />
          }
        />
        <Route path="/upgrade" element={<Where />} />
      </Routes>
    </MemoryRouter>
  );
}

beforeEach(() => {
  localStorage.clear();
  h.profile = { targetCalories: 2500 };
  h.store = null;
  h.track.mockClear();
});

describe("PersonalTargetOffer (whole-app grill Q49, Q71, Q87)", () => {
  it("tells a free account its target and offers the trial then", () => {
    renderOffer();
    expect(
      screen.getByRole("region", { name: "Your personal target is ready" })
    ).toBeInTheDocument();
    expect(screen.getByText(/160 less than your target now/)).toBeVisible();
    expect(screen.getByText(/The first 7 days are free/)).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Try Pro free" }));
    expect(h.track).toHaveBeenCalledWith("paywall_cta_clicked", {
      source: "personal_target",
      featureKey: "adaptive_tdee",
    });
    expect(screen.getByTestId("where")).toHaveTextContent(
      "/upgrade?from=personal_target"
    );
  });

  it("offers the plans, not a trial, to an account that has had one", () => {
    h.profile = { targetCalories: 2500, hasUsedTrial: true };
    renderOffer();
    expect(screen.getByRole("button", { name: "See Pro" })).toBeVisible();
    expect(screen.queryByText(/7 days/)).toBeNull();
  });

  it("starts Pro from the target now, not from one read off part-logged days", () => {
    h.profile = {
      targetCalories: 2500,
      sex: "male",
      age: 32,
      heightCm: 180,
      weightKg: 82,
      adaptiveCapState: {
        lastApplied: 1450,
        lastAppliedAt: "2026-01-01T00:00:00.000Z",
        maintenance: 1000,
      },
    };
    // 150 from 1,450, so this once read "Pro switches you to it today".
    renderOffer(1600, 2500);
    expect(screen.getByText(/^Pro moves you to it, at most 150/)).toBeVisible();
  });

  it("offers the plans when the App Store says the trial is used", () => {
    h.store = { monthly: "ineligible", yearly: "ineligible" };
    renderOffer();
    expect(screen.getByRole("button", { name: "See Pro" })).toBeVisible();
  });
});

const PRO_SCAN = { isPro: true, loading: false };
const FREE_SCAN = { isPro: false, loading: false };

function offer(props: Partial<Parameters<typeof FoodProOffer>[0]> = {}) {
  return render(
    <MemoryRouter>
      <FoodProOffer
        isToday
        personalTarget={2340}
        currentTarget={2500}
        scan={FREE_SCAN}
        photoLineWaits={false}
        {...props}
      />
    </MemoryRouter>
  );
}

const card = () =>
  screen.queryByRole("region", { name: "Your personal target is ready" });
const photoLine = () => screen.queryByText("Photo logging is part of Pro");

describe("Food's one Pro offer (owner, 28 November 2026)", () => {
  it("shows the personal target, and not the photo line, when both are due", () => {
    offer();
    expect(card()).toBeInTheDocument();
    expect(photoLine()).toBeNull();
  });

  it("shows the photo line when no target is ready, or on another day", () => {
    const first = offer({ personalTarget: null });
    expect(card()).toBeNull();
    expect(photoLine()).toBeInTheDocument();
    first.unmount();
    offer({ isToday: false });
    expect(card()).toBeNull();
    expect(photoLine()).toBeInTheDocument();
  });

  it("Not now hides the card for this account, and the photo line takes its place", () => {
    const first = offer();
    fireEvent.click(screen.getByRole("button", { name: "Not now" }));
    expect(card()).toBeNull();
    expect(photoLine()).toBeInTheDocument();
    first.unmount();
    offer();
    expect(card()).toBeNull();
  });

  it("shows nothing for Pro, and the line waits for the composer's first hint", () => {
    const first = offer({ personalTarget: null, scan: PRO_SCAN });
    expect(card()).toBeNull();
    expect(photoLine()).toBeNull();
    first.unmount();
    offer({ personalTarget: null, photoLineWaits: true });
    expect(photoLine()).toBeNull();
  });

  it("chooses at most one", () => {
    expect(foodProPrompt({ personalTargetDue: true, photoLineDue: true })).toBe(
      "personal-target"
    );
    expect(
      foodProPrompt({ personalTargetDue: false, photoLineDue: true })
    ).toBe("photo-logging");
    expect(
      foodProPrompt({ personalTargetDue: false, photoLineDue: false })
    ).toBeNull();
  });
});

/**
 * Food — stepping back through days shows one day's wheel.
 *
 * Owner's recording, 29 November 2026: on Saturday the page showed two
 * calorie wheels one above the other, then three, one more for each day
 * visited. The wheel (`FoodHeroCard`) and the macros under it
 * (`FoodMacroRow`) are siblings, and both were keyed by the day alone: two
 * children with one key. React keeps one fiber per key when it matches a
 * changed list, so on a day change the macros' old row was removed and
 * the wheel's was never found again, and its node stayed on the page.
 */
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { DAILY_AI_LIMITS } from "@/lib/dailyAiLimits";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({
  createMealEntry: vi.fn(),
  meals: [] as unknown[],
  offer: null as unknown,
  personalTarget: null as number | null,
  readingPlan: false,
}));

vi.mock("firebase/firestore");
vi.mock("@/lib/firebase", () => ({
  db: {},
  auth: { currentUser: { uid: "u1", getIdToken: async () => "test-token" } },
}));
vi.mock("@/lib/auth", () => ({
  useUid: () => "u1",
  // The guide's composer hint keeps its seen flag per account.
  useUidForStorageKey: () => "u1",
  // The AI permission gate reads the answer from the profile; this account
  // has already said yes (aiConsentGate.test.tsx covers the question).
  useAuth: () => ({
    profile: { aiAnalysisEnabled: true },
    updateProfile: vi.fn(async () => ({ ok: true })),
  }),
}));
vi.mock("@/lib/subscription", () => ({
  useSubscription: () => ({ isPro: true }),
  isCheckoutTrialEligible: () => false,
}));
vi.mock("@/lib/mealEntry", () => ({
  createMealEntry: api.createMealEntry,
  notifyMealsLogged: vi.fn(),
  undoMealEntries: vi.fn(),
}));
vi.mock("@/hooks/useFirestore", () => ({
  useDailyLogs: () => ({ saveLog: vi.fn() }),
}));
vi.mock("@/hooks/useMeals", () => ({
  useMeals: () => ({
    meals: api.meals,
    error: null,
    loading: false,
    refresh: vi.fn(),
    getMealsForDate: () => [],
    getDailyTotals: () => ({ calories: 0, protein: 0, carbs: 0, fat: 0 }),
    deleteMeal: vi.fn(),
    editMeal: vi.fn(),
  }),
}));
vi.mock("@/hooks/useFoodFavourites", () => ({
  useFoodFavourites: () => ({
    favourites: [],
    getTimeRelevant: () => [],
    addFavourite: vi.fn(),
    removeFavourite: vi.fn(),
    restoreFavourite: vi.fn(),
  }),
}));
vi.mock("@/hooks/useEffectiveTargets", () => ({
  useEffectiveTargets: () => ({
    finalTarget: 2200,
    personalTarget: api.personalTarget,
    protein: 150,
    carbs: 250,
    fat: 70,
  }),
}));
/* What the offer asks is its own tests'; whether the page draws it is
   this file's. */
vi.mock("@/hooks/usePlanLevelOffer", () => ({
  usePlanLevelOffer: () => ({
    offer: api.offer,
    reading: api.readingPlan,
    accept: vi.fn(),
    keep: vi.fn(),
  }),
}));
vi.mock("@/hooks/useScanUsage", () => ({
  useScanUsage: () => ({
    remaining: DAILY_AI_LIMITS.pro,
    isPro: true,
    loading: false,
    limit: DAILY_AI_LIMITS.pro,
  }),
}));
vi.mock("@/lib/foodPhotoStore", () => ({ sweepFoodPhotosOnce: vi.fn() }));
vi.mock("@/lib/haptic", () => ({ haptic: vi.fn() }));
/* The hero stands for itself by the day it draws: what matters here is
   how many of them the page keeps, not what each one draws. */
vi.mock("@/components/food/FoodHeroCard", () => ({
  default: ({ selectedDate }: { selectedDate: string }) => (
    <div data-testid="day-hero">{selectedDate}</div>
  ),
}));
vi.mock("@/components/food/HeroDrillDownSheet", () => ({
  default: () => null,
}));
vi.mock("@/components/food/FoodTimeline", () => ({
  default: () => <div data-testid="diary" />,
}));
vi.mock("@/components/ManualFoodLogger", () => ({
  ManualFoodLogger: () => null,
}));

import Food from "../Food";
import { addLocalDays, localDateString } from "@/lib/dateHelpers";

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  api.meals = [];
  api.offer = null;
  api.personalTarget = null;
  api.readingPlan = false;
});

describe("Food — one day at a time", () => {
  it.each([
    ["2026-11-31", "2027-01-01"],
    ["2026-12-00", "2027-01-01"],
    ["2026-12-01", "2026-12-01"],
    ["2026-10-03", "2026-10-03"],
    ["2026-10-02", "2027-01-01"],
    ["2027-01-02", "2027-01-01"],
  ])(
    "opens the diary at %s only for a real, in-range day",
    (date, expected) => {
      vi.useFakeTimers({ toFake: ["Date"] });
      try {
        vi.setSystemTime(new Date(2027, 0, 1, 12));
        render(
          <MemoryRouter initialEntries={[`/food?date=${date}`]}>
            <Food />
          </MemoryRouter>
        );
        expect(screen.getByTestId("day-hero")).toHaveTextContent(expected);
        expect(document.querySelector('input[type="date"]')).toHaveValue(
          expected
        );
      } finally {
        vi.useRealTimers();
      }
    }
  );

  it("keeps one wheel on the page as the person steps back through days", () => {
    render(
      <MemoryRouter>
        <Food />
      </MemoryRouter>
    );
    const day = (back: number) =>
      localDateString(addLocalDays(new Date(), -back));
    expect(screen.getAllByTestId("day-hero").map((h) => h.textContent)).toEqual(
      [day(0)]
    );
    for (const back of [1, 2, 3]) {
      act(() => {
        fireEvent.click(screen.getByRole("button", { name: "Previous day" }));
      });
      expect(
        screen.getAllByTestId("day-hero").map((h) => h.textContent)
      ).toEqual([day(back)]);
    }
    // And forward again, as the recording went from Saturday to today.
    act(() => {
      fireEvent.click(screen.getByRole("button", { name: "Next day" }));
    });
    expect(screen.getAllByTestId("day-hero").map((h) => h.textContent)).toEqual(
      [day(2)]
    );
  });

  /* The offer changes the target from now on, so it is asked on today and no
     other day. Read from the page's source alone, it could have gone from
     the screen with every test passing. It is under the diary: above it, it
     took the day's meals off the first screen (§14ay). */
  it("asks about the daily target under today's diary, and on no other day", () => {
    api.offer = {
      planned: { runs: 5, runKm: 65, liftDays: 0, sessionMinutes: null },
      from: "moderate",
      to: "active",
      nextTarget: 2286,
    };
    render(
      <MemoryRouter>
        <Food />
      </MemoryRouter>
    );
    const offer = () =>
      screen.queryByRole("region", {
        name: /^Your plan now has about 65\skm a week/,
      });
    const asked = offer();
    expect(asked).toBeInTheDocument();
    expect(
      screen.getByTestId("diary").compareDocumentPosition(asked!) &
        Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy();
    act(() => {
      fireEvent.click(screen.getByRole("button", { name: "Previous day" }));
    });
    expect(offer()).toBeNull();
    act(() => {
      fireEvent.click(screen.getByRole("button", { name: "Next day" }));
    });
    expect(offer()).toBeInTheDocument();
  });

  it("waits for the plan and never pairs its question with a second calorie target", () => {
    api.personalTarget = 1829;
    api.readingPlan = true;
    const view = () => (
      <MemoryRouter>
        <Food />
      </MemoryRouter>
    );
    const { rerender } = render(view());
    const personal = () => screen.queryByText("Your personal target is ready");
    expect(personal()).toBeNull();
    api.readingPlan = false;
    api.offer = {
      planned: { runs: 5, runKm: 65, liftDays: 0, sessionMinutes: null },
      from: "moderate",
      to: "active",
      nextTarget: 2286,
    };
    rerender(view());
    expect(screen.getByText(/Your plan now has about 65\skm/)).toBeVisible();
    expect(personal()).toBeNull();
    api.offer = null;
    rerender(view());
    expect(personal()).toBeVisible();
    expect(screen.queryByText(/Your plan now has about 65\skm/)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Previous day" }));
    expect(personal()).toBeNull();
  });

  it("supports one-handed horizontal swiping on the hero zone to step between days", () => {
    render(
      <MemoryRouter>
        <Food />
      </MemoryRouter>
    );
    const day = (back: number) =>
      localDateString(addLocalDays(new Date(), -back));
    const zone = screen.getByTestId("food-hero-swipe-zone");

    // Swiping left on Today cannot move into the future.
    act(() => {
      fireEvent.touchStart(zone, { touches: [{ clientX: 220, clientY: 120 }] });
      fireEvent.touchMove(zone, { touches: [{ clientX: 120, clientY: 122 }] });
      fireEvent.touchEnd(zone, {
        changedTouches: [{ clientX: 120, clientY: 122 }],
      });
    });
    expect(screen.getAllByTestId("day-hero").map((h) => h.textContent)).toEqual(
      [day(0)]
    );

    // Swiping right steps back to yesterday.
    act(() => {
      fireEvent.touchStart(zone, { touches: [{ clientX: 100, clientY: 120 }] });
      fireEvent.touchMove(zone, { touches: [{ clientX: 190, clientY: 124 }] });
      fireEvent.touchEnd(zone, {
        changedTouches: [{ clientX: 190, clientY: 124 }],
      });
    });
    expect(screen.getAllByTestId("day-hero").map((h) => h.textContent)).toEqual(
      [day(1)]
    );

    // Swiping left steps forward back to Today.
    act(() => {
      fireEvent.touchStart(zone, { touches: [{ clientX: 200, clientY: 120 }] });
      fireEvent.touchMove(zone, { touches: [{ clientX: 110, clientY: 122 }] });
      fireEvent.touchEnd(zone, {
        changedTouches: [{ clientX: 110, clientY: 122 }],
      });
    });
    expect(screen.getAllByTestId("day-hero").map((h) => h.textContent)).toEqual(
      [day(0)]
    );
  });
});

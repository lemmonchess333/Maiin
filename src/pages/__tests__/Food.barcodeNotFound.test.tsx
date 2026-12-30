/**
 * Food — a scanned barcode with no match (F2d).
 *
 * The scanner offers Describe it or Type details. Describe it opens the
 * composer asking what the product is, with nothing typed for the
 * person. Type details opens the product form with the code, and
 * leaving the form without saving goes back to the choice rather than
 * to a live scanner.
 *
 * The analyzer and the manual form are stubs that expose what Food hands
 * them.
 */
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { DAILY_AI_LIMITS } from "@/lib/dailyAiLimits";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({
  createMealEntry: vi.fn(),
  notifyMealsLogged: vi.fn(),
  addFavourite: vi.fn(),
  saveLog: vi.fn(),
}));

vi.mock("firebase/firestore");
vi.mock("@/lib/firebase", () => ({
  db: {},
  auth: { currentUser: { uid: "u1", getIdToken: async () => "test-token" } },
}));
vi.mock("@/lib/auth", () => ({
  useUid: () => "u1",
  useUidForStorageKey: () => "u1",
  useAuth: () => ({
    profile: { aiAnalysisEnabled: true },
    updateProfile: vi.fn(async () => ({ ok: true })),
  }),
}));
vi.mock("@/lib/subscription", () => ({
  useSubscription: () => ({ isPro: true }),
}));
vi.mock("@/lib/mealEntry", () => ({
  createMealEntry: api.createMealEntry,
  notifyMealsLogged: api.notifyMealsLogged,
}));
vi.mock("@/hooks/useFirestore", () => ({
  useDailyLogs: () => ({ saveLog: api.saveLog }),
}));
vi.mock("@/hooks/useMeals", () => ({
  useMeals: () => ({
    meals: [],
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
    addFavourite: api.addFavourite,
    removeFavourite: vi.fn(),
    restoreFavourite: vi.fn(),
  }),
}));
vi.mock("@/hooks/useEffectiveTargets", () => ({
  useEffectiveTargets: () => ({
    finalTarget: 2200,
    protein: 150,
    carbs: 250,
    fat: 70,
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
vi.mock("@/components/food/FoodHeroCard", () => ({ default: () => null }));
vi.mock("@/components/food/HeroDrillDownSheet", () => ({
  default: () => null,
}));
vi.mock("@/components/food/FoodTimeline", () => ({ default: () => null }));

vi.mock("@/components/ManualFoodLogger", () => ({
  ManualFoodLogger: (props: {
    open: boolean;
    barcode?: string | null;
    productName?: string;
    onClose: () => void;
    onSaved?: () => void;
  }) =>
    props.open ? (
      <div
        data-testid="stub-manual"
        data-barcode={props.barcode ?? ""}
        data-name={props.productName ?? ""}
      >
        <button onClick={() => props.onClose()}>stub-manual-back</button>
        <button
          onClick={() => {
            props.onSaved?.();
            props.onClose();
          }}
        >
          stub-manual-save
        </button>
      </div>
    ) : null,
}));

const NAMED = {
  barcode: "5012345678900",
  noNutrition: true as const,
  name: "Corner shop flapjack",
};
vi.mock("@/components/FoodAnalyzer", () => ({
  default: (props: {
    notFoundProduct?: ScannedProduct | null;
    onDescribeProduct?: () => void;
    onTypeProductDetails?: (product: ScannedProduct) => void;
  }) => (
    <div
      data-testid="stub-analyzer"
      data-not-found={JSON.stringify(props.notFoundProduct ?? null)}
    >
      <button onClick={() => props.onDescribeProduct?.()}>stub-describe</button>
      <button
        onClick={() =>
          props.onTypeProductDetails?.({ barcode: "5012345678900" })
        }
      >
        stub-details
      </button>
      <button onClick={() => props.onTypeProductDetails?.(NAMED)}>
        stub-named-details
      </button>
    </div>
  ),
}));

import type { ScannedProduct } from "@/components/FoodAnalyzer";
import Food from "../Food";

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

async function openScanner() {
  render(
    <MemoryRouter>
      <Food />
    </MemoryRouter>
  );
  fireEvent.click(await screen.findByRole("button", { name: "Scan a meal" }));
  return screen.findByTestId("stub-analyzer");
}

describe("Food — a barcode with no match", () => {
  it("Describe it opens the composer asking what the product is, with nothing typed", async () => {
    await openScanner();
    fireEvent.click(screen.getByText("stub-describe"));
    await waitFor(() =>
      expect(screen.queryByTestId("stub-analyzer")).toBeNull()
    );
    const composer = screen.getByRole("textbox", { name: "What did you eat" });
    expect(composer).toHaveAttribute("placeholder", "What is this product?");
    expect(composer).toHaveValue("");
  });

  it("Type details opens the product form with the code", async () => {
    await openScanner();
    fireEvent.click(screen.getByText("stub-details"));
    const form = await screen.findByTestId("stub-manual");
    expect(form.dataset.barcode).toBe("5012345678900");
    expect(screen.queryByTestId("stub-analyzer")).toBeNull();
  });

  it("goes back to the choice, not the camera, when the form is left unsaved", async () => {
    await openScanner();
    fireEvent.click(screen.getByText("stub-details"));
    await screen.findByTestId("stub-manual");
    await act(async () => {
      fireEvent.click(screen.getByText("stub-manual-back"));
    });
    const analyzer = await screen.findByTestId("stub-analyzer");
    expect(JSON.parse(analyzer.dataset.notFound!)).toEqual({
      barcode: "5012345678900",
    });
  });

  it("takes a known product's name to the form, and back to its own choice", async () => {
    await openScanner();
    fireEvent.click(screen.getByText("stub-named-details"));
    const form = await screen.findByTestId("stub-manual");
    expect(form.dataset.barcode).toBe(NAMED.barcode);
    expect(form.dataset.name).toBe(NAMED.name);
    await act(async () => {
      fireEvent.click(screen.getByText("stub-manual-back"));
    });
    const analyzer = await screen.findByTestId("stub-analyzer");
    expect(JSON.parse(analyzer.dataset.notFound!)).toEqual(NAMED);
  });

  it("stays closed once the product is saved", async () => {
    await openScanner();
    fireEvent.click(screen.getByText("stub-details"));
    await screen.findByTestId("stub-manual");
    await act(async () => {
      fireEvent.click(screen.getByText("stub-manual-save"));
    });
    expect(screen.queryByTestId("stub-manual")).toBeNull();
    expect(screen.queryByTestId("stub-analyzer")).toBeNull();
  });
});

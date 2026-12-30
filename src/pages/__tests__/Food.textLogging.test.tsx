import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { DAILY_AI_LIMITS } from "@/lib/dailyAiLimits";
import { MemoryRouter } from "react-router-dom";
import { toast } from "sonner";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { restoreRealTimers } from "@/test/fakeTimers";
import { groupText } from "@/test/localeGrouping";
import type { Meal } from "@/hooks/useMeals";

const api = vi.hoisted(() => ({
  isPro: true,
  createMealEntry: vi.fn(),
  notifyMealsLogged: vi.fn(),
  addFavourite: vi.fn(),
  saveLog: vi.fn(),
  diaryMeals: [] as Meal[],
  mealsState: {
    error: null as string | null,
    loading: false,
    serverConfirmed: true,
  },
  refreshMeals: vi.fn(),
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
  useSubscription: () => ({ isPro: api.isPro }),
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
    meals: api.diaryMeals,
    ...api.mealsState,
    refresh: api.refreshMeals,
    getMealsForDate: (date: string) =>
      api.diaryMeals.filter((meal) => meal.date === date),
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
  ManualFoodLogger: () => null,
}));

import Food from "../Food";
import { localDateString } from "@/lib/dateHelpers";
import { __resetOffSearchForTests } from "@/lib/offSearch";

const parsedMeal = {
  items: [
    {
      name: "Eggs",
      portionSize: "2 eggs",
      calories: 140,
      protein: 12,
      carbs: 0,
      fat: 10,
    },
  ],
};

beforeEach(() => {
  vi.clearAllMocks();
  __resetOffSearchForTests();
  api.isPro = true;
  api.createMealEntry.mockResolvedValue({ id: "m1" });
  api.saveLog.mockResolvedValue(undefined);
  api.diaryMeals = [];
  api.mealsState = { error: null, loading: false, serverConfirmed: true };
});
afterEach(async () => {
  await restoreRealTimers();
  cleanup();
  vi.unstubAllGlobals();
});

function startAnalysis(meal: unknown = parsedMeal) {
  let resolve!: (response: Response) => void;
  const response = new Promise<Response>((done) => {
    resolve = done;
  });
  const fetchMock = vi.fn((url: string) =>
    url.includes("analyzeFoodText")
      ? response
      : Promise.resolve({ ok: true, json: async () => ({ products: [] }) })
  );
  vi.stubGlobal("fetch", fetchMock);
  render(
    <MemoryRouter>
      <Food />
    </MemoryRouter>
  );
  const input = screen.getByLabelText("What did you eat");
  fireEvent.change(input, { target: { value: "2 eggs" } });
  fireEvent.click(screen.getByLabelText("Log meal"));
  return {
    input,
    fetchMock,
    finish: async () => {
      await act(async () => {
        resolve({ ok: true, json: async () => meal } as Response);
      });
      await waitFor(() => expect(api.notifyMealsLogged).toHaveBeenCalledOnce());
    },
  };
}

function submitLocalText(text: string) {
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => ({
      ok: true,
      json: async () => ({ items: [], products: [] }),
    }))
  );
  render(
    <MemoryRouter>
      <Food />
    </MemoryRouter>
  );
  const input = screen.getByLabelText("What did you eat");
  fireEvent.change(input, { target: { value: text } });
  fireEvent.click(screen.getByLabelText("Log meal"));
  return input;
}

describe("food text logging", () => {
  describe("explicit quantities need a compatible serving reference", () => {
    it.each([
      ["50g milk", "50g", "150ml milk", "150ml", 94, 5, 8, 5],
      ["500g milk", "500g", "150ml milk", "150ml", 94, 5, 8, 5],
      ["5ml olive oil", "5ml", "14g olive oil", "14g", 119, 0, 0, 14],
      ["50ml olive oil", "50ml", "14g olive oil", "14g", 119, 0, 0, 14],
    ] as const)(
      "keeps %s for correction instead of saving a differently measured serving",
      async (
        text,
        amount,
        corrected,
        portion,
        calories,
        protein,
        carbs,
        fat
      ) => {
        const warning = vi.spyOn(toast, "warning");
        try {
          const input = submitLocalText(text);
          // Wait for the real local parser's decision, including the wrong
          // save on an unfixed implementation, rather than passing too early.
          await waitFor(() =>
            expect(
              warning.mock.calls.length + api.createMealEntry.mock.calls.length
            ).toBeGreaterThan(0)
          );
          expect(api.createMealEntry).not.toHaveBeenCalled();
          expect(api.addFavourite).not.toHaveBeenCalled();
          expect(api.notifyMealsLogged).not.toHaveBeenCalled();
          expect(warning).toHaveBeenCalledWith(
            expect.stringMatching(/nothing (was )?logged/i),
            expect.objectContaining({
              id: "food-nl-warning",
              action: expect.objectContaining({ label: "Edit description" }),
            })
          );
          expect(
            String(warning.mock.calls.at(-1)?.[0]).toLowerCase()
          ).toContain(amount);
          expect(input).toHaveValue(text);
          expect(screen.getByLabelText("Log meal")).toBeEnabled();

          // A supported correction must still save the exact measured
          // payload; rejecting every quantity would fail this control.
          fireEvent.change(input, { target: { value: corrected } });
          fireEvent.click(screen.getByLabelText("Log meal"));
          await waitFor(() =>
            expect(api.notifyMealsLogged).toHaveBeenCalledOnce()
          );
          expect(api.createMealEntry).toHaveBeenCalledOnce();
          expect(api.createMealEntry).toHaveBeenCalledWith(
            "u1",
            expect.objectContaining({
              confidence: "nl-parse",
              foodName: corrected,
              totalCalories: calories,
              totalProtein: protein,
              totalCarbs: carbs,
              totalFat: fat,
              items: [
                {
                  name: corrected,
                  portionSize: portion,
                  calories,
                  protein,
                  carbs,
                  fat,
                },
              ],
            })
          );
          expect(input).toHaveValue("");
        } finally {
          warning.mockRestore();
        }
      }
    );

    it.each([
      ["150ml milk", "150ml", 94, 5, 8, 5],
      ["14g olive oil", "14g", 119, 0, 0, 14],
    ] as const)(
      "saves supported %s with its matching portion and macros",
      async (text, portion, calories, protein, carbs, fat) => {
        const warning = vi.spyOn(toast, "warning");
        try {
          submitLocalText(text);
          await waitFor(() =>
            expect(api.notifyMealsLogged).toHaveBeenCalledOnce()
          );
          expect(api.createMealEntry).toHaveBeenCalledWith(
            "u1",
            expect.objectContaining({
              confidence: "nl-parse",
              foodName: text,
              totalCalories: calories,
              totalProtein: protein,
              totalCarbs: carbs,
              totalFat: fat,
              items: [
                {
                  name: text,
                  portionSize: portion,
                  calories,
                  protein,
                  carbs,
                  fat,
                },
              ],
            })
          );
          expect(warning).not.toHaveBeenCalled();
        } finally {
          warning.mockRestore();
        }
      }
    );

    it("keeps the whole meal when only one measured food lacks a compatible reference", async () => {
      const warning = vi.spyOn(toast, "warning");
      try {
        const text = "2 eggs, 50g milk";
        const input = submitLocalText(text);
        await waitFor(() =>
          expect(
            warning.mock.calls.length + api.createMealEntry.mock.calls.length
          ).toBeGreaterThan(0)
        );
        expect(api.createMealEntry).not.toHaveBeenCalled();
        expect(api.addFavourite).not.toHaveBeenCalled();
        expect(api.notifyMealsLogged).not.toHaveBeenCalled();
        expect(String(warning.mock.calls.at(-1)?.[0])).toMatch(
          /nothing (was )?logged/i
        );
        expect(input).toHaveValue(text);

        fireEvent.change(input, { target: { value: "2 eggs, 150ml milk" } });
        fireEvent.click(screen.getByLabelText("Log meal"));
        await waitFor(() =>
          expect(api.notifyMealsLogged).toHaveBeenCalledOnce()
        );
        expect(api.createMealEntry).toHaveBeenCalledOnce();
        expect(api.createMealEntry).toHaveBeenCalledWith(
          "u1",
          expect.objectContaining({
            confidence: "nl-parse",
            totalCalories: 250,
            totalProtein: 17,
            totalCarbs: 10,
            totalFat: 15,
            items: expect.arrayContaining([
              expect.objectContaining({ name: "Eggs (x2)", calories: 156 }),
              expect.objectContaining({
                name: "150ml milk",
                portionSize: "150ml",
                calories: 94,
              }),
            ]),
          })
        );
      } finally {
        warning.mockRestore();
      }
    });
  });

  it.each([
    "chicken with tahini",
    "chicken and tahini",
    "creatine with tahini",
    "xylophone",
  ])(
    "keeps %s for correction without saving an incomplete meal",
    async (text) => {
      const warning = vi.spyOn(toast, "warning");
      vi.stubGlobal(
        "fetch",
        vi.fn(async () => ({
          ok: true,
          json: async () => ({ items: [], products: [] }),
        }))
      );
      render(
        <MemoryRouter>
          <Food />
        </MemoryRouter>
      );
      const input = screen.getByLabelText("What did you eat");
      fireEvent.change(input, { target: { value: text } });
      fireEvent.click(screen.getByLabelText("Log meal"));
      await waitFor(() =>
        expect(warning).toHaveBeenCalledWith(
          expect.stringMatching(/couldn’t find macros for/i),
          expect.objectContaining({
            id: "food-nl-warning",
            action: expect.objectContaining({ label: "Edit description" }),
          })
        )
      );
      expect(warning.mock.calls.at(-1)?.[0]).toMatch(/nothing (was )?logged/i);
      expect(api.createMealEntry).not.toHaveBeenCalled();
      expect(api.addFavourite).not.toHaveBeenCalled();
      expect(api.notifyMealsLogged).not.toHaveBeenCalled();
      expect(input).toHaveValue(text);
      expect(screen.getByLabelText("Log meal")).toBeEnabled();

      fireEvent.change(input, { target: { value: "chicken with rice" } });
      fireEvent.click(screen.getByLabelText("Log meal"));
      await waitFor(() => expect(api.createMealEntry).toHaveBeenCalledOnce());
      expect(api.createMealEntry).toHaveBeenCalledWith(
        "u1",
        expect.objectContaining({
          foodName: "Chicken with rice",
          totalCalories: 448,
          totalCarbs: 45,
        })
      );
      warning.mockRestore();
    }
  );

  it("saves a measured base and its side together, including the typed portion in the name", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({
        ok: true,
        json: async () => ({ items: [], products: [] }),
      }))
    );
    render(
      <MemoryRouter>
        <Food />
      </MemoryRouter>
    );
    fireEvent.change(screen.getByLabelText("What did you eat"), {
      target: { value: "200g chicken with rice" },
    });
    fireEvent.click(screen.getByLabelText("Log meal"));
    await waitFor(() => expect(api.createMealEntry).toHaveBeenCalledOnce());
    expect(api.createMealEntry).toHaveBeenCalledWith(
      "u1",
      expect.objectContaining({
        foodName: "200g chicken with rice",
        totalCalories: 531,
        totalProtein: 67,
        totalCarbs: 45,
      })
    );
  });

  it("logs a recognized zero-calorie food without warning that it is unknown", async () => {
    const warning = vi.spyOn(toast, "warning");
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({
        ok: true,
        json: async () => ({ items: [], products: [] }),
      }))
    );
    render(
      <MemoryRouter>
        <Food />
      </MemoryRouter>
    );
    fireEvent.change(screen.getByLabelText("What did you eat"), {
      target: { value: "creatine" },
    });
    fireEvent.click(screen.getByLabelText("Log meal"));
    await waitFor(() => expect(api.createMealEntry).toHaveBeenCalledOnce());
    expect(api.createMealEntry).toHaveBeenCalledWith(
      "u1",
      expect.objectContaining({
        totalCalories: 0,
      })
    );
    expect(warning).not.toHaveBeenCalled();
    warning.mockRestore();
  });

  it.each(["a new meal", "the same meal retyped", "another diary day"])(
    "preserves the newer draft for %s when an earlier analysis finishes",
    async (scenario) => {
      const date = localDateString();
      const { input, finish } = startAnalysis();
      expect(screen.getByLabelText("Log meal")).toBeDisabled();
      if (scenario === "another diary day") {
        fireEvent.click(screen.getByRole("button", { name: "Previous day" }));
      }
      fireEvent.change(input, { target: { value: "" } });
      const next = scenario === "the same meal retyped" ? "2 eggs" : "toast";
      fireEvent.change(input, { target: { value: next } });
      await finish();
      expect(input).toHaveValue(next);
      expect(screen.getByLabelText("Log meal")).toBeEnabled();
      expect(api.createMealEntry).toHaveBeenCalledOnce();
      expect(api.createMealEntry).toHaveBeenCalledWith(
        "u1",
        expect.objectContaining({ date, foodName: "Eggs" })
      );
    }
  );

  it("clears the submitted draft when the user has not started another one", async () => {
    const { input, finish } = startAnalysis();
    await finish();
    expect(input).toHaveValue("");
    expect(api.createMealEntry).toHaveBeenCalledOnce();
  });

  /* Logged with Return, the box kept its focus and, empty, opened its Log
     again list over the row just logged. */
  it("lets go of the box once the meal is logged", async () => {
    const { input, finish } = startAnalysis();
    act(() => input.focus());
    expect(input).toHaveFocus();
    await finish();
    expect(input).not.toHaveFocus();
    expect(screen.queryByText("Log again")).toBeNull();
  });

  it("falls back to local food parsing after a stalled request and preserves the next draft", async () => {
    vi.useFakeTimers();
    /* Pin the clock to the middle of the day before advancing it.
       `Food.tsx` reads `todayStr` from the shared day key, which checks
       the clock every 30 seconds, and this test advances fake timers by
       50 seconds in total. Run it inside the last minute before local
       midnight and the rollover flips `selectedDate`, whose own guard clears the
       typed draft on purpose — so the draft assertion at the end fails
       on the calendar rather than on the behaviour it is about.
       Measured: 23:59:20 fails, 12:00 passes, same code.

       Midday is derived from the current date rather than written as a
       literal, so the pin cannot expire the way a dated fixture would
       and it still moves under a shifted clock. */
    const middayToday = new Date();
    middayToday.setHours(12, 0, 0, 0);
    vi.setSystemTime(middayToday);
    const fetchMock = vi.fn(
      (_url: string, init: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          init.signal?.addEventListener("abort", () =>
            reject(new DOMException("Aborted", "AbortError"))
          );
        })
    );
    vi.stubGlobal("fetch", fetchMock);
    render(
      <MemoryRouter>
        <Food />
      </MemoryRouter>
    );
    const input = screen.getByLabelText("What did you eat");
    fireEvent.change(input, { target: { value: "2 eggs" } });
    fireEvent.click(screen.getByLabelText("Log meal"));
    fireEvent.change(input, { target: { value: "toast" } });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(30_000);
    });
    expect(fetchMock).toHaveBeenCalledOnce();
    expect(api.createMealEntry).not.toHaveBeenCalled();
    expect(screen.getByLabelText("Log meal")).toBeDisabled();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(20_000);
    });
    expect(api.createMealEntry).toHaveBeenCalledOnce();
    expect(api.createMealEntry).toHaveBeenCalledWith(
      "u1",
      expect.objectContaining({
        confidence: "nl-parse",
        totalCalories: expect.any(Number),
        items: [
          expect.objectContaining({ name: expect.stringMatching(/egg/i) }),
        ],
      })
    );
    expect(input).toHaveValue("toast");
    expect(screen.getByLabelText("Log meal")).toBeEnabled();
  });
});

/* A meal typed and not logged survives a tab switch (`foodDraft`), and a
   meal the words could not be read into offers the manual form. */
/* Owner's recording, 29 November 2026: the field's placeholder rotates
   through examples while it is idle and stopped where it was on focus, so
   it stood at "Eggs" over the unfiltered Log again list, which read as a
   search for eggs that had not filtered anything. Focused, it asks for a
   search. */
describe("the composer's placeholder", () => {
  it("asks for a search while the field is focused, whatever example it showed", () => {
    // Only the rotation's interval is faked; afterEach restores the clock
    // (restoreRealTimers).
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    // An empty field: a draft another case kept for the visit
    // (`foodDraft`) would stop the rotation.
    sessionStorage.clear();
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({ ok: true, json: async () => ({}) }))
    );
    render(
      <MemoryRouter>
        <Food />
      </MemoryRouter>
    );
    const input = screen.getByLabelText("What did you eat");
    expect(input).toHaveAttribute("placeholder", "Search a food");
    act(() => {
      vi.advanceTimersByTime(2 * 2800);
    });
    expect(input).toHaveAttribute("placeholder", "Try “eggs on toast”");
    fireEvent.focus(input);
    expect(input).toHaveAttribute("placeholder", "Search a food");
  });
});

describe("Food — a match from the foods the app knows", () => {
  beforeEach(() => {
    sessionStorage.clear();
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({ ok: true, json: async () => ({ products: [] }) }))
    );
    render(
      <MemoryRouter>
        <Food />
      </MemoryRouter>
    );
  });
  const type = (value: string) => {
    const box = screen.getByLabelText("What did you eat");
    fireEvent.focus(box);
    fireEvent.change(box, { target: { value } });
    return box;
  };

  it("opens how much for a food typed alone, and logs what was chosen", async () => {
    type("oatm");
    fireEvent.click(await screen.findByRole("button", { name: /^Oatmeal\b/ }));
    const sheet = await screen.findByRole("dialog", { name: "Oatmeal" });
    // Our own figures, so no credit to Open Food Facts.
    expect(sheet).not.toHaveTextContent("Open Food Facts");
    expect(api.createMealEntry).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Log food" }));
    await waitFor(() => expect(api.createMealEntry).toHaveBeenCalledOnce());
    expect(api.createMealEntry.mock.calls[0][1]).toMatchObject({
      foodName: "Oatmeal",
    });
    expect(api.notifyMealsLogged).toHaveBeenCalledWith(
      expect.anything(),
      ["m1"],
      "Logged Oatmeal",
      { path: "typeahead" }
    );
  });

  it("finishes the words of a longer meal, and opens nothing", async () => {
    const box = type("2 eggs, oatm");
    fireEvent.click(await screen.findByRole("button", { name: /^Oatmeal\b/ }));
    expect(box).toHaveValue("2 eggs, oatmeal");
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(api.createMealEntry).not.toHaveBeenCalled();
  });
});

describe("a typed meal, kept and recovered", () => {
  beforeEach(() => sessionStorage.clear());

  it("comes back after leaving the page before it was logged", () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({ ok: true, json: async () => ({ products: [] }) }))
    );
    const first = render(
      <MemoryRouter>
        <Food />
      </MemoryRouter>
    );
    fireEvent.change(screen.getByLabelText("What did you eat"), {
      target: { value: "2 eggs and toast" },
    });
    first.unmount();
    render(
      <MemoryRouter>
        <Food />
      </MemoryRouter>
    );
    expect(screen.getByLabelText("What did you eat")).toHaveValue(
      "2 eggs and toast"
    );
  });

  /* The list under the box is the focused field's. A kept meal used to
     open it over the page (the usual row's Log among it) before the
     person had touched anything. */
  it("opens its list only once the box is focused again, and searches nothing", async () => {
    const fetchMock = vi.fn(async (_url: string) => ({
      ok: true,
      json: async () => ({ hits: [] }),
    }));
    vi.stubGlobal("fetch", fetchMock);
    const first = render(
      <MemoryRouter>
        <Food />
      </MemoryRouter>
    );
    const typed = screen.getByLabelText("What did you eat");
    fireEvent.focus(typed);
    fireEvent.change(typed, { target: { value: "Oatmeal & Banana" } });
    const offer = "Search online for “Oatmeal & Banana”";
    await screen.findByText(offer);
    first.unmount();

    render(
      <MemoryRouter>
        <Food />
      </MemoryRouter>
    );
    await act(() => new Promise((done) => setTimeout(done, 600)));
    expect(screen.queryByText(offer)).not.toBeInTheDocument();

    fireEvent.focus(screen.getByLabelText("What did you eat"));
    expect(await screen.findByText(offer)).toBeInTheDocument();
    expect(
      fetchMock.mock.calls.some(([url]) => url.includes("openfoodfacts"))
    ).toBe(false);
  });

  it("offers to log it manually when a food can't be read", async () => {
    const warning = vi.spyOn(toast, "warning");
    try {
      submitLocalText("xylophone");
      await waitFor(() =>
        expect(warning).toHaveBeenCalledWith(
          expect.stringMatching(/couldn’t find macros for/i),
          expect.objectContaining({
            cancel: expect.objectContaining({ label: "Log manually" }),
          })
        )
      );
    } finally {
      warning.mockRestore();
    }
  });
});

describe("a typed meal once the day's AI reads are used", () => {
  const WHY = "You’ve used today’s AI reads, so this was read on your phone.";
  const LIMIT = {
    status: 429,
    body: {
      reason: "ai-daily-limit",
      remaining: 0,
      limit: DAILY_AI_LIMITS.pro,
    },
  };
  const typeWith = (
    refusal: { status: number; body: unknown },
    text = "2 eggs"
  ) => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) =>
        url.includes("analyzeFoodText")
          ? {
              ok: false,
              status: refusal.status,
              json: async () => refusal.body,
            }
          : { ok: true, json: async () => ({ products: [] }) }
      )
    );
    render(
      <MemoryRouter>
        <Food />
      </MemoryRouter>
    );
    fireEvent.change(screen.getByLabelText("What did you eat"), {
      target: { value: text },
    });
    fireEvent.click(screen.getByLabelText("Log meal"));
  };

  /* In the toast that answers the meal, never one of its own: the first
     build raised a second toast, and the log's own covered it at once. */
  it("is read on the phone and logged, and the log's toast says why", async () => {
    const info = vi.spyOn(toast, "info");
    typeWith(LIMIT);
    await waitFor(() =>
      expect(api.notifyMealsLogged).toHaveBeenCalledWith(
        "u1",
        ["m1"],
        "Logged Eggs (x2), 156 kcal",
        { path: "nl" },
        WHY
      )
    );
    expect(api.createMealEntry).toHaveBeenCalledWith(
      "u1",
      expect.objectContaining({ confidence: "nl-parse" })
    );
    expect(info).not.toHaveBeenCalled();
  });

  it("says why when the phone could not read it either", async () => {
    const warning = vi.spyOn(toast, "warning");
    typeWith(LIMIT, "zzqx");
    await waitFor(() =>
      expect(warning).toHaveBeenCalledWith(
        expect.stringContaining("Nothing logged"),
        expect.objectContaining({ description: WHY })
      )
    );
    expect(api.createMealEntry).not.toHaveBeenCalled();
  });

  it("does not blame the limit for another failure", async () => {
    typeWith({ status: 429, body: { error: "Rate limit reached." } });
    await waitFor(() => expect(api.notifyMealsLogged).toHaveBeenCalledOnce());
    expect(api.notifyMealsLogged.mock.calls[0][4]).toBeUndefined();
  });
});

describe("a typed meal's figures as the model writes them", () => {
  /* The text path mapped the model's macros raw: "~140 kcal" was not a
     number, so the meal was blocked, and a protein it left out made the
     saved total NaN (stripUndefined keeps NaN), read back as 0. */
  const eggs = (fields: Record<string, unknown>) => ({
    items: [{ name: "Eggs", portionSize: "2 eggs", ...fields }],
  });

  it("reads a figure written with words and units, and a missing macro as 0", async () => {
    const { finish } = startAnalysis(
      eggs({ calories: "~140 kcal", protein: "12g", carbs: 0 })
    );
    await finish();
    const saved = api.createMealEntry.mock.calls[0][1];
    expect(saved).toMatchObject({
      confidence: "ai-parse",
      totalCalories: 140,
      totalProtein: 12,
      totalFat: 0,
    });
    expect(Number.isNaN(saved.totalFat)).toBe(false);
  });

  it("reads the meal locally when the model gave no calorie figure", async () => {
    const { finish } = startAnalysis(
      eggs({ calories: "about a hundred", protein: 12, carbs: 0, fat: 10 })
    );
    await finish();
    expect(api.createMealEntry).toHaveBeenCalledWith(
      "u1",
      expect.objectContaining({ confidence: "nl-parse" })
    );
  });
});

describe("food diary read recovery", () => {
  it("shows Retry instead of an empty diary, and keeps date navigation available", () => {
    api.mealsState.error = "failed";
    render(
      <MemoryRouter>
        <Food />
      </MemoryRouter>
    );
    expect(screen.getByRole("alert")).toHaveTextContent(
      "Couldn’t load your food diary."
    );
    expect(screen.queryByLabelText("What did you eat")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(api.refreshMeals).toHaveBeenCalledOnce();
    expect(screen.getByRole("button", { name: /previous day/i })).toBeEnabled();
  });
  it("keeps the selected date accessible while loading", () => {
    api.mealsState.loading = true;
    render(
      <MemoryRouter>
        <Food />
      </MemoryRouter>
    );
    expect(screen.getByRole("button", { name: /previous day/i })).toBeEnabled();
    expect(screen.getByRole("status", { name: "Loading" })).toBeInTheDocument();
    expect(api.saveLog).not.toHaveBeenCalled();
  });
});

describe("food daily log consistency", () => {
  const mealOn = (date: string): Meal => ({
    id: "last-meal",
    date,
    foodName: "Eggs",
    items: [],
    totalCalories: 140,
    totalProtein: 12,
    totalCarbs: 1,
    totalFat: 10,
    confidence: "high",
    createdAt: null,
  });
  const diary = () => (
    <MemoryRouter>
      <Food />
    </MemoryRouter>
  );

  it("clears the meal count after the last meal is deleted, without resetting other log fields", async () => {
    const date = localDateString();
    api.diaryMeals = [mealOn(date)];
    const view = render(diary());
    await waitFor(() =>
      expect(api.saveLog).toHaveBeenCalledWith({ date, meals: 1 })
    );
    api.saveLog.mockClear();

    api.diaryMeals = [];
    view.rerender(diary());

    await waitFor(() =>
      expect(api.saveLog).toHaveBeenCalledWith({ date, meals: 0 })
    );
  });

  it("does not clear a count from an empty cached snapshot before the server confirms it", async () => {
    api.mealsState.serverConfirmed = false;
    const view = render(diary());
    expect(api.saveLog).not.toHaveBeenCalled();

    api.mealsState.serverConfirmed = true;
    view.rerender(diary());
    await waitFor(() =>
      expect(api.saveLog).toHaveBeenCalledWith({
        date: localDateString(),
        meals: 0,
      })
    );
  });

  it("waits for the selected date's read while switching to an empty day", async () => {
    api.diaryMeals = [mealOn(localDateString())];
    const view = render(diary());
    await waitFor(() => expect(api.saveLog).toHaveBeenCalled());
    api.saveLog.mockClear();

    api.mealsState.loading = true;
    api.mealsState.serverConfirmed = false;
    fireEvent.click(screen.getByRole("button", { name: /previous day/i }));
    expect(api.saveLog).not.toHaveBeenCalled();

    api.mealsState.loading = false;
    api.mealsState.serverConfirmed = true;
    view.rerender(diary());
    const previous = new Date();
    previous.setDate(previous.getDate() - 1);
    await waitFor(() =>
      expect(api.saveLog).toHaveBeenCalledWith({
        date: localDateString(previous),
        meals: 0,
      })
    );
  });
});

/* The page with the box focused: a free account's, where the phone reads the
   words itself, unless said otherwise. */
function openFood(
  answer: (url: string) => unknown = () => ({ hits: [] }),
  isPro = false
) {
  sessionStorage.clear();
  api.isPro = isPro;
  const fetchMock = vi.fn(async (url: string) => ({
    ok: true,
    json: async () => answer(url),
  }));
  vi.stubGlobal("fetch", fetchMock);
  render(
    <MemoryRouter>
      <Food />
    </MemoryRouter>
  );
  const box = screen.getByLabelText("What did you eat");
  fireEvent.focus(box);
  return {
    box,
    type: (value: string) => fireEvent.change(box, { target: { value } }),
    enter: () => fireEvent.keyDown(box, { key: "Enter" }),
    searches: () =>
      fetchMock.mock.calls
        .map(([url]) => url)
        .filter((url) => url.includes("openfoodfacts")),
  };
}

const PARTY_RINGS = {
  product_name: "Party Rings",
  brands: ["Fox's"],
  serving_size: "15 g",
  unique_scans_n: 100,
  nutriments: {
    "energy-kcal_100g": 475,
    proteins_100g: 7,
    carbohydrates_100g: 62,
    fat_100g: 21,
  },
};

/* It ran on every pause in the typing, which Open Food Facts forbids, and
   asked for food from a country that does not exist. */
describe("the online search", () => {
  it("runs from its row and never from typing", async () => {
    const food = openFood(() => ({ hits: [PARTY_RINGS] }));
    for (const text of ["pa", "party ri", "2 party rings"]) food.type(text);
    await act(() => new Promise((done) => setTimeout(done, 700)));
    expect(food.searches()).toEqual([]);

    // The amount is not part of the food.
    fireEvent.click(screen.getByText("Search online for “party rings”"));
    expect(screen.getByText("Searching online…")).toBeInTheDocument();
    fireEvent.click(
      await screen.findByRole("button", { name: /^Party Rings\b/ })
    );
    expect(food.searches()).toHaveLength(1);
    expect(food.searches()[0]).toMatch(
      /^https:\/\/search\.openfoodfacts\.org\/search\?q=party%20rings&/
    );
    expect(
      await screen.findByRole("dialog", { name: "Party Rings" })
    ).toHaveTextContent("Fox's · per 15 g");
  });

  it("keeps the foods written before the one that was found", async () => {
    const food = openFood(() => ({ hits: [PARTY_RINGS] }));
    food.type("2 eggs, party rings");
    fireEvent.click(screen.getByText("Search online for “party rings”"));
    fireEvent.click(
      await screen.findByRole("button", { name: /^Party Rings\b/ })
    );
    expect(food.box).toHaveValue("2 eggs");
  });

  it("shows an answer only for the words it was for", async () => {
    let finish!: (body: unknown) => void;
    const food = openFood(() => new Promise((done) => (finish = done)));
    food.type("party rings");
    fireEvent.click(screen.getByText("Search online for “party rings”"));
    await waitFor(() => expect(finish).toBeDefined());
    food.type("party rings choc");
    await act(async () => finish({ hits: [PARTY_RINGS] }));
    expect(screen.queryByRole("button", { name: /^Party Rings\b/ })).toBeNull();
    expect(
      screen.getByText("Search online for “party rings choc”")
    ).toBeInTheDocument();
    // Back to them, and it is there without asking again.
    food.type("party rings");
    expect(
      screen.getByRole("button", { name: /^Party Rings\b/ })
    ).toBeInTheDocument();
    expect(food.searches()).toHaveLength(1);
  });

  it("says in the list when it failed, over no food and in no toast", async () => {
    const error = vi.spyOn(toast, "error");
    try {
      let up = false;
      const food = openFood(() => {
        if (!up) throw new Error("down");
        return { hits: [] };
      });
      food.type("banana");
      fireEvent.click(screen.getByText("Search online for “banana”"));
      expect(
        await screen.findByText("Couldn’t search online.")
      ).toBeInTheDocument();
      expect(screen.getByText("Banana")).toBeInTheDocument();
      expect(error).not.toHaveBeenCalled();
      up = true;
      fireEvent.click(screen.getByRole("button", { name: "Retry" }));
      expect(await screen.findByText("No matches online")).toBeInTheDocument();
      expect(food.searches()).toHaveLength(2);
    } finally {
      error.mockRestore();
    }
  });
});

describe("Return in the meal box", () => {
  it("logs a meal the phone can read, first time", async () => {
    const food = openFood();
    food.type("beans on toast");
    expect(
      screen.getByRole("button", { name: "Log Beans, Toast" })
    ).toBeInTheDocument();
    food.enter();
    await waitFor(() => expect(api.createMealEntry).toHaveBeenCalledOnce());
    expect(food.searches()).toEqual([]);
  });

  it("looks up a food nothing here can read, and says so if asked again", async () => {
    const warning = vi.spyOn(toast, "warning");
    try {
      const food = openFood();
      food.type("2 eggs, zzqxv");
      food.enter();
      expect(await screen.findByText("No matches online")).toBeInTheDocument();
      expect(food.searches()).toHaveLength(1);
      expect(food.searches()[0]).toContain("q=zzqxv&");
      expect(warning).not.toHaveBeenCalled();
      food.enter();
      await waitFor(() =>
        expect(warning).toHaveBeenCalledWith(
          expect.stringMatching(/couldn’t find macros for: zzqxv/i),
          expect.anything()
        )
      );
      expect(food.searches()).toHaveLength(1);
      expect(food.box).toHaveValue("2 eggs, zzqxv");
    } finally {
      warning.mockRestore();
    }
  });

  it("names the food it could not read when that is not the last one", async () => {
    const warning = vi.spyOn(toast, "warning");
    try {
      const food = openFood();
      food.type("zzqxv, partyringz");
      food.enter();
      await waitFor(() => expect(warning).toHaveBeenCalled());
      expect(food.searches()).toEqual([]);
    } finally {
      warning.mockRestore();
    }
  });
});

/* "6 chicken nuggets" was saved as six chicken breasts, 1,488 kcal, and the
   only word about it was "1 item logged". */
describe("a typed meal the phone is not sure of", () => {
  const send = (food: ReturnType<typeof openFood>, text: string) => {
    food.type(text);
    fireEvent.click(screen.getByLabelText("Log meal"));
  };

  it("is shown with its calories before anything is saved", async () => {
    const food = openFood();
    send(food, "6 chicken bites");
    const question = await screen.findByRole("alertdialog", {
      name: "Is this right?",
    });
    expect(question).toHaveTextContent(
      `“Chicken bites (x6)” was read as 900g of chicken, ${groupText(1488)} kcal. “bites” wasn’t counted.`
    );
    expect(api.createMealEntry).not.toHaveBeenCalled();
    expect(api.addFavourite).not.toHaveBeenCalled();
  });

  it("is saved on Log, without the working behind it", async () => {
    const food = openFood();
    send(food, "6 chicken bites");
    const question = await screen.findByRole("alertdialog");
    fireEvent.click(within(question).getByRole("button", { name: "Log" }));
    await waitFor(() => expect(api.createMealEntry).toHaveBeenCalledOnce());
    const saved = api.createMealEntry.mock.calls[0][1];
    expect(saved.totalCalories).toBe(1488);
    expect(JSON.stringify(saved)).not.toContain("readAs");
    expect(food.box).toHaveValue("");
  });

  it("goes back to the words on Edit, with nothing saved", async () => {
    const food = openFood();
    send(food, "6 chicken bites");
    const question = await screen.findByRole("alertdialog");
    fireEvent.click(within(question).getByRole("button", { name: "Edit" }));
    await waitFor(() => expect(food.box).toHaveFocus());
    expect(food.box).toHaveValue("6 chicken bites");
    expect(api.createMealEntry).not.toHaveBeenCalled();
    expect(screen.getByLabelText("Log meal")).toBeEnabled();
  });

  it("is not asked about when every word was read, and the toast says what was", async () => {
    const food = openFood();
    send(food, "6 chicken nuggets");
    await waitFor(() => expect(api.notifyMealsLogged).toHaveBeenCalledOnce());
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(api.notifyMealsLogged.mock.calls[0][2]).toBe(
      "Logged Chicken nuggets (x6), 261 kcal"
    );
  });

  it("counts a decimal comma as part of its number, not as a second food", async () => {
    const food = openFood();
    send(food, "1,5 bananas");
    await waitFor(() => expect(api.notifyMealsLogged).toHaveBeenCalledOnce());
    expect(api.notifyMealsLogged.mock.calls[0][2]).toBe(
      "Logged Bananas (x1.5), 158 kcal"
    );
  });

  it.each([
    ["a guess", false, "6 chicken bites", true],
    ["words the AI reads", true, "chicken and party rings bake", true],
    ["words nothing here can read", false, "zzqxv", false],
  ])("tells VoiceOver whether %s can be logged", async (_, pro, text, can) => {
    openFood(undefined, pro).type(text);
    expect(
      await screen.findByText(
        can
          ? "No match in the list. Log meal logs what you typed."
          : "No foods found",
        {},
        { timeout: 2000 }
      )
    ).toHaveAttribute("role", "status");
  });

  it("is asked about for a Pro account too, when the phone read it", async () => {
    const food = openFood(() => ({ items: [] }));
    cleanup();
    api.isPro = true;
    render(
      <MemoryRouter>
        <Food />
      </MemoryRouter>
    );
    const box = screen.getByLabelText("What did you eat");
    fireEvent.change(box, { target: { value: "6 chicken bites" } });
    fireEvent.click(screen.getByLabelText("Log meal"));
    expect(await screen.findByRole("alertdialog")).toHaveTextContent(
      "900g of chicken"
    );
    expect(food.searches()).toEqual([]);
  });
});

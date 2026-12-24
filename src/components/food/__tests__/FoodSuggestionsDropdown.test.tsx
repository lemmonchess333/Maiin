/* eslint-disable @typescript-eslint/no-explicit-any */
import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import type { PantrySuggestion } from "../FoodSuggestionsDropdown";

vi.mock("framer-motion", () => {
  const motionProxy = new Proxy(
    {},
    {
      get: (_t: any, prop: string) => (props: any) => {
        const { initial: _i, animate: _a, transition: _tn, ...rest } = props;
        const Tag = prop === "create" ? "div" : prop;
        return <Tag {...rest} />;
      },
    }
  );
  return {
    m: motionProxy,
    motion: motionProxy,
    LazyMotion: ({ children }: any) => <>{children}</>,
    domAnimation: {},
    domMax: {},
  };
});
vi.mock("@/lib/haptic", () => ({ haptic: vi.fn() }));

import FoodSuggestionsDropdown, {
  type QuickAddSection,
  type OFFResult,
} from "../FoodSuggestionsDropdown";
import type { QuickAddItem } from "@/lib/quickAddOrder";

function makePantry(over: Partial<PantrySuggestion> = {}): PantrySuggestion {
  return {
    id: over.id ?? "oats",
    name: over.name ?? "Oats",
    calories: over.calories ?? 200,
    protein: over.protein ?? 8,
    carbs: over.carbs ?? 30,
    fat: over.fat ?? 4,
    servingSize: over.servingSize ?? "1 bowl",
    useCount: over.useCount ?? 3,
    source: over.source ?? "manual",
    ...(over.kind ? { kind: over.kind } : {}),
    ...(over.recipe ? { recipe: over.recipe } : {}),
  };
}

describe("FoodSuggestionsDropdown — pantry section (PR 4)", () => {
  it("renders the 'Your pantry' header + items at the top when pantryResults is non-empty", () => {
    render(
      <FoodSuggestionsDropdown
        suggestions={[]}
        offResults={[]}
        pantryResults={[makePantry({ name: "Greek yoghurt" })]}
        offEmpty={false}
        offSearchQuery={null}
        onSelectSuggestion={vi.fn()}
        onSelectOff={vi.fn()}
        onSelectPantry={vi.fn()}
        onLogManually={vi.fn()}
      />
    );
    expect(screen.getByText(/your pantry/i)).toBeInTheDocument();
    expect(screen.getByText("Greek yoghurt")).toBeInTheDocument();
  });

  it("does NOT render the 'Your pantry' header when pantryResults is empty", () => {
    render(
      <FoodSuggestionsDropdown
        suggestions={[
          {
            name: "Banana",
            calories: 100,
            protein: 1,
            carbs: 25,
            fat: 0,
            serving: "1 medium",
          },
        ]}
        offResults={[]}
        pantryResults={[]}
        offEmpty={false}
        offSearchQuery={null}
        onSelectSuggestion={vi.fn()}
        onSelectOff={vi.fn()}
        onSelectPantry={vi.fn()}
        onLogManually={vi.fn()}
      />
    );
    expect(screen.queryByText(/your pantry/i)).toBeNull();
  });

  it("fires onSelectPantry with the picked item", () => {
    const onSelectPantry = vi.fn();
    const oats = makePantry({ id: "oats", name: "Oats" });
    render(
      <FoodSuggestionsDropdown
        suggestions={[]}
        offResults={[]}
        pantryResults={[oats]}
        offEmpty={false}
        offSearchQuery={null}
        onSelectSuggestion={vi.fn()}
        onSelectOff={vi.fn()}
        onSelectPantry={onSelectPantry}
        onLogManually={vi.fn()}
      />
    );
    fireEvent.click(screen.getByText("Oats"));
    expect(onSelectPantry).toHaveBeenCalledWith(oats);
  });

  it("renders pantry section above local DB suggestions in the DOM order", () => {
    render(
      <FoodSuggestionsDropdown
        suggestions={[
          {
            name: "Banana",
            calories: 100,
            protein: 1,
            carbs: 25,
            fat: 0,
            serving: "1 medium",
          },
        ]}
        offResults={[]}
        pantryResults={[makePantry({ id: "oats", name: "Oats" })]}
        offEmpty={false}
        offSearchQuery={null}
        onSelectSuggestion={vi.fn()}
        onSelectOff={vi.fn()}
        onSelectPantry={vi.fn()}
        onLogManually={vi.fn()}
      />
    );
    const oatsButton = screen.getByText("Oats");
    const bananaButton = screen.getByText(/Banana/);
    // Pantry section's button must appear before the local DB
    // section's button in document order.
    expect(
      oatsButton.compareDocumentPosition(bananaButton) &
        Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy();
  });

  it("renders multiple pantry items in the order received (no internal sort)", () => {
    render(
      <FoodSuggestionsDropdown
        suggestions={[]}
        offResults={[]}
        pantryResults={[
          makePantry({ id: "a", name: "Apple" }),
          makePantry({ id: "b", name: "Bread" }),
          makePantry({ id: "c", name: "Cheese" }),
        ]}
        offEmpty={false}
        offSearchQuery={null}
        onSelectSuggestion={vi.fn()}
        onSelectOff={vi.fn()}
        onSelectPantry={vi.fn()}
        onLogManually={vi.fn()}
      />
    );
    const buttons = screen.getAllByRole("button");
    const labels = buttons.map((b) => b.textContent ?? "");
    const apple = labels.findIndex((l) => l.includes("Apple"));
    const bread = labels.findIndex((l) => l.includes("Bread"));
    const cheese = labels.findIndex((l) => l.includes("Cheese"));
    expect(apple).toBeLessThan(bread);
    expect(bread).toBeLessThan(cheese);
  });
});

function makeOff(over: Partial<OFFResult> = {}): OFFResult {
  return {
    name: over.name ?? "Granola",
    brand: over.brand ?? "",
    calories: over.calories ?? 400,
    protein: over.protein ?? 10,
    carbs: over.carbs ?? 60,
    fat: over.fat ?? 12,
    servingSize: over.servingSize ?? "100g",
    unitConfidence: over.unitConfidence,
  };
}

function renderOff(offResults: OFFResult[]) {
  render(
    <FoodSuggestionsDropdown
      suggestions={[]}
      offResults={offResults}
      pantryResults={[]}
      offEmpty={false}
      offSearchQuery="granola"
      onSelectSuggestion={vi.fn()}
      onSelectOff={vi.fn()}
      onSelectPantry={vi.fn()}
      onLogManually={vi.fn()}
    />
  );
}

describe("FoodSuggestionsDropdown — OFF serving-size hint (Eval4 slice)", () => {
  it("shows 'serving size needed' instead of 'per …' on a low-confidence row", () => {
    renderOff([makeOff({ unitConfidence: "low", servingSize: "100g" })]);
    expect(screen.getByText(/serving size needed/i)).toBeInTheDocument();
    expect(screen.queryByText(/per 100g/i)).toBeNull();
  });

  it("shows 'per <serving>' and no hint on a high-confidence row", () => {
    renderOff([makeOff({ unitConfidence: "high", servingSize: "40g" })]);
    expect(screen.getByText(/per 40g/i)).toBeInTheDocument();
    expect(screen.queryByText(/serving size needed/i)).toBeNull();
  });
});

/* ── wave2 D: empty-focus Quick Add section ─────────────────────────────
   The standing FoodQuickAddRow chip strip was retired; its items render
   here while the input is focused + empty. The long-press → remove
   gesture suite below is PORTED from FoodQuickAddRow.test.tsx (coverage
   moved with the feature, not deleted). */

import { beforeEach, afterEach } from "vitest";
import { CALORIE_UNIT } from "@/utils/formatNutrition";

function makeItem(over: Partial<QuickAddItem> = {}): QuickAddItem {
  return {
    key: over.key ?? "oats",
    name: over.name ?? "Oats",
    cal: over.cal ?? 200,
    pro: over.pro ?? 8,
    carb: over.carb ?? 30,
    fat: over.fat ?? 4,
    portionSize: over.portionSize ?? "1 bowl",
    favouriteId: over.favouriteId,
  };
}

function renderQuickAdd(quickAdd: Partial<QuickAddSection> = {}) {
  const section: QuickAddSection = {
    items: [makeItem()],
    asExamples: false,
    adding: null,
    onAdd: vi.fn(),
    onRemove: vi.fn(),
    ...quickAdd,
  };
  render(
    <FoodSuggestionsDropdown
      suggestions={[]}
      offResults={[]}
      pantryResults={[]}
      quickAdd={section}
      offEmpty={false}
      offSearchQuery={null}
      onSelectSuggestion={vi.fn()}
      onSelectOff={vi.fn()}
      onSelectPantry={vi.fn()}
      onLogManually={vi.fn()}
    />
  );
  return section;
}

describe("FoodSuggestionsDropdown — empty-focus Log again (wave2 D)", () => {
  it("renders the user's items under a 'Log again' header, with the calorie unit", () => {
    renderQuickAdd({ items: [makeItem({ name: "Protein Shake", cal: 250 })] });
    expect(screen.getByText("Log again")).toBeInTheDocument();
    expect(screen.getByText("Protein Shake")).toBeInTheDocument();
    expect(
      screen.getByText(new RegExp(`250 ${CALORIE_UNIT}`))
    ).toBeInTheDocument();
  });

  it("gives each food its drawing, its portion and calories on one line, then Log", () => {
    renderQuickAdd({
      items: [
        makeItem({ name: "Protein Shake", portionSize: "1 bottle", cal: 250 }),
      ],
    });
    const row = screen.getByRole("button", { name: /protein shake/i });
    expect(row).toHaveAccessibleName(
      `Protein Shake 1 bottle\u00A0· 250 ${CALORIE_UNIT} Log`
    );
    expect(row.querySelector("img")).toHaveAttribute("aria-hidden", "true");
    expect(row.lastElementChild).toHaveTextContent(/^Log$/);
  });

  it("frames seeded items as 'Examples' for cold-start accounts", () => {
    renderQuickAdd({ asExamples: true });
    expect(screen.getByText(/examples/i)).toBeInTheDocument();
    expect(screen.queryByText("Log again")).toBeNull();
  });

  /* Trim1 call 4: the heading and the list's last row both read "Quick
     add", for a list of foods and for a form that takes calories with
     no name. The row keeps the name (Mob2 call 4, and MacroFactor,
     MyFitnessPal, Lifesum and Life Reset use it for the same thing). */
  it("says Quick add of one thing only, the by-number row", () => {
    renderQuickAdd({ items: [makeItem({ name: "Protein Shake", cal: 250 })] });
    const said = screen.getAllByText(/quick add/i);
    expect(said).toHaveLength(1);
    expect(said[0].closest("button")).toHaveAccessibleName(
      "Quick add Calories and macros, no name needed"
    );
  });

  /* Mob2 (call 4): the way to calories without a name is named in the
     list, beside the no-results row's Log manually. */
  it("ends with a Quick add row that opens the form, for examples too", () => {
    const onLogManually = vi.fn();
    render(
      <FoodSuggestionsDropdown
        suggestions={[]}
        offResults={[]}
        pantryResults={[]}
        quickAdd={{
          items: [makeItem({ name: "Oats" })],
          asExamples: true,
          adding: null,
          onAdd: vi.fn(),
        }}
        offEmpty={false}
        offSearchQuery={null}
        onSelectSuggestion={vi.fn()}
        onSelectOff={vi.fn()}
        onSelectPantry={vi.fn()}
        onLogManually={onLogManually}
      />
    );
    fireEvent.click(
      screen.getByRole("button", {
        name: "Quick add Calories and macros, no name needed",
      })
    );
    expect(onLogManually).toHaveBeenCalledTimes(1);
  });

  it("tap fires onAdd with the item (instant-log semantics)", () => {
    const onAdd = vi.fn();
    const item = makeItem({ name: "Oats" });
    renderQuickAdd({ items: [item], onAdd });
    fireEvent.click(screen.getByRole("button", { name: /oats/i }));
    expect(onAdd).toHaveBeenCalledWith(item);
  });

  it("rows are disabled while a save is in flight (adding non-null)", () => {
    const onAdd = vi.fn();
    renderQuickAdd({ adding: "oats", onAdd });
    const row = screen.getByRole("button", { name: /oats/i });
    expect(row).toBeDisabled();
    fireEvent.click(row);
    expect(onAdd).not.toHaveBeenCalled();
  });

  it("renders nothing when quickAdd is null (typed-query mode untouched)", () => {
    render(
      <FoodSuggestionsDropdown
        suggestions={[]}
        offResults={[]}
        pantryResults={[makePantry({ name: "Greek yoghurt" })]}
        quickAdd={null}
        offEmpty={false}
        offSearchQuery={null}
        onSelectSuggestion={vi.fn()}
        onSelectOff={vi.fn()}
        onSelectPantry={vi.fn()}
        onLogManually={vi.fn()}
      />
    );
    expect(screen.queryByText(/quick add/i)).toBeNull();
    expect(screen.queryByText(/examples/i)).toBeNull();
    expect(screen.getByText("Greek yoghurt")).toBeInTheDocument();
  });
});

describe("FoodSuggestionsDropdown quick-add — long-press → remove (ported from FoodQuickAddRow)", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("fires onRemove after 500ms hold on a favourite-backed row", () => {
    const onRemove = vi.fn();
    const onAdd = vi.fn();
    renderQuickAdd({
      items: [makeItem({ favouriteId: "oats" })],
      onRemove,
      onAdd,
    });
    const row = screen.getByRole("button", { name: /oats/i });
    fireEvent.pointerDown(row, { clientX: 100, clientY: 100 });
    vi.advanceTimersByTime(500);
    expect(onRemove).toHaveBeenCalledWith("oats", "Oats");
    expect(onAdd).not.toHaveBeenCalled();
  });

  it("does NOT fire on a row without a favouriteId (recents/defaults)", () => {
    const onRemove = vi.fn();
    renderQuickAdd({ items: [makeItem({ favouriteId: undefined })], onRemove });
    const row = screen.getByRole("button", { name: /oats/i });
    fireEvent.pointerDown(row, { clientX: 100, clientY: 100 });
    vi.advanceTimersByTime(600);
    expect(onRemove).not.toHaveBeenCalled();
  });

  it("cancels the long-press when the finger drifts > 10px (scroll intent)", () => {
    const onRemove = vi.fn();
    renderQuickAdd({ items: [makeItem({ favouriteId: "oats" })], onRemove });
    const row = screen.getByRole("button", { name: /oats/i });
    fireEvent.pointerDown(row, { clientX: 100, clientY: 100 });
    fireEvent.pointerMove(row, { clientX: 130, clientY: 100 });
    vi.advanceTimersByTime(600);
    expect(onRemove).not.toHaveBeenCalled();
  });

  it("cancels the long-press on early release (pointerUp before 500ms)", () => {
    const onRemove = vi.fn();
    renderQuickAdd({ items: [makeItem({ favouriteId: "oats" })], onRemove });
    const row = screen.getByRole("button", { name: /oats/i });
    fireEvent.pointerDown(row, { clientX: 100, clientY: 100 });
    vi.advanceTimersByTime(300);
    fireEvent.pointerUp(row);
    vi.advanceTimersByTime(300);
    expect(onRemove).not.toHaveBeenCalled();
  });

  it("suppresses the trailing click after a long-press (ghost-click guard)", () => {
    const onRemove = vi.fn();
    const onAdd = vi.fn();
    renderQuickAdd({
      items: [makeItem({ favouriteId: "oats" })],
      onRemove,
      onAdd,
    });
    const row = screen.getByRole("button", { name: /oats/i });
    fireEvent.pointerDown(row, { clientX: 100, clientY: 100 });
    vi.advanceTimersByTime(500);
    fireEvent.click(row);
    expect(onRemove).toHaveBeenCalledTimes(1);
    expect(onAdd).not.toHaveBeenCalled();
  });

  it("swallows the click after a long hold held on past the window, counted from the lift", () => {
    const onRemove = vi.fn();
    const onAdd = vi.fn();
    renderQuickAdd({
      items: [makeItem({ favouriteId: "oats" })],
      onRemove,
      onAdd,
    });
    const row = screen.getByRole("button", { name: /oats/i });
    fireEvent.pointerDown(row, { clientX: 100, clientY: 100 });
    vi.advanceTimersByTime(500);
    expect(onRemove).toHaveBeenCalledTimes(1);
    // The finger stays down well past the window, then lifts.
    vi.advanceTimersByTime(800);
    fireEvent.pointerUp(window);
    fireEvent.click(row);
    expect(onAdd).not.toHaveBeenCalled();
    // A tap once the window has passed still logs.
    vi.advanceTimersByTime(400);
    fireEvent.click(row);
    expect(onAdd).toHaveBeenCalledTimes(1);
  });

  it("calls onAdd on a normal tap (no long-press)", () => {
    const onAdd = vi.fn();
    renderQuickAdd({ items: [makeItem({ favouriteId: "oats" })], onAdd });
    fireEvent.click(screen.getByRole("button", { name: /oats/i }));
    expect(onAdd).toHaveBeenCalledTimes(1);
  });

  it("preventDefault on contextmenu for favourite rows, no-op otherwise", () => {
    renderQuickAdd({
      items: [
        makeItem({ name: "Oats", key: "oats", favouriteId: "oats" }),
        makeItem({ name: "Toast", key: "toast", favouriteId: undefined }),
      ],
    });
    const oats = screen.getByRole("button", { name: /oats/i });
    const toastRow = screen.getByRole("button", { name: /toast/i });

    const oatsEvent = new MouseEvent("contextmenu", {
      bubbles: true,
      cancelable: true,
    });
    oats.dispatchEvent(oatsEvent);
    expect(oatsEvent.defaultPrevented).toBe(true);

    const toastEvent = new MouseEvent("contextmenu", {
      bubbles: true,
      cancelable: true,
    });
    toastRow.dispatchEvent(toastEvent);
    expect(toastEvent.defaultPrevented).toBe(false);
  });
});

/**
 * Four look-alike rows, four different outcomes.
 *
 * A pantry row and a local-DB row render identically and do opposite
 * things: one saves a meal on the spot, the other only types the name
 * into the input. Verified against Food.tsx's handlers, not assumed —
 * handlePantrySelect and handleQuickMealAdd both save, while
 * handleSuggestionSelect calls setNlInput and handleOFFSelect opens
 * ServingSizeDrawer. These pin the VERB against the handler each row
 * actually calls, so a future rewiring cannot leave the label behind.
 */
describe("FoodSuggestionsDropdown — each row says what tapping it does", () => {
  it("a local database match says Select, and only fills the input", () => {
    const onSelectSuggestion = vi.fn();
    render(
      <FoodSuggestionsDropdown
        suggestions={[
          {
            name: "Porridge",
            serving: "1 bowl",
            calories: 180,
            protein: 6,
            carbs: 30,
            fat: 3,
          } as any,
        ]}
        offResults={[]}
        pantryResults={[]}
        offEmpty={false}
        offSearchQuery={null}
        onSelectSuggestion={onSelectSuggestion}
        onSelectOff={vi.fn()}
        onSelectPantry={vi.fn()}
        onLogManually={vi.fn()}
      />
    );

    expect(screen.getByText("Select")).toBeInTheDocument();
    expect(screen.queryByText("Log")).not.toBeInTheDocument();
    // The portion and calorie detail the row already carried survives.
    expect(screen.getByText(/1 bowl/)).toBeInTheDocument();
    expect(
      screen.getByText(new RegExp(`180 ${CALORIE_UNIT}`))
    ).toBeInTheDocument();

    fireEvent.click(screen.getByText("Porridge"));
    expect(onSelectSuggestion).toHaveBeenCalledTimes(1);
  });

  it("a pantry match says Log — it commits a meal, unlike its identical-looking neighbour", () => {
    const onSelectPantry = vi.fn();
    render(
      <FoodSuggestionsDropdown
        suggestions={[]}
        offResults={[]}
        pantryResults={[makePantry()]}
        offEmpty={false}
        offSearchQuery={null}
        onSelectSuggestion={vi.fn()}
        onSelectOff={vi.fn()}
        onSelectPantry={onSelectPantry}
        onLogManually={vi.fn()}
      />
    );

    expect(screen.getByText("Log")).toBeInTheDocument();
    expect(screen.queryByText("Select")).not.toBeInTheDocument();
    expect(screen.getByText(/1 bowl/)).toBeInTheDocument();
    expect(
      screen.getByText(new RegExp(`200 ${CALORIE_UNIT}`))
    ).toBeInTheDocument();

    fireEvent.click(screen.getByText("Oats"));
    expect(onSelectPantry).toHaveBeenCalledTimes(1);
  });

  it("a database result says Choose portion, and no longer shows a Plus", () => {
    /* The Plus icon was the one affordance pointing at the wrong
       outcome: it reads "log this", but the tap opens the serving
       drawer. Pinning its ABSENCE is the half that stops it coming
       back alongside the label. */
    renderOff([makeOff()]);

    expect(screen.getByText("Choose portion")).toBeInTheDocument();
    expect(document.querySelector(".lucide-plus")).toBeNull();
    expect(
      screen.getByText(new RegExp(`400 ${CALORIE_UNIT}`))
    ).toBeInTheDocument();
    expect(screen.getByText(/per 100g/)).toBeInTheDocument();
  });

  it("a Quick Add row says Log, but an EXAMPLE row says Select", () => {
    /* handleQuickMealAdd returns early with setNlInput for an example
       item — the same section renders both, so one label for the
       section would be wrong half the time. */
    renderQuickAdd({ items: [makeItem()], asExamples: false });
    expect(screen.getByText("Log")).toBeInTheDocument();
    expect(screen.getByText(/1 bowl/)).toBeInTheDocument();

    cleanup();

    /* makeItem() builds its object field-by-field rather than
       spreading, so `example` has to be set on the result. */
    renderQuickAdd({
      items: [{ ...makeItem(), example: true }],
      asExamples: true,
    });
    expect(screen.getByText("Select")).toBeInTheDocument();
    expect(screen.queryByText("Log")).not.toBeInTheDocument();
  });

  /* Logging food is orange wherever it appears (Food10, Polish3 call 3):
     a row that logs says so in the food colour, and a row that only
     fills the box stays grey. */
  it("says Log in the food colour, and Select in the row's grey", () => {
    renderQuickAdd({ items: [makeItem()], asExamples: false });
    expect(screen.getByText("Log")).toHaveClass("text-nutrition-strong");
    cleanup();
    renderQuickAdd({
      items: [{ ...makeItem(), example: true }],
      asExamples: true,
    });
    expect(screen.getByText("Select")).toHaveClass("text-muted-foreground");
  });
});

describe("FoodSuggestionsDropdown — the Open Food Facts credit", () => {
  /* Open Food Facts' licence (ODbL) asks for a credit wherever its data
     is shown, and the database rows are its data. */
  it("credits Open Food Facts once, under its results", () => {
    renderOff([makeOff({ name: "Muesli" }), makeOff({ name: "Oat bar" })]);
    expect(screen.getByText("Oat bar")).toBeInTheDocument();
    expect(screen.getAllByText("Food data from Open Food Facts")).toHaveLength(
      1
    );
  });

  it("shows no credit when no row came from Open Food Facts", () => {
    render(
      <FoodSuggestionsDropdown
        suggestions={[
          {
            name: "Banana",
            calories: 100,
            protein: 1,
            carbs: 25,
            fat: 0,
            serving: "1 medium",
          },
        ]}
        offResults={[]}
        pantryResults={[makePantry({ name: "Greek yoghurt" })]}
        offEmpty={false}
        offSearchQuery={null}
        onSelectSuggestion={vi.fn()}
        onSelectOff={vi.fn()}
        onSelectPantry={vi.fn()}
        onLogManually={vi.fn()}
      />
    );
    expect(screen.getByText("Banana")).toBeInTheDocument();
    expect(screen.getByText("Greek yoghurt")).toBeInTheDocument();
    expect(
      screen.queryByText("Food data from Open Food Facts")
    ).not.toBeInTheDocument();
  });
});

describe("FoodSuggestionsDropdown — recipes and My foods & recipes", () => {
  it("labels recipe rows and wires the pantry portion edit button", () => {
    const onEditPantryPortion = vi.fn();
    const chilli = makePantry({
      id: "chilli",
      name: "Beef chilli",
      servingSize: "1 serving",
      kind: "recipe",
    });
    render(
      <FoodSuggestionsDropdown
        suggestions={[]}
        offResults={[]}
        pantryResults={[chilli]}
        offEmpty={false}
        offSearchQuery={null}
        onSelectSuggestion={vi.fn()}
        onSelectOff={vi.fn()}
        onSelectPantry={vi.fn()}
        onEditPantryPortion={onEditPantryPortion}
        onLogManually={vi.fn()}
      />
    );
    expect(screen.getByText(/Recipe · 1 serving/)).toBeInTheDocument();
    fireEvent.click(
      screen.getByRole("button", { name: "Change portion for Beef chilli" })
    );
    expect(onEditPantryPortion).toHaveBeenCalledWith(chilli);
  });

  it("places My foods & recipes above Quick add when onOpenMyFoods is supplied", () => {
    const onOpenMyFoods = vi.fn();
    render(
      <FoodSuggestionsDropdown
        suggestions={[]}
        offResults={[]}
        pantryResults={[]}
        quickAdd={{
          items: [makeItem({ name: "Oats" })],
          asExamples: false,
          adding: null,
          onAdd: vi.fn(),
        }}
        offEmpty={false}
        offSearchQuery={null}
        onSelectSuggestion={vi.fn()}
        onSelectOff={vi.fn()}
        onSelectPantry={vi.fn()}
        onOpenMyFoods={onOpenMyFoods}
        onLogManually={vi.fn()}
      />
    );
    const buttons = screen.getAllByRole("button");
    const myFoodsBtn = screen.getByRole("button", {
      name: /My foods & recipes/i,
    });
    const quickAddBtn = screen.getByRole("button", {
      name: /^Quick add\b/,
    });
    expect(buttons.indexOf(myFoodsBtn)).toBeLessThan(
      buttons.indexOf(quickAddBtn)
    );
    expect(buttons[buttons.length - 1]).toBe(quickAddBtn);
    fireEvent.click(myFoodsBtn);
    expect(onOpenMyFoods).toHaveBeenCalledOnce();
  });
});

describe("FoodSuggestionsDropdown — the online search failed", () => {
  const show = (
    offFailure: "failed" | "retrying",
    pantryResults: PantrySuggestion[],
    onRetryOff = vi.fn()
  ) => {
    render(
      <FoodSuggestionsDropdown
        suggestions={[]}
        offResults={[]}
        pantryResults={pantryResults}
        offFailure={offFailure}
        onRetryOff={onRetryOff}
        offEmpty={false}
        offSearchQuery="oats"
        onSelectSuggestion={vi.fn()}
        onSelectOff={vi.fn()}
        onSelectPantry={vi.fn()}
        onLogManually={vi.fn()}
      />
    );
    return onRetryOff;
  };

  it("says so under the foods it found, with Retry", () => {
    const onRetryOff = show("failed", [makePantry()]);
    expect(screen.getByText("Oats")).toBeInTheDocument();
    expect(
      screen.getByText("Couldn’t search online for more.")
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(onRetryOff).toHaveBeenCalledOnce();
  });

  it("holds Retry while it is searching again", () => {
    show("retrying", [makePantry()]);
    expect(screen.getByText("Searching online…")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Retry" })).toBeDisabled();
  });

  it("leaves it to the page's toast when no foods were found", () => {
    show("failed", []);
    expect(screen.queryByText("Couldn’t search online for more.")).toBeNull();
  });
});

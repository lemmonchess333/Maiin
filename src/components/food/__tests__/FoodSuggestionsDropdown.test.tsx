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
  type OnlineSearch,
  type QuickAddSection,
} from "../FoodSuggestionsDropdown";
import type { OFFResult } from "@/lib/offSearch";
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

/** A row's own button, from its food's name: "+ Log" is another beside it. */
const row = (name: string) => screen.getByText(name).closest("button")!;

describe("FoodSuggestionsDropdown — pantry section (PR 4)", () => {
  it("heads the person's own foods 'Yours', at the top", () => {
    render(
      <FoodSuggestionsDropdown
        suggestions={[]}
        offResults={[]}
        pantryResults={[makePantry({ name: "Greek yoghurt" })]}
        onSelectSuggestion={vi.fn()}
        onSelectOff={vi.fn()}
        onSelectPantry={vi.fn()}
        onEditPantryPortion={vi.fn()}
        onLogManually={vi.fn()}
      />
    );
    expect(screen.getByText("Yours")).toBeInTheDocument();
    expect(screen.getByText("Greek yoghurt")).toBeInTheDocument();
  });

  it("names neither group when none of the matches is the person's own", () => {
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
        onSelectSuggestion={vi.fn()}
        onSelectOff={vi.fn()}
        onSelectPantry={vi.fn()}
        onEditPantryPortion={vi.fn()}
        onLogManually={vi.fn()}
      />
    );
    expect(screen.queryByText("Yours")).toBeNull();
    expect(screen.queryByText("More")).toBeNull();
  });

  it("logs the picked food from its Log button", () => {
    const onSelectPantry = vi.fn();
    const oats = makePantry({ id: "oats", name: "Oats" });
    render(
      <FoodSuggestionsDropdown
        suggestions={[]}
        offResults={[]}
        pantryResults={[oats]}
        onSelectSuggestion={vi.fn()}
        onSelectOff={vi.fn()}
        onSelectPantry={onSelectPantry}
        onEditPantryPortion={vi.fn()}
        onLogManually={vi.fn()}
      />
    );
    fireEvent.click(screen.getByRole("button", { name: "Log Oats" }));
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
        onSelectSuggestion={vi.fn()}
        onSelectOff={vi.fn()}
        onSelectPantry={vi.fn()}
        onEditPantryPortion={vi.fn()}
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
        onSelectSuggestion={vi.fn()}
        onSelectOff={vi.fn()}
        onSelectPantry={vi.fn()}
        onEditPantryPortion={vi.fn()}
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
      onSelectSuggestion={vi.fn()}
      onSelectOff={vi.fn()}
      onSelectPantry={vi.fn()}
      onEditPantryPortion={vi.fn()}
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
    onEditPortion: vi.fn(),
    onRemove: vi.fn(),
    ...quickAdd,
  };
  render(
    <FoodSuggestionsDropdown
      suggestions={[]}
      offResults={[]}
      pantryResults={[]}
      quickAdd={section}
      onSelectSuggestion={vi.fn()}
      onSelectOff={vi.fn()}
      onSelectPantry={vi.fn()}
      onEditPantryPortion={vi.fn()}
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
    expect(row("Protein Shake")).toHaveAccessibleName(
      `Protein Shake 1 bottle\u00A0· 250 ${CALORIE_UNIT} Change how much`
    );
    expect(row("Protein Shake").querySelector("img")).toHaveAttribute(
      "aria-hidden",
      "true"
    );
    expect(
      screen.getByRole("button", { name: "Log Protein Shake" })
    ).toHaveTextContent(/^Log$/);
    expect(
      screen.getByText("Tap a food to change how much")
    ).toBeInTheDocument();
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
          onEditPortion: vi.fn(),
        }}
        onSelectSuggestion={vi.fn()}
        onSelectOff={vi.fn()}
        onSelectPantry={vi.fn()}
        onEditPantryPortion={vi.fn()}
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

  it("Log saves the item there and then, and the row opens how much", () => {
    const onAdd = vi.fn();
    const item = makeItem({ name: "Oats" });
    const { onEditPortion } = renderQuickAdd({ items: [item], onAdd });
    fireEvent.click(row("Oats"));
    expect(onEditPortion).toHaveBeenCalledWith(item);
    expect(onAdd).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Log Oats" }));
    expect(onAdd).toHaveBeenCalledWith(item);
  });

  it("rows are disabled while a save is in flight (adding non-null)", () => {
    const onAdd = vi.fn();
    renderQuickAdd({ adding: "oats", onAdd });
    const log = screen.getByRole("button", { name: "Log Oats" });
    expect(row("Oats")).toBeDisabled();
    expect(log).toBeDisabled();
    fireEvent.click(log);
    expect(onAdd).not.toHaveBeenCalled();
  });

  it("renders nothing when quickAdd is null (typed-query mode untouched)", () => {
    render(
      <FoodSuggestionsDropdown
        suggestions={[]}
        offResults={[]}
        pantryResults={[makePantry({ name: "Greek yoghurt" })]}
        quickAdd={null}
        onSelectSuggestion={vi.fn()}
        onSelectOff={vi.fn()}
        onSelectPantry={vi.fn()}
        onEditPantryPortion={vi.fn()}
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
    const onEditPortion = vi.fn();
    renderQuickAdd({
      items: [makeItem({ favouriteId: "oats" })],
      onRemove,
      onEditPortion,
    });
    const held = row("Oats");
    fireEvent.pointerDown(held, { clientX: 100, clientY: 100 });
    vi.advanceTimersByTime(500);
    expect(onRemove).toHaveBeenCalledWith("oats", "Oats");
    expect(onEditPortion).not.toHaveBeenCalled();
  });

  it("does NOT fire on a row without a favouriteId (recents/defaults)", () => {
    const onRemove = vi.fn();
    renderQuickAdd({ items: [makeItem({ favouriteId: undefined })], onRemove });
    const held = row("Oats");
    fireEvent.pointerDown(held, { clientX: 100, clientY: 100 });
    vi.advanceTimersByTime(600);
    expect(onRemove).not.toHaveBeenCalled();
  });

  it("cancels the long-press when the finger drifts > 10px (scroll intent)", () => {
    const onRemove = vi.fn();
    renderQuickAdd({ items: [makeItem({ favouriteId: "oats" })], onRemove });
    const held = row("Oats");
    fireEvent.pointerDown(held, { clientX: 100, clientY: 100 });
    fireEvent.pointerMove(held, { clientX: 130, clientY: 100 });
    vi.advanceTimersByTime(600);
    expect(onRemove).not.toHaveBeenCalled();
  });

  it("cancels the long-press on early release (pointerUp before 500ms)", () => {
    const onRemove = vi.fn();
    renderQuickAdd({ items: [makeItem({ favouriteId: "oats" })], onRemove });
    const held = row("Oats");
    fireEvent.pointerDown(held, { clientX: 100, clientY: 100 });
    vi.advanceTimersByTime(300);
    fireEvent.pointerUp(held);
    vi.advanceTimersByTime(300);
    expect(onRemove).not.toHaveBeenCalled();
  });

  it("suppresses the trailing click after a long-press (ghost-click guard)", () => {
    const onRemove = vi.fn();
    const onEditPortion = vi.fn();
    renderQuickAdd({
      items: [makeItem({ favouriteId: "oats" })],
      onRemove,
      onEditPortion,
    });
    const held = row("Oats");
    fireEvent.pointerDown(held, { clientX: 100, clientY: 100 });
    vi.advanceTimersByTime(500);
    fireEvent.click(held);
    expect(onRemove).toHaveBeenCalledTimes(1);
    expect(onEditPortion).not.toHaveBeenCalled();
  });

  it("swallows the click after a long hold held on past the window, counted from the lift", () => {
    const onRemove = vi.fn();
    const onEditPortion = vi.fn();
    renderQuickAdd({
      items: [makeItem({ favouriteId: "oats" })],
      onRemove,
      onEditPortion,
    });
    const held = row("Oats");
    fireEvent.pointerDown(held, { clientX: 100, clientY: 100 });
    vi.advanceTimersByTime(500);
    expect(onRemove).toHaveBeenCalledTimes(1);
    // The finger stays down well past the window, then lifts.
    vi.advanceTimersByTime(800);
    fireEvent.pointerUp(window);
    fireEvent.click(held);
    expect(onEditPortion).not.toHaveBeenCalled();
    // A tap once the window has passed still opens it.
    vi.advanceTimersByTime(400);
    fireEvent.click(held);
    expect(onEditPortion).toHaveBeenCalledTimes(1);
  });

  it("opens how much on a normal tap (no long-press)", () => {
    const onEditPortion = vi.fn();
    renderQuickAdd({
      items: [makeItem({ favouriteId: "oats" })],
      onEditPortion,
    });
    fireEvent.click(row("Oats"));
    expect(onEditPortion).toHaveBeenCalledTimes(1);
  });

  it("preventDefault on contextmenu for favourite rows, no-op otherwise", () => {
    renderQuickAdd({
      items: [
        makeItem({ name: "Oats", key: "oats", favouriteId: "oats" }),
        makeItem({ name: "Toast", key: "toast", favouriteId: undefined }),
      ],
    });
    const oats = row("Oats");
    const toastRow = row("Toast");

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
 * Rows that look alike, and what each one's tap does: a "+ Log" saves a meal
 * on the spot, a chevron opens how much, and an arrow only fills the box.
 * Verified against Food.tsx's handlers, not assumed. These pin the end of
 * the row against the handler it calls, so a rewiring cannot leave the sign
 * behind (§14bd).
 */
describe("FoodSuggestionsDropdown — each row says what tapping it does", () => {
  const porridge = {
    name: "Porridge",
    serving: "1 bowl",
    calories: 180,
    protein: 6,
    carbs: 30,
    fat: 3,
  };
  const match = (suggestionsFill: boolean) => {
    const onSelectSuggestion = vi.fn();
    render(
      <FoodSuggestionsDropdown
        suggestions={[porridge]}
        suggestionsFill={suggestionsFill}
        offResults={[]}
        pantryResults={[]}
        onSelectSuggestion={onSelectSuggestion}
        onSelectOff={vi.fn()}
        onSelectPantry={vi.fn()}
        onEditPantryPortion={vi.fn()}
        onLogManually={vi.fn()}
      />
    );
    return onSelectSuggestion;
  };
  const logs = () => screen.queryByRole("button", { name: /^Log / });
  const signs = () => ({
    opens: document.querySelector(".lucide-chevron-right") !== null,
    fills: document.querySelector(".lucide-arrow-up-left") !== null,
  });

  it("a food the app knows opens how much, and logs nothing by itself", () => {
    const onSelectSuggestion = match(false);
    expect(row("Porridge")).toHaveAccessibleName(/Choose portion$/);
    expect(signs()).toEqual({ opens: true, fills: false });
    expect(logs()).toBeNull();
    expect(screen.getByText(/1 bowl/)).toBeInTheDocument();
    expect(
      screen.getByText(new RegExp(`180 ${CALORIE_UNIT}`))
    ).toBeInTheDocument();
    fireEvent.click(row("Porridge"));
    expect(onSelectSuggestion).toHaveBeenCalledWith(porridge);
  });

  it("the same food in a longer meal only finishes the words", () => {
    match(true);
    expect(row("Porridge")).toHaveAccessibleName(/Fill in the box$/);
    expect(signs()).toEqual({ opens: false, fills: true });
    expect(logs()).toBeNull();
  });

  it("a saved food logs from its button, and its row changes how much", () => {
    const onSelectPantry = vi.fn();
    const onEditPantryPortion = vi.fn();
    render(
      <FoodSuggestionsDropdown
        suggestions={[]}
        offResults={[]}
        pantryResults={[makePantry()]}
        onSelectSuggestion={vi.fn()}
        onSelectOff={vi.fn()}
        onSelectPantry={onSelectPantry}
        onEditPantryPortion={onEditPantryPortion}
        onLogManually={vi.fn()}
      />
    );
    // Logging food is orange wherever it appears (Food10, Polish3 call 3).
    expect(logs()).toHaveClass("text-nutrition-strong");
    expect(signs()).toEqual({ opens: false, fills: false });
    expect(screen.getByText(/1 bowl/)).toBeInTheDocument();
    expect(
      screen.getByText("Tap a food to change how much")
    ).toBeInTheDocument();

    fireEvent.click(row("Oats"));
    expect(onEditPantryPortion).toHaveBeenCalledTimes(1);
    expect(onSelectPantry).not.toHaveBeenCalled();
    fireEvent.click(logs()!);
    expect(onSelectPantry).toHaveBeenCalledTimes(1);
  });

  it("an online result opens how much, and shows no plus", () => {
    /* A plus reads "log this", but the tap opens the serving drawer. */
    renderOff([makeOff()]);
    expect(row("Granola")).toHaveAccessibleName(/Choose portion$/);
    expect(document.querySelector(".lucide-plus")).toBeNull();
    expect(signs().opens).toBe(true);
    expect(
      screen.getByText(new RegExp(`400 ${CALORIE_UNIT}`))
    ).toBeInTheDocument();
    expect(screen.getByText(/per 100g/)).toBeInTheDocument();
  });

  it("a food to log again logs, but an EXAMPLE only fills the box", () => {
    /* handleQuickMealAdd returns early with setNlInput for an example
       item — the same section renders both. */
    renderQuickAdd({ items: [makeItem()], asExamples: false });
    expect(logs()).not.toBeNull();
    expect(screen.getByText(/1 bowl/)).toBeInTheDocument();

    cleanup();

    /* makeItem() builds its object field-by-field rather than
       spreading, so `example` has to be set on the result. */
    const example = { ...makeItem(), example: true };
    const section = renderQuickAdd({ items: [example], asExamples: true });
    expect(logs()).toBeNull();
    expect(signs().fills).toBe(true);
    expect(screen.queryByText("Tap a food to change how much")).toBeNull();
    fireEvent.click(row("Oats"));
    expect(section.onAdd).toHaveBeenCalledWith(example);
    expect(section.onEditPortion).not.toHaveBeenCalled();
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
        onSelectSuggestion={vi.fn()}
        onSelectOff={vi.fn()}
        onSelectPantry={vi.fn()}
        onEditPantryPortion={vi.fn()}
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

describe("FoodSuggestionsDropdown — recipes and My foods and recipes", () => {
  it("labels recipe rows, and opens how much from the row", () => {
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
        onSelectSuggestion={vi.fn()}
        onSelectOff={vi.fn()}
        onSelectPantry={vi.fn()}
        onEditPantryPortion={onEditPantryPortion}
        onLogManually={vi.fn()}
      />
    );
    expect(screen.getByText(/Recipe · 1 serving/)).toBeInTheDocument();
    fireEvent.click(
      screen.getByRole("button", { name: /^Beef chilli\b.*Change how much$/ })
    );
    expect(onEditPantryPortion).toHaveBeenCalledWith(chilli);
  });

  it("places My foods and recipes above Quick add when onOpenMyFoods is supplied", () => {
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
          onEditPortion: vi.fn(),
        }}
        onSelectSuggestion={vi.fn()}
        onSelectOff={vi.fn()}
        onSelectPantry={vi.fn()}
        onEditPantryPortion={vi.fn()}
        onOpenMyFoods={onOpenMyFoods}
        onLogManually={vi.fn()}
      />
    );
    const buttons = screen.getAllByRole("button");
    const myFoodsBtn = screen.getByRole("button", {
      name: /My foods and recipes/i,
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

describe("FoodSuggestionsDropdown: the online search", () => {
  const show = (
    state: OnlineSearch["state"],
    over: { offResults?: OFFResult[]; pantryResults?: PantrySuggestion[] } = {}
  ) => {
    const onSearch = vi.fn();
    const onLogManually = vi.fn();
    render(
      <FoodSuggestionsDropdown
        suggestions={[]}
        offResults={[]}
        pantryResults={[]}
        online={{ query: "hobnobs", state, onSearch }}
        onSelectSuggestion={vi.fn()}
        onSelectOff={vi.fn()}
        onSelectPantry={vi.fn()}
        onEditPantryPortion={vi.fn()}
        onLogManually={onLogManually}
        {...over}
      />
    );
    return { onSearch, onLogManually };
  };

  it("is offered under the foods found, and asks only when it is tapped", () => {
    const { onSearch } = show("ready", { pantryResults: [makePantry()] });
    expect(screen.getByText("Oats")).toBeInTheDocument();
    expect(onSearch).not.toHaveBeenCalled();
    fireEvent.click(
      screen.getByRole("button", { name: "Search online for “hobnobs”" })
    );
    expect(onSearch).toHaveBeenCalledOnce();
  });

  it("says it is searching, and does not ask twice", () => {
    const { onSearch } = show("searching");
    const button = screen.getByRole("button", { name: "Searching online…" });
    expect(button).toHaveAttribute("aria-disabled", "true");
    // Disabled for real, it would drop the focus and close the list.
    expect(button).toBeEnabled();
    fireEvent.click(button);
    expect(onSearch).not.toHaveBeenCalled();
  });

  it("gives way to what it found", () => {
    show("found", { offResults: [makeOff({ name: "Hobnobs" })] });
    expect(screen.getByText("Hobnobs")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /search online/i })).toBeNull();
  });

  it("says when nothing was found, with the form as the way on", () => {
    const { onLogManually } = show("none");
    expect(screen.getByText("No matches online")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Log manually/ }));
    expect(onLogManually).toHaveBeenCalledOnce();
  });

  it.each([
    ["failed", "Couldn’t search online."],
    ["busy", "Too many searches. Try again in a minute."],
  ] as const)("%s is said in words, with both ways on", (state, words) => {
    const { onSearch, onLogManually } = show(state);
    expect(screen.getByText(words)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(onSearch).toHaveBeenCalledOnce();
    fireEvent.click(screen.getByRole("button", { name: "Log manually" }));
    expect(onLogManually).toHaveBeenCalledOnce();
  });
});

describe("FoodSuggestionsDropdown: a meal the phone can read", () => {
  it("is offered to be logged, with its calories", () => {
    /* The list said "No matches found" over "beans on toast", which Send
       logged. */
    const onLogTyped = vi.fn();
    render(
      <FoodSuggestionsDropdown
        suggestions={[]}
        offResults={[]}
        pantryResults={[]}
        typedMeal={{ name: "Beans, Toast", calories: 242 }}
        onLogTyped={onLogTyped}
        online={{ query: "beans on toast", state: "ready", onSearch: vi.fn() }}
        onSelectSuggestion={vi.fn()}
        onSelectOff={vi.fn()}
        onSelectPantry={vi.fn()}
        onEditPantryPortion={vi.fn()}
        onLogManually={vi.fn()}
      />
    );
    expect(screen.queryByText(/no matches/i)).toBeNull();
    expect(
      screen.getByText(new RegExp(`242 ${CALORIE_UNIT}`))
    ).toBeInTheDocument();
    // Words read back, with one thing to do: no button round the words.
    expect(screen.getByText("Beans, Toast").closest("button")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Log Beans, Toast" }));
    expect(onLogTyped).toHaveBeenCalledOnce();
  });
});

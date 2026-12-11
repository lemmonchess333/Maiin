import { memo, useCallback, useState } from "react";
import { useHoldRepeat } from "@/hooks/useHoldRepeat";
import { useInFlightGuard } from "@/hooks/useInFlightGuard";
import { CopyPlus, RotateCcw, Trash2, X } from "lucide-react";
import { THEME } from "@/lib/theme";
import { haptic } from "@/lib/haptic";
import { cn } from "@/lib/utils";
import { BottomSheet } from "@/components/ui/BottomSheet";
import Button from "@/components/ui/Button";
import RollingNumber from "@/components/ui/RollingNumber";
import { FIELD_FOCUS_RING } from "@/components/ui/buttonClasses";
import SectionLabel from "@/components/ui/SectionLabel";
import SegmentedControl from "@/components/ui/SegmentedControl";
import {
  MEAL_ORDER,
  MEAL_LABELS,
  MEAL_PICKER_LAYOUT,
  type MealKey,
} from "./mealConstants";
import { CALORIE_UNIT } from "@/utils/formatNutrition";
import { withSign } from "@/utils/formatters";
import { FOOD_NAME_MAX } from "@/lib/mealEntry";
import PortionAmountField from "@/components/nutrition/PortionAmountField";
import {
  describePortion,
  itemPortion,
  parseAmount,
  rescaleItem,
  tidyAmount,
  type EntryPortion,
} from "@/lib/mealPortion";
import type { MealItem } from "@/hooks/useMeals";
import IconButton from "@/components/ui/IconButton";
import PortionLeftLine from "@/components/nutrition/PortionLeftLine";
import type { DayBudget } from "@/lib/portionLeft";

interface ServingSource {
  /** Display name shown at the top of the sheet. */
  foodName: string;
  /** Number of equivalent portions in this group. FoodTimeline keeps
   * differing nutrition/items separately editable, so the average below
   * is the actual portion that adding/removing one serving will copy. */
  currentCount: number;
  /** Total calories across all current servings — used to derive a
   *  per-serving figure for the live preview AND seed the F5a macro
   *  inputs below. */
  currentTotalCalories: number;
  /** F5a: total macros across all current servings. Sheet renders the
   *  per-serving (rounded) values in the inputs; on save, per-serving
   *  values are written to each underlying doc via editMeal so the
   *  group's new total = N_servings × per-serving value. */
  currentTotalProtein: number;
  currentTotalCarbs: number;
  currentTotalFat: number;
  /** F5a: current meal slot if all underlying docs share one. When
   *  the group spans multiple slots (mixed state — unusual but
   *  possible if a user moved one of two duplicates), this is null
   *  and the picker renders un-selected. Editing snaps the whole
   *  group to whichever pill the user taps. */
  currentMeal: MealKey | null;
  /** The portion of a row that is one logged entry (`entryPortion`).
   *  Its amount is then typed, in grams when the entry is measured by
   *  weight, and saved as a multiplier on the entry. Absent for a row of
   *  repeated entries, which keeps the whole-serving stepper: each step
   *  there repeats or removes one of them. */
  currentPortion?: EntryPortion | null;
  /** The foods of a row that is one entry of several (`items` of two or
   *  more). The sheet then edits each one's amount, or removes it, and
   *  the entry's totals become their sum. */
  currentItems?: MealItem[] | null;
}

/** An item's amount as its field opens: grams for a weight, servings of
 *  what was logged otherwise. */
function startItemAmount(item: MealItem): string {
  const { multiplier, baseGrams } = itemPortion(item);
  return tidyAmount(
    baseGrams ? Math.round(multiplier * baseGrams * 10) / 10 : multiplier
  );
}

/** F5a: per-serving macro overrides. All fields optional — only the
 *  fields the user actually changed are propagated, so editMeal
 *  partial-update writes only the dimensions the user touched. */
export interface MacroOverrides {
  /** Per-serving calories. Will be written to each doc's totalCalories. */
  totalCalories?: number;
  totalProtein?: number;
  totalCarbs?: number;
  totalFat?: number;
}

export interface EditServingsChanges {
  targetCount: number;
  /** Null = unchanged from the source's currentMeal. When the user
   *  picks a different slot, parent maps this through the F5a
   *  editMeal API to each underlying doc in the group. */
  targetMeal: MealKey | null;
  /** F5a: trimmed new name. Null = unchanged from the source's
   *  foodName. Empty / whitespace-only input is treated as a no-op
   *  and never propagated. */
  targetName: string | null;
  /** F5a: per-serving macro overrides for the dimensions the user
   *  actually changed. Null = no macro inputs touched. Empty object
   *  is never sent — at least one dimension is present when non-null.
   *  Each value is per-serving, so the parent applies it to each doc
   *  in the group via editMeal. */
  targetMacros: MacroOverrides | null;
  /** The entry's new multiplier (servings of what it was first logged
   *  at), or null when the typed amount is unchanged. Only a sheet with a
   *  `currentPortion` sets it. The parent rescales the entry from it;
   *  `targetMacros`, when present, are the figures at the new amount. */
  targetPortion: number | null;
  /** The entry's foods as edited, without any removed, or null when
   *  none changed. Only a sheet with `currentItems` sets it; the parent
   *  writes them and their sum as the entry's totals. */
  targetItems: MealItem[] | null;
}

interface EditServingsSheetProps {
  /** When non-null the sheet is open and targets this group. */
  source: ServingSource | null;
  onCancel: () => void;
  /** Parent persists the change (add/remove meal docs +/or edit slot
   *  on each existing doc). Resolves when the write completes so the
   *  sheet can close without flashing a stale state. */
  onSave: (changes: EditServingsChanges) => Promise<void> | void;
  /** Delete the whole group. Optional — when provided, the sheet
   *  renders a low-emphasis destructive Delete row so tapping a food
   *  row → edit → Delete is a discoverable path that doesn't depend on
   *  the swipe gesture. The parent owns the actual delete (optimistic
   *  hide + Undo toast) and closes the sheet; no confirm dialog here
   *  because that Undo window is the safety net. */
  onDelete?: () => void;
  /** Opens the copy sheet for this row. When given, the sheet offers
   *  "Copy to another day" above Delete. */
  onCopy?: () => void;
  /** The entry's day WITHOUT this row's figures, for the line that says
   *  what the day comes to at the edited amount. */
  day?: DayBudget | null;
}

/* One id: the input points `aria-describedby` at the line the sheet
   renders, so the message a screen reader reads is the message on screen. */
const MACRO_ERROR_ID = "edit-meal-macro-error";

/**
 * Bottom-sheet for adjusting how many servings of a grouped meal
 * the user logged. Driven by a +/- stepper instead of the earlier
 * 1-8 button grid — scales to any count, shows live calorie
 * preview + delta chip as the user steps, and requires an explicit
 * Save tap so steps don't fire writes on every tick.
 *
 * A row of ONE entry has no stepper. It takes a typed amount instead
 * (PortionAmountField, the search and barcode sheets' control), in
 * grams when the entry was logged by weight, and every figure follows
 * it from the entry's own: the stepper could only repeat the entry, so
 * 150 g of a 200 g log meant retyping four numbers.
 *
 * Extracted from `Food.tsx` where it was ~80 lines of inline JSX.
 * Self-contained: owns the `target` state so the parent only needs
 * to manage "is the sheet open for which group" via the `source`
 * prop plus the two callbacks.
 *
 * Accessibility: renders as a modal dialog with aria-modal, focus
 * traps the Save/Cancel buttons, and wires +/- with explicit
 * aria-labels so screen readers announce the stepper action.
 */
function EditServingsSheet({
  source,
  onCancel,
  onSave,
  onDelete,
  onCopy,
  day = null,
}: EditServingsSheetProps) {
  // The parent mounts this sheet conditionally and keys it on the
  // group id, so each open is a fresh instance — useState's initial
  // value is the source-of-truth for the stepper. No reset effect:
  // an effect would re-fire whenever the parent re-renders with a
  // new `source` object identity (which happens often via Firestore
  // listeners) and stomp the user's stepper input mid-edit.
  const [target, setTarget] = useState<number>(source?.currentCount ?? 1);
  /* The typed amount of a one-entry row, as text so a half-typed "1."
     stays put. In grams, it is the multiplier times the grams the entry
     was first logged at: 0.75x 200g opens as 150. */
  /* An entry of several foods (the home-cooked dish, a multi-item scan)
     is corrected food by food: each item takes its own amount and can be
     removed, and the entry's figures are their sum. It has no amount of
     its own then, so the entry-level field goes. */
  const items =
    source?.currentItems && source.currentItems.length > 1
      ? source.currentItems
      : null;
  const [itemAmounts, setItemAmounts] = useState<string[]>(() =>
    (items ?? []).map(startItemAmount)
  );
  const [itemRemoved, setItemRemoved] = useState<boolean[]>(() =>
    (items ?? []).map(() => false)
  );
  const portion = items ? null : (source?.currentPortion ?? null);
  const amountUnit = portion?.baseGrams ? "grams" : "servings";
  const startAmount = portion
    ? tidyAmount(
        portion.baseGrams
          ? Math.round(portion.multiplier * portion.baseGrams * 10) / 10
          : portion.multiplier
      )
    : "";
  const [amountText, setAmountText] = useState<string>(startAmount);
  // F5a: meal-slot edit. Null tracks "user hasn't picked a different
  // slot yet"; the Save button only flags the change when the picked
  // slot differs from the source's currentMeal. Lets the parent
  // distinguish "slot change requested" from "slot unchanged but
  // count changed" cleanly.
  const [pickedMeal, setPickedMeal] = useState<MealKey | null>(
    source?.currentMeal ?? null
  );
  // F5a: rename. Input is uncontrolled-ish — initialised from the
  // source's foodName once. The "changed" check compares trimmed
  // values so trailing whitespace doesn't count as an edit and
  // empty / whitespace-only input is treated as no-op (never
  // propagated to editMeal — empty foodName has no useful meaning).
  const [pickedName, setPickedName] = useState<string>(source?.foodName ?? "");
  // F5a: per-serving macro inputs. Initial values are the rounded
  // per-serving figures derived from the group totals; on save we
  // write the picked per-serving value back to each underlying doc.
  // String state (not number) so partial input — "12." or empty
  // mid-edit — doesn't shimmer the input value or fight the user's
  // typing. Parsed at compare/save time.
  const initialPerServing = ((): {
    cal: number;
    pro: number;
    car: number;
    fat: number;
    exactCal: number;
    exactPro: number;
    exactCar: number;
    exactFat: number;
  } => {
    if (!source)
      return {
        cal: 0,
        pro: 0,
        car: 0,
        fat: 0,
        exactCal: 0,
        exactPro: 0,
        exactCar: 0,
        exactFat: 0,
      };
    const div = Math.max(1, source.currentCount);
    const exact = {
      exactCal: source.currentTotalCalories / div,
      exactPro: source.currentTotalProtein / div,
      exactCar: source.currentTotalCarbs / div,
      exactFat: source.currentTotalFat / div,
    };
    return {
      cal: Math.round(exact.exactCal),
      pro: Math.round(exact.exactPro),
      car: Math.round(exact.exactCar),
      fat: Math.round(exact.exactFat),
      ...exact,
    };
  })();
  /* A zero starts as an empty field. A field that holds the digit puts
     the caret on one side of it or the other, so typing 300 into it gives
     3000 or 0300. Blank is "unchanged" to parseMacro below, so each
     field's placeholder is its starting value: a cleared field shows the
     number Save keeps, and an untouched zero still saves nothing.
     Null is a field nobody has typed in: it shows the entry's figure at
     the typed amount, so changing the amount moves it. */
  const fieldText = (n: number) => (n === 0 ? "" : String(n));
  const [pickedCal, setPickedCal] = useState<string | null>(null);
  const [pickedPro, setPickedPro] = useState<string | null>(null);
  const [pickedCar, setPickedCar] = useState<string | null>(null);
  const [pickedFat, setPickedFat] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const saveGuard = useInFlightGuard();
  const stepServingsDown = useCallback(() => {
    haptic("select");
    setTarget((n) => Math.max(1, n - 1));
  }, []);
  const stepServingsUp = useCallback(() => {
    haptic("select");
    setTarget((n) => n + 1);
  }, []);
  const servingsLessHold = useHoldRepeat(
    stepServingsDown,
    Boolean(source) && target > 1 && !saving
  );
  const servingsMoreHold = useHoldRepeat(
    stepServingsUp,
    Boolean(source) && !saving
  );

  if (!source) return null;

  const { foodName, currentCount, currentTotalCalories, currentMeal } = source;

  /* The typed amount as a multiplier, and how far it moves the entry's
     figures. Null while the field is blank or unreadable, which holds
     Save; the figures then stay at the logged amount. */
  const typedAmount = portion ? parseAmount(amountText) : null;
  const nextMultiplier =
    portion && typedAmount !== null
      ? portion.baseGrams
        ? typedAmount / portion.baseGrams
        : typedAmount
      : null;
  const amountInvalid = portion !== null && nextMultiplier === null;
  const portionChanged =
    portion !== null &&
    nextMultiplier !== null &&
    typedAmount !== parseAmount(startAmount);
  const ratio =
    portionChanged && nextMultiplier !== null && portion
      ? nextMultiplier / portion.multiplier
      : 1;
  /* Each field's figure before anyone types in it. */
  const startPerServing = {
    cal: Math.round(initialPerServing.exactCal * ratio),
    pro: Math.round(initialPerServing.exactPro * ratio),
    car: Math.round(initialPerServing.exactCar * ratio),
    fat: Math.round(initialPerServing.exactFat * ratio),
  };
  const shownText = (picked: string | null, start: number) =>
    picked ?? fieldText(start);
  const countDelta = target - currentCount;
  const mealChanged = pickedMeal !== null && pickedMeal !== currentMeal;
  const trimmedName = pickedName.trim();
  const nameChanged = trimmedName.length > 0 && trimmedName !== foodName.trim();

  /* F5a: macro change detection. A macro field has THREE outcomes, not
     two. Blank is a field the user has not filled in — nothing to write
     and nothing to complain about, so a half-typed edit must not trip
     Save. A negative or non-numeric entry is an edit the user made and
     meant; folding it in with blank read it as "unchanged for this
     dimension", so Save stayed enabled on the serving change and wrote
     that while dropping the number the user had typed. */
  type MacroInput =
    { kind: "blank" } | { kind: "invalid" } | { kind: "value"; value: number };
  const parseMacro = (raw: string): MacroInput => {
    const trimmed = raw.trim();
    if (trimmed === "") return { kind: "blank" };
    const n = Number(trimmed);
    if (!Number.isFinite(n) || n < 0) return { kind: "invalid" };
    return { kind: "value", value: Math.round(n) };
  };
  const parsedMacros = {
    cal: parseMacro(pickedCal ?? ""),
    pro: parseMacro(pickedPro ?? ""),
    car: parseMacro(pickedCar ?? ""),
    fat: parseMacro(pickedFat ?? ""),
  };
  const invalidMacroIds = new Set(
    (
      [
        ["edit-meal-cal", parsedMacros.cal],
        ["edit-meal-pro", parsedMacros.pro],
        ["edit-meal-car", parsedMacros.car],
        ["edit-meal-fat", parsedMacros.fat],
      ] as const
    )
      .filter(([, parsed]) => parsed.kind === "invalid")
      .map(([id]) => id)
  );
  const hasInvalidMacro = invalidMacroIds.size > 0;
  const valueOf = (parsed: MacroInput): number | null =>
    parsed.kind === "value" ? parsed.value : null;
  const picked = {
    cal: valueOf(parsedMacros.cal),
    pro: valueOf(parsedMacros.pro),
    car: valueOf(parsedMacros.car),
    fat: valueOf(parsedMacros.fat),
  };

  /* The user's calorie edit, or null when the field is untouched or
     blank — an invalid entry never reaches here, it blocks Save instead.
     Shared by the preview and the override below so the sheet cannot
     preview one number and save another — which is what it did: the preview divided the
     SAVED total by the saved count, so typing 300 over a saved 200 left it
     showing 200 x servings while Save wrote 300. */
  const editedCal =
    picked.cal !== null && picked.cal !== startPerServing.cal
      ? picked.cal
      : null;

  /* Unedited, this stays the UNROUNDED stored average rather than
     `initialPerServing.cal`. The two differ whenever the saved total does
     not divide evenly — 157 over 2 servings previews 236 at three
     servings, not 3 x 79 = 237 — so reusing the rounded figure here would
     shift the preview of a sheet nobody has touched. */
  const perServingCal =
    editedCal ??
    (currentCount > 0 ? (currentTotalCalories / currentCount) * ratio : 0);
  /* Protein the same way, for the line that says what is left. */
  const perServingPro =
    picked.pro !== null && picked.pro !== startPerServing.pro
      ? picked.pro
      : currentCount > 0
        ? (source.currentTotalProtein / currentCount) * ratio
        : 0;

  /* Each item at its typed amount. A blank or unreadable amount holds
     Save, as the entry's own field does, and the item keeps its logged
     figures meanwhile. */
  const editedItems = items?.map((item, i) => {
    const { baseGrams } = itemPortion(item);
    const removed = itemRemoved[i] ?? false;
    const typed = parseAmount(itemAmounts[i] ?? "");
    const next = typed === null ? null : baseGrams ? typed / baseGrams : typed;
    const same = typed !== null && typed === parseAmount(startItemAmount(item));
    return {
      item,
      removed,
      unit: (baseGrams ? "grams" : "servings") as "grams" | "servings",
      invalid: !removed && next === null,
      changed: removed || (next !== null && !same),
      edited: next === null || same ? item : rescaleItem(item, next),
    };
  });
  const keptItems = (editedItems ?? [])
    .filter((e) => !e.removed)
    .map((e) => e.edited);
  const itemsInvalid = !!editedItems?.some((e) => e.invalid);
  const allItemsRemoved = !!editedItems && keptItems.length === 0;
  const itemsChanged = !!editedItems?.some((e) => e.changed);
  const itemSum = (pick: (item: MealItem) => number) =>
    keptItems.reduce((s, item) => s + (Number(pick(item)) || 0), 0);

  const previewCal = editedItems
    ? Math.round(itemSum((item) => item.calories))
    : Math.round(perServingCal * target);
  const previewPro = editedItems
    ? itemSum((item) => item.protein)
    : perServingPro * target;
  const macroOverrides: MacroOverrides = {};
  if (editedCal !== null) {
    macroOverrides.totalCalories = editedCal;
  }
  if (picked.pro !== null && picked.pro !== startPerServing.pro) {
    macroOverrides.totalProtein = picked.pro;
  }
  if (picked.car !== null && picked.car !== startPerServing.car) {
    macroOverrides.totalCarbs = picked.car;
  }
  if (picked.fat !== null && picked.fat !== startPerServing.fat) {
    macroOverrides.totalFat = picked.fat;
  }
  const macrosChanged = Object.keys(macroOverrides).length > 0;

  const unchanged =
    countDelta === 0 &&
    !mealChanged &&
    !nameChanged &&
    !macrosChanged &&
    !portionChanged &&
    !itemsChanged;
  const cannotSave =
    unchanged ||
    hasInvalidMacro ||
    amountInvalid ||
    itemsInvalid ||
    allItemsRemoved ||
    saving;

  const handleSave = async () => {
    if (cannotSave || !saveGuard.begin()) return;
    setSaving(true);
    try {
      await onSave({
        targetCount: target,
        targetMeal: mealChanged ? pickedMeal : null,
        targetName: nameChanged ? trimmedName : null,
        targetMacros: macrosChanged ? macroOverrides : null,
        targetPortion: portionChanged ? nextMultiplier : null,
        targetItems: itemsChanged ? keptItems : null,
      });
    } finally {
      saveGuard.end();
      setSaving(false);
    }
  };

  /* One per-serving number field. The four share everything but their
     size: the calorie field is the large one. */
  const numberField = ({
    id,
    value,
    start,
    setter,
    ariaLabel,
    sizeClass,
  }: {
    id: "edit-meal-cal" | "edit-meal-pro" | "edit-meal-car" | "edit-meal-fat";
    value: string;
    start: number;
    setter: (v: string | null) => void;
    ariaLabel: string;
    sizeClass: string;
  }) => {
    const invalid = invalidMacroIds.has(id);
    return (
      <input
        id={id}
        type="number"
        inputMode="numeric"
        min={0}
        placeholder={String(start)}
        value={value}
        onChange={(e) => setter(e.target.value)}
        disabled={saving}
        aria-label={ariaLabel}
        aria-invalid={invalid || undefined}
        aria-describedby={invalid ? MACRO_ERROR_ID : undefined}
        className={cn(
          "w-full text-center font-mono tabular-nums text-foreground bg-muted/50",
          "rounded-xl border border-border/70 placeholder:text-muted-foreground",
          "focus:bg-card transition-colors",
          FIELD_FOCUS_RING,
          "disabled:opacity-60",
          sizeClass,
          /* The field the user has to go back to. Without it the only
             signal is a Save that refuses, which says nothing about
             which of the four numbers is at fault. */
          invalid &&
            "border-destructive bg-destructive/10 focus:border-destructive",
          "[appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
        )}
      />
    );
  };

  return (
    <BottomSheet
      open
      onOpenChange={(o) => {
        if (!o && !saving) onCancel();
      }}
      title={`Edit servings for ${foodName}`}
      hideHeader
    >
      <div className="flex justify-center pt-3 pb-1">
        <div className="w-10 h-1 rounded-full sheet-handle" />
      </div>
      {/* The form scrolls inside the sheet's height cap, and Cancel and
          Save stay pinned under it. The cap is 85% of the screen, and the
          form runs taller than that on an SE, and on any phone once the
          keyboard is up, which is when a calorie figure gets typed. With
          everything in one unscrolled column, Save sits past the cap with
          nothing to bring it into view. */}
      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-5 pt-2 pb-4">
        <div className="text-center space-y-1">
          {/* F5a rename input. Styled to look like the static heading
              it replaced (centered, semibold, base size) so the sheet
              reads as "same shape, but editable" rather than gaining a
              form-row. Focus border + light bg only appear on focus
              so the affordance is discoverable on tap. */}
          <label className="sr-only" htmlFor="edit-meal-name">
            Edit name
          </label>
          <input
            id="edit-meal-name"
            type="text"
            value={pickedName}
            onChange={(e) => setPickedName(e.target.value)}
            maxLength={FOOD_NAME_MAX}
            disabled={saving}
            aria-label="Edit name"
            placeholder="Name"
            className={cn(
              "w-full text-center text-base font-semibold text-foreground bg-transparent",
              "rounded-lg px-3 py-1.5 border border-transparent",
              "focus:bg-muted/50 transition-colors",
              FIELD_FOCUS_RING,
              "disabled:opacity-60"
            )}
          />
          {/* A one-entry row says its amount in the field below. */}
          {!portion && (
            <p className="text-xs text-muted-foreground">
              {currentCount} {currentCount === 1 ? "serving" : "servings"}{" "}
              logged
            </p>
          )}
        </div>

        {/* F5a meal-slot picker — the four meals on the neutral track
            (Food11 call 3: Food's colour is on the wheel, the bars and
            the composer chip's dot, not on a filled control). Four parts
            here, where the composer has one chip, because the sheet is
            opened to change this. Hidden when source.currentMeal is null AND the
            picker hasn't been touched — that covers groups spanning multiple
            slots, where snapping all docs to one slot via this picker IS the
            intended outcome but the section label here would be
            misleading. */}
        <div className="@container space-y-2">
          <SectionLabel className="text-center">Meal slot</SectionLabel>
          <SegmentedControl
            ariaLabel="Meal slot"
            className={MEAL_PICKER_LAYOUT}
            options={MEAL_ORDER.map((slot) => ({
              value: slot,
              label: MEAL_LABELS[slot],
            }))}
            value={pickedMeal}
            onChange={(slot) => {
              haptic("light");
              setPickedMeal(slot);
            }}
            disabled={saving}
          />
        </div>

        {/* F5a per-serving figures, derived from the group totals. On
            save, the picked per-serving value is written to each
            underlying doc via editMeal, so the group's new total is
            N x per-serving; only the dimensions the user changed are
            propagated (parseMacro() above gates them). type=number with
            inputMode="numeric" brings up the numeric keypad and still
            takes an empty field mid-edit.

            Calories lead, on a row of their own in a larger number:
            they are what most people log by, and as the first of four
            equal tiles labelled "Cal" the field reads as a readout and
            is easy to miss. Protein, carbs and fat follow in grams.
            Every field has a border at rest, so it reads as something
            to type in. */}
        {editedItems ? (
          /* The entry's foods, each with its amount and a way to take it
             out. The figures are theirs: there are no entry-wide fields
             to type over them. */
          <div className="space-y-2">
            <SectionLabel className="text-center">Items</SectionLabel>
            {editedItems.map((e, i) =>
              e.removed ? (
                <div
                  key={`${e.item.name}-${i}`}
                  className="flex min-h-11 items-center justify-between gap-2 rounded-xl bg-muted/40 px-3"
                >
                  <p className="min-w-0 flex-1 truncate text-sm text-muted-foreground line-through">
                    {e.item.name}
                  </p>
                  <Button
                    variant="ghost"
                    leftIcon={<RotateCcw className="size-3.5" />}
                    aria-label={`Restore ${e.item.name}`}
                    disabled={saving}
                    onClick={() => {
                      haptic("light");
                      setItemRemoved((r) =>
                        r.map((v, j) => (j === i ? false : v))
                      );
                    }}
                  >
                    Restore
                  </Button>
                </div>
              ) : (
                <div
                  key={`${e.item.name}-${i}`}
                  className="space-y-2 rounded-xl bg-muted/40 p-3"
                  data-testid="edit-meal-item"
                >
                  <div className="flex items-start gap-2">
                    <div className="min-w-0 flex-1">
                      <p className="break-words text-sm font-medium text-foreground">
                        {e.item.name}
                      </p>
                      <p className="text-xs text-muted-foreground">
                        {describePortion(e.edited.portionSize) ??
                          e.edited.portionSize}
                        {" · "}
                        <span className="font-mono tabular-nums">
                          {Math.round(Number(e.edited.calories) || 0)}
                        </span>{" "}
                        {CALORIE_UNIT}
                      </p>
                    </div>
                    <IconButton
                      variant="ghost"
                      aria-label={`Remove ${e.item.name}`}
                      icon={<X className="size-4" />}
                      disabled={saving}
                      onClick={() => {
                        haptic("light");
                        setItemRemoved((r) =>
                          r.map((v, j) => (j === i ? true : v))
                        );
                      }}
                    />
                  </div>
                  <PortionAmountField
                    unit={e.unit}
                    value={itemAmounts[i] ?? ""}
                    onChange={(next) =>
                      setItemAmounts((a) =>
                        a.map((v, j) => (j === i ? next : v))
                      )
                    }
                    disabled={saving}
                    itemName={e.item.name}
                  />
                </div>
              )
            )}
            {allItemsRemoved ? (
              <p className="text-center text-xs text-muted-foreground">
                Restore an item, or delete the entry.
              </p>
            ) : (
              <p className="text-center text-xs text-muted-foreground font-mono tabular-nums">
                {Math.round(previewPro)}g protein ·{" "}
                {Math.round(itemSum((item) => item.carbs))}g carbs ·{" "}
                {Math.round(itemSum((item) => item.fat))}g fat
              </p>
            )}
          </div>
        ) : (
          <div className="space-y-2">
            {/* A one-entry row's figures are the entry's at the typed
              amount, not one serving's. */}
            <SectionLabel className="text-center">
              {portion ? "At this amount" : "Per serving"}
            </SectionLabel>
            <div className="relative">
              {numberField({
                id: "edit-meal-cal",
                value: shownText(pickedCal, startPerServing.cal),
                start: startPerServing.cal,
                setter: setPickedCal,
                ariaLabel: portion ? "Calories" : "Per-serving calories",
                sizeClass: "px-14 py-2 text-2xl font-bold",
              })}
              <span
                aria-hidden="true"
                className="pointer-events-none absolute right-4 top-1/2 -translate-y-1/2 text-sm text-muted-foreground"
              >
                {CALORIE_UNIT}
              </span>
            </div>
            <div className="grid grid-cols-3 gap-2">
              {(
                [
                  {
                    id: "edit-meal-pro",
                    label: "Protein",
                    value: shownText(pickedPro, startPerServing.pro),
                    start: startPerServing.pro,
                    setter: setPickedPro,
                  },
                  {
                    id: "edit-meal-car",
                    label: "Carbs",
                    value: shownText(pickedCar, startPerServing.car),
                    start: startPerServing.car,
                    setter: setPickedCar,
                  },
                  {
                    id: "edit-meal-fat",
                    label: "Fat",
                    value: shownText(pickedFat, startPerServing.fat),
                    start: startPerServing.fat,
                    setter: setPickedFat,
                  },
                ] as const
              ).map(({ id, label, value, start, setter }) => (
                <div key={id} className="flex flex-col items-center gap-1">
                  <label htmlFor={id}>
                    {/* SectionLabel can't render a <label>, so the primitive
                      rides inside as a span — treatment stays canonical. */}
                    <SectionLabel as="span">{label}</SectionLabel>
                  </label>
                  <div className="relative w-full">
                    {numberField({
                      id,
                      value,
                      start,
                      setter,
                      ariaLabel: portion
                        ? label
                        : `Per-serving ${label.toLowerCase()}`,
                      sizeClass: "px-6 py-2.5 text-base font-semibold",
                    })}
                    <span
                      aria-hidden="true"
                      className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-xs text-muted-foreground"
                    >
                      g
                    </span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Stepper. The round buttons and the gaps are px, as iOS keeps
            a stepper's controls one size whatever the text size: in rem,
            at larger text the row outgrew the sheet, the buttons squeezed
            to ovals and the count's "serving" ran out of its box. The
            count itself still grows, and never shrinks below its words. */}
        {editedItems ? null : portion ? (
          <PortionAmountField
            unit={amountUnit}
            value={amountText}
            onChange={setAmountText}
            disabled={saving}
          />
        ) : (
          <div className="flex items-center justify-center gap-[16px]">
            <button
              type="button"
              {...servingsLessHold}
              disabled={target <= 1 || saving}
              aria-label="Decrease servings"
              className="size-[48px] shrink-0 rounded-full bg-muted text-foreground text-xl font-semibold flex items-center justify-center disabled:opacity-30 transition-transform active:scale-90"
            >
              −
            </button>
            <div
              className="text-center min-w-[80px] shrink-0"
              aria-live="polite"
            >
              <p
                className="text-4xl font-figure tabular-nums font-extrabold text-foreground"
                aria-label={`${target} ${target === 1 ? "serving" : "servings"}`}
              >
                <RollingNumber value={target} formatted={String(target)} />
              </p>
              <SectionLabel className="mt-0.5">
                {target === 1 ? "serving" : "servings"}
              </SectionLabel>
            </div>
            <button
              type="button"
              {...servingsMoreHold}
              disabled={saving}
              aria-label="Increase servings"
              className="size-[48px] shrink-0 rounded-full bg-muted text-foreground text-xl font-semibold flex items-center justify-center disabled:opacity-30 transition-transform active:scale-90"
            >
              +
            </button>
          </div>
        )}

        {/* Calorie preview + delta chip */}
        <div className="text-center text-xs text-muted-foreground">
          {hasInvalidMacro ? (
            <span id={MACRO_ERROR_ID} className="text-destructive-strong">
              Enter 0 or more.
            </span>
          ) : unchanged ? (
            <span>
              ~ {previewCal} {CALORIE_UNIT}
            </span>
          ) : (
            <span>
              ~ {previewCal} {CALORIE_UNIT}
              {countDelta !== 0 && (
                <span
                  className="ml-2"
                  style={{
                    color:
                      countDelta > 0
                        ? THEME.semantic.nutrition
                        : "hsl(var(--muted-foreground))",
                  }}
                >
                  ({withSign(countDelta, String(Math.abs(countDelta)))}{" "}
                  {Math.abs(countDelta) === 1 ? "serving" : "servings"})
                </span>
              )}
              {mealChanged && pickedMeal && (
                <span className="ml-2 text-foreground">
                  → {MEAL_LABELS[pickedMeal]}
                </span>
              )}
              {nameChanged && (
                <span className="ml-2 text-foreground">renamed</span>
              )}
              {macrosChanged && (
                <span className="ml-2 text-foreground">macros updated</span>
              )}
              {itemsChanged && (
                <span className="ml-2 text-foreground">items updated</span>
              )}
            </span>
          )}
          {!hasInvalidMacro && (
            <PortionLeftLine
              className="mt-1"
              day={day}
              portion={{ calories: previewCal, protein: previewPro }}
            />
          )}
        </div>

        {/* Log this row again on another day, from whichever day it is
            on. The parent closes this sheet and opens the copy sheet; it
            copies what is logged, not what is being edited here. */}
        {onCopy && (
          <Button
            variant="nutrition-tinted"
            fullWidth
            leftIcon={<CopyPlus className="size-4" aria-hidden="true" />}
            onClick={() => {
              haptic("light");
              onCopy();
            }}
            disabled={saving}
          >
            Copy to another day
          </Button>
        )}

        {/* Discoverable delete path — the tap-to-edit counterpart to the
            row's swipe-to-delete (kept). Low-emphasis destructive text at
            the end of the form, away from Save; no confirm dialog because
            the parent's optimistic-delete Undo toast is the safety net. */}
        {onDelete && (
          <button
            type="button"
            onClick={() => {
              haptic("warning");
              onDelete();
            }}
            disabled={saving}
            className="w-full flex items-center justify-center gap-1.5 py-2.5 rounded-xl text-sm font-medium text-destructive-strong transition-transform active:scale-[0.98] disabled:opacity-60"
          >
            <Trash2 className="size-4" aria-hidden="true" />
            Delete
          </button>
        )}
      </div>

      {/* Under 15em of footer (larger text on the phone) Cancel and Save
          no longer fit side by side: Save goes on top, Cancel under it,
          each the full width. Wide-first. */}
      <div className="@container border-t border-border/40 px-5 pt-3 pb-4">
        <div className="flex gap-2 @max-[15em]:flex-col-reverse">
          <Button
            variant="secondary"
            size="lg"
            className="flex-1"
            onClick={onCancel}
            disabled={saving}
          >
            Cancel
          </Button>
          <Button
            variant="neutral"
            size="lg"
            className="flex-1"
            onClick={handleSave}
            disabled={cannotSave}
          >
            {saving ? "Saving…" : "Save"}
          </Button>
        </div>
      </div>
    </BottomSheet>
  );
}

export default memo(EditServingsSheet);

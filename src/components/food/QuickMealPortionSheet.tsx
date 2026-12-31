import { useRef, useState } from "react";
import BottomSheet from "@/components/ui/BottomSheet";
import Button from "@/components/ui/Button";
import Select from "@/components/ui/Select";
import SegmentedControl from "@/components/ui/SegmentedControl";
import {
  MEAL_ORDER,
  MEAL_LABELS,
  type MealKey,
} from "@/components/food/mealConstants";
import type { QuickAddItem } from "@/lib/quickAddOrder";
import { scaleQuickMeal } from "@/lib/quickMealEntry";
import {
  formatRecipeSummary,
  MAX_RECIPE_SERVINGS,
  scaleRecipePortion,
} from "@/lib/recipeMath";
import FigureField from "@/components/food/FigureField";
import PortionFigures from "@/components/nutrition/PortionFigures";
import AfterLogging from "@/components/nutrition/AfterLogging";
import type { DayBudget } from "@/lib/portionLeft";
import { decimalPoint } from "@/lib/decimalText";
import { haptic } from "@/lib/haptic";
import { cn } from "@/lib/utils";

type PortionMode = "servings" | "grams";
const MAX_GRAMS = 10_000;
const SERVING_PRESETS = ["0.5", "1", "1.5", "2"] as const;
const GRAM_STEP = 50;

export default function QuickMealPortionSheet({
  meal,
  onClose,
  onLog,
  slot,
  day = null,
}: {
  meal: QuickAddItem;
  onClose: () => void;
  slot?: MealKey;
  onLog: (meal: QuickAddItem, slot?: MealKey) => Promise<boolean>;
  /** The day the portion goes to, for the line under its figures. */
  day?: DayBudget | null;
}) {
  const recipe = meal.recipe;
  const cookedGrams =
    recipe?.cookedWeightGrams && recipe.cookedWeightGrams > 0
      ? recipe.cookedWeightGrams
      : null;

  const [selectedSlot, setSelectedSlot] = useState<MealKey>(slot ?? "lunch");
  const [mode, setMode] = useState<PortionMode>("servings");
  const [amount, setAmount] = useState("1");
  const [saving, setSaving] = useState(false);
  const pending = useRef(false);

  const handleModeChange = (next: PortionMode) => {
    setMode(next);
    if (next === "grams" && recipe && cookedGrams) {
      setAmount(
        String(
          Math.max(1, Math.round(cookedGrams / Math.max(1, recipe.servings)))
        )
      );
    } else {
      setAmount("1");
    }
  };

  const number = Number(decimalPoint(amount));
  const numericFormat = /^\d+(?:[.,]\d+)?$/.test(amount);
  const maxAmount =
    recipe && mode === "grams" ? MAX_GRAMS : recipe ? MAX_RECIPE_SERVINGS : 20;
  const valid = numericFormat && number > 0 && number <= maxAmount;

  const recipeScaled =
    recipe && valid
      ? scaleRecipePortion(
          recipe,
          mode === "grams" && cookedGrams
            ? { kind: "grams", grams: number }
            : { kind: "servings", count: number }
        )
      : null;

  const save = async () => {
    if (!valid || pending.current) return;
    pending.current = true;
    setSaving(true);
    try {
      const nextMeal: QuickAddItem = recipeScaled
        ? {
            ...meal,
            cal: recipeScaled.calories,
            pro: recipeScaled.protein,
            carb: recipeScaled.carbs,
            fat: recipeScaled.fat,
            ...(recipeScaled.fiber > 0 ? { fiber: recipeScaled.fiber } : {}),
            portionSize: recipeScaled.servingSize,
          }
        : scaleQuickMeal(meal, number);
      if (await onLog(nextMeal, selectedSlot)) onClose();
    } finally {
      pending.current = false;
      setSaving(false);
    }
  };

  const weighing = mode === "grams" && cookedGrams !== null;
  const inputLabel = recipe
    ? weighing
      ? "Portion weight"
      : "Servings"
    : "Number of usual portions";

  const errorCopy =
    recipe && mode === "grams"
      ? "Enter a weight greater than 0 and no more than 10,000 g."
      : recipe
        ? `Enter a portion greater than 0 and no more than ${MAX_RECIPE_SERVINGS}.`
        : "Enter a portion greater than 0 and no more than 20.";

  const stepGrams = (delta: number) => {
    const base = valid ? number : 0;
    const next = Math.min(
      MAX_GRAMS,
      Math.max(GRAM_STEP, Math.round(base + delta))
    );
    haptic("select");
    setAmount(String(next));
  };

  const scaledCal = recipeScaled
    ? recipeScaled.calories
    : valid
      ? Math.round(meal.cal * number)
      : 0;
  const scaledPro = recipeScaled
    ? recipeScaled.protein
    : valid
      ? Math.round(meal.pro * number * 10) / 10
      : 0;
  const scaledCarb = recipeScaled
    ? recipeScaled.carbs
    : valid
      ? Math.round(meal.carb * number * 10) / 10
      : 0;
  const scaledFat = recipeScaled
    ? recipeScaled.fat
    : valid
      ? Math.round(meal.fat * number * 10) / 10
      : 0;

  // Subtle vertical tick on the live readout when the user scales the portion.
  const [calTick, setCalTick] = useState<{
    cal: number;
    dir: "up" | "down" | null;
    seq: number;
  }>({ cal: scaledCal, dir: null, seq: 0 });
  if (valid && scaledCal !== calTick.cal) {
    setCalTick({
      cal: scaledCal,
      dir: scaledCal > calTick.cal ? "up" : "down",
      seq: calTick.seq + 1,
    });
  }
  const readoutTickClass =
    calTick.dir === null
      ? undefined
      : calTick.dir === "up"
        ? calTick.seq % 2 === 0
          ? "ds-stepper-tick-up-a"
          : "ds-stepper-tick-up-b"
        : calTick.seq % 2 === 0
          ? "ds-stepper-tick-down-a"
          : "ds-stepper-tick-down-b";

  return (
    <BottomSheet
      open
      title="Change portion"
      description={meal.name}
      dismissible={!saving}
      onOpenChange={(open) => {
        if (!open && !pending.current) onClose();
      }}
    >
      <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-6 pt-3 space-y-3">
        {recipe && cookedGrams && (
          <SegmentedControl
            ariaLabel="Portion unit"
            value={mode}
            onChange={handleModeChange}
            disabled={saving}
            options={[
              { value: "servings", label: "Servings" },
              { value: "grams", label: "Grams" },
            ]}
          />
        )}
        <PortionFigures
          figures={
            valid
              ? {
                  calories: scaledCal,
                  protein: scaledPro,
                  carbs: scaledCarb,
                  fat: scaledFat,
                }
              : null
          }
          macroText={String}
          caloriesClassName={readoutTickClass}
        />
        {valid && (
          <AfterLogging
            day={day}
            portion={{
              calories: recipeScaled
                ? recipeScaled.calories
                : meal.cal * number,
              protein: recipeScaled ? recipeScaled.protein : meal.pro * number,
            }}
          />
        )}
        <FigureField
          id="quick-portion"
          large
          label={inputLabel}
          ariaLabel={weighing ? "Portion weight (g)" : undefined}
          unit={weighing ? "g" : "×"}
          value={amount}
          invalid={!valid}
          describedBy={valid ? "quick-portion-of" : "quick-portion-error"}
          disabled={saving}
          onChange={setAmount}
        />
        {!valid && (
          <p
            id="quick-portion-error"
            role="alert"
            className="text-sm text-destructive-strong"
          >
            {errorCopy}
          </p>
        )}
        {/* One-tap portion multipliers (or ±50 g steps when weighing a pot). */}
        {weighing ? (
          <div
            role="group"
            aria-label="Quick gram adjustments"
            className="flex items-center gap-2"
          >
            <Button
              variant="secondary"
              size="md"
              className="min-h-11 flex-1"
              disabled={saving || (valid && number <= GRAM_STEP)}
              onClick={() => stepGrams(-GRAM_STEP)}
            >
              −{GRAM_STEP} g
            </Button>
            <Button
              variant="secondary"
              size="md"
              className="min-h-11 flex-1"
              disabled={saving || (valid && number >= MAX_GRAMS)}
              onClick={() => stepGrams(GRAM_STEP)}
            >
              +{GRAM_STEP} g
            </Button>
          </div>
        ) : (
          <div
            role="group"
            aria-label="Quick portion multipliers"
            className="grid grid-cols-4 gap-2"
          >
            {SERVING_PRESETS.map((preset) => {
              const active = valid && number === Number(preset);
              return (
                <Button
                  key={preset}
                  variant="secondary"
                  size="md"
                  aria-pressed={active}
                  disabled={saving}
                  className={cn(
                    "min-h-11",
                    active &&
                      "bg-segment-selected text-segment-selected-foreground hover:bg-segment-selected"
                  )}
                  onClick={() => {
                    haptic("select");
                    setAmount(preset);
                  }}
                >
                  {preset}×
                </Button>
              );
            })}
          </div>
        )}
        {/* What one portion is, under the amount it explains. */}
        <p id="quick-portion-of" className="text-xs text-muted-foreground">
          {recipe
            ? weighing
              ? `Weighed from a ${cookedGrams} g cooked pot. This only changes the entry you log now.`
              : `Recipe makes ${formatRecipeSummary(recipe)}. This only changes the entry you log now.`
            : `Usual portion: ${meal.portionSize}. This only changes the entry you log now.`}
        </p>
        <label
          htmlFor="quick-meal-slot"
          className="block text-sm text-muted-foreground"
        >
          Add to
        </label>
        <Select
          id="quick-meal-slot"
          value={selectedSlot}
          disabled={saving}
          onChange={(event) => setSelectedSlot(event.target.value as MealKey)}
        >
          {MEAL_ORDER.map((key) => (
            <option key={key} value={key}>
              {MEAL_LABELS[key]}
            </option>
          ))}
        </Select>
      </div>
      <div className="shrink-0 border-t border-border/40 bg-background px-4 py-3">
        <Button
          variant="nutrition"
          fullWidth
          disabled={!valid}
          loading={saving}
          aria-label="Log this portion"
          onClick={() => void save()}
        >
          Log this portion
        </Button>
      </div>
    </BottomSheet>
  );
}

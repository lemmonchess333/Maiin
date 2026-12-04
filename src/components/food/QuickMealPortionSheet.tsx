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
import { CALORIE_UNIT } from "@/utils/formatNutrition";
import PortionLeftLine from "@/components/nutrition/PortionLeftLine";
import type { DayBudget } from "@/lib/portionLeft";

type PortionMode = "servings" | "grams";
const MAX_GRAMS = 10_000;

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
        String(Math.max(1, Math.round(cookedGrams / Math.max(1, recipe.servings))))
      );
    } else {
      setAmount("1");
    }
  };

  const number = Number(amount.replace(",", "."));
  const numericFormat = /^\d+(?:[.,]\d+)?$/.test(amount);
  const maxAmount =
    recipe && mode === "grams"
      ? MAX_GRAMS
      : recipe
        ? MAX_RECIPE_SERVINGS
        : 20;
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
            portionSize: recipeScaled.servingSize,
          }
        : scaleQuickMeal(meal, number);
      if (await onLog(nextMeal, selectedSlot)) onClose();
    } finally {
      pending.current = false;
      setSaving(false);
    }
  };

  const inputLabel = recipe
    ? mode === "grams"
      ? "Portion weight (g)"
      : "Servings"
    : "Number of usual portions";

  const errorCopy =
    recipe && mode === "grams"
      ? "Enter a weight greater than 0 and no more than 10,000 g."
      : recipe
        ? `Enter a portion greater than 0 and no more than ${MAX_RECIPE_SERVINGS}.`
        : "Enter a portion greater than 0 and no more than 20.";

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
      <div className="px-4 pb-6 pt-3 space-y-3">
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
        <p className="text-sm text-muted-foreground">
          {recipe
            ? mode === "grams" && cookedGrams
              ? `Weighed from a ${cookedGrams} g cooked pot. This only changes the entry you log now.`
              : `Recipe makes ${formatRecipeSummary(recipe)}. This only changes the entry you log now.`
            : `Usual portion: ${meal.portionSize}. This only changes the entry you log now.`}
        </p>
        <label htmlFor="quick-portion" className="block text-sm">
          {inputLabel}
        </label>
        <input
          id="quick-portion"
          className="ds-input w-full min-h-11 font-mono tabular-nums"
          inputMode="decimal"
          value={amount}
          disabled={saving}
          onChange={(e) => setAmount(e.target.value)}
          aria-invalid={!valid}
        />
        {valid ? (
          recipeScaled ? (
            <>
              <p className="text-sm font-mono tabular-nums">
                {recipeScaled.calories} {CALORIE_UNIT} · P{" "}
                {recipeScaled.protein}g · C {recipeScaled.carbs}g · F{" "}
                {recipeScaled.fat}g
              </p>
              <PortionLeftLine
                day={day}
                portion={{
                  calories: recipeScaled.calories,
                  protein: recipeScaled.protein,
                }}
              />
            </>
          ) : (
            <>
              <p className="text-sm font-mono tabular-nums">
                {Math.round(meal.cal * number)} {CALORIE_UNIT}
              </p>
              <PortionLeftLine
                day={day}
                portion={{
                  calories: meal.cal * number,
                  protein: meal.pro * number,
                }}
              />
            </>
          )
        ) : (
          <p role="alert" className="text-sm text-destructive-strong">
            {errorCopy}
          </p>
        )}
        <label htmlFor="quick-meal-slot" className="block text-sm">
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

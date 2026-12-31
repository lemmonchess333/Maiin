import { useState } from "react";
import { AlertTriangle } from "lucide-react";
import { BottomSheet } from "@/components/ui/BottomSheet";
import { Button } from "@/components/ui/Button";
import { OFF_CREDIT } from "@/lib/offNutrition";
import { parseAmount } from "@/lib/mealPortion";
import PortionAmountField from "./PortionAmountField";
import PortionFigures from "./PortionFigures";
import AfterLogging from "./AfterLogging";
import type { DayBudget } from "@/lib/portionLeft";

interface Props {
  food: {
    name: string;
    brand: string;
    calories: number;
    protein: number;
    carbs: number;
    fat: number;
    servingSize: string;
    /** F2: when 'low', the macro numbers are per-100g (the OFF
     *  product had no real serving_size string and we fell back
     *  to "100g"). Renders the warning banner so the user knows
     *  to confirm their actual portion before confirming. */
    unitConfidence?: "high" | "low";
    /** One of the app's own foods: no Open Food Facts credit. */
    known?: true;
  } | null;
  open: boolean;
  onClose: () => void;
  onConfirm: (servings: number) => void;
  /** The day the food would be logged to, for the line that says what is
   *  left after it. */
  day?: DayBudget | null;
}

/* The shared header names the food and carries the close button. The sheet
   used to draw its own, with no button: Log food was the only thing to
   press, and leaving took a swipe or a tap on the dim. */
/* Per-100g foods are measured in GRAMS, everything else in servings, with
   the typed field PortionAmountField draws (see AMOUNT_STEP for why). */

export function ServingSizeDrawer({
  food,
  open,
  onClose,
  onConfirm,
  day = null,
}: Props) {
  const perHundred = food?.unitConfidence === "low";
  /* ONE piece of state, held as the string the user types. Deriving the
     servings from it (rather than mirroring two values) is what stops the
     input and the macro grid from disagreeing mid-edit. */
  const [qty, setQty] = useState(() => (perHundred ? "100" : "1"));
  const [prevFood, setPrevFood] = useState(food);
  if (prevFood !== food) {
    setPrevFood(food);
    setQty(food?.unitConfidence === "low" ? "100" : "1");
  }

  const parsed = parseAmount(qty);
  const valid = parsed !== null;
  const servings = parsed === null ? 0 : perHundred ? parsed / 100 : parsed;
  /* Mid-edit the field is briefly empty. The grid then shows ONE serving
     of the food rather than zeros — a row of 0s reads as "this food has no
     calories", which is a claim about the food rather than about the
     half-typed number. Log food is refused until the field parses. */
  const previewServings = valid ? servings : 1;

  if (!food) return null;

  return (
    <BottomSheet
      open={open}
      onOpenChange={(o) => !o && onClose()}
      title={food.name}
      description={[food.brand, `per ${food.servingSize}`]
        .filter(Boolean)
        .join(" · ")}
    >
      {/* The gaps are 12px so that on an iPhone SE, with a name of two lines
          and the line below, Log food and the credit are both on screen. */}
      <div className="min-h-0 flex-1 overflow-y-auto px-4 pt-2 pb-6">
        {/* F2 low-confidence banner. OFF responses without a real
            serving_size field fall back to per-100g macro values —
            the numbers above are then per 100g of the product, not
            per a typical serving. Surface this explicitly so users
            don't unknowingly log 100g as a serving. */}
        {food.unitConfidence === "low" && (
          <div
            className="mb-3 flex items-start gap-2 rounded-lg bg-nutrition/10 px-3 py-2 text-xs text-nutrition-strong"
            role="status"
          >
            <AlertTriangle
              aria-hidden="true"
              className="size-3.5 shrink-0 mt-0.5"
            />
            <p>
              <span className="font-semibold">Per-100g data only.</span>{" "}
              <span className="text-foreground">
                Confirm your actual serving size before saving.
              </span>
            </p>
          </div>
        )}

        {/* What this amount holds, as an entry's sheet and Quick add say
            it: the calories large, then the three macros under them. Four
            tinted tiles gave the calories and the fat one weight. */}
        <PortionFigures
          figures={{
            calories: food.calories * previewServings,
            protein: food.protein * previewServings,
            carbs: food.carbs * previewServings,
            fat: food.fat * previewServings,
          }}
        />
        <AfterLogging
          className="mt-3"
          day={day}
          portion={{
            calories: food.calories * previewServings,
            protein: food.protein * previewServings,
          }}
        />

        {/* Quantity — typeable, with the unit named beside it. */}
        <div className="pt-3">
          <PortionAmountField
            unit={perHundred ? "grams" : "servings"}
            value={qty}
            onChange={setQty}
          />
        </div>

        {/* Logging food is the food orange wherever it happens
            (DESIGN_GUIDE §14i): the colour says what the button does. */}
        <Button
          variant="nutrition"
          size="lg"
          fullWidth
          className="mt-3"
          onClick={() => onConfirm(servings)}
          disabled={!valid}
        >
          Log food
        </Button>

        {/* An Open Food Facts search result: the database's licence (ODbL)
            asks for a credit wherever its data is shown. */}
        {!food.known && (
          <p className="mt-2 text-center text-micro text-muted-foreground">
            {OFF_CREDIT}
          </p>
        )}
      </div>
    </BottomSheet>
  );
}

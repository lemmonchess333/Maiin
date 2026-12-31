import { useEffect, useRef, useState } from "react";
import { Timestamp } from "firebase/firestore";
import { createMealEntry, notifyMealsLogged } from "@/lib/mealEntry";
import { useUid } from "@/lib/auth";
import { toast } from "@/lib/toast";
import { haptic } from "@/lib/haptic";
import { localDateString } from "@/lib/dateHelpers";
import { decimalPoint, isBlankDecimal } from "@/lib/decimalText";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { BottomSheet } from "@/components/ui/BottomSheet";
import { Button } from "@/components/ui/Button";
import FigureField, { FigureTrio } from "@/components/food/FigureField";
import { Toggle } from "@/components/ui/Toggle";
import { validateFoodEntry } from "@/lib/foodValidation";
import { useFoodFavourites } from "@/hooks/useFoodFavourites";
import { CALORIE_UNIT } from "@/utils/formatNutrition";
import { QUICK_ADD_NAME, isQuickAddName } from "@/lib/quickAddName";

interface FoodEntry {
  name: string;
  calories: number;
  protein: number;
  carbs: number;
  fat: number;
}

/* Blank is 0 (water, black coffee, 0-cal entries are legitimate). Not
   `readDecimal`: a minus is read, so the save can refuse it. Shared by both
   the save and the override-save paths. */
const numOrZero = (figure: string) =>
  isBlankDecimal(figure) ? 0 : Number(decimalPoint(figure));

interface Props {
  date?: string;
  /* Meal slot ("breakfast" / "lunch" / "snacks" / "dinner") if the
     user picked one before opening the drawer. Persisted as the
     `meal` field on the doc when set; omitted when null/undefined
     to match the NL / quick-add convention (no default slot). */
  meal?: "breakfast" | "lunch" | "snacks" | "dinner" | null;
  open: boolean;
  onClose: () => void;
  /** Fired once the meal is saved, before `onClose`, so the parent can
   *  tell a save from a dismissal. */
  onSaved?: () => void;
  /** A scanned barcode the food database did not have (F2d). The form is
   *  then the product's details: the meal keeps the code, and "Add to my
   *  pantry", on by default, files the product under it so the next scan
   *  of the same pack finds it. */
  barcode?: string | null;
  /** The product's name, where the database knew it and only its figures
   *  were missing. */
  productName?: string;
}

export function ManualFoodLogger({
  date,
  meal,
  open,
  onClose,
  onSaved,
  barcode = null,
  productName = "",
}: Props) {
  const uid = useUid();
  const { addFavourite } = useFoodFavourites();
  const [name, setName] = useState("");
  const [calories, setCalories] = useState("");
  const [protein, setProtein] = useState("");
  const [carbs, setCarbs] = useState("");
  const [fat, setFat] = useState("");
  /* The sheet stays mounted, so a product brings its name as its code
     arrives and takes it away again, unless the person has written one. */
  const [filled, setFilled] = useState({ barcode: "", name: "" });
  if ((barcode ?? "") !== filled.barcode) {
    setFilled({ barcode: barcode ?? "", name: productName });
    if (productName || name === filled.name) setName(productName);
  }
  const [saving, setSaving] = useState(false);
  /* Every manual log goes into the pantry. A typed-in product offers the
     switch, because a one-off pack is common there and unticking it is
     one tap. */
  const [addToPantry, setAddToPantry] = useState(true);
  /* ConfirmDialog state for suspicious-but-possible high values
     (>5000 cal etc). Negative / NaN values are blocked outright
     via inline toast — they never reach this prompt. */
  const [warnTitle, setWarnTitle] = useState<string | null>(null);
  const [warnDescription, setWarnDescription] = useState<string>("");

  /* Quick add opens on its one figure, ready to type. A product opens on
     nothing: its name comes from the pack first. */
  const caloriesRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (!open || barcode) return;
    // After the sheet has taken focus itself.
    const frame = requestAnimationFrame(() =>
      caloriesRef.current?.focus({ preventScroll: true })
    );
    return () => cancelAnimationFrame(frame);
  }, [open, barcode]);

  const performSave = async (entry: FoodEntry) => {
    if (!uid) return;
    setSaving(true);
    try {
      const logDate = date || localDateString();
      const savedMeal = await createMealEntry(uid, {
        date: logDate,
        foodName: entry.name,
        items: [
          {
            name: entry.name,
            portionSize: "1 serving",
            calories: entry.calories,
            protein: entry.protein,
            carbs: entry.carbs,
            fat: entry.fat,
          },
        ],
        totalCalories: entry.calories,
        totalProtein: entry.protein,
        totalCarbs: entry.carbs,
        totalFat: entry.fat,
        confidence: "manual",
        ...(barcode ? { barcode } : {}),
        /* Optional `meal` slot mirrors the NL / quick-add
           convention — persisted only when the user explicitly
           picked one. No default. */
        ...(meal ? { meal } : {}),
        createdAt: Timestamp.now(),
      });

      notifyMealsLogged(uid, [savedMeal.id], "Logged manually", {
        path: "manual",
      });
      haptic("success");

      /* F2d grill — auto-add to Quick Add pantry. Fire-and-forget;
         the favourites collection is a best-effort cache (see
         addFavourite's internal error handling) and the meal doc
         is already written, so a favourites-write failure should
         not bubble back to the user as a save error. */
      /* A product goes in when its switch is on. An entry with no name of
         its own is a number rather than a food, and stays out. */
      const intoPantry = barcode ? addToPantry : !isQuickAddName(entry.name);
      if (intoPantry) {
        void addFavourite({
          name: entry.name,
          calories: entry.calories,
          protein: entry.protein,
          carbs: entry.carbs,
          fat: entry.fat,
          source: barcode ? "barcode" : "manual",
          ...(barcode ? { barcode } : {}),
        });
      }

      /* Clear and close on the save itself. A delayed reset stays armed on
         a component the sheet does not unmount, so dismissing and
         reopening inside its window handed the next entry to a timer
         belonging to the previous one — it wiped five fields and closed
         the sheet under whatever had just been typed. The confirmation is
         `notifyMealsLogged`'s toast, the same one every other logging
         route in the app answers with. */
      setName("");
      setCalories("");
      setProtein("");
      setCarbs("");
      setFat("");
      setAddToPantry(true);
      onSaved?.();
      onClose();
    } catch {
      toast.error("Couldn’t save this meal. Try again.", {
        id: "food-save-error",
      });
    } finally {
      setSaving(false);
    }
  };

  /* A product needs its name: the pantry files it under its code and the
     next scan shows it. Anything else can go without one and is saved as
     "Quick add" (the calories are what was asked for), provided at least
     one figure is positive — a blank form with no name and 0 across every
     field is an accidental tap, not a meal. Named zero-cal items like
     "Black coffee" still save. */
  const nameRequired = !!barcode;
  const hasPositiveFigure =
    numOrZero(calories) > 0 ||
    numOrZero(protein) > 0 ||
    numOrZero(carbs) > 0 ||
    numOrZero(fat) > 0;
  const blankQuickAdd = !nameRequired && !name.trim() && !hasPositiveFigure;
  /* A product is typed in for its figures. With its name filled in for the
     person, a form left blank would log it as 0 kcal and offer that zero
     at the next scan. A 0 that was typed is an answer. */
  const blankProduct =
    nameRequired && [calories, protein, carbs, fat].every(isBlankDecimal);
  const incomplete =
    (nameRequired && !name.trim()) || blankQuickAdd || blankProduct;
  const entryName = () => name.trim() || QUICK_ADD_NAME;

  const handleSave = async () => {
    if (!uid || incomplete) return;

    const entry: FoodEntry = {
      name: entryName(),
      calories: numOrZero(calories),
      protein: numOrZero(protein),
      carbs: numOrZero(carbs),
      fat: numOrZero(fat),
    };

    const verdict = validateFoodEntry(entry);
    if (verdict.kind === "blocked") {
      toast.error(verdict.reason, { id: "food-validation-error" });
      return;
    }
    if (verdict.kind === "warn") {
      /* Open ConfirmDialog with field-specific title + body. The
         confirm path performs the save; cancel returns the user
         to the form with all values intact. */
      setWarnTitle(verdict.title);
      setWarnDescription(verdict.description);
      return;
    }
    await performSave(entry);
  };

  const handleConfirmOverride = async () => {
    setWarnTitle(null);
    const entry: FoodEntry = {
      name: entryName(),
      calories: numOrZero(calories),
      protein: numOrZero(protein),
      carbs: numOrZero(carbs),
      fat: numOrZero(fat),
    };
    await performSave(entry);
  };

  const nameField = (
    <div className="space-y-1">
      <label
        htmlFor="manual-food-name"
        className="block text-sm text-muted-foreground"
      >
        {barcode ? "Product name" : "Name (optional)"}
      </label>
      <input
        id="manual-food-name"
        type="text"
        value={name}
        onChange={(e) => setName(e.target.value)}
        aria-label={barcode ? "Product name" : "Meal name"}
        className="ds-input"
      />
      {barcode && (
        <p className="text-xs text-muted-foreground">
          Per serving, from the pack.
        </p>
      )}
    </div>
  );

  return (
    <>
      <BottomSheet
        open={open}
        onOpenChange={(o) => !o && onClose()}
        title={barcode ? "Add this product" : QUICK_ADD_NAME}
        maxHeight="max-h-[85dvh]"
      >
        <div className="min-h-0 overflow-y-auto px-4 py-4">
          {/* A product is named before it is measured: the pantry files it
              under its name. Quick add is a number first, so its name comes
              last and is optional. */}
          {barcode && nameField}
          <div className={barcode ? "mt-4" : undefined}>
            <FigureField
              id="manual-macro-calories"
              label="Calories"
              unit={CALORIE_UNIT}
              large
              ariaLabel={`Calories (${CALORIE_UNIT})`}
              value={calories}
              onChange={setCalories}
              inputRef={caloriesRef}
            />
          </div>
          <div className="mt-3">
            <FigureTrio>
              {[
                { label: "Protein", value: protein, set: setProtein },
                { label: "Carbs", value: carbs, set: setCarbs },
                { label: "Fat", value: fat, set: setFat },
              ].map((field) => (
                <FigureField
                  key={field.label}
                  id={`manual-macro-${field.label.toLowerCase()}`}
                  label={field.label}
                  unit="g"
                  ariaLabel={`${field.label} (g)`}
                  value={field.value}
                  onChange={field.set}
                />
              ))}
            </FigureTrio>
          </div>
          {!barcode && <div className="mt-3">{nameField}</div>}
          {barcode && (
            <div className="mt-4 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="text-sm text-foreground">Save to My foods</p>
                <p className="text-xs text-muted-foreground">
                  The next scan of this barcode finds it.
                </p>
              </div>
              <Toggle
                checked={addToPantry}
                onChange={() => setAddToPantry((on) => !on)}
                label="Save to My foods"
              />
            </div>
          )}
        </div>
        {/* Sticky save footer. Pre-F2 the button lived inside the
              overflow-y-auto container, so on small iPhone viewports
              with the keyboard up + form filled the Save button
              could scroll below the keyboard and become unreachable.
              Lifting it into a non-scrolling footer with safe-area
              bottom padding keeps it pinned regardless of scroll
              state. */}
        <div className="shrink-0 px-4 pt-1 pb-4">
          <Button
            variant="nutrition"
            fullWidth
            size="lg"
            onClick={handleSave}
            disabled={saving || incomplete}
            loading={saving}
          >
            {saving ? "Saving…" : "Log meal"}
          </Button>
        </div>
      </BottomSheet>
      {/* Suspicious-but-possible high-value override prompt. Cancel
        leaves the form intact so the user can adjust; Save anyway
        commits the entry as typed. Negative / NaN values are
        blocked outright via toast and never reach this dialog. */}
      <ConfirmDialog
        open={warnTitle !== null}
        title={warnTitle ?? ""}
        description={warnDescription}
        confirmLabel="Save anyway"
        cancelLabel="Edit"
        overSheet
        onConfirm={handleConfirmOverride}
        onCancel={() => setWarnTitle(null)}
      />
    </>
  );
}

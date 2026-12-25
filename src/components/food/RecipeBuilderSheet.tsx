import { useMemo, useRef, useState } from "react";
import { Minus, Plus, Search, Trash2 } from "lucide-react";
import { BottomSheet } from "@/components/ui/BottomSheet";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import IconButton from "@/components/ui/IconButton";
import SectionHeading from "@/components/ui/SectionHeading";
import SectionLabel from "@/components/ui/SectionLabel";
import PortionFigures from "@/components/nutrition/PortionFigures";
import FigureField from "./FigureField";
import FoodNameField from "./FoodNameField";
import { haptic } from "@/lib/haptic";
import { toast } from "@/lib/toast";
import { validateFoodEntry } from "@/lib/foodValidation";
import { FOOD_NAME_MAX } from "@/lib/mealEntry";
import { getFoodSuggestions } from "@/lib/nlFoodParser";
import {
  MAX_RECIPE_INGREDIENTS,
  MAX_RECIPE_SERVINGS,
  scaleRecipeIngredient,
  scaleRecipePortion,
  sumRecipeMacros,
  type RecipeData,
  type RecipeIngredient,
} from "@/lib/recipeMath";
import {
  CALORIE_UNIT,
  formatCalories,
  formatMacro,
} from "@/utils/formatNutrition";
import { joinFacts } from "@/utils/formatters";
import type { FoodFavourite, RecipeInput } from "@/hooks/useFoodFavourites";

type SaveResult = "saved" | "taken" | "failed";

interface DraftIngredient {
  id: string;
  base: RecipeIngredient;
  qty: number;
}

export interface RecipeBuilderSheetProps {
  open: boolean;
  /** Existing recipe when editing; omitted when creating a new recipe. */
  initial?: FoodFavourite | null;
  /** User's pantry foods to search alongside the built-in food library. */
  favourites: FoodFavourite[];
  onClose: () => void;
  onSave: (input: RecipeInput) => Promise<SaveResult>;
  /** Optional save-and-log shortcut offered from the Food diary. */
  onSaveAndLog?: (input: RecipeInput) => Promise<SaveResult>;
  onDelete?: () => void;
}

const MANUAL_EMPTY = {
  name: "",
  servingSize: "",
  calories: "",
  protein: "",
  carbs: "",
  fat: "",
  fiber: "",
};

const MANUAL_FIGURES = [
  { key: "calories", label: "Calories", unit: CALORIE_UNIT },
  { key: "protein", label: "Protein", unit: "g" },
  { key: "carbs", label: "Carbs", unit: "g" },
  { key: "fat", label: "Fat", unit: "g" },
] as const;

const QTY_STEP = 0.5;
const MIN_QTY = 0.5;
const MAX_QTY = 20;

function parsePositive(raw: string): number | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const n = Number(trimmed.replace(",", "."));
  return Number.isFinite(n) && n > 0 ? n : null;
}

function parseNonNegativeOrZero(raw: string): number | null {
  const trimmed = raw.trim();
  if (!trimmed) return 0;
  const n = Number(trimmed.replace(",", "."));
  return Number.isFinite(n) && n >= 0 ? n : null;
}

export default function RecipeBuilderSheet({
  open,
  initial = null,
  favourites,
  onClose,
  onSave,
  onSaveAndLog,
  onDelete,
}: RecipeBuilderSheetProps) {
  const nextRowId = useRef(1);
  const makeId = () => `ing-${nextRowId.current++}`;

  const [name, setName] = useState(initial?.name ?? "");
  const [servingsRaw, setServingsRaw] = useState(
    initial?.recipe ? String(initial.recipe.servings) : "4"
  );
  const [cookedWeightRaw, setCookedWeightRaw] = useState(
    initial?.recipe?.cookedWeightGrams
      ? String(initial.recipe.cookedWeightGrams)
      : ""
  );
  const [rows, setRows] = useState<DraftIngredient[]>(() =>
    (initial?.recipe?.ingredients ?? []).map((ing, i) => ({
      id: `init-${i}`,
      base: ing,
      qty: 1,
    }))
  );

  const [searchQuery, setSearchQuery] = useState("");
  const [manualOpen, setManualOpen] = useState(false);
  const [manual, setManual] = useState(MANUAL_EMPTY);
  const [saving, setSaving] = useState(false);
  const [warnPending, setWarnPending] = useState<{
    title: string;
    description: string;
    onConfirm: () => void;
  } | null>(null);
  /* Refusals are said where the figure or the name is, not in a toast over
     the sheet: the name the last save was refused for, and the figures of
     one serving or of a typed ingredient. */
  const [taken, setTaken] = useState<string | null>(null);
  const [manualBlocked, setManualBlocked] = useState<string | null>(null);
  const [blocked, setBlocked] = useState<string | null>(null);
  const pending = useRef(false);

  const parsedServings = parsePositive(servingsRaw);
  const servingsValid =
    parsedServings !== null &&
    parsedServings >= 1 &&
    parsedServings <= MAX_RECIPE_SERVINGS;

  const cookedTrim = cookedWeightRaw.trim();
  const parsedCooked =
    cookedTrim === "" ? undefined : parsePositive(cookedTrim);
  const cookedValid =
    cookedTrim === "" ||
    (parsedCooked !== null &&
      parsedCooked !== undefined &&
      parsedCooked <= 50_000);

  const resolvedIngredients = useMemo(
    () => rows.map((row) => scaleRecipeIngredient(row.base, row.qty)),
    [rows]
  );

  const previewRecipe = useMemo<RecipeData>(
    () => ({
      servings: servingsValid && parsedServings ? parsedServings : 1,
      ...(parsedCooked && cookedValid
        ? { cookedWeightGrams: Math.round(parsedCooked) }
        : {}),
      ingredients: resolvedIngredients,
    }),
    [
      servingsValid,
      parsedServings,
      parsedCooked,
      cookedValid,
      resolvedIngredients,
    ]
  );

  const wholePot = useMemo(
    () => sumRecipeMacros(resolvedIngredients),
    [resolvedIngredients]
  );
  const perServing = useMemo(
    () => scaleRecipePortion(previewRecipe, { kind: "servings", count: 1 }),
    [previewRecipe]
  );
  const per100g = useMemo(
    () =>
      previewRecipe.cookedWeightGrams
        ? scaleRecipePortion(previewRecipe, { kind: "grams", grams: 100 })
        : null,
    [previewRecipe]
  );

  const estimatedRawGrams = useMemo(() => {
    let total = 0;
    for (const ing of resolvedIngredients) {
      const s = ing.servingSize?.trim();
      if (!s) continue;
      const mult = s.match(
        /^(\d+(?:\.\d+)?)\s*(?:×|x)\s*(\d+(?:\.\d+)?)\s*(kg|g|oz|lbs?)\b/i
      );
      if (mult) {
        const m = Number(mult[1]);
        const v = Number(mult[2]);
        const u = mult[3].toLowerCase();
        const factor =
          u === "kg"
            ? 1000
            : u === "oz"
              ? 28.3495
              : u.startsWith("lb")
                ? 453.592
                : 1;
        if (Number.isFinite(m * v) && m * v > 0) total += m * v * factor;
        continue;
      }
      const direct = s.match(/^(\d+(?:\.\d+)?)\s*(kg|g|oz|lbs?)\b/i);
      if (direct) {
        const v = Number(direct[1]);
        const u = direct[2].toLowerCase();
        const factor =
          u === "kg"
            ? 1000
            : u === "oz"
              ? 28.3495
              : u.startsWith("lb")
                ? 453.592
                : 1;
        if (Number.isFinite(v) && v > 0) total += v * factor;
        continue;
      }
      const paren = s.match(/\((\d+(?:\.\d+)?)\s*(kg|g)\)/i);
      if (paren) {
        const leadingMult = s.match(/^(\d+(?:\.\d+)?)\s*(?:×|x)\s*/i);
        const m = leadingMult ? Number(leadingMult[1]) : 1;
        const v = Number(paren[1]);
        const factor = paren[2].toLowerCase() === "kg" ? 1000 : 1;
        if (Number.isFinite(m * v) && m * v > 0) total += m * v * factor;
      }
    }
    const rounded = Math.round(total);
    return rounded >= 10 && rounded <= 50_000 ? rounded : null;
  }, [resolvedIngredients]);

  const searchResults = useMemo(() => {
    const q = searchQuery.trim();
    if (q.length < 2) return [];
    const needle = q.toLowerCase();
    const seen = new Set<string>();
    const out: Array<{
      key: string;
      source: "pantry" | "library";
      ingredient: RecipeIngredient;
    }> = [];

    for (const f of favourites) {
      if (initial && f.id === initial.id) continue;
      if (!f.name.toLowerCase().includes(needle)) continue;
      const key = f.name.toLowerCase().trim();
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({
        key: `pantry-${f.id}`,
        source: "pantry",
        ingredient: {
          name: f.name,
          calories: f.calories,
          protein: f.protein,
          carbs: f.carbs,
          fat: f.fat,
          ...(f.fiber != null ? { fiber: f.fiber } : {}),
          servingSize: f.servingSize || "1 serving",
        },
      });
      if (out.length >= 4) break;
    }

    for (const s of getFoodSuggestions(q, 5)) {
      const key = s.name.toLowerCase().trim();
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({
        key: `lib-${key}`,
        source: "library",
        ingredient: {
          name: s.name,
          calories: s.calories,
          protein: s.protein,
          carbs: s.carbs,
          fat: s.fat,
          servingSize: s.serving,
        },
      });
    }

    return out;
  }, [searchQuery, favourites, initial]);

  const atLimit = rows.length >= MAX_RECIPE_INGREDIENTS;

  const appendIngredient = (ingredient: RecipeIngredient) => {
    if (atLimit) return;
    haptic("light");
    setBlocked(null);
    setRows((prev) => [...prev, { id: makeId(), base: ingredient, qty: 1 }]);
    setSearchQuery("");
  };

  const stepQty = (id: string, delta: number) => {
    haptic("light");
    setBlocked(null);
    setRows((prev) =>
      prev.map((row) => {
        if (row.id !== id) return row;
        const next = Math.round((row.qty + delta) * 10) / 10;
        return {
          ...row,
          qty: Math.min(MAX_QTY, Math.max(MIN_QTY, next)),
        };
      })
    );
  };

  const removeRow = (id: string) => {
    haptic("light");
    setBlocked(null);
    setRows((prev) => prev.filter((r) => r.id !== id));
  };

  const manualCal = parseNonNegativeOrZero(manual.calories);
  const manualPro = parseNonNegativeOrZero(manual.protein);
  const manualCarb = parseNonNegativeOrZero(manual.carbs);
  const manualFat = parseNonNegativeOrZero(manual.fat);
  const manualFiber =
    manual.fiber.trim() === ""
      ? undefined
      : parseNonNegativeOrZero(manual.fiber);
  const manualInvalid =
    manualCal === null ||
    manualPro === null ||
    manualCarb === null ||
    manualFat === null ||
    manualFiber === null;
  const canAddManual = !!manual.name.trim() && !manualInvalid && !atLimit;

  const addManualIngredient = () => {
    if (!canAddManual) return;
    const ing: RecipeIngredient = {
      name: manual.name.trim(),
      calories: manualCal ?? 0,
      protein: manualPro ?? 0,
      carbs: manualCarb ?? 0,
      fat: manualFat ?? 0,
      ...(manualFiber !== undefined && manualFiber !== null
        ? { fiber: manualFiber }
        : {}),
      servingSize: manual.servingSize.trim() || "1 serving",
    };
    const commitAdd = () => {
      appendIngredient(ing);
      setManual(MANUAL_EMPTY);
      setManualOpen(false);
    };
    const verdict = validateFoodEntry(ing);
    if (verdict.kind === "blocked") {
      setManualBlocked(verdict.reason);
      return;
    }
    if (verdict.kind === "warn") {
      setWarnPending({
        title: verdict.title,
        description: verdict.description,
        onConfirm: commitAdd,
      });
      return;
    }
    commitAdd();
  };

  const manualFigure = ({
    key,
    label,
    unit,
  }: (typeof MANUAL_FIGURES)[number]) => (
    <FigureField
      key={key}
      id={`recipe-manual-${key}`}
      type="text"
      large={key === "calories"}
      label={label}
      ariaLabel={`${label} (${unit})`}
      unit={unit}
      value={manual[key]}
      invalid={parseNonNegativeOrZero(manual[key]) === null}
      describedBy={
        manualInvalid || manualBlocked ? "recipe-manual-error" : undefined
      }
      disabled={saving}
      onChange={(value) => {
        setManualBlocked(null);
        setManual((m) => ({ ...m, [key]: value }));
      }}
    />
  );

  const canSave =
    !!name.trim() && servingsValid && cookedValid && rows.length > 0 && !saving;

  const commitSave = async (input: RecipeInput, andLog: boolean) => {
    if (pending.current) return;
    pending.current = true;
    setSaving(true);
    try {
      const handler = andLog && onSaveAndLog ? onSaveAndLog : onSave;
      const result = await handler(input);
      if (result === "taken") {
        setTaken(input.name);
        return;
      }
      if (result === "failed") {
        toast.error("Couldn’t save recipe. Try again.", {
          id: "recipe-save-error",
        });
        return;
      }
      haptic("light");
      onClose();
    } finally {
      pending.current = false;
      setSaving(false);
    }
  };

  const submit = async (andLog: boolean) => {
    if (!canSave || pending.current || !parsedServings) return;
    const recipe: RecipeData = {
      servings: Math.round(parsedServings * 100) / 100,
      ...(parsedCooked && parsedCooked > 0
        ? { cookedWeightGrams: Math.round(parsedCooked) }
        : {}),
      ingredients: resolvedIngredients,
    };
    const serving = scaleRecipePortion(recipe, { kind: "servings", count: 1 });
    const verdict = validateFoodEntry(serving);
    if (verdict.kind === "blocked") {
      setBlocked(verdict.reason);
      return;
    }
    const input: RecipeInput = {
      name: name.trim(),
      recipe,
      perServing: {
        calories: serving.calories,
        protein: serving.protein,
        carbs: serving.carbs,
        fat: serving.fat,
        ...(serving.fiber > 0 ? { fiber: serving.fiber } : {}),
      },
    };
    if (verdict.kind === "warn") {
      setWarnPending({
        title: verdict.title,
        description: verdict.description,
        onConfirm: () => {
          void commitSave(input, andLog);
        },
      });
      return;
    }
    await commitSave(input, andLog);
  };

  return (
    <>
      <BottomSheet
        open={open}
        onOpenChange={(next) => {
          if (!next && !pending.current) onClose();
        }}
        title={initial ? "Edit recipe" : "New recipe"}
        description={
          initial
            ? initial.name
            : "Add ingredients once and log portions by serving or cooked weight."
        }
        dismissible={!saving}
        maxHeight="max-h-[90dvh]"
      >
        <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4 space-y-4">
          {/* Recipe name + servings / cooked weight */}
          <div className="space-y-3">
            <FoodNameField
              id="recipe-name"
              label="Recipe name"
              value={name}
              onChange={setName}
              taken={taken}
              placeholder="e.g. Turkey chilli"
              disabled={saving}
            />
            <div className="grid grid-cols-2 items-end gap-3">
              <FigureField
                id="recipe-servings"
                type="text"
                label="Servings"
                placeholder=""
                value={servingsRaw}
                invalid={!servingsValid}
                describedBy={
                  servingsValid ? undefined : "recipe-servings-error"
                }
                disabled={saving}
                onChange={(value) => {
                  setBlocked(null);
                  setServingsRaw(value);
                }}
              />
              <FigureField
                id="recipe-cooked-weight"
                type="text"
                label="Cooked weight"
                ariaLabel="Cooked weight (g)"
                unit="g"
                placeholder="Optional"
                value={cookedWeightRaw}
                invalid={!cookedValid}
                describedBy={cookedValid ? undefined : "recipe-cooked-error"}
                disabled={saving}
                onChange={setCookedWeightRaw}
              />
            </div>
            {!servingsValid && (
              <p
                id="recipe-servings-error"
                role="alert"
                className="text-sm text-destructive-strong"
              >
                Enter between 1 and {MAX_RECIPE_SERVINGS} servings.
              </p>
            )}
            {!cookedValid && (
              <p
                id="recipe-cooked-error"
                role="alert"
                className="text-sm text-destructive-strong"
              >
                Enter a cooked weight between 1 and 50,000 g.
              </p>
            )}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs text-muted-foreground">
                Weigh the finished pot to log bowls by the gram later.
              </p>
              {cookedTrim === "" && estimatedRawGrams !== null && (
                <Button
                  type="button"
                  variant="ghost"
                  size="md"
                  disabled={saving}
                  onClick={() => {
                    haptic("light");
                    setCookedWeightRaw(String(estimatedRawGrams));
                  }}
                  className="min-h-11 px-2 text-xs text-muted-foreground"
                >
                  Use raw weight (~{estimatedRawGrams} g)
                </Button>
              )}
            </div>
          </div>

          {/* What a serving comes to, once there is something in the pot. */}
          {rows.length > 0 && (
            <Card tone="flat" className="space-y-3">
              <div className="flex flex-wrap items-baseline justify-between gap-x-3">
                <SectionLabel as="span">Per serving</SectionLabel>
                <span className="text-xs text-muted-foreground">
                  Pot: {formatCalories(wholePot.calories)} {CALORIE_UNIT}
                </span>
              </div>
              <PortionFigures figures={perServing} macroText={formatMacro} />
              {(perServing.fiber > 0 || per100g) && (
                <div className="space-y-1 text-xs text-muted-foreground">
                  {perServing.fiber > 0 && (
                    <p>Fibre {formatMacro(perServing.fiber)}g</p>
                  )}
                  {per100g && (
                    <p>
                      {joinFacts([
                        `Per 100 g: ${formatCalories(per100g.calories)} ${CALORIE_UNIT}`,
                        `P ${formatMacro(per100g.protein)}g`,
                        `C ${formatMacro(per100g.carbs)}g`,
                        `F ${formatMacro(per100g.fat)}g`,
                      ])}
                    </p>
                  )}
                </div>
              )}
              {blocked && (
                <p role="alert" className="text-sm text-destructive-strong">
                  {blocked}
                </p>
              )}
            </Card>
          )}

          {/* Ingredients search + manual entry */}
          <div className="space-y-3">
            <SectionHeading
              as="h3"
              size="compact"
              action={
                <Button
                  variant="ghost"
                  size="md"
                  disabled={saving || atLimit}
                  onClick={() => setManualOpen((v) => !v)}
                >
                  {manualOpen ? "Close manual" : "Add manually"}
                </Button>
              }
            >
              Ingredients ({rows.length})
            </SectionHeading>

            <div className="relative">
              <Search
                aria-hidden="true"
                className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 size-4 text-muted-foreground"
              />
              <input
                id="recipe-ingredient-search"
                type="text"
                aria-label="Search ingredients"
                value={searchQuery}
                placeholder="Search My foods or the food library"
                disabled={saving || atLimit}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="ds-input py-3 pl-9 pr-3 text-base"
              />
            </div>

            {atLimit && (
              <p className="text-xs text-muted-foreground">
                A recipe holds up to {MAX_RECIPE_INGREDIENTS} ingredients.
              </p>
            )}

            {searchQuery.trim().length >= 2 && (
              <div className="overflow-hidden rounded-2xl bg-card surface-flat">
                {searchResults.length > 0 ? (
                  searchResults.map(({ key, source, ingredient }) => (
                    <div
                      key={key}
                      className="row-divider flex items-center justify-between gap-3 px-4 py-2 [--row-start:16px]"
                    >
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-medium text-foreground truncate">
                          {ingredient.name}
                        </p>
                        <p className="text-xs text-muted-foreground truncate">
                          {source === "pantry" ? "My foods · " : ""}
                          {ingredient.servingSize} ·{" "}
                          {formatCalories(ingredient.calories)} {CALORIE_UNIT} ·
                          P {formatMacro(ingredient.protein)}g
                        </p>
                      </div>
                      <Button
                        variant="secondary"
                        size="md"
                        aria-label={`Add ${ingredient.name}`}
                        disabled={saving || atLimit}
                        onClick={() => appendIngredient(ingredient)}
                      >
                        Add
                      </Button>
                    </div>
                  ))
                ) : (
                  <div className="flex items-center justify-between gap-3 px-3 py-2">
                    <p className="text-sm text-muted-foreground">No matches</p>
                    <Button
                      variant="ghost"
                      size="md"
                      disabled={saving || atLimit}
                      onClick={() => {
                        setManual((m) => ({ ...m, name: searchQuery.trim() }));
                        setManualOpen(true);
                        setSearchQuery("");
                      }}
                    >
                      Add manually
                    </Button>
                  </div>
                )}
              </div>
            )}

            {manualOpen && (
              <div className="space-y-3 rounded-2xl bg-card p-4 surface-flat">
                <div className="space-y-3">
                  <div className="space-y-1">
                    <label
                      htmlFor="recipe-manual-name"
                      className="block text-sm text-muted-foreground"
                    >
                      Ingredient name
                    </label>
                    <input
                      id="recipe-manual-name"
                      type="text"
                      value={manual.name}
                      placeholder="e.g. Lean turkey mince"
                      maxLength={FOOD_NAME_MAX}
                      disabled={saving}
                      onChange={(e) =>
                        setManual((m) => ({ ...m, name: e.target.value }))
                      }
                      className="ds-input px-3 py-2 text-base"
                    />
                  </div>
                  <div className="space-y-1">
                    <label
                      htmlFor="recipe-manual-serving"
                      className="block text-sm text-muted-foreground"
                    >
                      Amount in pot
                    </label>
                    <input
                      id="recipe-manual-serving"
                      type="text"
                      value={manual.servingSize}
                      placeholder="e.g. 500 g"
                      maxLength={60}
                      disabled={saving}
                      onChange={(e) =>
                        setManual((m) => ({
                          ...m,
                          servingSize: e.target.value,
                        }))
                      }
                      className="ds-input px-3 py-2 text-base"
                    />
                  </div>
                  {MANUAL_FIGURES.slice(0, 1).map(manualFigure)}
                  <div className="grid grid-cols-3 gap-2">
                    {MANUAL_FIGURES.slice(1).map(manualFigure)}
                  </div>
                </div>
                {(manualInvalid || manualBlocked) && (
                  <p
                    id="recipe-manual-error"
                    role="alert"
                    className="text-sm text-destructive-strong"
                  >
                    {manualInvalid ? "Enter 0 or more." : manualBlocked}
                  </p>
                )}
                <Button
                  variant="secondary"
                  fullWidth
                  disabled={!canAddManual || saving}
                  onClick={addManualIngredient}
                >
                  Add ingredient
                </Button>
              </div>
            )}

            {/* Added ingredients list */}
            {rows.length > 0 ? (
              <div className="overflow-hidden rounded-2xl bg-card surface-flat">
                {rows.map((row, index) => {
                  const ing = resolvedIngredients[index];
                  return (
                    <div
                      key={row.id}
                      className="row-divider space-y-2 px-4 py-3 [--row-start:16px]"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0 flex-1">
                          <p className="text-sm font-medium text-foreground truncate">
                            {ing.name}
                          </p>
                          <p className="text-xs text-muted-foreground truncate">
                            {ing.servingSize ? `${ing.servingSize} · ` : ""}
                            {formatCalories(ing.calories)} {CALORIE_UNIT} · P{" "}
                            {formatMacro(ing.protein)}g · C{" "}
                            {formatMacro(ing.carbs)}g · F {formatMacro(ing.fat)}
                            g
                          </p>
                        </div>
                        <IconButton
                          aria-label={`Remove ${ing.name}`}
                          disabled={saving}
                          onClick={() => removeRow(row.id)}
                          icon={<Trash2 className="size-4" />}
                        />
                      </div>
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs text-muted-foreground">
                          Quantity
                        </span>
                        <div className="flex items-center">
                          <IconButton
                            aria-label={`Decrease ${ing.name}`}
                            disabled={saving || row.qty <= MIN_QTY}
                            onClick={() => stepQty(row.id, -QTY_STEP)}
                            icon={<Minus className="size-4" />}
                          />
                          <span className="min-w-10 text-center text-sm text-foreground">
                            {row.qty}×
                          </span>
                          <IconButton
                            aria-label={`Increase ${ing.name}`}
                            disabled={saving || row.qty >= MAX_QTY}
                            onClick={() => stepQty(row.id, QTY_STEP)}
                            icon={<Plus className="size-4" />}
                          />
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : (
              <p className="text-xs text-muted-foreground">
                Search above or add ingredients manually to calculate nutrition
                per serving.
              </p>
            )}
          </div>

          {onDelete && (
            <Button
              variant="ghost"
              fullWidth
              className="text-destructive-strong"
              disabled={saving}
              onClick={() => {
                haptic("light");
                onDelete();
              }}
            >
              Remove from My foods
            </Button>
          )}
        </div>

        <div className="shrink-0 border-t border-border/40 px-4 pt-3 pb-4">
          {onSaveAndLog && !initial ? (
            <div className="grid grid-cols-2 gap-2">
              <Button
                variant="secondary"
                size="lg"
                fullWidth
                disabled={!canSave}
                loading={saving}
                onClick={() => void submit(false)}
              >
                Save recipe
              </Button>
              <Button
                variant="nutrition"
                size="lg"
                fullWidth
                disabled={!canSave}
                loading={saving}
                onClick={() => void submit(true)}
              >
                Save &amp; log
              </Button>
            </div>
          ) : (
            <Button
              variant="neutral"
              size="lg"
              fullWidth
              loading={saving}
              disabled={!canSave}
              onClick={() => void submit(false)}
            >
              {saving ? "Saving…" : "Save recipe"}
            </Button>
          )}
        </div>
      </BottomSheet>
      <ConfirmDialog
        open={warnPending !== null}
        title={warnPending?.title ?? ""}
        description={warnPending?.description ?? ""}
        confirmLabel="Save anyway"
        cancelLabel="Edit"
        overSheet
        onConfirm={() => {
          const next = warnPending;
          setWarnPending(null);
          next?.onConfirm();
        }}
        onCancel={() => setWarnPending(null)}
      />
    </>
  );
}

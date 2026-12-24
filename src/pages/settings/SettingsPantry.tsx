/**
 * SettingsPantry — My pantry: the foods saved from what has been logged,
 * to correct or remove.
 *
 * F2d locked a "Settings → My pantry" screen; until it existed a saved
 * food could only be removed by long-pressing its Log again row, and a
 * wrong figure on one could not be fixed at all, short of logging it
 * right and waiting for the pantry to take the new numbers. It sits
 * under Nutrition, beside the targets the foods are counted against.
 *
 * The pantry is `users/{uid}/foodFavourites` (`useFoodFavourites`): every
 * manual, barcode, search and typed log files its food there, and the
 * ones logged twice or more show under Log again on Food (the heading
 * read "Quick add" until Trim1 call 4). This page lists all of
 * them, by name.
 */
import { Suspense, useEffect, useMemo, useState } from "react";
import { BookOpen, Plus, Refrigerator, Search } from "lucide-react";
import { toast } from "@/lib/toast";
import { haptic } from "@/lib/haptic";
import { lazyRetry } from "@/lib/lazyRetry";
import {
  useFoodFavourites,
  type CustomFoodInput,
  type FoodFavourite,
  type RecipeInput,
} from "@/hooks/useFoodFavourites";
import { formatRecipeSummary, isKeptFood } from "@/lib/recipeMath";
import FigureField from "@/components/food/FigureField";
import SettingsSection from "@/components/settings/SettingsSection";
import { SettingsGroup, SettingsRow } from "@/components/settings/SettingsList";
import { Card } from "@/components/ui/Card";
import { EmptyState } from "@/components/ui/EmptyState";
import { ErrorState } from "@/components/ui/ErrorState";
import { BottomSheet } from "@/components/ui/BottomSheet";
import { Button } from "@/components/ui/Button";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import SegmentedControl from "@/components/ui/SegmentedControl";
import { validateFoodEntry } from "@/lib/foodValidation";
import { FOOD_NAME_MAX } from "@/lib/mealEntry";
import {
  CALORIE_UNIT,
  formatCalories,
  formatMacro,
} from "@/utils/formatNutrition";

const loadCustomFoodSheet = () => import("@/components/food/CustomFoodSheet");
const loadRecipeBuilderSheet = () =>
  import("@/components/food/RecipeBuilderSheet");
const CustomFoodSheet = lazyRetry(loadCustomFoodSheet);
const RecipeBuilderSheet = lazyRetry(loadRecipeBuilderSheet);

/** Once the page has settled: a sheet fetched on its first tap opened late,
 *  with nothing to say the tap had landed. */
const PRELOAD_AFTER_MS = 1200;

const SERVING_SIZE_MAX = 60;
const formatMacroInput = (n: number) => String(Math.round(n * 10) / 10);

/** One line for a saved food: its serving (or recipe summary) and figures.
 *  Grams unspaced, the food surface's house style. */
function pantryLine(f: FoodFavourite): string {
  const lead = f.recipe
    ? `Recipe · ${formatRecipeSummary(f.recipe)}`
    : f.servingSize;
  return `${lead} · ${formatCalories(f.calories)} ${CALORIE_UNIT} · P ${formatMacro(f.protein)}g · C ${formatMacro(f.carbs)}g · F ${formatMacro(f.fat)}g`;
}

const MACRO_FIELDS = [
  { key: "calories", label: "Calories", unit: CALORIE_UNIT },
  { key: "protein", label: "Protein", unit: "g" },
  { key: "carbs", label: "Carbs", unit: "g" },
  { key: "fat", label: "Fat", unit: "g" },
] as const;
type MacroKey = (typeof MACRO_FIELDS)[number]["key"];

type PantryChanges = Pick<
  FoodFavourite,
  "name" | "servingSize" | "calories" | "protein" | "carbs" | "fat"
>;

function PantryFoodSheet({
  food,
  onClose,
  onSave,
  onDelete,
}: {
  food: FoodFavourite;
  onClose: () => void;
  onSave: (changes: PantryChanges) => Promise<boolean>;
  onDelete: () => void;
}) {
  const [name, setName] = useState(food.name);
  const [serving, setServing] = useState(food.servingSize);
  const [figures, setFigures] = useState<Record<MacroKey, string>>({
    calories: String(Math.round(food.calories)),
    protein: formatMacroInput(food.protein),
    carbs: formatMacroInput(food.carbs),
    fat: formatMacroInput(food.fat),
  });
  const [saving, setSaving] = useState(false);
  /* Why the figures cannot be saved, said under them: a toast went after
     four seconds, over the fields it was about. */
  const [blocked, setBlocked] = useState<string | null>(null);
  const [warnPending, setWarnPending] = useState<{
    title: string;
    description: string;
    changes: PantryChanges;
  } | null>(null);
  /* Blank is zero, as in the manual logger (water and black coffee are
     real foods); anything else must be a number of 0 or more. */
  const parsed = Object.fromEntries(
    MACRO_FIELDS.map(({ key }) => {
      const raw = figures[key].trim();
      const n = raw === "" ? 0 : Number(raw.replace(",", "."));
      return [key, Number.isFinite(n) && n >= 0 ? n : null];
    })
  ) as Record<MacroKey, number | null>;
  const invalid = MACRO_FIELDS.some(({ key }) => parsed[key] === null);
  const canSave = !!name.trim() && !invalid && !saving;

  const commitSave = async (changes: PantryChanges) => {
    setSaving(true);
    try {
      if (await onSave(changes)) onClose();
    } finally {
      setSaving(false);
    }
  };

  const save = async () => {
    if (!canSave) return;
    const changes: PantryChanges = {
      name: name.trim(),
      servingSize: serving.trim(),
      calories: parsed.calories ?? 0,
      protein: parsed.protein ?? 0,
      carbs: parsed.carbs ?? 0,
      fat: parsed.fat ?? 0,
    };
    const verdict = validateFoodEntry(changes);
    if (verdict.kind === "blocked") {
      setBlocked(verdict.reason);
      return;
    }
    if (verdict.kind === "warn") {
      setWarnPending({
        title: verdict.title,
        description: verdict.description,
        changes,
      });
      return;
    }
    await commitSave(changes);
  };

  const figureField = ({ key, label, unit }: (typeof MACRO_FIELDS)[number]) => (
    <FigureField
      key={key}
      id={`pantry-${key}`}
      type="text"
      large={key === "calories"}
      label={label}
      unit={unit}
      ariaLabel={`${label} (${unit})`}
      value={figures[key]}
      invalid={parsed[key] === null}
      describedBy={invalid || blocked ? "pantry-error" : undefined}
      disabled={saving}
      onChange={(value) => {
        setBlocked(null);
        setFigures((f) => ({ ...f, [key]: value }));
      }}
    />
  );

  return (
    <>
      <BottomSheet
        open
        onOpenChange={(open) => {
          if (!open && !saving) onClose();
        }}
        title="Edit food"
        description={food.name}
        dismissible={!saving}
        maxHeight="max-h-[85dvh]"
      >
        <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4 space-y-4">
          <div className="space-y-2">
            <label
              htmlFor="pantry-name"
              className="text-sm font-medium text-muted-foreground"
            >
              Name
            </label>
            <input
              id="pantry-name"
              type="text"
              value={name}
              maxLength={FOOD_NAME_MAX}
              disabled={saving}
              onChange={(e) => setName(e.target.value)}
              className="ds-input px-3 py-3 text-base"
            />
          </div>
          <div className="space-y-2">
            <label
              htmlFor="pantry-serving"
              className="text-sm font-medium text-muted-foreground"
            >
              Serving
            </label>
            <input
              id="pantry-serving"
              type="text"
              value={serving}
              placeholder="1 serving"
              maxLength={SERVING_SIZE_MAX}
              disabled={saving}
              onChange={(e) => setServing(e.target.value)}
              className="ds-input px-3 py-3 text-base"
            />
          </div>
          {MACRO_FIELDS.slice(0, 1).map(figureField)}
          <div className="grid grid-cols-3 gap-2">
            {MACRO_FIELDS.slice(1).map(figureField)}
          </div>
          {(invalid || blocked) && (
            <p
              id="pantry-error"
              role="alert"
              className="text-sm text-destructive-strong"
            >
              {invalid ? "Enter 0 or more." : blocked}
            </p>
          )}
          <p className="text-xs text-muted-foreground">
            The figures are for one serving, which is what a tap logs.
          </p>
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
            Remove from pantry
          </Button>
        </div>
        <div className="shrink-0 border-t border-border/40 px-4 pt-3 pb-4">
          <Button
            variant="neutral"
            size="lg"
            fullWidth
            loading={saving}
            disabled={!canSave}
            onClick={() => void save()}
          >
            {saving ? "Saving…" : "Save"}
          </Button>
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
          if (next) void commitSave(next.changes);
        }}
        onCancel={() => setWarnPending(null)}
      />
    </>
  );
}

export default function SettingsPantry() {
  const {
    favourites,
    loading,
    error: pantryError,
    retry: retryPantry,
    removeFavourite,
    restoreFavourite,
    updateFavourite,
    saveCustomFood,
    saveRecipe,
  } = useFoodFavourites();
  useEffect(() => {
    const id = window.setTimeout(() => {
      // A failed fetch is tried again by the tap itself.
      void loadCustomFoodSheet().catch(() => {});
      void loadRecipeBuilderSheet().catch(() => {});
    }, PRELOAD_AFTER_MS);
    return () => window.clearTimeout(id);
  }, []);
  const [editing, setEditing] = useState<FoodFavourite | null>(null);
  const [creating, setCreating] = useState<"custom" | "recipe" | null>(null);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<"all" | "saved" | "recipes" | "logged">(
    "all"
  );
  /* A removed food leaves the list the moment it is removed, and comes
     back if the delete fails or is undone. */
  const [hidden, setHidden] = useState<Set<string>>(() => new Set());
  const shown = useMemo(
    () =>
      favourites
        .filter((f) => !hidden.has(f.id) && f.name.trim())
        .sort((a, b) =>
          a.name.localeCompare(b.name, "en-GB", { sensitivity: "base" })
        ),
    [favourites, hidden]
  );
  const allKept = useMemo(() => shown.filter(isKeptFood), [shown]);
  const allRecipes = useMemo(
    () => shown.filter((f) => Boolean(f.recipe || f.kind === "recipe")),
    [shown]
  );
  const allLearned = useMemo(
    () => shown.filter((f) => !isKeptFood(f)),
    [shown]
  );

  const filterOptions = useMemo(() => {
    const opts: Array<{
      value: "all" | "saved" | "recipes" | "logged";
      label: string;
    }> = [{ value: "all", label: "All" }];
    if (allKept.length > 0) opts.push({ value: "saved", label: "Saved" });
    if (allRecipes.length > 0)
      opts.push({ value: "recipes", label: "Recipes" });
    if (allLearned.length > 0 && allKept.length > 0)
      opts.push({ value: "logged", label: "Logged" });
    return opts;
  }, [allKept.length, allRecipes.length, allLearned.length]);

  const activeFilter = filterOptions.some((o) => o.value === filter)
    ? filter
    : "all";
  const showFilterBar =
    shown.length >= 4 || query.trim().length > 0 || activeFilter !== "all";

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return shown.filter((f) => {
      if (activeFilter === "saved" && !isKeptFood(f)) return false;
      if (activeFilter === "recipes" && !f.recipe && f.kind !== "recipe")
        return false;
      if (activeFilter === "logged" && isKeptFood(f)) return false;
      if (!q) return true;
      if (f.name.toLowerCase().includes(q)) return true;
      if (f.servingSize.toLowerCase().includes(q)) return true;
      return (
        f.recipe?.ingredients.some((ing) =>
          ing.name.toLowerCase().includes(q)
        ) ?? false
      );
    });
  }, [shown, activeFilter, query]);

  const kept = filtered.filter(isKeptFood);
  const learned = filtered.filter((f) => !isKeptFood(f));

  const showAgain = (id: string) =>
    setHidden((prev) => {
      const next = new Set(prev);
      next.delete(id);
      return next;
    });

  const remove = async (food: FoodFavourite) => {
    setEditing(null);
    setHidden((prev) => new Set(prev).add(food.id));
    if (!(await removeFavourite(food.id))) {
      showAgain(food.id);
      toast.error("Couldn’t remove. Try again.", { id: "pantry-remove-error" });
      return;
    }
    toast(`Removed ${food.name}`, {
      id: `pantry-remove-${food.id}`,
      duration: 5000,
      action: {
        label: "Undo",
        onClick: async () => {
          if (await restoreFavourite(food)) showAgain(food.id);
          else
            toast.error("Couldn’t undo. The food stays removed.", {
              id: "pantry-undo-error",
            });
        },
      },
    });
  };

  const save = async (
    food: FoodFavourite,
    changes: Parameters<typeof updateFavourite>[1]
  ): Promise<boolean> => {
    const result = await updateFavourite(food, changes);
    if (result === "taken") {
      toast.error(`${changes.name} is already in your pantry.`, {
        id: "pantry-name-taken",
      });
      return false;
    }
    if (result === "failed") {
      toast.error("Couldn’t save. Try again.", { id: "pantry-save-error" });
      return false;
    }
    toast.success(`Saved ${changes.name}`, { id: `pantry-saved-${food.id}` });
    return true;
  };

  const handleCreateCustomFood = async (
    input: CustomFoodInput
  ): Promise<"saved" | "taken" | "failed"> => {
    if (!saveCustomFood) return "failed";
    const result = await saveCustomFood(input);
    if (result === "saved") {
      toast.success(`Saved ${input.name}`, { id: "pantry-custom-saved" });
    }
    return result;
  };

  const handleCreateRecipe = async (
    input: RecipeInput
  ): Promise<"saved" | "taken" | "failed"> => {
    if (!saveRecipe) return "failed";
    const result = await saveRecipe(input);
    if (result === "saved") {
      toast.success(`Saved ${input.name}`, { id: "pantry-recipe-saved" });
    }
    return result;
  };

  const handleUpdateRecipe = async (
    food: FoodFavourite,
    input: RecipeInput
  ): Promise<"saved" | "taken" | "failed"> => {
    const result = await updateFavourite(food, {
      name: input.name,
      servingSize: "1 serving",
      calories: input.perServing.calories,
      protein: input.perServing.protein,
      carbs: input.perServing.carbs,
      fat: input.perServing.fat,
      fiber: input.perServing.fiber ?? null,
      recipe: input.recipe,
    });
    if (result === "saved") {
      toast.success(`Saved ${input.name}`, { id: `pantry-saved-${food.id}` });
    }
    return result;
  };

  const renderRows = (items: FoodFavourite[]) =>
    items.map((food) => (
      <SettingsRow
        key={food.id}
        label={food.name}
        description={pantryLine(food)}
        onClick={() => setEditing(food)}
      />
    ));

  return (
    <SettingsSection
      title="Your pantry"
      subtitle="Custom foods, recipes, and foods you’ve logged"
      backTo="/settings/nutrition"
      backLabel="Nutrition"
    >
      <div className="grid grid-cols-2 gap-2">
        <Button
          variant="secondary"
          on="page"
          fullWidth
          onClick={() => {
            haptic("light");
            setCreating("custom");
          }}
        >
          <Plus className="size-4" aria-hidden="true" />
          New food
        </Button>
        <Button
          variant="secondary"
          on="page"
          fullWidth
          onClick={() => {
            haptic("light");
            setCreating("recipe");
          }}
        >
          <BookOpen className="size-4" aria-hidden="true" />
          New recipe
        </Button>
      </div>
      {showFilterBar && (
        <div className="space-y-2">
          <div className="relative">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
              aria-hidden="true"
            />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              aria-label="Search your pantry"
              placeholder="Search foods or recipes"
              className="ds-input pl-9 text-sm"
            />
          </div>
          {filterOptions.length > 1 && (
            <SegmentedControl
              ariaLabel="Filter pantry"
              layout="wrap"
              size="sm"
              options={filterOptions}
              value={activeFilter}
              onChange={(next) => {
                haptic("light");
                setFilter(next);
              }}
            />
          )}
        </div>
      )}
      {loading && shown.length === 0 ? (
        <div role="status" aria-label="Loading your pantry">
          <SettingsGroup>
            {[0, 1, 2, 3].map((i) => (
              <SettingsRow
                key={i}
                label={
                  <span className="block h-4 w-2/5 rounded-full bg-muted" />
                }
                description={
                  <span className="mt-2 block h-3 w-3/5 rounded-full bg-muted" />
                }
              />
            ))}
          </SettingsGroup>
        </div>
      ) : pantryError && shown.length === 0 ? (
        <ErrorState
          title="Couldn’t load your pantry"
          description="Your saved foods and recipes are safe. Check your connection and try again."
          retry={{ label: "Try again", onClick: retryPantry }}
        />
      ) : shown.length === 0 ? (
        <Card tone="flat">
          <EmptyState
            compact
            icon={Refrigerator}
            headline="Nothing in your pantry yet"
            sub="Foods you log are kept here, ready to log again in one tap."
            action={{ label: "Log a food", href: "/food", variant: "neutral" }}
          />
        </Card>
      ) : filtered.length === 0 ? (
        <Card tone="flat">
          <EmptyState
            compact
            icon={Search}
            headline="No matching foods"
            sub="Try another name or clear your filter."
            action={{
              label: "Clear filters",
              variant: "secondary",
              onClick: () => {
                setQuery("");
                setFilter("all");
              },
            }}
          />
        </Card>
      ) : kept.length === 0 ? (
        <SettingsGroup
          title={`${filtered.length} ${filtered.length === 1 ? "food" : "foods"}`}
          footer="Log again shows the ones you log most, at the time you usually eat them."
        >
          {renderRows(filtered)}
        </SettingsGroup>
      ) : (
        <div className="space-y-6">
          <SettingsGroup
            title="My foods & recipes"
            footer="Saved by hand and kept in your pantry permanently."
          >
            {renderRows(kept)}
          </SettingsGroup>
          {learned.length > 0 && (
            <SettingsGroup
              title={`${learned.length} logged ${learned.length === 1 ? "food" : "foods"}`}
              footer="Log again shows the ones you log most, at the time you usually eat them."
            >
              {renderRows(learned)}
            </SettingsGroup>
          )}
        </div>
      )}
      {editing &&
        (editing.recipe || editing.kind === "recipe" ? (
          <Suspense fallback={null}>
            <RecipeBuilderSheet
              key={editing.id}
              open
              initial={editing}
              favourites={shown}
              onClose={() => setEditing(null)}
              onSave={(input) => handleUpdateRecipe(editing, input)}
              onDelete={() => void remove(editing)}
            />
          </Suspense>
        ) : (
          <PantryFoodSheet
            key={editing.id}
            food={editing}
            onClose={() => setEditing(null)}
            onSave={(changes) => save(editing, changes)}
            onDelete={() => void remove(editing)}
          />
        ))}
      {creating === "custom" && (
        <Suspense fallback={null}>
          <CustomFoodSheet
            open
            onClose={() => setCreating(null)}
            onSave={handleCreateCustomFood}
          />
        </Suspense>
      )}
      {creating === "recipe" && (
        <Suspense fallback={null}>
          <RecipeBuilderSheet
            open
            favourites={shown}
            onClose={() => setCreating(null)}
            onSave={handleCreateRecipe}
          />
        </Suspense>
      )}
    </SettingsSection>
  );
}

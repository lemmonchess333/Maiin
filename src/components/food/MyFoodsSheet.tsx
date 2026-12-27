import { useMemo, useState } from "react";
import {
  BookOpen,
  ChevronRight,
  Pencil,
  Plus,
  Search,
  ShoppingBag,
  SlidersHorizontal,
} from "lucide-react";
import { BottomSheet } from "@/components/ui/BottomSheet";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { ErrorState } from "@/components/ui/ErrorState";
import IconButton from "@/components/ui/IconButton";
import { haptic } from "@/lib/haptic";
import { formatRecipeSummary, isKeptFood } from "@/lib/recipeMath";
import {
  CALORIE_UNIT,
  formatCalories,
  formatMacro,
} from "@/utils/formatNutrition";
import { readGroceryList } from "@/lib/groceryList";
import type { FoodFavourite } from "@/hooks/useFoodFavourites";

export interface MyFoodsSheetProps {
  open: boolean;
  favourites: FoodFavourite[];
  error?: string | null;
  onRetry?: () => void;
  onClose: () => void;
  onLog: (food: FoodFavourite) => Promise<boolean>;
  onChoosePortion: (food: FoodFavourite) => void;
  onCreateCustomFood: () => void;
  onCreateRecipe: () => void;
  onEdit: (food: FoodFavourite) => void;
  /** Optional account uid used to read local grocery count inside the lazy sheet. */
  uid?: string | null;
  /** Optional recipe-to-grocery list entry point. Omitted in legacy callers. */
  onOpenGroceryList?: () => void;
  /** Explicit unchecked grocery item count (overrides uid local lookup when set). */
  groceryCount?: number;
}

export default function MyFoodsSheet({
  open,
  favourites,
  error,
  onRetry,
  onClose,
  onLog,
  onChoosePortion,
  onCreateCustomFood,
  onCreateRecipe,
  onEdit,
  uid,
  onOpenGroceryList,
  groceryCount,
}: MyFoodsSheetProps) {
  const [filter, setFilter] = useState("");
  const [loggingId, setLoggingId] = useState<string | null>(null);
  const resolvedGroceryCount = useMemo(() => {
    if (!open) return groceryCount ?? 0;
    if (groceryCount !== undefined) return groceryCount;
    if (!onOpenGroceryList || !uid) return 0;
    return readGroceryList(uid).filter((item) => !item.checked).length;
  }, [open, groceryCount, onOpenGroceryList, uid]);

  const keptFoods = useMemo(
    () =>
      favourites
        .filter((f) => isKeptFood(f) && f.name.trim())
        .sort((a, b) =>
          a.name.localeCompare(b.name, "en-GB", { sensitivity: "base" })
        ),
    [favourites]
  );

  const visible = useMemo(() => {
    const q = filter.trim().toLowerCase();
    if (!q) return keptFoods;
    return keptFoods.filter((f) => f.name.toLowerCase().includes(q));
  }, [keptFoods, filter]);

  const handleLog = async (food: FoodFavourite) => {
    if (loggingId) return;
    haptic("light");
    setLoggingId(food.id);
    try {
      const ok = await onLog(food);
      if (ok) onClose();
    } finally {
      setLoggingId(null);
    }
  };

  return (
    <BottomSheet
      open={open}
      onOpenChange={(next) => {
        if (!next && !loggingId) onClose();
      }}
      title="My foods and recipes"
      description="Save a food or recipe once, then log it in one tap."
      dismissible={!loggingId}
      maxHeight="max-h-[85dvh]"
    >
      <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4 space-y-4">
        {/* Side by side until larger text needs each its own line. */}
        <div className="flex flex-wrap gap-3">
          <Button
            variant="secondary"
            size="lg"
            className="min-w-fit flex-1 basis-0"
            disabled={loggingId !== null}
            onClick={() => {
              haptic("light");
              onCreateCustomFood();
            }}
          >
            <Plus className="size-[19px]" aria-hidden="true" />
            New food
          </Button>
          <Button
            variant="secondary"
            size="lg"
            className="min-w-fit flex-1 basis-0"
            disabled={loggingId !== null}
            onClick={() => {
              haptic("light");
              onCreateRecipe();
            }}
          >
            <BookOpen className="size-[19px]" aria-hidden="true" />
            New recipe
          </Button>
        </div>

        {onOpenGroceryList && (
          <Card size="compact" tone="flat" padded={false}>
            <button
              type="button"
              disabled={loggingId !== null}
              onClick={() => {
                haptic("light");
                onOpenGroceryList();
              }}
              className="flex min-h-11 w-full items-center gap-[14px] rounded-xl px-[16px] py-3.5 text-left transition-opacity active:opacity-80 disabled:opacity-60"
            >
              <ShoppingBag
                className="size-[22px] shrink-0 text-nutrition-strong"
                aria-hidden="true"
              />
              <span className="min-w-0 flex-1">
                <span className="block text-base font-semibold text-foreground">
                  Grocery list
                </span>{" "}
                <span className="block text-xs text-muted-foreground">
                  {resolvedGroceryCount > 0
                    ? `${resolvedGroceryCount} to buy`
                    : "Made from your recipes"}
                </span>
              </span>
              <ChevronRight
                className="size-[20px] shrink-0 text-muted-foreground"
                aria-hidden="true"
              />
            </button>
          </Card>
        )}

        {keptFoods.length >= 4 && (
          <div className="relative">
            <Search
              aria-hidden="true"
              className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 size-4 text-muted-foreground"
            />
            <input
              type="text"
              aria-label="Filter your foods and recipes"
              value={filter}
              placeholder="Filter your foods and recipes"
              onChange={(e) => setFilter(e.target.value)}
              className="ds-input py-3 pl-9 pr-3 text-base"
            />
          </div>
        )}

        {error && keptFoods.length === 0 ? (
          <ErrorState
            title="Couldn’t load your saved foods"
            description="Your custom foods and recipes are safe. Check your connection and try again."
            retry={
              onRetry ? { label: "Try again", onClick: onRetry } : undefined
            }
          />
        ) : /* With nothing kept there is nothing to list: the sheet's own
               line says what it is for, and the two buttons above are how
               to start. */
        keptFoods.length === 0 ? null : visible.length === 0 ? (
          <p className="py-6 text-center text-sm text-muted-foreground">
            No saved foods match &ldquo;{filter.trim()}&rdquo;.
          </p>
        ) : (
          <div className="@container overflow-hidden rounded-2xl bg-card surface-flat">
            {visible.map((food) => {
              const subtitle = food.recipe
                ? `Recipe · ${formatRecipeSummary(food.recipe)}`
                : food.servingSize || "1 serving";
              return (
                <div
                  key={food.id}
                  className="row-divider flex flex-wrap items-center justify-between gap-2 px-4 py-3 [--row-start:16px]"
                >
                  <div className="min-w-[10rem] flex-1 space-y-1">
                    <p className="text-base font-medium text-foreground break-words">
                      {food.name}
                    </p>
                    <p className="text-xs text-muted-foreground break-words">
                      {subtitle}
                    </p>
                    <p className="text-xs text-muted-foreground break-words">
                      {formatCalories(food.calories)} {CALORIE_UNIT} · P{" "}
                      {formatMacro(food.protein)}g · C {formatMacro(food.carbs)}
                      g · F {formatMacro(food.fat)}g
                    </p>
                  </div>
                  <div className="flex items-center gap-1 shrink-0 @max-[21rem]:w-full @max-[21rem]:justify-end">
                    <IconButton
                      aria-label={`Edit ${food.name}`}
                      disabled={loggingId !== null}
                      onClick={() => {
                        haptic("select");
                        onEdit(food);
                      }}
                      icon={<Pencil className="size-4" />}
                    />
                    <IconButton
                      aria-label={`Change portion for ${food.name}`}
                      disabled={loggingId !== null}
                      onClick={() => {
                        haptic("select");
                        onChoosePortion(food);
                      }}
                      icon={<SlidersHorizontal className="size-4" />}
                    />
                    <Button
                      variant="nutrition-tinted"
                      size="md"
                      aria-label={`Log ${food.name}`}
                      disabled={loggingId !== null}
                      loading={loggingId === food.id}
                      onClick={() => void handleLog(food)}
                    >
                      Log
                    </Button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </BottomSheet>
  );
}

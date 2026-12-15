import { useMemo, useState } from "react";
import { Check, Copy, Plus, ShoppingBag, Trash2 } from "lucide-react";
import { BottomSheet } from "@/components/ui/BottomSheet";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { EmptyState } from "@/components/ui/EmptyState";
import IconButton from "@/components/ui/IconButton";
import SectionLabel from "@/components/ui/SectionLabel";
import { haptic } from "@/lib/haptic";
import { toast } from "@/lib/toast";
import { cn } from "@/lib/utils";
import type { FoodFavourite } from "@/hooks/useFoodFavourites";
import {
  addManualGroceryItem,
  addRecipeToGroceryList,
  clearCheckedGroceryItems,
  formatGroceryListText,
  readGroceryList,
  removeGroceryItem,
  toggleGroceryItem,
  writeGroceryList,
  type GroceryItem,
} from "@/lib/groceryList";

export interface GroceryListSheetProps {
  open: boolean;
  onClose: () => void;
  /** Account uid used for device-local persistence when unmanaged. */
  uid?: string | null;
  /** Optional controlled items/onChange pair (used by unit tests). */
  items?: readonly GroceryItem[];
  onChange?: (next: GroceryItem[]) => void;
  favourites: readonly FoodFavourite[];
}

export default function GroceryListSheet({
  open,
  onClose,
  uid = null,
  items: controlledItems,
  onChange: controlledOnChange,
  favourites,
}: GroceryListSheetProps) {
  const [localState, setLocalState] = useState<{
    scope: string | null;
    items: GroceryItem[];
  }>(() => ({ scope: uid, items: readGroceryList(uid) }));
  if (controlledItems === undefined && localState.scope !== uid) {
    setLocalState({ scope: uid, items: readGroceryList(uid) });
  }
  const items = controlledItems ?? localState.items;
  const onChange = (next: GroceryItem[]) => {
    if (controlledOnChange) {
      controlledOnChange(next);
    } else {
      setLocalState({ scope: uid, items: next });
      writeGroceryList(uid, next);
    }
  };
  const [newItemName, setNewItemName] = useState("");

  const savedRecipes = useMemo(
    () =>
      favourites
        .filter((f) => f.recipe && f.recipe.ingredients.length > 0)
        .sort((a, b) =>
          a.name.localeCompare(b.name, "en-GB", { sensitivity: "base" })
        ),
    [favourites]
  );

  const unchecked = useMemo(
    () => items.filter((item) => !item.checked),
    [items]
  );
  const checked = useMemo(() => items.filter((item) => item.checked), [items]);

  const handleAddManual = () => {
    const clean = newItemName.trim();
    if (!clean) return;
    haptic("light");
    onChange(addManualGroceryItem(items, clean));
    setNewItemName("");
  };

  const handleAddRecipe = (recipeFav: FoodFavourite) => {
    if (!recipeFav.recipe) return;
    haptic("light");
    const { items: next, addedCount } = addRecipeToGroceryList(
      items,
      recipeFav.name,
      recipeFav.recipe.ingredients
    );
    onChange(next);
    if (addedCount > 0) {
      toast.success(
        `Added ${addedCount} ${addedCount === 1 ? "ingredient" : "ingredients"} from ${recipeFav.name}`,
        { id: "grocery-recipe-added" }
      );
    }
  };

  const handleCopy = async () => {
    if (items.length === 0) return;
    const text = formatGroceryListText(items);
    try {
      if (!navigator.clipboard?.writeText) {
        throw new Error("Clipboard unavailable");
      }
      await navigator.clipboard.writeText(text);
      haptic("light");
      toast.success("Grocery list copied", { id: "grocery-copied" });
    } catch {
      toast.error("Couldn’t copy list on this device.", {
        id: "grocery-copy-failed",
      });
    }
  };

  const renderRow = (item: GroceryItem) => (
    <div
      key={item.id}
      className="flex items-center justify-between gap-2 px-1.5 py-1"
    >
      <Button
        variant="ghost"
        fullWidth
        role="checkbox"
        aria-checked={item.checked}
        onClick={() => {
          haptic("light");
          onChange(toggleGroceryItem(items, item.id));
        }}
        className="h-auto justify-start gap-3 rounded-lg px-2 py-2.5 font-normal"
      >
        <span
          aria-hidden="true"
          className={cn(
            "flex size-5 shrink-0 items-center justify-center rounded-md border transition-colors",
            item.checked
              ? "border-foreground bg-foreground text-background"
              : "border-2 border-muted-foreground/80 bg-transparent dark:border dark:border-border dark:bg-muted"
          )}
        >
          {item.checked && <Check className="size-3.5" />}
        </span>
        <span className="min-w-0 flex-1 text-left">
          <span
            className={cn(
              "block truncate text-sm font-medium",
              item.checked
                ? "text-muted-foreground line-through"
                : "text-foreground"
            )}
          >
            {item.name}
          </span>
          {(item.quantity || item.sourceRecipe) && (
            <span className="block truncate text-xs text-muted-foreground">
              {item.quantity && (
                <span className="font-mono tabular-nums">{item.quantity}</span>
              )}
              {item.quantity && item.sourceRecipe ? " · " : ""}
              {item.sourceRecipe}
            </span>
          )}
        </span>
      </Button>
      <IconButton
        aria-label={`Remove ${item.name}`}
        icon={<Trash2 className="size-4" />}
        onClick={() => {
          haptic("light");
          onChange(removeGroceryItem(items, item.id));
        }}
      />
    </div>
  );

  return (
    <BottomSheet
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
      title="Grocery list"
      description={
        unchecked.length > 0
          ? `${unchecked.length} ${unchecked.length === 1 ? "item" : "items"} to pick up`
          : "Build a shopping list from your saved recipes or add staples."
      }
      maxHeight="max-h-[85dvh]"
    >
      <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4 space-y-5">
        {/* Quick-add staple input */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            handleAddManual();
          }}
          className="flex items-center gap-2"
        >
          <input
            type="text"
            aria-label="Add grocery item"
            value={newItemName}
            placeholder="Add an item (e.g. Greek yogurt)"
            maxLength={80}
            onChange={(e) => setNewItemName(e.target.value)}
            className="ds-input flex-1 px-3 py-3 text-base"
          />
          <Button
            type="submit"
            variant="secondary"
            disabled={!newItemName.trim()}
            aria-label="Add item to grocery list"
          >
            <Plus className="size-4" aria-hidden="true" />
            Add
          </Button>
        </form>

        {/* Add ingredients from saved recipes in 1 tap */}
        {savedRecipes.length > 0 && (
          <section aria-label="Add from recipes" className="space-y-2">
            <SectionLabel>Add from your recipes</SectionLabel>
            <div className="flex flex-wrap gap-2">
              {savedRecipes.map((recipeFav) => (
                <Button
                  key={recipeFav.id}
                  variant="secondary"
                  size="md"
                  className="min-h-11"
                  onClick={() => handleAddRecipe(recipeFav)}
                >
                  <Plus className="size-3.5" aria-hidden="true" />
                  <span>{recipeFav.name}</span>
                  <span className="font-mono text-xs tabular-nums text-muted-foreground">
                    {recipeFav.recipe?.ingredients.length}
                  </span>
                </Button>
              ))}
            </div>
          </section>
        )}

        {/* Active + checked grocery list */}
        {items.length === 0 ? (
          <Card tone="flat">
            <EmptyState
              compact
              icon={ShoppingBag}
              headline="Your grocery list is empty"
              sub={
                savedRecipes.length > 0
                  ? "Tap a saved recipe above to add all its ingredients, or type items to pick up."
                  : "Type items above or save a recipe in My foods to generate a list in one tap."
              }
            />
          </Card>
        ) : (
          <div className="space-y-4">
            {unchecked.length > 0 && (
              <section aria-label="To buy" className="space-y-2">
                <SectionLabel>
                  To buy ·{" "}
                  <span className="font-mono tabular-nums">
                    {unchecked.length}
                  </span>
                </SectionLabel>
                <div className="rounded-xl border border-border/60 divide-y divide-border/40 overflow-hidden">
                  {unchecked.map(renderRow)}
                </div>
              </section>
            )}

            {checked.length > 0 && (
              <section aria-label="In basket" className="space-y-2">
                <SectionLabel>
                  Picked up ·{" "}
                  <span className="font-mono tabular-nums">
                    {checked.length}
                  </span>
                </SectionLabel>
                <div className="rounded-xl border border-border/40 divide-y divide-border/30 overflow-hidden">
                  {checked.map(renderRow)}
                </div>
              </section>
            )}

            <div className="flex items-center gap-2 pt-1">
              <Button
                variant="secondary"
                fullWidth
                onClick={() => void handleCopy()}
              >
                <Copy className="size-4" aria-hidden="true" />
                Copy list
              </Button>
              {checked.length > 0 && (
                <Button
                  variant="ghost"
                  fullWidth
                  onClick={() => {
                    haptic("light");
                    onChange(clearCheckedGroceryItems(items));
                  }}
                >
                  Clear picked up
                </Button>
              )}
            </div>
          </div>
        )}
      </div>
    </BottomSheet>
  );
}

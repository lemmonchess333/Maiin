/**
 * Recipe-to-Grocery List — pure aggregation + uid-scoped local persistence.
 *
 * Kept on-device (no extra Firestore reads or writes). Keys are scoped per
 * uid so switching accounts on a shared phone never leaks shopping lists.
 */
import { readString, writeString } from "@/lib/localStore";
import type { RecipeIngredient } from "@/lib/recipeMath";

export interface GroceryItem {
  id: string;
  name: string;
  /** Optional combined amount string, e.g. "500g", "250ml", "×2". */
  quantity?: string;
  checked: boolean;
  /** Optional origin recipe label when added from a saved recipe. */
  sourceRecipe?: string;
}

const STORAGE_KEY_BASE = "tropos.food.groceryList";
const MAX_ITEMS = 120;

export function groceryListStorageKey(uid: string | null | undefined): string {
  return `${uid || "anon"}:${STORAGE_KEY_BASE}`;
}

function normaliseKey(name: string): string {
  return name.trim().toLowerCase().replace(/\s+/g, " ");
}

function convertMassOrVol(
  amount: number,
  rawUnit: string
): { amount: number; unit: "g" | "ml" } | null {
  if (!Number.isFinite(amount) || amount <= 0) return null;
  const u = rawUnit.toLowerCase().replace(/\./g, "").replace(/\s+/g, " ").trim();
  if (u === "g") return { amount, unit: "g" };
  if (u === "kg") return { amount: amount * 1000, unit: "g" };
  if (u === "oz") return { amount: amount * 28.3495, unit: "g" };
  if (u === "lb" || u === "lbs") return { amount: amount * 453.592, unit: "g" };
  if (u === "ml") return { amount, unit: "ml" };
  if (u === "l") return { amount: amount * 1000, unit: "ml" };
  if (u === "fl oz") return { amount: amount * 29.5735, unit: "ml" };
  return null;
}

function parseMeasure(
  raw: string | undefined
): { amount: number; unit: "g" | "ml" | "x" } | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  const multiplied = trimmed.match(
    /^(\d+(?:\.\d+)?)\s*(?:×|x)\s*(\d+(?:\.\d+)?)\s*(fl\.?\s*oz|kg|g|oz|lbs?|ml|l)\b/i
  );
  if (multiplied) {
    const mult = Number(multiplied[1]);
    const base = Number(multiplied[2]);
    if (Number.isFinite(mult) && mult > 0) {
      const converted = convertMassOrVol(mult * base, multiplied[3]);
      if (converted) return converted;
    }
  }
  const massVol = trimmed.match(
    /^(\d+(?:\.\d+)?)\s*(fl\.?\s*oz|kg|g|oz|lbs?|ml|l)\b/i
  );
  if (massVol) {
    const converted = convertMassOrVol(Number(massVol[1]), massVol[2]);
    if (converted) return converted;
  }
  const paren = trimmed.match(
    /\((\d+(?:\.\d+)?)\s*(fl\.?\s*oz|kg|g|oz|lbs?|ml|l)\)/i
  );
  if (paren) {
    const leadingMult = trimmed.match(/^(\d+(?:\.\d+)?)\s*(?:×|x)\s*/i);
    const mult = leadingMult ? Number(leadingMult[1]) : 1;
    const converted = convertMassOrVol(
      Number(paren[1]) * (Number.isFinite(mult) && mult > 0 ? mult : 1),
      paren[2]
    );
    if (converted) return converted;
  }
  const count = trimmed.match(/^(?:×|x)\s*(\d+(?:\.\d+)?)$/i);
  if (count) {
    const amount = Number(count[1]);
    if (Number.isFinite(amount) && amount > 0) {
      return { amount, unit: "x" };
    }
  }
  return null;
}

function formatMeasure(amount: number, unit: "g" | "ml" | "x"): string {
  const rounded = Math.round(amount * 10) / 10;
  if (unit === "x") return `×${rounded}`;
  return `${rounded}${unit}`;
}

function scalePortion(
  servingSize: string | undefined,
  batches: number
): string | undefined {
  const clean = servingSize?.trim();
  if (!clean) return batches > 1 ? formatMeasure(batches, "x") : undefined;
  const parsed = parseMeasure(clean);
  if (parsed) {
    return formatMeasure(parsed.amount * batches, parsed.unit);
  }
  return batches > 1 ? `${batches} × ${clean}` : clean;
}

function combineQuantities(
  prev: string | undefined,
  next: string | undefined
): string | undefined {
  if (!prev) {
    if (!next) return undefined;
    const nextParsed = parseMeasure(next);
    if (nextParsed?.unit === "x") {
      return formatMeasure(1 + nextParsed.amount, "x");
    }
    return next;
  }
  if (!next) {
    const prevParsed = parseMeasure(prev);
    if (prevParsed?.unit === "x") {
      return formatMeasure(prevParsed.amount + 1, "x");
    }
    return prev;
  }
  const a = parseMeasure(prev);
  const b = parseMeasure(next);
  if (a && b && a.unit === b.unit) {
    return formatMeasure(a.amount + b.amount, a.unit);
  }
  if (normaliseKey(prev) === normaliseKey(next)) {
    return `2 × ${prev}`;
  }
  return `${prev} + ${next}`;
}

export function readGroceryList(uid: string | null | undefined): GroceryItem[] {
  const raw = readString(groceryListStorageKey(uid));
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (entry): entry is GroceryItem =>
          Boolean(entry) &&
          typeof entry === "object" &&
          typeof (entry as GroceryItem).id === "string" &&
          typeof (entry as GroceryItem).name === "string" &&
          (entry as GroceryItem).name.trim().length > 0
      )
      .slice(0, MAX_ITEMS)
      .map((entry) => ({
        id: entry.id,
        name: entry.name.trim(),
        ...(typeof entry.quantity === "string" && entry.quantity.trim()
          ? { quantity: entry.quantity.trim() }
          : {}),
        checked: Boolean(entry.checked),
        ...(typeof entry.sourceRecipe === "string" && entry.sourceRecipe.trim()
          ? { sourceRecipe: entry.sourceRecipe.trim() }
          : {}),
      }));
  } catch {
    return [];
  }
}

export function writeGroceryList(
  uid: string | null | undefined,
  items: readonly GroceryItem[]
): void {
  writeString(
    groceryListStorageKey(uid),
    JSON.stringify(items.slice(0, MAX_ITEMS))
  );
}

export function addRecipeToGroceryList(
  existing: readonly GroceryItem[],
  recipeName: string,
  ingredients: readonly RecipeIngredient[],
  batches = 1
): { items: GroceryItem[]; addedCount: number } {
  const safeBatches = Number.isFinite(batches) && batches > 0 ? batches : 1;
  const next = existing.map((item) => ({ ...item }));
  let addedCount = 0;

  for (const ing of ingredients) {
    const cleanName = ing.name.trim();
    if (!cleanName) continue;
    const key = normaliseKey(cleanName);
    const qty = scalePortion(ing.servingSize, safeBatches);
    const match = next.find((item) => normaliseKey(item.name) === key);
    if (match) {
      match.quantity = combineQuantities(match.quantity, qty ?? "×1");
      match.checked = false;
      addedCount += 1;
    } else if (next.length < MAX_ITEMS) {
      next.unshift({
        id: `gr-${key.replace(/[^a-z0-9]+/g, "-")}-${Date.now()}-${addedCount}`,
        name: cleanName,
        ...(qty ? { quantity: qty } : {}),
        checked: false,
        sourceRecipe: recipeName.trim() || undefined,
      });
      addedCount += 1;
    }
  }

  return { items: next, addedCount };
}

export function addManualGroceryItem(
  existing: readonly GroceryItem[],
  name: string,
  quantity?: string
): GroceryItem[] {
  const cleanName = name.trim();
  if (!cleanName) return [...existing];
  const cleanQty = quantity?.trim() || undefined;
  const key = normaliseKey(cleanName);
  const matchIdx = existing.findIndex((item) => normaliseKey(item.name) === key);
  if (matchIdx >= 0) {
    return existing.map((item, idx) =>
      idx === matchIdx
        ? {
            ...item,
            checked: false,
            quantity: cleanQty
              ? combineQuantities(item.quantity, cleanQty)
              : item.quantity,
          }
        : item
    );
  }
  if (existing.length >= MAX_ITEMS) return [...existing];
  return [
    {
      id: `gr-m-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      name: cleanName,
      ...(cleanQty ? { quantity: cleanQty } : {}),
      checked: false,
    },
    ...existing,
  ];
}

export function toggleGroceryItem(
  existing: readonly GroceryItem[],
  id: string
): GroceryItem[] {
  return existing.map((item) =>
    item.id === id ? { ...item, checked: !item.checked } : item
  );
}

export function removeGroceryItem(
  existing: readonly GroceryItem[],
  id: string
): GroceryItem[] {
  return existing.filter((item) => item.id !== id);
}

export function clearCheckedGroceryItems(
  existing: readonly GroceryItem[]
): GroceryItem[] {
  return existing.filter((item) => !item.checked);
}

export function formatGroceryListText(items: readonly GroceryItem[]): string {
  const sorted = [
    ...items.filter((i) => !i.checked),
    ...items.filter((i) => i.checked),
  ];
  return sorted
    .map((item) => {
      const box = item.checked ? "[x]" : "[ ]";
      return item.quantity
        ? `- ${box} ${item.name} (${item.quantity})`
        : `- ${box} ${item.name}`;
    })
    .join("\n");
}

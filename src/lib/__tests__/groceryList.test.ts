// @vitest-environment jsdom
import { describe, it, expect, beforeEach } from "vitest";
import {
  addManualGroceryItem,
  addRecipeToGroceryList,
  clearCheckedGroceryItems,
  formatGroceryListText,
  groceryListStorageKey,
  readGroceryList,
  removeGroceryItem,
  toggleGroceryItem,
  writeGroceryList,
} from "../groceryList";

beforeEach(() => {
  window.localStorage.clear();
});

describe("groceryList helpers", () => {
  it("scopes persisted grocery lists per uid so accounts stay isolated", () => {
    expect(groceryListStorageKey("user-a")).not.toBe(
      groceryListStorageKey("user-b")
    );
    const itemsA = addManualGroceryItem([], "Spinach", "200g");
    writeGroceryList("user-a", itemsA);
    expect(readGroceryList("user-a")).toHaveLength(1);
    expect(readGroceryList("user-b")).toEqual([]);
  });

  it("merges duplicate recipe ingredients, sums gram weights, and unchecks re-needed items", () => {
    const first = addRecipeToGroceryList([], "Turkey chilli", [
      {
        name: "Turkey mince",
        servingSize: "400g",
        calories: 600,
        protein: 90,
        carbs: 0,
        fat: 20,
      },
      {
        name: "Kidney beans",
        servingSize: "240g",
        calories: 250,
        protein: 18,
        carbs: 40,
        fat: 1,
      },
    ]);
    expect(first.addedCount).toBe(2);
    const ticked = toggleGroceryItem(
      first.items,
      first.items.find((i) => i.name === "Turkey mince")!.id
    );
    expect(ticked.find((i) => i.name === "Turkey mince")?.checked).toBe(true);

    const second = addRecipeToGroceryList(ticked, "Turkey bowls", [
      {
        name: "turkey mince",
        servingSize: "250g",
        calories: 375,
        protein: 56,
        carbs: 0,
        fat: 12,
      },
      {
        name: "Jasmine rice",
        servingSize: "300g",
        calories: 390,
        protein: 8,
        carbs: 85,
        fat: 1,
      },
    ]);

    const mince = second.items.find((i) => i.name === "Turkey mince")!;
    expect(mince.quantity).toBe("650g");
    expect(mince.checked).toBe(false);
    expect(second.items).toHaveLength(3);
  });

  it("supports toggle, remove, clear checked, and plain-text export", () => {
    let items = addManualGroceryItem([], "Greek yogurt", "500g");
    items = addManualGroceryItem(items, "Blueberries");
    const firstId = items[0].id;
    items = toggleGroceryItem(items, firstId);

    const exported = formatGroceryListText(items);
    expect(exported).toContain("- [ ] Greek yogurt (500g)");
    expect(exported).toContain("- [x] Blueberries");

    const cleared = clearCheckedGroceryItems(items);
    expect(cleared.map((i) => i.name)).toEqual(["Greek yogurt"]);

    expect(removeGroceryItem(cleared, cleared[0].id)).toEqual([]);
  });
});

/**
 * Food's own figures (`food/figures.ts`): two recipes and what a portion of
 * each holds, written by the app's code and checked against what is
 * committed. The page makes the shopping list with the app's own function.
 *
 *   PRINT_PLANS=1 npx vitest run src/website/food/__tests__/figures.test.ts
 *
 * writes the file.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { parseFoodText } from "@/lib/nlFoodParser";
import { scaleRecipePortion, type RecipeIngredient } from "@/lib/recipeMath";
import type { SiteRecipe } from "@/website/food/types";
import { formatGenerated } from "../../../../scripts/art/format-generated";

const FILE = resolve(import.meta.dirname, "../figures.ts");

type Part = readonly [grams: number, name: string];

const TO_COOK: readonly { name: string; parts: readonly Part[] }[] = [
  {
    name: "Turkey chilli",
    parts: [
      [500, "turkey mince"],
      [400, "kidney beans"],
      [400, "chopped tomatoes"],
      [200, "onion"],
      [300, "rice"],
    ],
  },
  {
    name: "Chickpea and spinach curry",
    parts: [
      [800, "chickpeas"],
      [400, "chopped tomatoes"],
      [200, "onion"],
      [200, "spinach"],
      [300, "rice"],
    ],
  },
];
const SERVINGS = 4;

const capital = (text: string) => text[0].toUpperCase() + text.slice(1);

/** An ingredient as the phone reads it, as a saved recipe holds it. */
function ingredient([grams, name]: Part): RecipeIngredient {
  const typed = `${String(grams)}g ${name}`;
  const read = parseFoodText(typed);
  if (read.length !== 1 || read[0].unrecognized || read[0].calories <= 0)
    throw new Error(`the phone does not read "${typed}"`);
  const { calories, protein, carbs, fat } = read[0];
  return {
    name: capital(name),
    servingSize: `${String(grams)}g`,
    calories,
    protein,
    carbs,
    fat,
  };
}

function print() {
  const recipes = TO_COOK.map(({ name, parts }): SiteRecipe => {
    const ingredients = parts.map(ingredient);
    const portion = scaleRecipePortion(
      { servings: SERVINGS, ingredients },
      { kind: "servings", count: 1 }
    );
    return {
      name,
      servings: SERVINGS,
      ingredients: ingredients.map(({ name: part, servingSize }) => ({
        name: part,
        amount: servingSize!,
      })),
      kcal: portion.calories,
      protein: Math.round(portion.protein),
    };
  });
  return formatGenerated(
    FILE,
    [
      "// Written by food/__tests__/figures.test.ts from the app's own code. Do not edit.\n",
      'import type { SiteRecipe } from "./types";\n',
      `/** Two recipes to cook this week, and what a portion of each holds. */\nexport const RECIPES: readonly SiteRecipe[] = ${JSON.stringify(recipes)};\n`,
    ].join("\n")
  );
}

describe("Food's figures", () => {
  it("are what the app says today", async () => {
    const text = await print();
    if (process.env.PRINT_PLANS === "1") writeFileSync(FILE, text);
    expect(readFileSync(FILE, "utf8")).toBe(text);
  });
});

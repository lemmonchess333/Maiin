import { describe, it, expect } from "vitest";
import fc from "fast-check";
import { assertProperty } from "@/test/property";
import { FOOD_DB, getFoodSuggestions, parseFoodText } from "@/lib/nlFoodParser";

/* What must hold whatever is typed: a number nobody asked for is never
   logged quietly. */

const foods = Object.keys(FOOD_DB);
const food = fc.constantFrom(...foods);

/** A word that is no food, no cooking method and no measure: made of
 *  letters no name here has together. */
const nonsense = fc
  .stringMatching(/^[bdfgk]{2}[aeiou][vxzq]{2,4}$/)
  .filter((word) => parseFoodText(word)[0].unrecognized === true);

/** Foods whose weighed portion is what one of them weighs. */
const ONE_IS_A_PORTION = new Set(["chicken breast", "steak", "mango"]);

describe("the typed-meal reader", () => {
  it("never drops a word it did not read", () => {
    assertProperty(
      fc.property(food, nonsense, fc.boolean(), (name, word, first) => {
        const text = first ? `${word} ${name}` : `${name} ${word}`;
        for (const row of parseFoodText(text))
          if (!row.unrecognized) expect(row.check?.unread).toContain(word);
      })
    );
  });

  it("a count it is sure of is that many of one, and one is a sane amount", () => {
    assertProperty(
      fc.property(food, fc.integer({ min: 2, max: 40 }), (name, count) => {
        const [many] = parseFoodText(`${count} ${name}`);
        const [ten] = parseFoodText(`10 ${name}`);
        if (many.check || many.unrecognized || many.quantityIssue) return;
        // Whole calories are rounded once per row, so within one of each.
        const one = ten.calories / 10;
        expect(Math.abs(many.calories - one * count)).toBeLessThanOrEqual(
          1 + count / 20
        );
        expect(one).toBeLessThanOrEqual(1000);
      })
    );
  });

  it("a count of a weighed portion is a guess, unless one has a weight", () => {
    assertProperty(
      fc.property(food, fc.integer({ min: 2, max: 40 }), (name, count) => {
        const { calories, serving } = FOOD_DB[name];
        const [row] = parseFoodText(`${count} ${name}`);
        // "150g cooked", "28g bag": a weight, and not of one of anything.
        // Nor is "1 portion (200g)", "1 bowl (300g)" or "1 bag (20g)".
        const manyInOne =
          /^(?:\d+(?:\.\d+)?g|1 (?:portion|serving|bowl|plate|(?:small )?bag))\b/;
        if (!manyInOne.test(serving) || calories === 0) return;
        if (ONE_IS_A_PORTION.has(name)) return;
        const multipliedPortions =
          Math.abs(row.calories - calories * count) <= 1;
        if (multipliedPortions) expect(row.check).toBeDefined();
      })
    );
  });

  it("reads two counted foods the same with or without the comma", () => {
    assertProperty(
      fc.property(
        food,
        food,
        fc.integer({ min: 1, max: 6 }),
        fc.integer({ min: 1, max: 6 }),
        (first, second, many, few) => {
          const kcal = (text: string) =>
            parseFoodText(text).reduce((sum, row) => sum + row.calories, 0);
          expect(kcal(`${many} ${first} ${few} ${second}`)).toBe(
            kcal(`${many} ${first}, ${few} ${second}`)
          );
        }
      )
    );
  });

  it("offers a food for its own name", () => {
    assertProperty(
      fc.property(food, (name) => {
        const offered = getFoodSuggestions(name, 8);
        expect(offered.map((s) => s.calories)).toContain(
          FOOD_DB[name].calories
        );
      })
    );
  });
});

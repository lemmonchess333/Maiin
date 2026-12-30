import { describe, expect, it } from "vitest";
import fc from "fast-check";
import { assertProperty } from "@/test/property";
import { isDecimalTyping, readDecimal } from "../decimalText";
import { manualDistanceMetres } from "../manualDistanceDraft";

/** A figure as a keypad types it: whole digits and some decimals. */
const figure = fc
  .tuple(
    fc.integer({ min: 0, max: 999 }),
    fc.option(
      fc.array(fc.integer({ min: 0, max: 9 }), { minLength: 1, maxLength: 3 }),
      { nil: null }
    )
  )
  .map(([whole, decimals]) => ({
    point: decimals ? `${whole}.${decimals.join("")}` : String(whole),
    comma: decimals ? `${whole},${decimals.join("")}` : String(whole),
  }));

describe("a decimal typed with either mark", () => {
  it("reads as the same number", () => {
    assertProperty(
      fc.property(figure, ({ point, comma }) => {
        expect(readDecimal(comma)).toBe(Number(point));
        expect(readDecimal(point)).toBe(Number(point));
      })
    );
  });

  it("is the same distance", () => {
    assertProperty(
      fc.property(
        figure,
        fc.constantFrom("km" as const, "mi" as const),
        ({ point, comma }, unit) => {
          expect(manualDistanceMetres(comma, unit)).toBe(
            manualDistanceMetres(point, unit)
          );
        }
      )
    );
  });

  it("is accepted at every keystroke on the way", () => {
    assertProperty(
      fc.property(figure, ({ comma }) => {
        for (let n = 0; n <= comma.length; n++)
          expect(isDecimalTyping(comma.slice(0, n))).toBe(true);
      })
    );
  });

  it("is never read from text with anything else in it", () => {
    assertProperty(
      fc.property(fc.string(), (text) => {
        const read = readDecimal(text);
        if (read === null) return;
        expect(isDecimalTyping(text.trim())).toBe(true);
        expect(read).toBeGreaterThanOrEqual(0);
      })
    );
  });
});

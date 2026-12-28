/**
 * The water fill's gradient lies over the water alone (waterFill.ts): the
 * fill is drawn the tile's full height and slid down, so only its top
 * `fillPercent` shows, and the deep tint must end there, not below the
 * tile.
 */
import { describe, expect, it } from "vitest";
import { WATER_SURFACE, waterFillBackground } from "../waterFill";

/** The gradient's stops: which strength, and where. */
function stops(background: string): string[] {
  return [
    ...background.matchAll(
      /(transparent|--water-surface|--water-deep)(?:, [\d.]+\)\))?\s+([\d.]+(?:px|%))/g
    ),
  ].map((m) => `${m[1]} ${m[2]}`);
}

describe("the water fill's colour", () => {
  it("starts where the wave ends, in the wave's own tint, so no line crosses the water", () => {
    // The wave covers the fill's first 12 px and fades over the last 4. Started at the top, and
    // paler, the fill showed the wave's flat foot as a seam.
    expect(stops(waterFillBackground(25))).toEqual([
      "transparent 8px",
      "--water-surface 12px",
      "--water-deep 25.00%",
    ]);
    expect(waterFillBackground(25)).toContain(`${WATER_SURFACE} 12px`);
  });

  it("is top to bottom, so the element's top is the surface", () => {
    expect(waterFillBackground(50)).toMatch(/^linear-gradient\(180deg,/);
  });

  it("is nothing with no water, and stops at a full tile", () => {
    expect(waterFillBackground(0)).toBe("transparent");
    expect(stops(waterFillBackground(130)).at(-1)).toBe("--water-deep 100.00%");
  });
});

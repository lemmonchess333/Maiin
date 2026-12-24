import { expect, it } from "vitest";
import { clearEnclosedBlack, floorOf } from "./keying";

const W = 40;
const H = 40;
/** An opaque white square with `paint` drawn on it. */
function drawing(paint: (x: number, y: number) => number | null): Uint8Array {
  const rgba = new Uint8Array(W * H * 4).fill(255);
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const grey = paint(x, y);
      if (grey !== null) rgba.fill(grey, (y * W + x) * 4, (y * W + x) * 4 + 3);
    }
  return rgba;
}
const alphaAt = (rgba: Uint8Array, x: number, y: number) =>
  rgba[(y * W + x) * 4 + 3];

it("clears the backdrop left in a gap, and spares lines and dark kit", () => {
  const rgba = drawing((x, y) => {
    if (x >= 4 && x < 14 && y >= 4 && y < 14) return 0; // a gap, 100 px
    if (x === 20) return 0; // a drawn line, 40 px
    if (x >= 26 && x < 36 && y >= 4 && y < 14) return 18; // a rubber pad
    return null;
  });
  expect(clearEnclosedBlack(rgba, W, H, 1)).toBe(100);
  expect(alphaAt(rgba, 9, 9)).toBe(0);
  expect(alphaAt(rgba, 20, 9)).toBe(255);
  expect(alphaAt(rgba, 30, 9)).toBe(255);
});

it("counts a gap in the cut-out's pixels, not the source's", () => {
  // 100 px of a source twice the cut-out's size is 25 px on a card.
  const rgba = drawing((x, y) =>
    x >= 4 && x < 14 && y >= 4 && y < 14 ? 0 : null
  );
  expect(clearEnclosedBlack(rgba, W, H, 0.5)).toBe(0);
});

it("finds where a drawing stands, off centre", () => {
  // Arms reaching right over the page, feet on the left.
  const rgba = new Uint8Array(W * H * 4);
  const fill = (x0: number, x1: number, y0: number, y1: number) => {
    for (let y = y0; y < y1; y++)
      rgba.fill(255, (y * W + x0) * 4, (y * W + x1) * 4);
  };
  fill(4, 40, 0, 10);
  fill(4, 16, 10, 38);
  expect(floorOf(rgba, W, H)).toEqual({ floorX: 0.25, floorW: 0.3 });
  // A back foot a little higher on the page stands on the floor too.
  fill(24, 32, 30, 36);
  expect(floorOf(rgba, W, H)).toEqual({ floorX: 0.45, floorW: 0.7 });
});

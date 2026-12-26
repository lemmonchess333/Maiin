import { describe, expect, it } from "vitest";
import { clearGaps } from "./clearGaps";

const W = 40;
const H = 48;

/** A pale figure with one block of `shade` in it, this many pixels square. */
function drawing(shade: number, size: number) {
  const rgba = new Uint8Array(W * H * 4).fill(230);
  for (let i = 0; i < W * H; i++) rgba[i * 4 + 3] = 255;
  for (let y = 20; y < 20 + size; y++)
    for (let x = 15; x < 15 + size; x++)
      rgba.set([shade, shade, shade], (y * W + x) * 4);
  return rgba;
}
const alphaAt = (rgba: Uint8Array, x: number, y: number) =>
  rgba[(y * W + x) * 4 + 3];

describe("clearGaps", () => {
  it("clears a black gap and leaves the figure round it whole", () => {
    const rgba = drawing(0, 5);
    expect(clearGaps(rgba, W, H)).toBe(25);
    expect(alphaAt(rgba, 17, 22)).toBe(0);
    expect(alphaAt(rgba, 14, 22)).toBe(255);
    expect(alphaAt(rgba, 2, 2)).toBe(255);
  });

  it("keeps dark kit, which is lighter than the ground", () => {
    const rgba = drawing(14, 5);
    expect(clearGaps(rgba, W, H)).toBe(0);
    expect(alphaAt(rgba, 17, 22)).toBe(255);
  });

  it("keeps a speck: the smallest gap grows with the drawing", () => {
    // 60 px at 480 px tall is 0.6 px here, so one pixel is a gap; at
    // 4,800 px tall it would be a crease.
    expect(clearGaps(drawing(0, 1), W, H)).toBe(1);
    const tall = new Uint8Array(4 * 960 * 4).fill(255);
    tall.set([0, 0, 0], 4 * (4 * 100 + 1));
    expect(clearGaps(tall, 4, 960)).toBe(0);
  });
});

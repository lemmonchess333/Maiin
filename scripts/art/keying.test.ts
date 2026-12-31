import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { FORM_ART_CUTOUTS } from "../../src/lib/formArtCutouts.data";
import { backdropOf, floorOf, groundOf, groundOfCard } from "./keying";

const W = 120;
const H = 100;
type Paint = (x: number, y: number) => number | undefined;

/** A picture's brightness: black, then each rule in turn. */
function picture(...rules: Paint[]): Uint8Array {
  const lum = new Uint8Array(W * H);
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++)
      for (const rule of rules) lum[y * W + x] = rule(x, y) ?? lum[y * W + x];
  return lum;
}
const box =
  (x0: number, y0: number, x1: number, y1: number, value: number): Paint =>
  (x, y) =>
    x >= x0 && x < x1 && y >= y0 && y < y1 ? value : undefined;
const at = (mask: Uint8Array, x: number, y: number) => mask[y * W + x];

/** A white figure that closes off whatever `inside` paints. */
const ring = (inside: Paint) =>
  picture(box(20, 20, 80, 80, 235), box(40, 40, 60, 60, 0), inside);

describe("backdropOf", () => {
  it("takes out a small black gap the figure closes off", () => {
    const mask = backdropOf(
      ring(() => undefined),
      W,
      H
    );
    expect(at(mask, 50, 50)).toBe(1);
    expect(at(mask, 5, 5)).toBe(1);
    expect(at(mask, 30, 50)).toBe(0);
  });

  it("takes out a slit too narrow for the 7 px erosion", () => {
    const slit = picture(box(20, 20, 80, 80, 235), box(47, 30, 53, 70, 0));
    expect(at(backdropOf(slit, W, H), 50, 50)).toBe(1);
  });

  it("keeps a dark pad of the same size", () => {
    const mask = backdropOf(ring(box(40, 40, 60, 60, 9)), W, H);
    expect(at(mask, 50, 50)).toBe(0);
  });

  it("keeps a dark pad however large it is", () => {
    const pad = picture(box(10, 10, 110, 90, 200), box(14, 14, 106, 86, 10));
    expect(at(backdropOf(pad, W, H), 60, 50)).toBe(0);
  });

  it("keeps a dark machine that stands straight on the backdrop", () => {
    const mask = backdropOf(picture(box(40, 0, 80, 60, 11)), W, H);
    expect(at(mask, 60, 20)).toBe(0);
    expect(at(mask, 10, 20)).toBe(1);
  });

  it("takes out noise beside the figure", () => {
    const mask = backdropOf(
      picture(box(40, 40, 80, 80, 235), box(24, 50, 40, 62, 8)),
      W,
      H
    );
    expect(at(mask, 32, 56)).toBe(1);
  });

  it("leaves a crease in the drawing alone", () => {
    const mask = backdropOf(
      picture(box(20, 20, 80, 80, 235), box(45, 45, 54, 54, 0)),
      W,
      H
    );
    expect(at(mask, 49, 49)).toBe(0);
  });
});

describe("floorOf", () => {
  const pool: Paint = (_, y) => (y > 60 ? Math.min(40, y - 60) : undefined);

  it("crosses soft light on the floor and stops at the figure", () => {
    const mask = floorOf(picture(pool, box(40, 20, 70, 80, 235)), W, H);
    expect(at(mask, 10, 95)).toBe(1);
    expect(at(mask, 55, 50)).toBe(0);
  });

  it("stops at equipment with an edge", () => {
    const mask = floorOf(picture(pool, box(30, 10, 90, 60, 30)), W, H);
    expect(at(mask, 60, 30)).toBe(0);
    expect(at(mask, 10, 30)).toBe(1);
  });
});

describe("groundOf", () => {
  it("finds where a drawing stands, off centre", () => {
    // Arms reaching right over the page, feet on the left.
    const w = 40;
    const h = 40;
    const rgba = new Uint8Array(w * h * 4);
    const fill = (x0: number, x1: number, y0: number, y1: number) => {
      for (let y = y0; y < y1; y++)
        rgba.fill(255, (y * w + x0) * 4, (y * w + x1) * 4);
    };
    fill(4, 40, 0, 10);
    fill(4, 16, 10, 38);
    expect(groundOf(rgba, w, h)).toEqual({ floorX: 0.25, floorW: 0.3 });
    // A back foot a little higher on the page stands on the floor too.
    fill(24, 32, 30, 36);
    expect(groundOf(rgba, w, h)).toEqual({ floorX: 0.45, floorW: 0.7 });
  });

  it("is what the manifest holds for every card as it ships", async () => {
    // A card cut again without this leaves its shadow under the old feet.
    const off: string[] = [];
    for (const [id, card] of Object.entries(FORM_ART_CUTOUTS)) {
      const ground = await groundOfCard(
        readFileSync(resolve(import.meta.dirname, "../../public", card.src))
      );
      if (ground.floorX !== card.floorX || ground.floorW !== card.floorW)
        off.push(id);
    }
    expect(off).toEqual([]);
  }, 60_000);
});

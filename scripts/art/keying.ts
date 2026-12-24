/**
 * Key a drawing out of its solid black backdrop, for a card.
 *
 * Black-background drawings are keyed out in five steps:
 *   1. background candidates: max(r, g, b) <= 14
 *   2. erode by 3 px (a 7x7 minimum), so thin dark lines inside the
 *      figure drop out of the candidate set
 *   3. keep connected regions of at least 1,200 px: the backdrop and the
 *      large enclosed gaps (between an arm and the torso), never a small
 *      shadow inside the figure
 *   4. grow the kept regions back by 4 px (a 9x9 maximum)
 *   5. inside the grown region, anything at or below the threshold is
 *      fully transparent and brighter pixels ramp to opaque by 48, so the
 *      anti-aliased edge fades instead of leaving a dark rim. (A ramp that
 *      started at zero left the backdrop at 10-30% opacity, invisible on a
 *      dark card and a grey box on a white one.)
 * A drawing that already carries its own alpha is only trimmed and scaled.
 * Every image is then trimmed to its content with 4% padding and scaled to
 * fit 480 px on its long side.
 *
 * The exercise cut-outs (cut-out-form-art.ts) and the run cards' runner
 * (cut-out-run-poses.ts) both come through here, so a card's drawings are
 * keyed alike.
 */
import sharp from "sharp";

const DARK_MAX = 14;
const ERODE_RADIUS = 3;
const MIN_REGION = 1200;
const GROW_RADIUS = 4;
const EDGE_RAMP = 48;
const PAD_SHARE = 0.04;
export const LONG_SIDE = 480;

/** Separable square min (erode) or max (dilate) filter over a 0/1 mask. */
function squareFilter(
  mask: Uint8Array,
  w: number,
  h: number,
  radius: number,
  mode: "min" | "max"
): Uint8Array {
  const pick = mode === "min" ? Math.min : Math.max;
  // Outside the image counts as background for the erosion, so the
  // backdrop is not eaten away from the canvas border.
  const edge = mode === "min" ? 1 : 0;
  const tmp = new Uint8Array(mask.length);
  const out = new Uint8Array(mask.length);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let v = mode === "min" ? 1 : 0;
      for (let d = -radius; d <= radius; d++) {
        const xx = x + d;
        const s = xx < 0 || xx >= w ? edge : mask[y * w + xx];
        v = pick(v, s);
      }
      tmp[y * w + x] = v;
    }
  }
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let v = mode === "min" ? 1 : 0;
      for (let d = -radius; d <= radius; d++) {
        const yy = y + d;
        const s = yy < 0 || yy >= h ? edge : tmp[yy * w + x];
        v = pick(v, s);
      }
      out[y * w + x] = v;
    }
  }
  return out;
}

/** Keep the 4-connected regions of `mask` with at least `min` pixels. */
function bigRegions(
  mask: Uint8Array,
  w: number,
  h: number,
  min: number
): Uint8Array {
  const seen = new Uint8Array(mask.length);
  const keep = new Uint8Array(mask.length);
  const stack = new Int32Array(mask.length);
  const region: number[] = [];
  for (let start = 0; start < mask.length; start++) {
    if (!mask[start] || seen[start]) continue;
    let top = 0;
    stack[top++] = start;
    seen[start] = 1;
    region.length = 0;
    while (top > 0) {
      const i = stack[--top];
      region.push(i);
      const x = i % w;
      const y = (i - x) / w;
      if (x > 0 && mask[i - 1] && !seen[i - 1]) {
        seen[i - 1] = 1;
        stack[top++] = i - 1;
      }
      if (x < w - 1 && mask[i + 1] && !seen[i + 1]) {
        seen[i + 1] = 1;
        stack[top++] = i + 1;
      }
      if (y > 0 && mask[i - w] && !seen[i - w]) {
        seen[i - w] = 1;
        stack[top++] = i - w;
      }
      if (y < h - 1 && mask[i + w] && !seen[i + w]) {
        seen[i + w] = 1;
        stack[top++] = i + w;
      }
    }
    if (region.length >= min) for (const i of region) keep[i] = 1;
  }
  return keep;
}

/** One drawing keyed out of its black backdrop, uncropped: the RGBA a
 *  card cut-out and each frame of a hero animation (hero-motion.ts) start
 *  from. */
export async function cutOut(file: string): Promise<{
  rgba: Buffer;
  width: number;
  height: number;
  keyed: boolean;
}> {
  const { data, info } = await sharp(file)
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const w = info.width;
  const h = info.height;
  const n = w * h;
  let hasOwnAlpha = false;
  for (let i = 0; i < n; i++) {
    if (data[i * 4 + 3] < 255) {
      hasOwnAlpha = true;
      break;
    }
  }
  if (hasOwnAlpha) return { rgba: data, width: w, height: h, keyed: false };

  const dark = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    const p = i * 4;
    dark[i] = Math.max(data[p], data[p + 1], data[p + 2]) <= DARK_MAX ? 1 : 0;
  }
  const eroded = squareFilter(dark, w, h, ERODE_RADIUS, "min");
  const keep = bigRegions(eroded, w, h, MIN_REGION);
  const near = squareFilter(keep, w, h, GROW_RADIUS, "max");
  for (let i = 0; i < n; i++) {
    if (!near[i]) continue;
    const p = i * 4;
    const lum = Math.max(data[p], data[p + 1], data[p + 2]);
    data[p + 3] =
      lum <= DARK_MAX
        ? 0
        : Math.min(
            255,
            Math.round(((lum - DARK_MAX) * 255) / (EDGE_RAMP - DARK_MAX))
          );
  }
  return { rgba: data, width: w, height: h, keyed: true };
}

/** Black this deep is the backdrop showing through: the drawings' own
 *  darkest kit, a rubber foot or a pad in shade, is lighter. */
const HOLE_MAX = 6;
/** The smallest hole worth clearing, in pixels of the 480 px cut-out. */
const HOLE_MIN = 60;
const HOLE_GROW = 2;

/**
 * Clears, in place, the backdrop still showing through small gaps in a
 * drawing: between an arm and the ribs, inside a trap bar, behind a cable
 * stack. `cutOut` leaves them, because the 3 px erosion that spares a dark
 * line inside the figure also spares a gap narrower than its 1,200 px
 * region. On the dark stage they were invisible; on a white card each was
 * a black hole. Pure black in one piece is asked for instead of an
 * erosion, so lines and shadows stay.
 *
 * `scale` is the cut-out's size over this image's, as the smallest hole is
 * counted in the cut-out's pixels. Returns how many pixels were cleared.
 */
export function clearEnclosedBlack(
  rgba: Uint8Array,
  w: number,
  h: number,
  scale: number
): number {
  const n = w * h;
  const black = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    const p = i * 4;
    black[i] =
      rgba[p + 3] > 200 &&
      Math.max(rgba[p], rgba[p + 1], rgba[p + 2]) <= HOLE_MAX
        ? 1
        : 0;
  }
  const holes = bigRegions(black, w, h, HOLE_MIN / (scale * scale));
  // The same soft edge the backdrop's own cut leaves.
  const near = squareFilter(holes, w, h, HOLE_GROW, "max");
  let cleared = 0;
  for (let i = 0; i < n; i++) {
    if (!near[i]) continue;
    const p = i * 4;
    const lum = Math.max(rgba[p], rgba[p + 1], rgba[p + 2]);
    const alpha = Math.min(
      255,
      Math.max(0, Math.round(((lum - HOLE_MAX) * 255) / (EDGE_RAMP - HOLE_MAX)))
    );
    if (alpha < rgba[p + 3]) rgba[p + 3] = alpha;
    if (holes[i]) cleared++;
  }
  return cleared;
}

/** Where a cut-out meets the ground, as shares of its width: the middle of
 *  its lowest twelfth, and how wide that is. The drawings are seen from a
 *  little above, so a squatter's back foot stands higher than the front one:
 *  the lowest twentieth held one foot, and the shadow lay under that alone.
 *  One lying along the floor is judged by its length, not its height, or a
 *  push-up stands on one hand. */
export function floorOf(
  rgba: Uint8Array,
  w: number,
  h: number
): { floorX: number; floorW: number } {
  const solid = (x: number, y: number) => rgba[(y * w + x) * 4 + 3] > 128;
  let bottom = h - 1;
  const rowIsEmpty = (y: number) => {
    for (let x = 0; x < w; x++) if (solid(x, y)) return false;
    return true;
  };
  while (bottom > 0 && rowIsEmpty(bottom)) bottom--;
  let x0 = w;
  let x1 = 0;
  const band = Math.round(Math.max(h / 12, w / 9));
  for (let y = Math.max(0, bottom - band); y <= bottom; y++)
    for (let x = 0; x < w; x++)
      if (solid(x, y)) {
        x0 = Math.min(x0, x);
        x1 = Math.max(x1, x);
      }
  const share = (value: number) => Math.round((value / w) * 100) / 100;
  return x1 < x0
    ? { floorX: 0.5, floorW: 0.5 }
    : { floorX: share((x0 + x1 + 1) / 2), floorW: share(x1 - x0 + 1) };
}

/** Bounding box of pixels with visible alpha, padded and clamped. */
export function contentBox(rgba: Buffer, w: number, h: number) {
  let x0 = w;
  let y0 = h;
  let x1 = -1;
  let y1 = -1;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (rgba[(y * w + x) * 4 + 3] > 8) {
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        if (y > y1) y1 = y;
      }
    }
  }
  if (x1 < 0) throw new Error("image has no visible content");
  const pad = Math.round(Math.max(x1 - x0, y1 - y0) * PAD_SHARE);
  const left = Math.max(0, x0 - pad);
  const top = Math.max(0, y0 - pad);
  return {
    left,
    top,
    width: Math.min(w, x1 + pad + 1) - left,
    height: Math.min(h, y1 + pad + 1) - top,
  };
}

/** The card cut-out of one drawing, as a transparent WebP. */
export async function cutoutWebp(
  file: string,
  /** Run over the keyed RGBA before it is cropped and encoded: a recolour
   *  (recolour.ts), and the clearing of what the key left behind.
   *  `scale` is the cut-out's size over this image's. */
  transform?: (
    rgba: Buffer,
    size: { width: number; height: number; scale: number }
  ) => void
): Promise<{
  webp: Buffer;
  width: number;
  height: number;
  keyed: boolean;
  floorX: number;
  floorW: number;
}> {
  const { rgba, width, height, keyed } = await cutOut(file);
  const first = contentBox(rgba, width, height);
  transform?.(rgba, {
    width,
    height,
    scale: Math.min(1, LONG_SIDE / Math.max(first.width, first.height)),
  });
  const box = contentBox(rgba, width, height);
  const scale = Math.min(1, LONG_SIDE / Math.max(box.width, box.height));
  const outW = Math.round(box.width * scale);
  const outH = Math.round(box.height * scale);
  const small = await sharp(rgba, { raw: { width, height, channels: 4 } })
    .extract(box)
    .resize(outW, outH, { kernel: "lanczos3" })
    .raw()
    .toBuffer();
  const webp = await sharp(small, {
    raw: { width: outW, height: outH, channels: 4 },
  })
    .webp({ quality: 82, alphaQuality: 90, effort: 6 })
    .toBuffer();
  return {
    webp,
    width: outW,
    height: outH,
    keyed,
    ...floorOf(small, outW, outH),
  };
}

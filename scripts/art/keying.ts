/**
 * Key a drawing out of its solid black backdrop, for a card.
 *
 * Black-background drawings are keyed out in five steps:
 *   1. background candidates: max(r, g, b) <= 14
 *   2. erode by 3 px (a 7x7 minimum), so thin dark lines inside the
 *      figure drop out of the candidate set
 *   3. tell the backdrop from dark equipment by how black it is, not by its
 *      size. The backdrop averages under 2 of 255 and a pad, a tyre or a
 *      machine's panel over 4. So a gap the drawing encloses goes when its
 *      average is 2.5 or less, down to a 5 px slit, and what touches the
 *      picture's edge goes where its 7x7 neighbourhood is flat black, or
 *      where what is left over is too small to be anything but noise.
 *      (Until 24 December 2026 a gap went only from 1,200 px up: on a light
 *      card the smaller ones stayed as black patches between an arm and the
 *      body, and a black bench over that size was cut out of its own card.)
 *   4. grow the kept regions back by 4 px (a 9x9 maximum)
 *   5. inside the grown region, anything at or below the threshold is
 *      fully transparent and brighter pixels ramp to opaque by 48, so the
 *      anti-aliased edge fades instead of leaving a dark rim. (A ramp that
 *      started at zero left the backdrop at 10-30% opacity, invisible on a
 *      dark card and a grey box on a white one.)
 * A drawing lit on the floor (`softFloor`) has a pool of faint light under
 * the figure, too bright for step 3 and with no edge of its own: from the
 * picture's border the cut-out also crosses anything dark and smooth.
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
/** Enclosed gaps are looked for at this erosion too: a slit beside a limb or
 *  a hole in a rack's upright is under 7 px across. */
const NARROW_RADIUS = 2;
/** The brightest 7x7 average that still reads as backdrop. */
const FLAT_BLACK = 3;
/** The brightest average of an enclosed gap; a dark pad starts above 4. */
const GAP_BLACK = 2.5;
/** A smaller speck is a crease or a shadow, not a gap. */
const MIN_GAP = 40;
/** Open backdrop that fails FLAT_BLACK is compression noise beside the figure
 *  up to this size. The smallest piece of real equipment measured 284 px. */
const MAX_NOISE = 250;
const GROW_RADIUS = 4;
const EDGE_RAMP = 48;
const PAD_SHARE = 0.04;
/** A floor's light: at most this bright, and this even over 5x5. */
const FLOOR_MAX = 64;
const FLOOR_STEP = 10;
/** Beside a lit floor the edge fades between these instead. */
const FLOOR_EDGE = [40, 100] as const;
export const LONG_SIDE = 480;

/** Separable square min (erode) or max (dilate) filter, over a 0/1 mask or
 *  over brightness. Outside the image counts as background for the erosion,
 *  so the backdrop is not eaten away from the canvas border. */
function squareFilter(
  values: Uint8Array,
  w: number,
  h: number,
  radius: number,
  mode: "min" | "max"
): Uint8Array {
  // A minimum is the maximum of the opposite brightness.
  const flip = mode === "min" ? 255 : 0;
  const from = values.map((v) => v ^ flip);
  const rows = from.slice();
  for (let d = 1; d <= radius; d++)
    for (let y = 0; y < h; y++) {
      const start = y * w;
      const end = start + w;
      for (let i = start + d; i < end; i++) {
        if (from[i - d] > rows[i]) rows[i] = from[i - d];
        if (from[i] > rows[i - d]) rows[i - d] = from[i];
      }
    }
  const out = rows.slice();
  for (let d = w; d <= radius * w; d += w)
    for (let i = d; i < out.length; i++) {
      if (rows[i - d] > out[i]) out[i] = rows[i - d];
      if (rows[i] > out[i - d]) out[i - d] = rows[i];
    }
  return out.map((v) => v ^ flip);
}

/** Keep the 4-connected regions of `mask` that `test` accepts. */
function regionsWhere(
  mask: Uint8Array,
  w: number,
  h: number,
  test: (region: Int32Array, touchesEdge: boolean) => boolean
): Uint8Array {
  const seen = new Uint8Array(mask.length);
  const keep = new Uint8Array(mask.length);
  // Every region lies in one stretch of the queue, in the order it was found.
  const queue = new Int32Array(mask.length);
  let end = 0;
  const visit = (i: number) => {
    if (mask[i] && !seen[i]) {
      seen[i] = 1;
      queue[end++] = i;
    }
  };
  for (let first = 0; first < mask.length; first++) {
    const start = end;
    visit(first);
    let touchesEdge = false;
    for (let next = start; next < end; next++) {
      const i = queue[next];
      const x = i % w;
      const y = (i - x) / w;
      if (x === 0 || y === 0 || x === w - 1 || y === h - 1) touchesEdge = true;
      if (x > 0) visit(i - 1);
      if (x < w - 1) visit(i + 1);
      if (y > 0) visit(i - w);
      if (y < h - 1) visit(i + w);
    }
    if (end === start) continue;
    const region = queue.subarray(start, end);
    if (test(region, touchesEdge)) for (const i of region) keep[i] = 1;
  }
  return keep;
}

/** The mean of the square around each pixel, black outside the image. */
function squareMean(
  values: Uint8Array,
  w: number,
  h: number,
  radius: number
): Float32Array {
  // Summed-area table: one pass however large the square.
  const sums = new Float64Array((w + 1) * (h + 1));
  for (let y = 0; y < h; y++) {
    let row = 0;
    for (let x = 0; x < w; x++) {
      row += values[y * w + x];
      sums[(y + 1) * (w + 1) + x + 1] = sums[y * (w + 1) + x + 1] + row;
    }
  }
  const out = new Float32Array(values.length);
  const area = (2 * radius + 1) ** 2;
  for (let y = 0; y < h; y++) {
    const y0 = Math.max(0, y - radius) * (w + 1);
    const y1 = Math.min(h, y + radius + 1) * (w + 1);
    for (let x = 0; x < w; x++) {
      const x0 = Math.max(0, x - radius);
      const x1 = Math.min(w, x + radius + 1);
      out[y * w + x] =
        (sums[y1 + x1] - sums[y1 + x0] - sums[y0 + x1] + sums[y0 + x0]) / area;
    }
  }
  return out;
}

/** Where the backdrop is, from each pixel's brightest channel (step 3). */
export function backdropOf(lum: Uint8Array, w: number, h: number): Uint8Array {
  const dark = lum.map((v) => (v <= DARK_MAX ? 1 : 0));
  const isBlack = (region: Int32Array) => {
    let sum = 0;
    for (const i of region) sum += lum[i];
    return sum / region.length <= GAP_BLACK;
  };
  const outer = new Uint8Array(lum.length);
  const gaps = [ERODE_RADIUS, NARROW_RADIUS].map((radius) =>
    regionsWhere(
      squareFilter(dark, w, h, radius, "min"),
      w,
      h,
      (region, touchesEdge) => {
        if (touchesEdge && radius === ERODE_RADIUS)
          for (const i of region) outer[i] = 1;
        return !touchesEdge && region.length >= MIN_GAP && isBlack(region);
      }
    )
  );
  const around = squareMean(lum, w, h, ERODE_RADIUS);
  const open = regionsWhere(
    outer.map((on, i) => (on && around[i] <= FLAT_BLACK ? 1 : 0)),
    w,
    h,
    (region, touchesEdge) => touchesEdge || region.length >= MIN_GAP
  );
  const noise = regionsWhere(
    outer.map((on, i) => (on && around[i] > FLAT_BLACK ? 1 : 0)),
    w,
    h,
    (region) => region.length <= MAX_NOISE
  );
  return open.map((on, i) => on | noise[i] | gaps[0][i] | gaps[1][i]);
}

/** The lit floor around the figure: dark, smooth and open to the border. */
export function floorOf(lum: Uint8Array, w: number, h: number): Uint8Array {
  const high = squareFilter(lum, w, h, 2, "max");
  const low = squareFilter(lum, w, h, 2, "min");
  const smooth = lum.map((v, i) =>
    v <= FLOOR_MAX && high[i] - low[i] <= FLOOR_STEP ? 1 : 0
  );
  return regionsWhere(smooth, w, h, (_, touchesEdge) => touchesEdge);
}

export interface KeyingOptions {
  /** The drawing has a pool of light on the floor; take it out too. */
  softFloor?: boolean;
}

/** One drawing keyed out of its black backdrop, uncropped: the RGBA a
 *  card cut-out and each frame of a hero animation (hero-motion.ts) start
 *  from. */
export async function cutOut(
  file: string,
  { softFloor = false }: KeyingOptions = {}
): Promise<{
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

  const lum = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    const p = i * 4;
    lum[i] = Math.max(data[p], data[p + 1], data[p + 2]);
  }
  const ramp = (v: number, from: number, to: number) =>
    Math.max(0, Math.min(255, Math.round(((v - from) * 255) / (to - from))));
  const fade = (region: Uint8Array, from: number, to: number) => {
    const near = squareFilter(region, w, h, GROW_RADIUS, "max");
    for (let i = 0; i < n; i++) {
      const p = i * 4 + 3;
      if (near[i]) data[p] = Math.min(data[p], ramp(lum[i], from, to));
    }
  };
  const backdrop = backdropOf(lum, w, h);
  fade(backdrop, DARK_MAX, EDGE_RAMP);
  if (softFloor) {
    const floor = floorOf(lum, w, h);
    fade(floor, ...FLOOR_EDGE);
    for (let i = 0; i < n; i++) if (floor[i]) data[i * 4 + 3] = 0;
  }
  return { rgba: data, width: w, height: h, keyed: true };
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

/** Where a cut-out meets the ground, as shares of its width: the middle of
 *  its lowest twelfth, and how wide that is. The drawings are seen from a
 *  little above, so a squatter's back foot stands higher than the front one:
 *  the lowest twentieth held one foot, and the shadow lay under that alone.
 *  One lying along the floor is judged by its length, not its height, or a
 *  push-up stands on one hand. */
export function groundOf(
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

/** The same, read off a finished card, so it can be checked, or measured
 *  again, without cutting the card out again. */
export async function groundOfCard(webp: Buffer) {
  const { data, info } = await sharp(webp)
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  return groundOf(data, info.width, info.height);
}

/** The card cut-out of one drawing, as a transparent WebP. */
export async function cutoutWebp(
  file: string,
  /** Run over the keyed RGBA before it is cropped and encoded: the run
   *  poses' recolour (recolour.ts). */
  transform?: (rgba: Buffer) => void,
  options?: KeyingOptions
): Promise<{
  webp: Buffer;
  width: number;
  height: number;
  keyed: boolean;
}> {
  const { rgba, width, height, keyed } = await cutOut(file, options);
  transform?.(rgba);
  const box = contentBox(rgba, width, height);
  const scale = Math.min(1, LONG_SIDE / Math.max(box.width, box.height));
  const outW = Math.round(box.width * scale);
  const outH = Math.round(box.height * scale);
  const webp = await sharp(rgba, { raw: { width, height, channels: 4 } })
    .extract(box)
    .resize(outW, outH, { kernel: "lanczos3" })
    .webp({ quality: 82, alphaQuality: 90, effort: 6 })
    .toBuffer();
  return { webp, width: outW, height: outH, keyed };
}

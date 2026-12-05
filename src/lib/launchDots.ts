/**
 * The mark forming from dots: a cloud of points that turns in depth and
 * settles into the Tropos mark, as a pure function of time, so the lab
 * (`/dev/launch-dots`) draws it live and a script can render the same
 * frames into a clip.
 *
 * Points are sampled inside the mark's two shapes in the icon's 1024
 * space (`brandMark.ts`), on a jittered grid so they read as an even
 * stipple rather than rows. Each starts somewhere on a loose shell around
 * the mark, in depth, and flies to its place along a swirl that unwinds as
 * it lands; the whole cloud turns from side-on to face-on as it gathers.
 * The bar's points land first and the stem's after, from below, so the
 * stem still rises into the bar as the launch's own animation has it.
 */

export interface DotPoint {
  /** Where it lands, in the mark's 1024 space, centred on the mark. */
  x: number;
  y: number;
  /** Where it starts, around the mark, in depth. */
  sx: number;
  sy: number;
  sz: number;
  /** When it sets off, as a share of the gather, and how far it swirls. */
  delay: number;
  swirl: number;
  /** 0 for the bar, 1 for the stem. */
  part: 0 | 1;
  /** A size between 0.8 and 1.2, so the stipple is not mechanical. */
  size: number;
}

export interface DotFrame {
  /** Screen position relative to the mark's centre, in mark units. */
  x: number;
  y: number;
  /** Perspective scale and how solid the dot is. */
  scale: number;
  alpha: number;
}

/** The mark's centre in the 1024 space (its viewBox is 250 256 524 518). */
export const MARK_CENTRE = { x: 512, y: 515 } as const;

/** The timeline, in ms. */
export const GATHER_MS = 1500;
export const FUSE_MS = 320;
/** Once solid, the mark settles from the size it formed at to the launch
 *  image's, where the launch's own animation takes it from. */
export const SETTLE_FROM_MS = GATHER_MS + 200;
export const SETTLE_MS = 450;
export const TOTAL_MS = SETTLE_FROM_MS + SETTLE_MS;

/** How much larger than the launch image the mark forms: at the launch
 *  image's size (about 95 pt tall) a dot is under a pixel and the depth
 *  does not read. */
export const FORM_SCALE = 2.4;

/** A small seeded generator, so every run (and every rendered frame) draws
 *  the same cloud. */
export function seeded(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Points inside the mark. `inside(x, y)` answers for the 1024 space and
 * says which part a point is in (or null outside both); `spacing` is the
 * grid's step in mark units.
 */
export function sampleMark(
  inside: (x: number, y: number) => 0 | 1 | null,
  spacing = 15,
  seed = 7
): DotPoint[] {
  const rand = seeded(seed);
  const points: DotPoint[] = [];
  for (let gy = 256; gy <= 774; gy += spacing) {
    for (let gx = 250; gx <= 774; gx += spacing) {
      const x = gx + (rand() - 0.5) * spacing * 0.7;
      const y = gy + (rand() - 0.5) * spacing * 0.7;
      const part = inside(x, y);
      if (part === null) continue;
      // A loose shell around the mark: further out for the bar, and the
      // stem's from below, so it rises.
      const angle = rand() * Math.PI * 2;
      const radius = 420 + rand() * 380;
      const sx = Math.cos(angle) * radius;
      const sy =
        part === 1 ? 260 + rand() * 420 : Math.sin(angle) * radius * 0.7 - 80;
      const sz = (rand() - 0.5) * 1100;
      // The bar gathers first, outside in; the stem after, bottom up.
      const fromCentre = Math.hypot(x - MARK_CENTRE.x, y - MARK_CENTRE.y) / 360;
      const delay =
        part === 0
          ? 0.04 + fromCentre * 0.18 + rand() * 0.1
          : 0.3 + ((774 - y) / 360) * 0.18 + rand() * 0.08;
      points.push({
        x: x - MARK_CENTRE.x,
        y: y - MARK_CENTRE.y,
        sx,
        sy,
        sz,
        delay: Math.min(0.62, delay),
        swirl: (rand() < 0.5 ? -1 : 1) * (0.6 + rand() * 0.9),
        part,
        size: 0.8 + rand() * 0.4,
      });
    }
  }
  return points;
}

const clamp01 = (n: number) => Math.min(1, Math.max(0, n));
const easeOutCubic = (t: number) => 1 - (1 - t) ** 3;
const easeInOutSine = (t: number) => -(Math.cos(Math.PI * t) - 1) / 2;
const easeInOutCubic = (t: number) =>
  t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2;

/** The mark's size at `ms`, as a multiple of the launch image's. */
export function sizeAt(ms: number): number {
  const t = easeInOutCubic(clamp01((ms - SETTLE_FROM_MS) / SETTLE_MS));
  return FORM_SCALE + (1 - FORM_SCALE) * t;
}

/** How far the whole cloud has turned at `ms`: side-on, then face-on. */
export function turnAt(ms: number): { yaw: number; pitch: number } {
  const t = easeOutCubic(clamp01(ms / GATHER_MS));
  return { yaw: (1 - t) * 1.15, pitch: (1 - t) * 0.32 };
}

/** How solid the drawn mark is over the dots: nothing until the gather is
 *  done, then all of it across the fuse. */
export function fuseAt(ms: number): number {
  return easeInOutSine(clamp01((ms - GATHER_MS) / FUSE_MS));
}

/** One point at `ms`, through a camera `focal` units in front. */
export function dotAt(p: DotPoint, ms: number, focal = 1400): DotFrame {
  const span = 1 - p.delay - 0.06;
  const local = clamp01((ms / GATHER_MS - p.delay) / span);
  const t = easeOutCubic(local);
  // The start swings around the vertical as it comes in, unwinding to
  // nothing at the landing.
  const unwind = (1 - t) * p.swirl;
  const cos = Math.cos(unwind);
  const sin = Math.sin(unwind);
  const sx = p.sx * cos - p.sz * sin;
  const sz = p.sx * sin + p.sz * cos;
  let x = sx + (p.x - sx) * t;
  const y = p.sy + (p.y - p.sy) * t;
  let z = sz * (1 - t);

  const { yaw, pitch } = turnAt(ms);
  // Turn the whole cloud: yaw around the vertical, then pitch.
  const cy = Math.cos(yaw);
  const sy2 = Math.sin(yaw);
  const x1 = x * cy + z * sy2;
  const z1 = -x * sy2 + z * cy;
  const cp = Math.cos(pitch);
  const sp = Math.sin(pitch);
  const y2 = y * cp - z1 * sp;
  const z2 = y * sp + z1 * cp;
  x = x1;
  z = z2;

  const scale = focal / (focal + z);
  // Faint from the first frame, so the cloud is there before it moves.
  const appear = 0.3 + 0.7 * clamp01((ms / GATHER_MS - p.delay * 0.5) * 4);
  return {
    x: x * scale,
    y: y2 * scale,
    scale,
    alpha: appear * (0.35 + 0.65 * t),
  };
}

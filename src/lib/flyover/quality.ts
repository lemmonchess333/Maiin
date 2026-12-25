/**
 * How much of the light this phone can carry. It starts with all of it and
 * lets go of the dearest first, once, when the flight runs late: a thing
 * that comes and goes is worse than one that was never there.
 */
import type { Effects } from "./lightFrame";

/** `lean` has no shadows and no light on the water; `least` has no lit
 *  windows either, and fewer pixels from the next flight on. */
export type Quality = "full" | "lean" | "least";

export const EFFECTS: Record<Quality, Effects & { shadows: boolean }> = {
  full: { shadows: true, water: true, windows: true },
  lean: { shadows: false, water: false, windows: true },
  least: { shadows: false, water: false, windows: false },
};
/** The drawing buffer's pixels to a CSS pixel at `least`. */
export const LEAST_PIXEL_RATIO = 1.5;

const NEXT: Record<Quality, Quality> = {
  full: "lean",
  lean: "least",
  least: "least",
};

const FRAME_MS = 1000 / 60;
/** Low Power Mode holds a page to 30 frames a second. */
const HELD_BACK_MS = 28;
/** Frames before the flight that say which it is. */
const RESTING_FRAMES = 20;
/** Frames of the flight looked at together, and how much later than usual
 *  the middle one may be. */
const FLYING_FRAMES = 30;
const LATE = 1.6;
/** Landed, the camera moves thirty times a second and no more (`SWAY`). */
const SWAYING_MS = 32;

const middle = (gaps: readonly number[]) =>
  [...gaps].sort((a, b) => a - b)[gaps.length >> 1];

export class QualityWatch {
  quality: Quality = "full";
  /** What this phone's frames take when nothing is late, ms. */
  private usual = FRAME_MS;
  private resting: number[] = [];
  private flying: number[] = [];
  private landed: number[] | null = [];

  /** A frame while the map loads. A page kept busy by it is late now and
   *  then; one that is held back is late every time. */
  rest(gapMs: number) {
    if (this.resting.length >= RESTING_FRAMES) return;
    this.resting.push(gapMs);
    if (this.resting.length < RESTING_FRAMES) return;
    const soonest = [...this.resting].sort((a, b) => a - b);
    const early = soonest[RESTING_FRAMES / 5];
    if (early < HELD_BACK_MS) return;
    this.usual = early;
    this.quality = "lean";
  }

  /** A frame of the flight: true when it is the one that lets something
   *  go. */
  fly(gapMs: number): boolean {
    this.flying.push(gapMs);
    if (this.flying.length < FLYING_FRAMES) return false;
    const late = middle(this.flying) > this.usual * LATE;
    this.flying = [];
    if (!late || this.quality === "least") return false;
    this.quality = NEXT[this.quality];
    return true;
  }

  /** A frame of the landing and of the sway after it, true as above. The
   *  whole route is the heaviest picture of the film, so a phone that kept
   *  up in flight may not here. Once: nobody watches it for the frames. */
  land(gapMs: number): boolean {
    if (!this.landed) return false;
    this.landed.push(gapMs);
    if (this.landed.length < FLYING_FRAMES) return false;
    const usual = Math.max(this.usual, SWAYING_MS);
    const late = middle(this.landed) > usual * LATE;
    this.landed = late ? null : [];
    if (!late || this.quality === "least") return false;
    this.quality = NEXT[this.quality];
    return true;
  }
}

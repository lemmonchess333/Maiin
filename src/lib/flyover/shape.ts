/**
 * The outline the flight's timeline is drawn as: how high the run went or,
 * where it was flat, how fast it was run. Heights from 0 to 1 at even steps
 * along the run.
 */
import type { FlyoverTrack } from "@/lib/runFlyover";
import { clamp } from "./curves";
import { LINE } from "./light";
import { smoothHeights, type Stretch } from "./moments";
import { speedsOf } from "./pacing";

export interface RunShape {
  /** `rail` is a run that is flat and has no times: there is no outline. */
  kind: "elevation" | "pace" | "rail";
  /** At its start, its end and every step between. */
  heights: number[];
}

/** One step is about three pixels of the widest phone. */
export const SHAPE_STEPS = 120;
/** Less than this from its lowest point to its highest, metres, and a run
 *  was flat: what is left is mostly the phone's own error. */
const SHOWN_FROM_M = 30;
/** Paces this far from the average are the top and the foot of the shape,
 *  so one stop at a gate does not flatten the rest. */
const QUICKEST = 0.75;
const SLOWEST = 1.33;
const PACE_OVER_M = 200;

export function shapeOf(track: FlyoverTrack): RunShape {
  const { points, totalDistM, reliefM } = track;
  /** What `values` are at each step, straight between where they are known. */
  const step = (values: { distM: number; is: number }[]) => {
    let k = 0;
    return Array.from({ length: SHAPE_STEPS + 1 }, (_, i) => {
      const distM = (i / SHAPE_STEPS) * totalDistM;
      while (k + 2 < values.length && values[k + 1].distM <= distM) k++;
      const a = values[k];
      const b = values[k + 1] ?? a;
      const share = clamp((distM - a.distM) / (b.distM - a.distM || 1), 0, 1);
      return a.is + (b.is - a.is) * share;
    });
  };

  if (reliefM >= SHOWN_FROM_M) {
    const overM = Math.max(60, (2 * totalDistM) / SHAPE_STEPS);
    const heights = step(
      smoothHeights(points, overM).map(({ distM, altitude }) => ({
        distM,
        is: altitude,
      }))
    );
    const low = Math.min(...heights);
    const high = Math.max(...heights);
    return {
      kind: "elevation",
      heights: heights.map((h) => (h - low) / (high - low || 1)),
    };
  }
  const speeds = speedsOf(points, PACE_OVER_M);
  if (speeds)
    return {
      kind: "pace",
      // Quicker is higher: a pace is less the faster it is.
      heights: step(
        points.map(({ distM }, i) => ({
          distM,
          is:
            (SLOWEST - clamp(1 / speeds[i], QUICKEST, SLOWEST)) /
            (SLOWEST - QUICKEST),
        }))
      ),
    };
  return {
    kind: "rail",
    heights: Array.from({ length: SHAPE_STEPS + 1 }, () => 0.5),
  };
}

/** How high the shape is `share` of the way along the run. */
export function heightAt({ heights }: RunShape, share: number): number {
  const at = clamp(share, 0, 1) * SHAPE_STEPS;
  const i = Math.min(SHAPE_STEPS - 1, Math.floor(at));
  return heights[i] + (heights[i + 1] - heights[i]) * (at - i);
}

/** Pixels tall as it is drawn, with room at the top and the foot for the
 *  line's own width. */
export const SHAPE_TALL = 44;
const TOP = 4;
const FOOT = 42;
/** How far down from its top a height is, px. */
export const shapeY = (height: number) => FOOT - (FOOT - TOP) * height;

export const SHAPE_LABELS = {
  elevation: "Elevation",
  pace: "Pace",
  rail: null,
} as const;

/** The outline from one share of the run to another: how far along it, and
 *  how far down. */
export function outlineOf(
  shape: RunShape,
  from: number,
  to: number
): (readonly [share: number, y: number])[] {
  const shares = [from];
  for (let i = Math.floor(from * SHAPE_STEPS) + 1; i < to * SHAPE_STEPS; i++)
    shares.push(i / SHAPE_STEPS);
  shares.push(to);
  return shares.map((share) => [share, shapeY(heightAt(shape, share))]);
}

/** One colour's part of the shape. */
export interface ShapePart {
  from: number;
  to: number;
  color: string;
  /** How strongly the outline and the area under it are painted. */
  line: number;
  area: number;
}

/** What is still to come is the whole shape, faint, under what is done. */
export const SHAPE_AHEAD = { line: 0.4, area: 0.16 } as const;

/** What is done, in the line's own colours. */
export function flownParts(
  best: Stretch | null,
  totalDistM: number
): ShapePart[] {
  // Gold thinned over the dark is brown: it takes more of it than coral.
  const part = (from: number, to: number, color: string): ShapePart => ({
    from,
    to,
    color,
    line: 1,
    area: color === LINE.best ? 0.6 : 0.38,
  });
  if (!best) return [part(0, 1, LINE.trail)];
  const from = best.fromM / totalDistM;
  const to = Math.min(1, best.toM / totalDistM);
  return [
    part(0, from, LINE.trail),
    part(from, to, LINE.best),
    part(to, 1, LINE.trail),
  ].filter((p) => p.to > p.from);
}

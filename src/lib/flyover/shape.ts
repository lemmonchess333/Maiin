/**
 * The outline the flight's timeline is drawn as: how high the run went or,
 * where it was flat, how fast it was run. Heights from 0 to 1 at even steps
 * along the run.
 */
import type { FlyoverTrack } from "@/lib/runFlyover";
import { clamp } from "./curves";
import { smoothHeights } from "./moments";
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

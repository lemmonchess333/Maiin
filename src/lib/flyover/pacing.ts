/**
 * How fast each part of the run was run, against the run's average, by its
 * moving clock: a wait at a crossing is not a slow kilometre.
 */
import type { FlyoverPoint } from "@/lib/runFlyover";

/** At each point, the speed over the `overM` metres of road about it as a
 *  share of the average: 1.1 is a tenth quicker. Null for a run whose
 *  points have no times. */
export function speedsOf(
  points: readonly Pick<FlyoverPoint, "distM" | "clockMs">[],
  overM: number
): Float64Array | null {
  const last = points.length - 1;
  const ran = points[last].clockMs - points[0].clockMs;
  if (!(ran > 0)) return null;
  const average = points[last].distM / ran;
  let from = 0;
  let to = 0;
  return Float64Array.from(points, ({ distM }) => {
    while (points[from].distM < distM - overM / 2) from++;
    while (to < last && points[to].distM < distM + overM / 2) to++;
    const metres = points[to].distM - points[from].distM;
    const ms = points[to].clockMs - points[from].clockMs;
    return metres > 0 && ms > 0 ? metres / ms / average : 1;
  });
}

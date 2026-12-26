import { EXAMPLE_RUN } from "@/website/home/exampleRun";
import type { FlightPoint } from "@/website/parts/RouteFlight";

/** The app's own steps (`ROUTE_PACE_STEPS`), as shares of the run's average
 *  pace: under the first is faster, past the second is slower. Written out
 *  so the page does not load the map's code for two numbers. */
export const FASTER_BELOW = 0.92;
export const SLOWER_FROM = 1.1;

/** Seconds into the run when it reached `km`, between the film's points. */
function secondsAt(points: readonly FlightPoint[], km: number): number {
  const i = points.findIndex((point) => point.km >= km);
  if (i === -1) return points[points.length - 1].seconds;
  if (i === 0) return points[0].seconds;
  const [before, after] = [points[i - 1], points[i]];
  const share = (km - before.km) / (after.km - before.km);
  return before.seconds + share * (after.seconds - before.seconds);
}

/**
 * The kilometres of the run in the film, so the bars beside it are that
 * run's and add up to the time it finishes on. A last part of a kilometre
 * has no bar. One that ends a few metres short of 10 km still has ten.
 */
export function flightSplits(points: readonly FlightPoint[]) {
  const last = points[points.length - 1];
  const average = last.seconds / last.km;
  const [fast, usual, slow] = EXAMPLE_RUN.shades;
  // Rounded as clocks are, so the paces add up to the time beside them.
  const clock = Array.from(
    { length: Math.floor(last.km + 0.02) + 1 },
    (_, km) => Math.round(secondsAt(points, km))
  );
  return clock.slice(1).map((at, i) => {
    const paceS = at - clock[i];
    const ratio = paceS / average;
    return {
      km: i + 1,
      paceS,
      shade: ratio < FASTER_BELOW ? fast : ratio < SLOWER_FROM ? usual : slow,
    };
  });
}

import { expect, it } from "vitest";
import { ROUTE_PACE_STEPS } from "@/components/run/routePace";
import { EXAMPLE_RUN } from "@/website/home/exampleRun";
import {
  FASTER_BELOW,
  SLOWER_FROM,
  flightSplits,
} from "@/website/running/flightSplits";

/** A run at these paces, a point every `every` km, as the film has them. */
function film(paces: readonly number[], every = 0.13, end = paces.length) {
  const at = (km: number) =>
    paces.reduce(
      (sum, pace, i) => sum + pace * Math.min(1, Math.max(0, km - i)),
      0
    );
  const count = Math.ceil(end / every);
  return Array.from({ length: count + 1 }, (_, i) => {
    const km = (i / count) * end;
    return { km, seconds: at(km), paceS: 0, climbM: 0 };
  });
}

const PACES = [418, 416, 411, 467, 409, 401, 370, 412, 414, 411];

it("reads each kilometre from the film's own points", () => {
  const splits = flightSplits(film(PACES, 0.05));
  expect(splits.map((s) => s.km)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
  splits.forEach((split, i) =>
    expect(Math.abs(split.paceS - PACES[i])).toBeLessThanOrEqual(1)
  );
});

it("adds up to the time the film ends on", () => {
  const points = film(PACES);
  const total = flightSplits(points).reduce((sum, s) => sum + s.paceS, 0);
  expect(total).toBe(Math.round(points[points.length - 1].seconds));
});

it("keeps the tenth kilometre of a run a few metres short, and no part of one", () => {
  expect(flightSplits(film(PACES, 0.05, 9.99))).toHaveLength(10);
  expect(flightSplits(film(PACES, 0.05, 9.6))).toHaveLength(9);
});

it("shades a kilometre at the app's own steps, in the site's light corals", () => {
  expect(ROUTE_PACE_STEPS.map((step) => step.below)).toEqual([
    FASTER_BELOW,
    SLOWER_FROM,
    Infinity,
  ]);
  const shades = flightSplits(film(PACES, 0.01)).map((s) => s.shade);
  const [fast, usual, slow] = EXAMPLE_RUN.shades;
  expect(shades[6]).toBe(fast);
  expect(shades[3]).toBe(slow);
  expect(shades[0]).toBe(usual);
});

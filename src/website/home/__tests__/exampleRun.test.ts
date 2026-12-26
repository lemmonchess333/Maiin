/**
 * The example run under Saturday (`exampleRun.ts`), worked out by the app's
 * own code from a made-up trace: its splits, its climb and the shade each
 * stretch of the route takes. The trace is set to the told week's long run,
 * so the map, the splits and the plan name the same distance and time.
 *
 *   PRINT_RUN=1 npx vitest run <this file>    writes ../exampleRun.ts, ../art/route.svg
 *   vitest run <this file>                    fails when it would change
 */
import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { format } from "prettier";
import { expect, it } from "vitest";
import { ROUTE_PACE_STEPS, routePaceRatios } from "@/components/run/routePace";
import { calculateSplits, totalElevationGain, type GPSPoint } from "@/lib/gps";
import trace from "./exampleTrace.json";
import { longRun } from "./longRun";

const FILE = resolve(__dirname, "../exampleRun.ts");
const ROUTE = resolve(__dirname, "../art/route.svg");

/** The part of the map drawn, in metres from the route's top left corner:
 *  the frame `art/streets.webp` was drawn in. */
const FRAME = [-420, -230, 3953, 2224] as const;

/** The app's shades run from deep to pale, for a light map. On the site's
 *  dark one the deepest would be 2.8:1, so each step is drawn in a coral
 *  that stands out there: brighter for faster, 3:1 or more for all three. */
const ON_DARK = ["#FF8FA6", "#E0607C", "#9A5C6C"] as const;

/** The points a line needs to stay within 3 m of the route. */
function thinned(points: readonly number[][]): number[][] {
  const kept = [points[0]];
  for (let i = 1; i < points.length - 1; i++) {
    const [ax, ay] = kept[kept.length - 1];
    const [px, py] = points[i];
    const [bx, by] = points[i + 1];
    const base = Math.hypot(bx - ax, by - ay) || 1;
    const off = Math.abs((bx - ax) * (ay - py) - (ax - px) * (by - ay)) / base;
    if (off > 3 || Math.hypot(px - ax, py - ay) > 60) kept.push(points[i]);
  }
  kept.push(points[points.length - 1]);
  return kept;
}

/** Metres east and south of the route's top left corner, which is where
 *  `art/streets.webp` is drawn from. */
function onTheMap(points: readonly GPSPoint[]) {
  const all = trace.points.map(([lat, lon]) => ({ lat, lon }));
  const mid = all.reduce((sum, p) => sum + p.lat, 0) / all.length;
  const metre = (6_371_008.8 * Math.PI) / 180;
  const west = Math.min(...all.map((p) => p.lon));
  const north = Math.max(...all.map((p) => p.lat));
  return points.map((p) => [
    Math.round((p.lon - west) * Math.cos((mid * Math.PI) / 180) * metre),
    Math.round((north - p.lat) * metre),
  ]);
}

const onThePicture = ([x, y]: number[]) => [
  Number(((x - FRAME[0]) / FRAME[2]).toFixed(4)),
  Number(((y - FRAME[1]) / FRAME[3]).toFixed(4)),
];

it("prints the run the app would show", async () => {
  const { points, km, seconds } = longRun(trace.points);
  const at = onTheMap(points);
  const ratios = routePaceRatios(points, seconds / km);
  const shadeOf = (ratio: number | null) =>
    ROUTE_PACE_STEPS.findIndex((step) => (ratio ?? 1) < step.below);

  // One line a stretch of one shade, each starting where the last ended.
  const stretches: { shade: number; at: number[][] }[] = [];
  for (let i = 1; i < at.length; i++) {
    const shade = shadeOf(ratios[i]);
    if (stretches[stretches.length - 1]?.shade !== shade)
      stretches.push({ shade, at: [at[i - 1]] });
    stretches[stretches.length - 1].at.push(at[i]);
  }
  const line = (points: number[][]) =>
    `M${thinned(points)
      .map((p) => p.join(" "))
      .join("L")}`;
  const picture = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${FRAME.join(" ")}" fill="none" stroke-linecap="round" stroke-linejoin="round">
<path d="${line(at)}" stroke="#15151A" stroke-width="58"/>
${stretches.map((s) => `<path d="${line(s.at)}" stroke="${ON_DARK[s.shade]}" stroke-width="32"/>`).join("\n")}
</svg>
`;

  const splits = calculateSplits(points).map((split) => ({
    km: split.km,
    paceS: Math.round(split.paceSeconds),
    climb: split.elevationGain - split.elevationLoss,
    shade: ON_DARK[shadeOf(split.paceSeconds / (seconds / km))],
  }));
  const data = {
    km,
    seconds,
    paceS: Math.round(seconds / km),
    climbM: Math.round(totalElevationGain(points)),
    shades: ON_DARK,
    splits,
    // Where the run starts and ends, in shares of the picture.
    start: onThePicture(at[0]),
    end: onThePicture(at[at.length - 1]),
  };
  expect(splits).toHaveLength(km);

  const text = await format(
    `// Written by \`PRINT_RUN=1 npx vitest run src/website/home/__tests__/exampleRun.test.ts\`. Do not edit.

/** A made-up run of the told week’s long run, through the app’s own splits, climb and pace steps. The shades are the steps’ on a dark ground, fastest first. Say Example beside it. */
export const EXAMPLE_RUN = ${JSON.stringify(data)} as const;
`,
    { parser: "typescript" }
  );
  for (const [file, content] of [
    [FILE, text],
    [ROUTE, picture],
  ]) {
    if (process.env.PRINT_RUN) writeFileSync(file, content);
    expect(
      readFileSync(file, "utf8"),
      "The example run changed. Print it again (see the top of this file)."
    ).toBe(content);
  }
});

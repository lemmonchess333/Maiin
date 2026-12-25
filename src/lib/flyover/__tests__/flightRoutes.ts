/**
 * Runs of every shape for the flight's tests, as fixes a phone would keep:
 * one about every 10 m, a little off the road. Seeded, so a failure is the
 * same failure tomorrow.
 */
import type { GPSPoint } from "@/lib/gps";
import { buildFlyoverTrack } from "@/lib/runFlyover";

export type Path = [east: number, north: number][];

const LAT = 51.5;
const LON = -0.12;
const DEGREE_M = 111_195;
const DEGREE_X = DEGREE_M * Math.cos((LAT * Math.PI) / 180);

export function seeded(seed: number): () => number {
  let s = seed >>> 0;
  return () => (s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32;
}

/** Walks `metres`, heading `headingAt` degrees at each point of it. */
export function walk(metres: number, headingAt: (atM: number) => number): Path {
  const path: Path = [[0, 0]];
  let [x, y] = [0, 0];
  for (let d = 10; d <= metres; d += 10) {
    const heading = (headingAt(d) * Math.PI) / 180;
    x += 10 * Math.sin(heading);
    y += 10 * Math.cos(heading);
    path.push([x, y]);
  }
  return path;
}

export const loop = (metres: number) =>
  walk(
    metres,
    (d) =>
      (d / metres) * 360 +
      25 * Math.sin(d / 300) +
      40 * Math.sin((d / metres) * 14)
  );

const andBack = (path: Path): Path => [...path, ...path.slice(0, -1).reverse()];

/** Out along a bending road, a cone, and home the same way. */
export const outAndBack = (metres: number) =>
  andBack(
    walk(
      metres / 2,
      (d) => 35 + 28 * Math.sin(d / 420) + 12 * Math.sin(d / 130)
    )
  );

/** Laps of a 400 m track. */
export function lapsOfTrack(metres: number): Path {
  const straight = 84.39;
  const radius = 36.8;
  const bend = Math.PI * radius;
  const path: Path = [];
  for (let m = 0; m <= metres; m += 10) {
    let d = m % (2 * (straight + bend));
    if (d < straight) path.push([d - straight / 2, -radius]);
    else if ((d -= straight) < bend) {
      const a = -Math.PI / 2 + d / radius;
      path.push([straight / 2 + radius * Math.cos(a), radius * Math.sin(a)]);
    } else if ((d -= bend) < straight) path.push([straight / 2 - d, radius]);
    else {
      const a = Math.PI / 2 + (d - straight) / radius;
      path.push([-straight / 2 + radius * Math.cos(a), radius * Math.sin(a)]);
    }
  }
  return path;
}

export function fixesOf(
  path: Path,
  {
    seed = 7,
    wanderM = 2.5,
    paceAt = () => 300,
    heightAt = () => 20,
  }: {
    seed?: number;
    wanderM?: number;
    paceAt?: (atM: number) => number;
    heightAt?: (atM: number) => number;
  } = {}
): GPSPoint[] {
  const random = seeded(seed);
  let [offX, offY, ms, d] = [0, 0, 0, 0];
  return path.map(([x, y], i) => {
    offX = offX * 0.85 + (random() - 0.5) * wanderM;
    offY = offY * 0.85 + (random() - 0.5) * wanderM;
    if (i > 0) {
      const step = Math.hypot(x - path[i - 1][0], y - path[i - 1][1]);
      d += step;
      ms += step * paceAt(d);
    }
    const lat = LAT + (y + offY) / DEGREE_M;
    const lon = LON + (x + offX) / DEGREE_X;
    return {
      lat,
      lon,
      rawLat: lat,
      rawLon: lon,
      altitude: heightAt(d),
      accuracy: 5,
      speed: 3,
      timestamp: 1_760_000_000_000 + Math.round(ms),
    };
  });
}

export const trackOf = (
  path: Path,
  metres: number,
  like?: Parameters<typeof fixesOf>[1]
) => buildFlyoverTrack(fixesOf(path, like), metres * 0.3, 300, metres)!;

/** `count` runs, of six kinds in turn: three wandering, an out and back,
 *  eight hill repeats, and laps of a track. */
export function* everyShape(count: number, [fromKm, toKm]: [number, number]) {
  const random = seeded(12345);
  for (let n = 0; n < count; n++) {
    const metres = 1000 * fromKm * (toKm / fromKm) ** random();
    const from = random() * 360;
    const [long, short] = [60 + random() * 900, 40 + random() * 300];
    const [much, little] = [random() * 80, random() * 90];
    const round = (random() - 0.5) * 1100;
    const wander = (m: number) =>
      walk(
        m,
        (d) =>
          from +
          round * (d / metres) +
          much * Math.sin(d / long) +
          little * Math.sin(d / short + 1)
      );
    const shape = n % 6;
    const path =
      shape < 3
        ? wander(metres)
        : shape === 3
          ? andBack(wander(metres / 2))
          : shape === 4
            ? Array.from({ length: 4 }, () =>
                andBack(wander(metres / 8))
              ).flat()
            : lapsOfTrack(metres);
    yield {
      name: `run ${n}, shape ${shape}, ${(metres / 1000).toFixed(1)} km`,
      shape,
      metres,
      track: trackOf(path, metres, { seed: n + 1, wanderM: 6 }),
      moments: [
        { kind: "fastest" as const, distM: metres * random() },
        { kind: "summit" as const, distM: metres * random() },
      ],
    };
  }
}

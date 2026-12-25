import { describe, expect, it } from "vitest";
import type { Map as MapLibreMap } from "maplibre-gl";
import { cameraPx, DEGREE_M, pxPerMetre, type Pose } from "../framing";
import { stanceOver, SteadyGround } from "../ground";

const EYE = cameraPx(852);
const LAT = 50;
const metresEast = (lon: number) =>
  lon * DEGREE_M * Math.cos((LAT * Math.PI) / 180);

/** Going east at 200 m a second, seen from half a kilometre back. */
const way = (ms: number): Pose => ({
  lon: (200 * ms) / 1000 / metresEast(1),
  lat: LAT,
  zoom: 16,
  bearing: 90,
  pitch: 70,
});

/** Land that is as high as `ground` says this many metres east. */
const land =
  (ground: (east: number) => number) =>
  ({ lon }: { lon: number }) =>
    ground(metresEast(lon));

function mapOver(ground: (east: number) => number) {
  const state = { ground, elevation: 0, hills: true };
  const map = {
    getTerrain: () => (state.hills ? {} : null),
    getZoom: () => 16.2,
    getCameraTargetElevation: () => state.elevation,
    terrain: {
      getElevationForLngLatZoom: ({ lng }: { lng: number }) =>
        state.ground(metresEast(lng)),
    },
  } as unknown as MapLibreMap;
  return { map, state };
}

/** Every height from `from` to `to`, a frame at a time. */
function flown(
  steady: SteadyGround,
  map: MapLibreMap,
  from: number,
  to: number
) {
  const heights: number[] = [];
  for (let ms = from; ms <= to; ms += 16)
    heights.push(steady.stance(map, way, ms, ms, EYE)!.height);
  return heights;
}
const biggestStep = (heights: number[]) =>
  Math.max(...heights.slice(1).map((h, i) => Math.abs(h - heights[i])));

describe("standing over the land", () => {
  const over = (ground: (east: number) => number) =>
    stanceOver(way, land(ground), EYE);

  it("goes up a long slope with it, neither late nor early", () => {
    const { height } = over((east) => 100 + east / 10)(4_030)!;
    expect(height).toBeCloseTo(100 + 80.6, 3);
  });

  it("takes a ridge off, and keeps a mountain", () => {
    const wave = (longM: number) => (east: number) =>
      500 + 100 * Math.cos((2 * Math.PI * (east - 800)) / longM);
    expect(over(wave(100))(4_000)!.height - 500).toBeLessThan(5);
    expect(over(wave(1_200))(4_000)!.height - 500).toBeGreaterThan(80);
  });

  it("goes by what is known, and says when nothing is", () => {
    expect(over((east) => (east > 800 ? 0 : 300))(4_000)!.height).toBeCloseTo(
      300,
      6
    );
    expect(over(() => 0)(4_000)).toBeNull();
  });

  it("looks as the plan does over flat land, and up a hill", () => {
    expect(over(() => 300)(4_000)!.tilt).toBe(0);
    expect(over((east) => 1_000 + east / 2)(4_000)!.tilt).toBe(0);
  });

  it("is never in the hill it comes down, and gets there in good time", () => {
    // A steep hill's foot at 1 km, and 400 m of it behind the runner.
    const hill = (east: number) => 100 + Math.max(0, 1_000 - east) * 0.7;
    const at = over(hill);
    const tilts: number[] = [];
    for (let ms = 0; ms < 12_000; ms += 50) {
      const { height, tilt } = at(ms)!;
      const { lon, lat, zoom, pitch } = way(ms);
      const off = EYE / pxPerMetre(zoom, lat);
      const seen = ((pitch - tilt) * Math.PI) / 180;
      for (const share of [0.25, 0.5, 0.75, 1]) {
        const east = metresEast(lon) - share * off * Math.sin(seen);
        const up = height + share * off * Math.cos(seen);
        expect(up).toBeGreaterThan(hill(east) + 0.05 * off * share);
      }
      tilts.push(tilt);
    }
    expect(Math.max(...tilts)).toBeGreaterThan(15);
    // Twenty degrees a second at most, and none of it once it is past.
    expect(biggestStep(tilts)).toBeLessThan(1);
    expect(tilts.at(-1)).toBeCloseTo(0, 6);
  });
});

describe("how the camera stands", () => {
  it("is the map's own to say on the flat, and before the heights come", () => {
    const { map, state } = mapOver(() => 0);
    const steady = new SteadyGround();
    expect(steady.stance(map, way, 0, 0, EYE)).toBeNull();
    state.hills = false;
    state.ground = () => 200;
    expect(steady.stance(map, way, 0, 16, EYE)).toBeNull();
  });

  it("goes up with the country when its first heights come", () => {
    const { map, state } = mapOver(() => 0);
    const steady = new SteadyGround();
    steady.stance(map, way, 0, 0, EYE);
    state.ground = () => 200;
    steady.changed();
    expect(flown(steady, map, 0, 0)[0]).toBeCloseTo(200, 6);
  });

  it("takes over from where the map had it", () => {
    const { map, state } = mapOver(() => 200);
    state.elevation = 230;
    const heights = flown(new SteadyGround(), map, 0, 3_000);
    expect(heights[0]).toBeCloseTo(230, 6);
    expect(heights.at(-1)).toBeCloseTo(200, 0);
  });

  it("does not jump when a closer tile says otherwise", () => {
    const { map, state } = mapOver(() => 236);
    const steady = new SteadyGround();
    const before = flown(steady, map, 0, 800);
    state.ground = () => 362;
    steady.changed();
    const after = flown(steady, map, 816, 3_800);
    expect(biggestStep([...before, ...after])).toBeLessThan(4);
    expect(after.at(-1)).toBeCloseTo(362, 0);
  });

  it("does not jump when it goes to look elsewhere", () => {
    const { map } = mapOver((east) => (east < -500 ? 700 : 200));
    const steady = new SteadyGround();
    const before = flown(steady, map, 0, 800).at(-1)!;
    const above: Pose = { ...way(0), lon: -1_000 / metresEast(1), pitch: 56 };
    const seen = () => above;
    const next = steady.stance(map, seen, 816, 816, EYE)!;
    expect(Math.abs(next.height - before)).toBeLessThan(4);
    expect(steady.stance(map, seen, 4_000, 4_000, EYE)!.height).toBeCloseTo(
      700,
      0
    );
  });

  it("comes back from the ground the person left it on", () => {
    const { map, state } = mapOver(() => 400);
    const steady = new SteadyGround();
    flown(steady, map, 0, 400);
    steady.letGo();
    state.elevation = 150;
    const back = flown(steady, map, 2_000, 5_000);
    expect(back[0]).toBeCloseTo(150, 6);
    expect(biggestStep(back)).toBeLessThan(8);
    expect(back.at(-1)).toBeCloseTo(400, 0);
  });

  it("goes with the clock, wherever that is put", () => {
    const { map } = mapOver((east) => 100 + east / 10);
    const steady = new SteadyGround();
    steady.stance(map, way, 2_000, 0, EYE);
    // The runner is somewhere else at once, and so is the camera.
    expect(steady.stance(map, way, 9_000, 16, EYE)!.height).toBeCloseTo(280, 0);
  });

  it("carries nothing over to a new picture", () => {
    const { map, state } = mapOver(() => 400);
    const steady = new SteadyGround();
    flown(steady, map, 0, 400);
    steady.cut();
    steady.changed();
    state.elevation = 400;
    state.ground = () => 100;
    expect(steady.stance(map, way, 0, 416, EYE)!.height).toBeCloseTo(100, 6);
  });
});

import { describe, expect, it } from "vitest";
import {
  HILLS_TALLER,
  between,
  cameraPx,
  fitWhole,
  frameFor,
  onScreen,
  outline,
  paddingFor,
  pxPerMetre,
  zoomFor,
  type Fit,
  type FlightFrame,
  type Place,
  type Pose,
} from "../framing";
import { TERRAIN_EXAGGERATION } from "@/lib/basemap";
import { seeded } from "./flightRoutes";

const PHONE = frameFor(393, 852, { headPx: 103, footPx: 180 });
const SMALL = frameFor(320, 568, { headPx: 95, footPx: 180 });

/** What of the screen a route takes at a fit: pixels from the look point. */
function taken(
  places: readonly Place[],
  fit: Fit,
  bearing: number,
  frame: FlightFrame,
  pitch = 56
) {
  const spots = places.map(([east, north]) =>
    onScreen(east - fit.east, north - fit.north, {
      bearing,
      pitch,
      pxM: fit.pxM,
      cameraPx: cameraPx(frame.height),
    })!
  );
  expect(spots).not.toContain(null);
  const [right, up] = [spots.map((s) => s.right), spots.map((s) => s.up)];
  return {
    left: Math.min(...right),
    right: Math.max(...right),
    low: Math.min(...up),
    high: Math.max(...up),
  };
}
/** The free part of the screen, in the same terms. */
const free = (frame: FlightFrame) => ({
  side: frame.width / 2 - 36,
  up: frame.anchor - frame.top - 40,
  // Clear of the shade the words at the foot stand on.
  down:
    frame.height -
    frame.bottom -
    frame.anchor -
    Math.min(50, 0.17 * (frame.height - frame.bottom - frame.top)),
});

describe("the part of the screen the words leave free", () => {
  it("looks two thirds of the way down it", () => {
    expect(PHONE.top).toBe(115);
    expect(PHONE.anchor).toBeCloseTo(115 + 0.667 * (852 - 115 - 180), 6);
    const { top, bottom } = paddingFor(PHONE);
    // MapLibre looks at the middle of what its padding leaves.
    expect((top + (852 - bottom)) / 2).toBeCloseTo(PHONE.anchor, 6);
  });

  it("keeps some picture whatever size the text is", () => {
    const large = frameFor(320, 568, { headPx: 400, footPx: 500 });
    expect(large.height - large.top - large.bottom).toBeGreaterThan(80);
  });
});

it("stands the hills as tall as the map draws them", () => {
  expect(HILLS_TALLER).toBe(TERRAIN_EXAGGERATION);
});

describe("the closest view of the whole route", () => {
  const routes: Record<string, Place[]> = {
    "round a park": Array.from({ length: 40 }, (_, i): Place => {
      const turn = (i / 40) * 2 * Math.PI;
      return [1_500 * Math.cos(turn), 900 * Math.sin(turn)];
    }),
    "one straight road, away": [
      [0, 0],
      [0, 1_223],
    ],
    "one straight road, across": [
      [0, 0],
      [8_000, 0],
    ],
    "a marathon": [
      [0, 0],
      [9_000, 3_000],
      [14_000, -6_000],
      [2_000, -9_000],
    ],
  };

  for (const [name, places] of Object.entries(routes))
    it(`has all of it, and could stand no closer: ${name}`, () => {
      for (const frame of [PHONE, SMALL])
        for (const bearing of [0, 75, 200]) {
          const fit = fitWhole(places, bearing, 56, frame, 0);
          const box = taken(places, fit, bearing, frame);
          const { side, up, down } = free(frame);
          expect(box.right).toBeLessThan(side + 0.5);
          expect(box.left).toBeGreaterThan(-side - 0.5);
          expect(box.high).toBeLessThan(up + 0.5);
          expect(box.low).toBeGreaterThan(-down - 0.5);
          // From edge to edge one way, and in the middle the other.
          const wide = box.right - box.left > 2 * side - 1;
          const tall = box.high - box.low > up + down - 1;
          expect(wide || tall).toBe(true);
          expect(Math.abs(box.high - up + down + box.low)).toBeLessThan(1.5);
        }
    });

  it("has the top of a hill in it, and not only the ground under it", () => {
    const tall = 900;
    const hill: Place[] = [
      [0, 0, -tall / 2],
      [1_200, 2_600, tall / 2],
      [-900, 3_000, 0],
    ];
    for (const pitch of [62, 68]) {
      const fit = fitWhole(hill, 0, pitch, PHONE, 0);
      const { side, up, down } = free(PHONE);
      const lean = Math.tan((pitch * Math.PI) / 180);
      // Where the ground behind it would be seen in the same place.
      const box = taken(
        hill.map(([east, north, over = 0]): Place => [
          east,
          north + over * lean,
        ]),
        fit,
        0,
        PHONE,
        pitch
      );
      expect(box.high).toBeLessThan(up + 0.5);
      expect(box.low).toBeGreaterThan(-down - 0.5);
      expect(Math.max(box.right, -box.left)).toBeLessThan(side + 0.5);
      const flat = fitWhole(
        hill.map(([east, north]): Place => [east, north]),
        0,
        pitch,
        PHONE,
        0
      );
      expect(fit.pxM).not.toBeCloseTo(flat.pxM, 2);
    }
  });

  it("holds it there as it sways", () => {
    const random = seeded(4);
    for (let i = 0; i < 60; i++) {
      const wide = 10 ** (2.2 + 2 * random());
      const places = outline(
        Array.from({ length: 30 }, (): Place => [
          (random() - 0.5) * wide,
          (random() - 0.5) * wide * random(),
        ])
      );
      const bearing = random() * 360;
      const fit = fitWhole(places, bearing, 56, PHONE, 12);
      const { side, up, down } = free(PHONE);
      for (const sway of [-12, -6, 0, 6, 12]) {
        const box = taken(places, fit, bearing + sway, PHONE);
        expect(box.right).toBeLessThan(side + 2);
        expect(box.left).toBeGreaterThan(-side - 2);
        expect(box.high).toBeLessThan(up + 2);
        expect(box.low).toBeGreaterThan(-down - 2);
      }
      // Not a line on the horizon: it has a good part of the room there is.
      const box = taken(places, fit, bearing, PHONE);
      const share = Math.max(
        (box.right - box.left) / (2 * side),
        (box.high - box.low) / (up + down)
      );
      if (fit.pxM < 3.1) expect(share).toBeGreaterThan(0.6);
    }
  });

  it("comes no closer to a lap of a garden than there is map to see", () => {
    const fit = fitWhole(
      [
        [0, 0],
        [30, 40],
      ],
      0,
      56,
      PHONE,
      12
    );
    expect(fit.pxM).toBeCloseTo(3.2, 6);
    const box = taken(
      [
        [0, 0],
        [30, 40],
      ],
      fit,
      0,
      PHONE
    );
    expect(Math.abs(box.left + box.right)).toBeLessThan(20);
  });
});

describe("a route's outline", () => {
  it("is its outermost points, and only those", () => {
    const square: Place[] = [
      [0, 0],
      [10, 0],
      [10, 10],
      [0, 10],
    ];
    const inside: Place[] = [
      [5, 5],
      [2, 7],
      [5, 0],
    ];
    expect(new Set(outline([...square, ...inside]).map(String))).toEqual(
      new Set(square.map(String))
    );
  });

  it("is there for a run that went nowhere sideways", () => {
    expect(
      outline([
        [0, 0],
        [0, 5],
        [0, 9],
      ])
        .map(String)
        .sort()
    ).toEqual(["0,0", "0,9"]);
  });
});

describe("one view on its way to another", () => {
  const from: Pose = { lon: 0, lat: 0, zoom: 12, bearing: 0, pitch: 56 };
  const to: Pose = { lon: 1, lat: 2, zoom: 16, bearing: 40, pitch: 70 };

  it("is each of them at its ends", () => {
    expect(between(from, to, 0)).toEqual(from);
    const there = between(from, to, 1);
    for (const key of Object.keys(to) as (keyof Pose)[])
      expect(there[key]).toBeCloseTo(to[key], 9);
  });

  it("rises evenly, with every place crossing the screen in a line", () => {
    // Where the one still place of the move is on the screen, at each step.
    const steps = [0.1, 0.35, 0.5, 0.8].map((t) => between(from, to, t));
    expect(steps.map((s) => s.zoom)).toEqual([12.4, 13.4, 14, 15.2]);
    const still = 16 / 15;
    for (const s of steps) {
      const left = (still - s.lon) * 2 ** s.zoom;
      expect(left).toBeCloseTo(still * 2 ** 12, 3);
    }
  });

  it("goes straight across between two views as far off", () => {
    expect(between(from, { ...to, zoom: 12 }, 0.25).lon).toBeCloseTo(0.25, 9);
  });
});

it("turns pixels to a metre into a zoom and back", () => {
  expect(zoomFor(pxPerMetre(15.3, 51.5), 51.5)).toBeCloseTo(15.3, 9);
});

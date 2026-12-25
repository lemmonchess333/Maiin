import { describe, expect, it, vi } from "vitest";

vi.mock("maplibre-gl", () => ({ now: () => 0 }));

import { postStrengths } from "../ribbonPosts";

const post = (distM: number, best = false) => ({
  distM,
  text: String(distM / 1_000),
  best,
  rests: distM % 2_000 === 0,
});
const FIVE = [1_000, 2_000, 3_000, 4_000, 5_000].map((d) => post(d));
/** In a row up the screen, well apart. */
const APART = FIVE.map((_, i) => ({ x: 0, y: i * 100 }));
const none = FIVE.map(() => 0);

describe("which posts stand", () => {
  it("are those passed, and the next one, faintly", () => {
    expect(postStrengths(FIVE, 2_300, APART, none)).toEqual([1, 1, 0.45, 0, 0]);
    expect(postStrengths(FIVE, 0, APART, none)).toEqual([0.45, 0, 0, 0, 0]);
    expect(postStrengths(FIVE, 5_000, APART, none)).toEqual([1, 1, 1, 1, 1]);
  });

  it("leave out the one further back where two are in each other's way", () => {
    // Out and home the same way: the fourth stands where the first does.
    const places = [...APART];
    places[3] = { x: 20, y: 10 };
    expect(postStrengths(FIVE, 5_000, places, none)).toEqual([0, 1, 1, 1, 1]);
    // Before it is reached it is the first that is there.
    expect(postStrengths(FIVE, 2_300, places, none)[0]).toBe(1);
  });

  it("always keep the fastest kilometre's", () => {
    const posts = FIVE.map((p, i) => (i === 0 ? { ...p, best: true } : p));
    const places = [...APART];
    places[3] = { x: 20, y: 10 };
    expect(postStrengths(posts, 5_000, places, none)).toEqual([1, 1, 1, 0, 1]);
  });

  it("do not blink where two are only just apart", () => {
    const places = [...APART];
    places[3] = { x: 38, y: 0 };
    // Standing, it stays at 38 px; gone, it waits for more room.
    expect(postStrengths(FIVE, 5_000, places, [1, 1, 1, 1, 1])[0]).toBe(1);
    expect(postStrengths(FIVE, 5_000, places, [0, 1, 1, 1, 1])[0]).toBe(0);
  });

  it("are fewer over the whole route, and further apart", () => {
    const over = (places: typeof APART) =>
      postStrengths(FIVE, 5_000, places, none, null, true);
    expect(over(APART)).toEqual([0, 1, 0, 1, 0]);
    // Room enough in flight, and a clutter where the route is the picture.
    const closer = FIVE.map((_, i) => ({ x: 0, y: i * 25 }));
    expect(over(closer)).toEqual([0, 0, 0, 1, 0]);
  });

  it("leave out a number the runner stands on", () => {
    const runner = { x: 5, y: 200 - 37 };
    const all = [1, 1, 1, 1, 1];
    expect(postStrengths(FIVE, 5_000, APART, all, runner)).toEqual([
      1, 1, 0, 1, 1,
    ]);
    // At the foot of its post they are only passing it.
    expect(postStrengths(FIVE, 5_000, APART, all, { x: 0, y: 200 })[2]).toBe(1);
  });

  it("take no room behind the camera", () => {
    const places = APART.map((p, i) => (i === 3 ? null : p));
    places[0] = { x: 0, y: 300 };
    expect(postStrengths(FIVE, 5_000, places, none)[0]).toBe(1);
  });
});

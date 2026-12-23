// @vitest-environment jsdom: a run flown once is remembered in local storage.
import { beforeEach, describe, expect, it } from "vitest";
import {
  FINISH_FLIGHT_FRESH_MS,
  FINISH_FLIGHT_MIN_M,
  markFlown,
  opensOnFlight,
  routeCarriesFlight,
  type FinishFlightFacts,
} from "../finishFlight";

const NOW = 1_800_000_000_000;

const run = (over: Partial<FinishFlightFacts> = {}): FinishFlightFacts => ({
  finishedAt: NOW - 500,
  now: NOW,
  saved: false,
  outdoorGps: true,
  distanceM: 5_000,
  isOnline: true,
  reducedMotion: false,
  visible: true,
  ...over,
});

beforeEach(() => sessionStorage.clear());

describe("opensOnFlight", () => {
  it("opens on the flight straight from an outdoor run", () => {
    expect(opensOnFlight(run())).toBe(true);
  });

  it.each<[string, Partial<FinishFlightFacts>]>([
    ["a run saved already", { saved: true }],
    ["a treadmill run", { outdoorGps: false }],
    ["a short run", { distanceM: FINISH_FLIGHT_MIN_M - 1 }],
    ["no signal", { isOnline: false }],
    ["Reduce Motion", { reducedMotion: true }],
    ["a phone in a pocket", { visible: false }],
    ["a run with no finish time", { finishedAt: undefined }],
    ["a run come back to later", { finishedAt: NOW - FINISH_FLIGHT_FRESH_MS }],
    ["a finish the clock puts ahead of now", { finishedAt: NOW + 5_000 }],
  ])("opens on the finish for %s", (_, over) => {
    expect(opensOnFlight(run(over))).toBe(false);
  });

  it("flies a run once, and the next run again", () => {
    markFlown(NOW - 500);
    expect(opensOnFlight(run())).toBe(false);
    expect(opensOnFlight(run({ finishedAt: NOW - 100 }))).toBe(true);
  });
});

describe("routeCarriesFlight", () => {
  /** `n` points north, about 111 m apart. */
  const north = (n: number, breakAt = -1) =>
    Array.from({ length: n }, (_, i) => ({
      lat: 51.5 + i * 0.001,
      lon: -0.1,
      ...(i === breakAt ? { breakBefore: true } : {}),
    }));

  it("flies a route that lost only its private ends", () => {
    expect(routeCarriesFlight(north(36), 5_000)).toBe(true);
  });

  it("leaves out a route that is mostly private, or has no line", () => {
    expect(routeCarriesFlight(north(20), 5_000)).toBe(false);
    expect(routeCarriesFlight(north(1), 5_000)).toBe(false);
    expect(routeCarriesFlight([], 0)).toBe(false);
  });

  it("does not count the jump over a private middle", () => {
    expect(routeCarriesFlight(north(2, 1), 100)).toBe(false);
  });
});

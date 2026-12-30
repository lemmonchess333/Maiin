import { act, cleanup, render } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { GPSPoint } from "@/lib/gps";

/* Finding GPS on the run's own map (§14bc): the circle is the phone's real
   accuracy, and the first point takes over on the same map. */
const state = vi.hoisted(() => ({
  reduced: true,
  maps: 0,
  load: [] as (() => void)[],
  jumps: [] as Record<string, unknown>[],
  eases: [] as Record<string, unknown>[],
  place: vi.fn(),
  markers: [] as { el: HTMLElement; on: boolean }[],
}));
vi.mock("@/hooks/useReducedMotion", () => ({
  useReducedMotion: () => state.reduced,
}));
vi.mock("maplibre-gl", () => ({
  setWorkerUrl: vi.fn(),
  AttributionControl: class {},
  Map: class {
    painter = {};
    sources: Record<string, unknown> = {};
    constructor() {
      state.maps += 1;
    }
    on(event: string, fn: () => void) {
      if (event === "load") state.load.push(fn);
      return this;
    }
    once(event: string, fn: () => void) {
      return this.on(event, fn);
    }
    off() {
      return this;
    }
    addControl() {
      return this;
    }
    addSource(name: string) {
      this.sources[name] = {
        setData: name === "place" ? state.place : vi.fn(),
      };
    }
    getSource(name: string) {
      return this.sources[name];
    }
    addLayer() {}
    getLayer() {}
    setLayoutProperty() {}
    loaded() {
      return true;
    }
    isStyleLoaded() {
      return true;
    }
    jumpTo(view: Record<string, unknown>) {
      state.jumps.push(view);
    }
    easeTo(view: Record<string, unknown>) {
      state.eases.push(view);
    }
    fitBounds() {}
    remove() {}
  },
  Marker: class {
    at: { el: HTMLElement; on: boolean };
    constructor({ element }: { element: HTMLElement }) {
      this.at = { el: element, on: false };
      state.markers.push(this.at);
    }
    setLngLat() {
      return this;
    }
    setRotation() {
      return this;
    }
    getElement() {
      return this.at.el;
    }
    addTo() {
      this.at.on = true;
      return this;
    }
    remove() {
      this.at.on = false;
    }
  },
}));
import RunMap from "../RunMap";

const HERE = { lat: 51.5, lon: -0.1 };
const point: GPSPoint = {
  ...HERE,
  rawLat: HERE.lat,
  rawLon: HERE.lon,
  altitude: 10,
  accuracy: 12,
  speed: 0,
  timestamp: 1,
};
const map = (over: Partial<Parameters<typeof RunMap>[0]> = {}) => (
  <RunMap
    points={[]}
    currentPoint={null}
    interactive
    liveControls
    controls={false}
    coveredBottom={400}
    {...over}
  />
);
/** The circle's height on the ground, in metres, as last drawn. */
const drawn = () => {
  const [feature] = state.place.mock.calls.at(-1)![0].features;
  if (!feature) return 0;
  const lats = feature.geometry.coordinates[0].map((c: number[]) => c[1]);
  return ((Math.max(...lats) - Math.min(...lats)) * 111_320) / 2;
};

beforeEach(() => {
  state.reduced = true;
  state.maps = 0;
  state.load = [];
  state.jumps = [];
  state.eases = [];
  state.markers = [];
  state.place.mockClear();
});
afterEach(cleanup);

it("draws the circle at the phone's own accuracy, and again as that changes", () => {
  const { rerender } = render(map({ place: { ...HERE, accuracy: 45 } }));
  act(() => state.load.forEach((fn) => fn()));
  expect(drawn()).toBeCloseTo(45, 0);
  rerender(map({ place: { ...HERE, accuracy: 26 } }));
  expect(drawn()).toBeCloseTo(26, 0);
});

it("jumps to the first place, and only moves the map from there", () => {
  const { rerender } = render(map({ openAt: { lat: 53, lon: -2 } }));
  act(() => state.load.forEach((fn) => fn()));
  rerender(
    map({ openAt: { lat: 53, lon: -2 }, place: { ...HERE, accuracy: 300 } })
  );
  expect(state.jumps).toHaveLength(1);
  expect(state.jumps[0]).toMatchObject({
    center: [HERE.lon, HERE.lat],
    // In the middle of what the sheet leaves.
    padding: { bottom: 400 },
  });
  const far = state.jumps[0].zoom as number;
  rerender(map({ place: { ...HERE, accuracy: 40 } }));
  expect(state.jumps).toHaveLength(1);
  // A rough place is seen whole; a good one comes closer.
  expect(state.eases.at(-1)!.zoom as number).toBeGreaterThan(far);
});

it("hands over to the run's first point on the same map: the circle closes and the dot pulses once", () => {
  state.reduced = false;
  const { rerender } = render(map({ place: { ...HERE, accuracy: 40 } }));
  act(() => state.load.forEach((fn) => fn()));
  const placeMark = state.markers.at(-1)!;
  expect(placeMark.el).toHaveClass("gps-place");
  rerender(
    map({ points: [point], pointsVersion: 1, currentPoint: point, place: null })
  );
  expect(state.maps).toBe(1);
  expect(placeMark.on).toBe(false);
  const pulses = () =>
    state.markers.flatMap((m) => [...m.el.querySelectorAll(".gps-found")]);
  expect(pulses()).toHaveLength(1);
  expect(state.eases.at(-1)).toMatchObject({ zoom: 16 });
});

it("under Reduce Motion the circle goes at once and nothing pulses", () => {
  const { rerender } = render(map({ place: { ...HERE, accuracy: 40 } }));
  act(() => state.load.forEach((fn) => fn()));
  rerender(
    map({ points: [point], pointsVersion: 1, currentPoint: point, place: null })
  );
  expect(drawn()).toBe(0);
  expect(state.markers.some((m) => m.el.querySelector(".gps-found"))).toBe(
    false
  );
});

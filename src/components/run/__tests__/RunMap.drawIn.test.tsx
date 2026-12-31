/**
 * The finish screen's route draws itself in (owner, 29 November 2026):
 * once the map has loaded, its line is hidden and the same line, in an SVG
 * in the same place, is uncovered from start to end by one dash; each
 * lap's marker pops in as the line reaches it, and the finish dot at the
 * end. Then the map's own line shows again. Never under Reduce Motion, and
 * a hand on the map ends it at once.
 */
import { act, cleanup, fireEvent, render } from "@testing-library/react";
import { afterAll, afterEach, beforeAll, expect, it, vi } from "vitest";
import type { GPSPoint } from "@/lib/gps";
import { THEME } from "@/lib/theme";

const state = vi.hoisted(() => ({
  reduce: false,
  load: [] as (() => void)[],
  handlers: {} as Record<string, ((e: unknown) => void)[]>,
  once: {} as Record<string, (() => void)[]>,
  opacity: {} as Record<string, number>,
  markers: [] as HTMLElement[],
}));
vi.mock("@/hooks/useReducedMotion", () => ({
  useReducedMotion: () => state.reduce,
}));
vi.mock("maplibre-gl", () => ({
  setWorkerUrl: vi.fn(),
  AttributionControl: class {},
  Map: class {
    painter = {};
    container: HTMLElement;
    constructor(options: { container: HTMLElement }) {
      this.container = options.container;
    }
    on(event: string, fn: (e: unknown) => void) {
      if (event === "load") state.load.push(fn as () => void);
      (state.handlers[event] ??= []).push(fn);
      return this;
    }
    once(event: string, fn: () => void) {
      (state.once[event] ??= []).push(fn);
      return this;
    }
    off() {
      return this;
    }
    addControl() {
      return this;
    }
    addSource() {}
    getSource() {
      return { setData: vi.fn() };
    }
    addLayer() {}
    getLayer(id: string) {
      return ["route-casing", "route-line", "pace-segments-line"].includes(id)
        ? { id }
        : undefined;
    }
    setPaintProperty(id: string, property: string, value: number) {
      if (property === "line-opacity") state.opacity[id] = value;
    }
    setLayoutProperty() {}
    loaded() {
      return false;
    }
    fitBounds() {}
    // 1 px a thousandth of a degree east.
    project([lon, lat]: [number, number]) {
      return { x: lon * 1000, y: 100 - lat };
    }
    remove() {}
  },
  Marker: class {
    element?: HTMLElement;
    constructor(options?: { element?: HTMLElement }) {
      this.element = options?.element;
      if (options?.element) state.markers.push(options.element);
    }
    setLngLat() {
      return this;
    }
    // As the map does, the marker goes into the map's own box.
    addTo(map: { container: HTMLElement }) {
      if (this.element) map.container.appendChild(this.element);
      return this;
    }
    remove() {}
  },
}));
import RunMap from "../RunMap";

/** About 3.4 km due east at an even 5:00 /km, a fix every ~70 m. */
const route: GPSPoint[] = Array.from({ length: 50 }, (_, i) => ({
  lat: 0,
  lon: i * 0.000628,
  rawLat: 0,
  rawLon: i * 0.000628,
  timestamp: 1_700_000_000_000 + i * 21_000,
  altitude: 10,
  accuracy: 5,
  speed: 3,
}));

const box = { clientWidth: 390, clientHeight: 320 };
const saved = {
  w: Object.getOwnPropertyDescriptor(HTMLElement.prototype, "clientWidth"),
  h: Object.getOwnPropertyDescriptor(HTMLElement.prototype, "clientHeight"),
};
beforeAll(() => {
  // jsdom lays nothing out; the map's box is a phone's band.
  Object.defineProperty(HTMLElement.prototype, "clientWidth", {
    configurable: true,
    get: () => box.clientWidth,
  });
  Object.defineProperty(HTMLElement.prototype, "clientHeight", {
    configurable: true,
    get: () => box.clientHeight,
  });
});
afterAll(() => {
  if (saved.w)
    Object.defineProperty(HTMLElement.prototype, "clientWidth", saved.w);
  if (saved.h)
    Object.defineProperty(HTMLElement.prototype, "clientHeight", saved.h);
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  state.reduce = false;
  state.load = [];
  state.handlers = {};
  state.once = {};
  state.opacity = {};
  state.markers = [];
});

function renderFinish(drawIn = true) {
  const view = render(
    <RunMap
      points={route}
      currentPoint={null}
      distanceMarkers
      paceColored
      avgPaceSecPerKm={300}
      drawIn={drawIn}
    />
  );
  act(() => state.load.forEach((fn) => fn()));
  return view;
}

const overlay = () => document.querySelector("svg[data-route-draw-in]");
const lapMarkers = () =>
  state.markers.filter((el) => /^\d+$/.test(el.textContent ?? ""));
/** The drawn part of a marker: the box the map moves holds it. */
const drawn = (el: HTMLElement) => el.firstElementChild as HTMLElement;

it("hides the map's line and draws the route in its place, uncovered by one dash", () => {
  renderFinish();
  expect(state.opacity).toEqual({
    "route-casing": 0,
    "route-line": 0,
    "pace-segments-line": 0,
  });
  const svg = overlay();
  expect(svg).not.toBeNull();
  const masks = svg!.querySelectorAll("mask path");
  expect(masks).toHaveLength(1);
  const dash = masks[0] as SVGPathElement;
  expect(dash).toHaveClass("ds-route-draw");
  // The dash starts a whole route's length along: nothing is drawn yet.
  const length = Number(dash.style.strokeDashoffset);
  expect(length).toBeGreaterThan(30);
  expect(dash.style.strokeDasharray).toBe(`${length} ${length}`);
  // The line under it is the run's coral, an even run at its average.
  const strokes = [...svg!.querySelectorAll("g[mask] path")].map((p) =>
    p.getAttribute("stroke")
  );
  expect(strokes).toContain(THEME.running);
});

it("pops each lap's marker in as the line reaches it, and the finish dot at the end", () => {
  renderFinish();
  const laps = lapMarkers();
  expect(laps.map((el) => el.textContent)).toEqual(["1", "2", "3"]);
  const delays = laps.map((el) => parseInt(drawn(el).style.animationDelay));
  for (const el of laps) expect(drawn(el)).toHaveClass("ds-route-marker");
  // An even run: a third of the way, two thirds, and nearly the end.
  expect(delays[0]).toBeGreaterThan(250);
  expect(delays[0]).toBeLessThan(330);
  expect(delays[1]).toBeGreaterThan(delays[0]);
  expect(delays[2]).toBeGreaterThan(delays[1]);
  expect(delays[2]).toBeLessThanOrEqual(1000);
  const finish = state.markers.at(-1)!;
  expect(drawn(finish).style.animationDelay).toBe("1000ms");
});

it("shows the map's own line again when the draw ends, and then takes the SVG away", () => {
  renderFinish();
  const dash = overlay()!.querySelector("mask path")!;
  fireEvent.animationEnd(dash);
  expect(state.opacity).toEqual({
    "route-casing": 0.28,
    "route-line": 0.95,
    "pace-segments-line": 0.95,
  });
  // The SVG stays until the map has drawn its line.
  expect(overlay()).not.toBeNull();
  act(() => state.once.render?.forEach((fn) => fn()));
  expect(overlay()).toBeNull();
});

it("ends the draw at once when a hand moves the map, and shows every marker", () => {
  renderFinish();
  act(() =>
    state.handlers.movestart?.forEach((fn) =>
      fn({ originalEvent: new Event("touchstart") })
    )
  );
  expect(overlay()).toBeNull();
  expect(state.opacity["pace-segments-line"]).toBe(0.95);
  for (const el of lapMarkers()) expect(drawn(el).style.animation).toBe("none");
});

it("is not cut short by the map moving itself", () => {
  renderFinish();
  act(() => state.handlers.movestart?.forEach((fn) => fn({})));
  expect(overlay()).not.toBeNull();
});

it("shows the map's line if the animation's end never comes", () => {
  vi.useFakeTimers();
  renderFinish();
  act(() => {
    vi.advanceTimersByTime(1700);
  });
  expect(state.opacity["route-line"]).toBe(0.95);
  act(() => {
    vi.advanceTimersByTime(300);
  });
  expect(overlay()).toBeNull();
});

it("draws nothing in under Reduce Motion: the route and its markers are just there", () => {
  state.reduce = true;
  renderFinish();
  expect(overlay()).toBeNull();
  expect(state.opacity).toEqual({});
  for (const el of state.markers)
    expect(drawn(el)).not.toHaveClass("ds-route-marker");
});

it("leaves every other map as it was", () => {
  renderFinish(false);
  expect(overlay()).toBeNull();
  expect(state.opacity).toEqual({});
  expect(lapMarkers().map((el) => el.textContent)).toEqual(["1", "2", "3"]);
});

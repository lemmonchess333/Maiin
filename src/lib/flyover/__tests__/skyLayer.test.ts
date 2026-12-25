// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

const clock = vi.hoisted(() => ({ ms: 5_000 }));
vi.mock("maplibre-gl", () => ({ now: () => clock.ms }));
const warn = vi.hoisted(() => vi.fn());
vi.mock("@/lib/logger", () => ({ logger: { warn } }));

import { LIGHTS, type FlightLight } from "../light";
import { SkyLayer } from "../skyLayer";

const light: FlightLight = {
  ...LIGHTS.dusk,
  name: "dusk",
  sun: { azimuth: 262, altitude: -1 },
};

type Call = [name: string, ...args: unknown[]];
/** A WebGL2 that writes down what it was asked. A uniform's location is its
 *  name, and each program is a number. */
function recordingGl(over: Record<string, unknown> = {}) {
  const calls: Call[] = [];
  let made = 0;
  const state: Record<string, unknown> = {
    drawingBufferWidth: 786,
    drawingBufferHeight: 1704,
    ...over,
  };
  const gl = new Proxy(state, {
    get(target, key: string) {
      if (key in target) return target[key];
      if (/^[A-Z0-9_]+$/.test(key)) return key;
      return (...args: unknown[]) => {
        calls.push([key, ...args]);
        if (key === "getUniformLocation") return args[1];
        if (key.startsWith("getShaderP") || key.startsWith("getProgramP"))
          return true;
        if (key === "createProgram") return ++made;
        if (key.startsWith("create")) return { made: key };
        return undefined;
      };
    },
  }) as unknown as WebGL2RenderingContext;
  return { gl, calls };
}

const MIDDLE = { lng: -0.1, lat: 51.5 };
function onMap({ still = false, pitch = 70, hills = false } = {}) {
  const card = recordingGl();
  const view = { pitch, hills, middle: { ...MIDDLE } };
  const theirs = { program: "buildings", at: (name: string) => name };
  const sky = new SkyLayer(light, {
    still,
    city: () => [theirs as never],
  });
  const map = {
    getCenter: () => view.middle,
    getCanvas: () => ({ clientHeight: 852 }),
    getZoom: () => 15.6,
    getBearing: () => 262,
    getPitch: () => view.pitch,
    getTerrain: () => (view.hills ? {} : null),
    getCenterElevation: () => (view.hills ? 400 : 0),
  };
  const projectionMatrix = Array.from({ length: 16 }, () => 0);
  const args = { fov: (50 * Math.PI) / 180, projectionMatrix } as never;
  sky.onAdd(map as never, card.gl);
  const haze = sky.haze();
  /** One frame, and what the graphics card was asked for in it. */
  const frame = () => {
    card.calls.length = 0;
    sky.prerender(card.gl, args);
    const ground = [...card.calls];
    card.calls.length = 0;
    sky.render(card.gl);
    const above = [...card.calls];
    card.calls.length = 0;
    haze.render(card.gl, args);
    return { ground, above, haze: [...card.calls] };
  };
  return { sky, view, frame, card, map };
}

const value = (calls: Call[], uniform: string) =>
  calls.find(([name, at]) => name.startsWith("uniform") && at === uniform)?.[2];
const draws = (calls: Call[]) =>
  calls.filter(([name]) => name === "drawArrays").length;

describe("SkyLayer", () => {
  beforeEach(() => {
    clock.ms = 5_000;
    warn.mockClear();
  });

  it("lights the city before the city is drawn, and the sky and haze with it", () => {
    const { frame } = onMap();
    const { ground, above, haze } = frame();
    expect(ground).toContainEqual(["useProgram", "buildings"]);
    for (const one of [
      "t_haze",
      "t_hazeLeft",
      "t_hazeRight",
      "t_glow",
      "t_horizon",
      "t_far",
    ]) {
      expect(value(ground, one), one).toBeDefined();
      expect(value(above, one), one).toEqual(value(ground, one));
      expect(value(haze, one), one).toEqual(value(ground, one));
    }
  });

  it("holds the sky behind everything, and draws no more of it than shows", () => {
    const { frame } = onMap();
    const { above } = frame();
    expect(above).toContainEqual(["depthRange", 1, 1]);
    expect(above).toContainEqual(["depthMask", false]);
    const band = above.find(([, at]) => at === "u_band") as Call;
    const horizon = value(above, "t_horizon") as number;
    expect(horizon).toBeGreaterThan(0.6);
    expect(band[2]).toBeGreaterThan(horizon - 0.05);
    expect(band[3]).toBe(1);
  });

  it("draws neither where no horizon can be seen", () => {
    const { frame } = onMap({ pitch: 20 });
    const { above, haze } = frame();
    expect(draws(above)).toBe(0);
    expect(draws(haze)).toBe(0);
  });

  it("leaves the haze over hills to the hills, and has no waves there", () => {
    const { frame, view } = onMap();
    expect(value(frame().ground, "t_water")).toBe(1);
    view.hills = true;
    const over = frame();
    expect(draws(over.haze)).toBe(0);
    expect(draws(over.above)).toBe(1);
    expect(value(over.ground, "t_water")).toBe(0);
  });

  it("drops what the phone cannot carry", () => {
    const { frame, sky } = onMap();
    sky.effects = { water: false, windows: false };
    const { ground } = frame();
    expect(value(ground, "t_water")).toBe(0);
    expect(value(ground, "t_windows")).toBe(0);
  });

  it("moves the water by the map's clock, which a film freezes", () => {
    const moving = onMap();
    expect(value(moving.frame().ground, "t_time")).toBe(5);
    clock.ms = 6_500;
    expect(value(moving.frame().ground, "t_time")).toBe(6.5);
    // Reduce Motion.
    expect(value(onMap({ still: true }).frame().ground, "t_time")).toBe(0);
  });

  it("keeps the water where it is as the map moves over it", () => {
    const { frame, view } = onMap();
    const before = value(frame().ground, "t_camera") as number[];
    view.middle.lat += 0.001;
    const after = value(frame().ground, "t_camera") as number[];
    expect(after[1] - before[1]).toBeCloseTo(111.2, 0);
    expect(after[0]).toBeCloseTo(before[0], 1);
  });

  it("goes without a sky the phone will not compile", () => {
    const refusing = recordingGl({ getShaderParameter: () => false });
    const sky = new SkyLayer(light, { still: false, city: () => [] });
    sky.onAdd(onMap().map as never, refusing.gl);
    refusing.calls.length = 0;
    sky.render(refusing.gl);
    expect(draws(refusing.calls)).toBe(0);
    expect(warn).toHaveBeenCalledTimes(1);
  });
});

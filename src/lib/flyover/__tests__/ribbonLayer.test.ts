// @vitest-environment node
import { describe, expect, it, vi } from "vitest";

/** The map's clock, which a film freezes. */
const mapClock = vi.hoisted(() => ({ ms: 0 }));
vi.mock("maplibre-gl", () => ({
  LngLat: class {
    readonly lng: number;
    readonly lat: number;
    constructor(lng: number, lat: number) {
      this.lng = lng;
      this.lat = lat;
    }
  },
  now: () => mapClock.ms,
}));
vi.mock("@/lib/basemap", () => ({ TERRAIN_DEM_SOURCE_ID: "dem" }));
/** The posts' pictures: a canvas this has none of. */
const sheet = vi.hoisted(() => ({
  drawn: vi.fn(() => Promise.resolve({ width: 40 })),
}));
vi.mock("../postSheet", () => ({
  POST_WIDTH: 40,
  POST_HEIGHT: 50,
  TAB_UP: 37,
  drawPostSheet: sheet.drawn,
}));

import { rgb } from "../light";
import { RibbonLayer } from "../ribbonLayer";

const LOOK = { casing: 0.55, light: 0.4, ridge: 0.3, tail: 1 };
const INK = {
  trail: "#FF5D7A",
  tail: "#FFF1DE",
  runner: "#FFFFFF",
  best: "#FFC44D",
};

/** A straight kilometre east, a break of 200 m, and another kilometre. */
const ROUTE = [
  { lat: 51.5, lon: -0.1, distM: 0 },
  { lat: 51.5, lon: -0.0856, distM: 1_000 },
  { lat: 51.5, lon: -0.0827, distM: 1_000, breakBefore: true },
  { lat: 51.5, lon: -0.0683, distM: 2_000 },
];

type Call = [name: string, ...args: unknown[]];

/** A WebGL2 that does nothing and writes down what it was asked. A uniform's
 *  location is its name. */
function recordingGl(over: Record<string, unknown> = {}) {
  const calls: Call[] = [];
  let programs = 0;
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
        if (key === "createProgram") return { nth: programs++ };
        if (key.startsWith("create")) return { made: key };
        return undefined;
      };
    },
  }) as unknown as WebGL2RenderingContext;
  return { gl, calls };
}

/** From straight above, with 500 m of the road 78 px of the screen. */
const ACROSS = 2e4;
const ARGS = {
  fov: 0.6435,
  defaultProjectionData: {
    mainMatrix: [ACROSS, 0, 0, 0, 0, ACROSS, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1],
  },
} as unknown as Parameters<RibbonLayer["render"]>[1];

function onMap(
  layer: RibbonLayer,
  { hills = null as null | ((lon: number) => number), gl = recordingGl() } = {}
) {
  const heard = new Map<string, (event: unknown) => void>();
  const view = { zoom: 15.6 };
  const asked = vi.fn((at: { lng: number }) => hills?.(at.lng) ?? 0);
  const map = {
    on: (name: string, fn: (event: unknown) => void) => heard.set(name, fn),
    off: (name: string) => heard.delete(name),
    triggerRepaint: vi.fn(),
    getTerrain: () => (hills ? {} : null),
    terrain: { getElevationForLngLatZoom: asked },
    getZoom: () => view.zoom,
    getPixelRatio: () => 2,
    getCenter: () => ({ lat: 51.5 }),
    getCanvas: () => ({ clientHeight: 852 }),
  };
  layer.onAdd(map as never, gl.gl);
  /** One frame, and what the graphics card was asked for in it. */
  const frame = () => {
    gl.calls.length = 0;
    layer.render(gl.gl, ARGS);
    return [...gl.calls];
  };
  return { map, view, asked, heard, frame, gl };
}

const named = (calls: Call[], name: string) =>
  calls.filter(([n]) => n === name);
interface Drawn {
  /** The line and the road ahead share a program; the rest have their own. */
  what: "line" | "ahead" | "glow" | "wash" | "mark" | "post";
  alpha: unknown;
  /** Drawn where something stands in front, not where nothing does. */
  hidden: boolean;
  /** Whether anything on the map could hide it. */
  depth: boolean;
  /** The blend that lets only the nearest stretch of light through. */
  nearest: boolean;
}
/** In the order the layer compiles them. */
const PROGRAMS = ["line", "glow", "wash", "mark", "post"] as const;

/** Everything the frame drew, in order. */
function drawn(calls: Call[]) {
  const out: Drawn[] = [];
  const now: Drawn = {
    what: "line",
    alpha: 0,
    hidden: false,
    depth: false,
    nearest: false,
  };
  for (const [name, a, b] of calls) {
    if (name === "uniform1i" && a === "u_ahead")
      now.what = b ? "ahead" : "line";
    if (name === "useProgram")
      now.what = PROGRAMS[(a as { nth: number }).nth % PROGRAMS.length];
    if (name === "uniform1f" && a === "u_alpha") now.alpha = b;
    if (name === "depthFunc") now.hidden = a === "GREATER";
    if (name === "blendEquation") now.nearest = a === "MAX";
    if ((name === "enable" || name === "disable") && a === "DEPTH_TEST")
      now.depth = name === "enable";
    if (name.startsWith("drawArrays")) out.push({ ...now });
  }
  return out;
}
const only = (calls: Call[], what: Drawn["what"]) =>
  drawn(calls).filter((pass) => pass.what === what);

describe("the ribbon's layer", () => {
  it("uploads the run once: a frame moves one number", () => {
    const layer = new RibbonLayer(ROUTE, {
      ink: INK,
      look: LOOK,
      cruiseMps: 200,
    });
    const { frame, map } = onMap(layer);
    frame();
    layer.moveTo(640);
    expect(map.triggerRepaint).toHaveBeenCalled();
    const calls = frame();
    const heads = named(calls, "uniform1f").filter(([, at]) => at === "u_head");
    expect(new Set(heads.map(([, , metres]) => metres))).toEqual(
      new Set([640])
    );
    expect(named(calls, "bufferData")).toEqual([]);
    // Flat ground is laid once.
    expect(named(calls, "bufferSubData")).toEqual([]);
  });

  it("dims the line behind a building and never hides it", () => {
    const layer = new RibbonLayer(ROUTE, {
      ink: INK,
      look: LOOK,
      cruiseMps: 200,
    });
    const { frame } = onMap(layer);
    layer.moveTo(500);
    const calls = frame();
    expect(only(calls, "line")).toEqual([
      expect.objectContaining({ alpha: 0.72, hidden: true, depth: true }),
      expect.objectContaining({ alpha: 1, hidden: false, depth: true }),
    ]);
    // Over its own light, which is over the road ahead.
    expect([...new Set(drawn(calls).map(({ what }) => what))]).toEqual([
      "ahead",
      "glow",
      "wash",
      "line",
      "mark",
    ]);
  });

  it("lights the line once, however often it passes the same place", () => {
    const layer = new RibbonLayer(ROUTE, {
      ink: INK,
      look: LOOK,
      cruiseMps: 200,
    });
    const { frame } = onMap(layer);
    layer.moveTo(500);
    const calls = frame();
    const glow = only(calls, "glow");
    expect(glow.map(({ hidden }) => hidden)).toEqual([true, false]);
    // The nearest stretch wins, in the picture's alpha and nowhere else.
    expect(glow.every(({ nearest }) => nearest)).toBe(true);
    expect(only(calls, "wash")).toEqual([
      expect.objectContaining({ nearest: false, depth: false }),
    ]);
    const masks = calls.flatMap((call, i) =>
      call[0] === "colorMask" ? [{ i, open: call.slice(1) }] : []
    );
    expect(masks.map(({ open }) => open)).toEqual([
      [false, false, false, true],
      [true, true, true, true],
    ]);
    // Emptied while only the alpha is open, or the map itself would go.
    const cleared = calls.findIndex(([name]) => name === "clear");
    expect(cleared).toBeGreaterThan(masks[0].i);
    expect(cleared).toBeLessThan(masks[1].i);
  });

  it("draws the runner last, whatever stands in front", () => {
    const layer = new RibbonLayer(ROUTE, {
      ink: INK,
      look: LOOK,
      cruiseMps: 200,
    });
    const { frame } = onMap(layer);
    layer.showGhost({ lat: 51.5, lon: -0.095 });
    layer.moveTo(500);
    const calls = frame();
    // The ghost, then the runner, both with nothing able to hide them.
    expect(drawn(calls).slice(-2)).toEqual([
      expect.objectContaining({ what: "mark", depth: false }),
      expect.objectContaining({ what: "mark", depth: false }),
    ]);
    const places = named(calls, "uniform3fv")
      .filter(([, at]) => at === "u_at")
      .map(([, , at]) => (at as number[])[0]);
    expect(places.at(-2)).toBeCloseTo(346, -1);
    expect(places.at(-1)).toBeCloseTo(500, -1);
  });

  it("draws no ghost when there is none", () => {
    const layer = new RibbonLayer(ROUTE, {
      ink: INK,
      look: LOOK,
      cruiseMps: 200,
    });
    const { frame } = onMap(layer);
    layer.showGhost({ lat: 51.5, lon: -0.095 });
    layer.showGhost(null);
    expect(only(frame(), "mark")).toHaveLength(1);
  });

  it("asks only for the stretches there is something to draw of", () => {
    const layer = new RibbonLayer(ROUTE, {
      ink: INK,
      look: LOOK,
      cruiseMps: 200,
    });
    const { frame } = onMap(layer);
    const strips = (metres: number) => {
      layer.moveTo(metres);
      const calls = frame();
      return {
        ahead: only(calls, "ahead").length,
        line: only(calls, "line").length / 2,
      };
    };
    // Ahead: what is left of the first stretch, and all of the second.
    expect(strips(500)).toEqual({ ahead: 2, line: 1 });
    expect(strips(1_500)).toEqual({ ahead: 1, line: 2 });
    // Arrived: no road ahead at all.
    expect(strips(2_000)).toEqual({ ahead: 0, line: 2 });
  });

  it("lays the line on the hills, and again only when their shape changes", () => {
    const layer = new RibbonLayer(ROUTE, {
      ink: INK,
      look: LOOK,
      cruiseMps: 200,
    });
    const { frame, asked, heard, view } = onMap(layer, { hills: () => 420 });
    const laid = named(frame(), "bufferSubData");
    expect(laid).toHaveLength(1);
    expect([...(laid[0][3] as Float32Array)].every((h) => h === 420)).toBe(
      true
    );
    const once = asked.mock.calls.length;
    view.zoom = 15.2;
    layer.moveTo(300);
    expect(named(frame(), "bufferSubData")).toEqual([]);
    // A road tile says nothing about height; a height tile does.
    heard.get("sourcedata")!({ sourceId: "basemap", tile: {} });
    expect(named(frame(), "bufferSubData")).toEqual([]);
    heard.get("sourcedata")!({ sourceId: "dem", tile: {} });
    expect(named(frame(), "bufferSubData")).toHaveLength(1);
    // Further out the map reads coarser heights.
    view.zoom = 12.4;
    expect(named(frame(), "bufferSubData")).toHaveLength(1);
    expect(asked.mock.calls.length).toBe(once * 3);
  });

  it("cools its warm end once it has landed, and then rests", () => {
    const layer = new RibbonLayer(ROUTE, {
      ink: INK,
      look: LOOK,
      cruiseMps: 200,
    });
    const { frame, map } = onMap(layer);
    const heat = () =>
      named(frame(), "uniform1f").find(([, at]) => at === "u_heat")![2];
    mapClock.ms = 1_000;
    layer.moveTo(1_999);
    expect(heat()).toBe(1);
    // The line's length and the runner's are summed up apart.
    layer.moveTo(2_000 - 1e-9);
    expect(heat()).toBe(1);
    mapClock.ms = 1_500;
    map.triggerRepaint.mockClear();
    expect(heat()).toBeCloseTo(0.5, 6);
    expect(map.triggerRepaint).toHaveBeenCalled();
    mapClock.ms = 2_100;
    map.triggerRepaint.mockClear();
    expect(heat()).toBe(0);
    expect(map.triggerRepaint).not.toHaveBeenCalled();
    // Flown again, it is warm again.
    layer.moveTo(10);
    expect(heat()).toBe(1);
  });

  it("opens cool where nothing may move", () => {
    const layer = new RibbonLayer(ROUTE, {
      ink: INK,
      look: LOOK,
      cruiseMps: 200,
      still: true,
    });
    const { frame, map } = onMap(layer);
    layer.moveTo(2_000);
    map.triggerRepaint.mockClear();
    expect(
      named(frame(), "uniform1f").find(([, at]) => at === "u_heat")![2]
    ).toBe(0);
    expect(map.triggerRepaint).not.toHaveBeenCalled();
  });

  it("says so when the phone will not compile it, and draws nothing", () => {
    const layer = new RibbonLayer(ROUTE, {
      ink: INK,
      look: LOOK,
      cruiseMps: 200,
    });
    const gl = recordingGl({
      getShaderParameter: () => false,
      getShaderInfoLog: () => "no",
    });
    const { frame } = onMap(layer, { gl });
    expect(layer.failed).toBe(true);
    expect(frame()).toEqual([]);
  });

  it("gives back what it holds, and can be put on the map again", () => {
    const layer = new RibbonLayer(ROUTE, {
      ink: INK,
      look: LOOK,
      cruiseMps: 200,
    });
    const { map, heard, gl, frame } = onMap(layer);
    layer.moveTo(700);
    gl.calls.length = 0;
    layer.onRemove(map as never, gl.gl);
    expect(named(gl.calls, "deleteBuffer")).toHaveLength(2);
    expect(named(gl.calls, "deleteProgram")).toHaveLength(4);
    expect(named(gl.calls, "deleteVertexArray")).toHaveLength(3);
    expect(heard.size).toBe(0);
    // After a lost context the map comes back without it, and it is added.
    layer.onAdd(map as never, gl.gl);
    expect(drawn(frame()).length).toBeGreaterThan(0);
    expect(layer.headM).toBe(700);
  });
});

/** The last value a uniform was given for each draw of one kind. */
function given(calls: Call[], what: Drawn["what"], uniform: string) {
  let value: unknown;
  const out: unknown[] = [];
  let i = 0;
  const passes = drawn(calls);
  for (const [name, at, ...rest] of calls) {
    if (at === uniform) value = rest.at(-1);
    if (name.startsWith("drawArrays") && passes[i++].what === what)
      out.push(value);
  }
  return out;
}

describe("the fastest kilometre", () => {
  const layerWith = (best: { fromM: number; toM: number } | null) =>
    new RibbonLayer(ROUTE, { ink: INK, look: LOOK, cruiseMps: 200, best });

  it("has its own light, once they have got to it", () => {
    const layer = layerWith({ fromM: 600, toM: 900 });
    const { frame } = onMap(layer);
    layer.moveTo(400);
    expect(only(frame(), "wash")).toHaveLength(1);
    layer.moveTo(700);
    const calls = frame();
    expect(given(calls, "wash", "u_color")).toEqual([
      rgb(INK.trail),
      rgb(INK.best),
    ]);
    // Gold is what is said of that road while it is run: the pale end behind
    // the runner has little of it, or it would be gold only once left behind.
    const [warm, overGold] = given(calls, "wash", "u_warm") as number[][];
    expect(warm).toEqual(rgb(INK.tail));
    const from = (to: string) =>
      Math.hypot(...rgb(to).map((c, i) => c - overGold[i]));
    expect(from(INK.best)).toBeLessThan(from(INK.tail) / 2);
    // The two are apart where they are drawn too, or it would light twice.
    expect(given(calls, "glow", "u_part")).toEqual([0, 0, 1, 1]);
    expect(
      named(calls, "uniform2f")
        .filter(([, at]) => at === "u_best")
        .map(([, , from, to]) => [from, to])
    ).toContainEqual([600, 900]);
  });

  it("is gold right to the run's own ends", () => {
    const stretch = (best: { fromM: number; toM: number }) => {
      const layer = layerWith(best);
      const { frame } = onMap(layer);
      layer.moveTo(500);
      return named(frame(), "uniform2f").find(([, at]) => at === "u_best");
    };
    // Well before the start: at it, the line would be half way to gold.
    expect(stretch({ fromM: 0, toM: 1_000 })![2]).toBeLessThan(-1_000);
    expect(stretch({ fromM: 1_000, toM: 2_000 })![3]).toBeGreaterThan(3_000);
  });

  it("is no part of a run that has none", () => {
    const layer = layerWith(null);
    const { frame } = onMap(layer);
    layer.moveTo(1_500);
    expect(only(frame(), "wash")).toHaveLength(1);
  });
});

describe("the posts on the map", () => {
  const post = (distM: number, best = false) => ({
    distM,
    text: String(distM / 500),
    best,
    rests: true,
  });
  const posted = (
    still = false,
    room?: () => { top: number; bottom: number }
  ) => {
    const layer = new RibbonLayer(ROUTE, {
      ink: INK,
      look: LOOK,
      cruiseMps: 200,
      still,
      room,
      posts: [post(500), post(1_000), post(1_500), post(2_000)],
    });
    const on = onMap(layer);
    return { layer, ...on };
  };
  /** How strongly each post was drawn, where nothing hides it. */
  const seen = (calls: Call[]) =>
    given(calls, "post", "u_alpha").filter((_, i) => i % 2 === 1);

  it("wait for their numbers' face, and never hold the run up", async () => {
    const { frame, layer } = posted();
    layer.moveTo(600);
    expect(only(frame(), "post")).toEqual([]);
    expect(only(frame(), "line").length).toBeGreaterThan(0);
    await Promise.resolve();
    const calls = frame();
    expect(named(calls, "texImage2D")).toHaveLength(1);
    // Passed, and the next to come, each behind a building and in front.
    expect(seen(calls)).toEqual(expect.arrayContaining([1, 0.45]));
    expect(seen(calls)).toHaveLength(2);
    expect(named(frame(), "texImage2D")).toHaveLength(0);
  });

  it("come up as they are reached, over a few frames", async () => {
    const { frame, layer, map } = posted();
    await Promise.resolve();
    mapClock.ms = 10_000;
    layer.moveTo(600);
    frame();
    layer.moveTo(1_000);
    mapClock.ms += 40;
    map.triggerRepaint.mockClear();
    const [, second] = seen(frame()).sort() as number[];
    expect(second).toBeGreaterThan(0.45);
    expect(second).toBeLessThan(1);
    expect(map.triggerRepaint).toHaveBeenCalled();
    for (let i = 0; i < 6; i++) {
      mapClock.ms += 40;
      frame();
    }
    map.triggerRepaint.mockClear();
    expect(seen(frame()).sort()).toEqual([0.45, 1, 1]);
    expect(map.triggerRepaint).not.toHaveBeenCalled();
  });

  it("do not stand behind the words", async () => {
    const seenIn = async (room: { top: number; bottom: number }) => {
      const { frame, layer } = posted(true, () => room);
      await Promise.resolve();
      layer.moveTo(2_000);
      return seen(frame()).length;
    };
    // The whole route is at one height, far up out of this picture.
    // With room for three of the four.
    expect(await seenIn({ top: -Infinity, bottom: Infinity })).toBe(3);
    expect(await seenIn({ top: 60, bottom: 600 })).toBe(0);
  });

  it("are drawn under the runner, and freed with the rest", async () => {
    const { frame, layer, map, gl } = posted(true);
    await Promise.resolve();
    layer.moveTo(1_600);
    const order = drawn(frame()).map(({ what }) => what);
    expect(order.at(-1)).toBe("mark");
    expect(order.lastIndexOf("post")).toBeGreaterThan(order.indexOf("line"));
    gl.calls.length = 0;
    layer.onRemove(map as never, gl.gl);
    expect(named(gl.calls, "deleteTexture")).toHaveLength(1);
    expect(named(gl.calls, "deleteProgram")).toHaveLength(5);
  });
});

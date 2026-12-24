// @vitest-environment node
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";

const warn = vi.hoisted(() => vi.fn());
vi.mock("@/lib/logger", () => ({ logger: { warn } }));

import { MAPLIBRE_LINES, lightShaders, patchCity } from "../cityPatch";
import { LIGHTS, type FlightLight } from "../light";

const light: FlightLight = {
  ...LIGHTS.dusk,
  name: "dusk",
  sun: { azimuth: 262, altitude: -1 },
};
const LAT = 51.5;

/** The library as it is installed and as the app ships it, not its source:
 *  its build cuts the shaders down, and it is that text ours goes into. */
const library = readFileSync(
  resolve("node_modules/maplibre-gl/dist/maplibre-gl.mjs"),
  "utf8"
);
function shipped(name: string) {
  const found = library.match(
    new RegExp(`[,{]${name}:[\\w$]+\\(\`([^\`]*)\`,\`([^\`]*)\`\\)`)
  );
  if (!found) throw new Error(`no ${name} in maplibre-gl`);
  const text = (raw: string) => raw.replace(/\\n/g, "\n");
  const defined = (color: "one" | "each") => (source: string) =>
    `#version 300 es\n${
      color === "one" ? "#define HAS_UNIFORM_u_color\n" : ""
    }${source}`;
  return (color: "one" | "each") => ({
    fragment: defined(color)(text(found[1])),
    vertex: defined(color)(text(found[2])),
  });
}

describe("the installed MapLibre's shaders", () => {
  it.each([
    ["the buildings", "fillExtrusion", "each", "buildings"],
    ["their shadows", "fillExtrusion", "one", "shadows"],
    ["the water", "fill", "one", "water"],
    ["the hills", "terrain", "one", "hills"],
  ] as const)("take the light on %s", (_, name, color, part) => {
    const own = shipped(name)(color);
    const ours = lightShaders(own, light, LAT);
    expect(ours?.part).toBe(part);
    expect(ours?.shaders).not.toBeNull();
    expect(ours?.shaders?.fragment).not.toBe(own.fragment);
    // Every line ours needs is there once: twice, and the first would be
    // taken for the other.
    for (const line of Object.values(MAPLIBRE_LINES))
      expect(
        own.vertex.split(line).length + own.fragment.split(line).length
      ).toBeLessThanOrEqual(3);
    // Half precision on a phone: ours asks for the whole of it, before any
    // of its own numbers.
    expect(ours?.shaders?.fragment).toMatch(
      /precision highp float;\s*uniform vec2 t_viewport/
    );
    expect(ours?.shaders?.fragment.split("void main() {")).toHaveLength(2);
  });

  it.each(["fillOutline", "line", "raster", "hillshade"])(
    "are left alone where nothing of ours belongs: %s",
    (name) => {
      expect(lightShaders(shipped(name)("one"), light, LAT)).toBeNull();
    }
  );

  it("say so when their text has moved", () => {
    const own = shipped("fillExtrusion")("each");
    const moved = {
      ...own,
      vertex: own.vertex.replace(
        "v_color*=u_opacity;",
        "v_color *= u_opacity;"
      ),
    };
    expect(lightShaders(moved, light, LAT)).toEqual({
      part: "buildings",
      shaders: null,
    });
  });
});

/** As much of WebGL as linking a program takes. `refuses` is the driver
 *  that will not have a shader with ours in it. */
function linkingGl(refuses: (source: string) => boolean = () => false) {
  type Shader = { type: string; source: string; ok: boolean };
  const linked: string[][] = [];
  const attached = new Map<object, Shader[]>();
  let inUse: unknown = "theirs";
  const gl = {
    VERTEX_SHADER: "vertex",
    FRAGMENT_SHADER: "fragment",
    SHADER_TYPE: "type",
    COMPILE_STATUS: "ok",
    LINK_STATUS: "linked",
    CURRENT_PROGRAM: "current",
    getAttachedShaders: (program: object) => attached.get(program) ?? null,
    getShaderParameter: (shader: Shader, what: "type" | "ok") => shader[what],
    getShaderSource: (shader: Shader) => shader.source,
    getShaderInfoLog: () => "",
    shaderSource: (shader: Shader, source: string) => {
      shader.source = source;
    },
    compileShader: (shader: Shader) => {
      shader.ok = !refuses(shader.source);
    },
    linkProgram: (program: object) =>
      void linked.push((attached.get(program) ?? []).map((s) => s.source)),
    getProgramParameter: () => true,
    getUniformLocation: (_: unknown, name: string) => name,
    getParameter: () => inUse,
    useProgram: (program: unknown) => {
      inUse = program;
    },
  };
  return {
    gl: gl as unknown as WebGL2RenderingContext,
    linked,
    inUse: () => inUse,
    /** What MapLibre does for each program it comes to need. */
    make({ vertex, fragment }: { vertex: string; fragment: string }) {
      const program = {};
      attached.set(program, [
        { type: "fragment", source: fragment, ok: true },
        { type: "vertex", source: vertex, ok: true },
      ]);
      gl.linkProgram(program);
      return program;
    },
  };
}

describe("patchCity", () => {
  const heard = { onLinked: vi.fn(), onMissed: vi.fn() };
  beforeEach(() => {
    heard.onLinked.mockClear();
    heard.onMissed.mockClear();
    warn.mockClear();
  });

  it("links a building with the light in it, and lights it at once", () => {
    const card = linkingGl();
    const city = patchCity(card.gl, light, LAT, heard);
    const inUse: unknown[] = [];
    heard.onLinked.mockImplementationOnce(() => inUse.push(card.inUse()));
    const program = card.make(shipped("fillExtrusion")("each"));

    expect(card.linked).toHaveLength(1);
    expect(card.linked[0].join()).toContain("hazeAt");
    expect(city.programs.map((p) => p.program)).toEqual([program]);
    expect(heard.onLinked).toHaveBeenCalledWith(city.programs[0]);
    expect(inUse).toEqual([program]);
    // MapLibre thinks the last one it asked for is still in use.
    expect(card.inUse()).toBe("theirs");
  });

  it("leaves every other program to MapLibre", () => {
    const card = linkingGl();
    const own = shipped("line")("one");
    const city = patchCity(card.gl, light, LAT, heard);
    card.make(own);
    expect(card.linked).toEqual([[own.fragment, own.vertex]]);
    expect(city.programs).toEqual([]);
    expect(heard.onMissed).not.toHaveBeenCalled();
  });

  it("puts MapLibre's own back when the phone refuses ours", () => {
    const card = linkingGl((source) => source.includes("t_haze"));
    const own = shipped("fillExtrusion")("one");
    const city = patchCity(card.gl, light, LAT, heard);
    card.make(own);
    expect(card.linked).toEqual([[own.fragment, own.vertex]]);
    expect(city.programs).toEqual([]);
    expect(heard.onMissed).toHaveBeenCalledWith("shadows");
    expect(warn).toHaveBeenCalledTimes(1);
  });
});

/**
 * The sky the run had, and the haze the far city fades into it through.
 * MapLibre's own sky is one flat run of colour with no sun in it, and its
 * haze never reaches flat ground or a building.
 *
 * Two layers of the map: the sky under everything, and the haze over the
 * ground and its roads and under the buildings, which carry their own
 * (`cityPatch.ts`). One light is worked out a frame, for all of them.
 */
import {
  now,
  type CustomLayerInterface,
  type CustomRenderMethodInput,
  type Map as MapLibreMap,
} from "maplibre-gl";
import { logger } from "@/lib/logger";
import type { CityPatch } from "./cityPatch";
import { compileProgram, type GlProgram } from "./glProgram";
import { blend, rgb, type FlightLight, type Rgb } from "./light";
import {
  LIGHT_GLSL,
  lightFrame,
  setLight,
  type Effects,
  type LightFrame,
} from "./lightFrame";

export const SKY_LAYER_ID = "flyover-sky";
export const HAZE_LAYER_ID = "flyover-haze";

const color = (c: Rgb) => `vec3(${c.map((v) => v.toFixed(4)).join(",")})`;

/** A band across the picture, from one height on the screen to another. */
const BAND_VERTEX = `#version 300 es
uniform vec2 u_band;
void main() {
  gl_Position = vec4(
    float(gl_VertexID & 1) * 2.0 - 1.0,
    gl_VertexID > 1 ? u_band.y : u_band.x, 1.0, 1.0);
}`;

const skyFragment = (light: FlightLight) => {
  const high = rgb(light.high);
  const middle = blend(high, rgb(light.horizon), 0.4);
  return `#version 300 es
${LIGHT_GLSL}
out vec4 o;
void main() {
  float up = gl_FragCoord.y / t_viewport.y * 2.0 - 1.0 - t_horizon;
  vec3 d = skyward();
  // The whole of it in the 17% of the picture's height above the horizon.
  float t = max(up * 0.5 / 0.17, 0.0);
  vec3 c = mix(t_hazeLeft, t_hazeRight, gl_FragCoord.x / t_viewport.x);
  c = mix(c, ${color(middle)}, smoothstep(0.0, 0.62, t));
  c = sunlit(mix(c, ${color(high)}, smoothstep(0.3, 1.05, t)), d);
${
  light.sun.altitude > 0
    ? `  c = mix(c, vec3(1.0, 0.94, 0.8), smoothstep(0.99975, 0.99985, dot(d, t_sun)));`
    : ""
}
${
  light.stars > 0
    ? `  // At most one star to a square of the sky, and few squares with one.
  vec2 g = vec2(atan(d.x, d.y), d.z) * 90.0;
  vec2 from = fract(g) - 0.5;
  float towards = 0.5 + 0.5 * dot(normalize(d.xy), normalize(t_sun.xy + 1e-5));
  c += vec3(0.9, 0.9, 1.0) * step(0.965, hash(floor(g)))
    * smoothstep(0.09, 0.0, length(from)) * smoothstep(0.2, 0.7, t)
    * (1.0 - towards * 0.8) * ${light.stars.toFixed(2)};`
    : ""
}
  // Half a level of noise: a long dark fade shows its steps without it.
  o = vec4(c + (hash(gl_FragCoord.xy) - 0.5) / 255.0, 1.0);
}`;
};

const HAZE_FRAGMENT = `#version 300 es
${LIGHT_GLSL}
uniform vec2 u_scale;
out vec4 o;
void main() {
  // Flat ground: how far off it is runs evenly up the screen.
  float y = gl_FragCoord.y / t_viewport.y * 2.0 - 1.0;
  float haze = hazeAt(mix(t_haze.x, t_haze.y, (y - u_scale.x) / (u_scale.y - u_scale.x)));
  o = vec4(hazeColor() * haze, haze);
}`;

/** Metres a degree of latitude is. */
const DEGREE_M = 111_195;

interface Held {
  sky: GlProgram;
  haze: GlProgram;
  none: WebGLVertexArrayObject;
}

export class SkyLayer implements CustomLayerInterface {
  readonly id = SKY_LAYER_ID;
  readonly type = "custom";
  // Not "3d": a layer of those this low ends the pass that draws the ground.
  readonly renderingMode = "2d";

  effects: Effects = { water: true, windows: true };

  private map: MapLibreMap | null = null;
  private held: Held | null = null;
  private frame: LightFrame | null = null;
  private from: { lng: number; lat: number } | null = null;
  private readonly light: FlightLight;
  private readonly still: boolean;
  private readonly city: () => CityPatch["programs"];

  /** `still` (Reduce Motion): the water has its light and does not move. */
  constructor(
    light: FlightLight,
    { still, city }: { still: boolean; city: () => CityPatch["programs"] }
  ) {
    this.light = light;
    this.still = still;
    this.city = city;
  }

  onAdd(map: MapLibreMap, gl: WebGL2RenderingContext) {
    this.map = map;
    try {
      this.held = {
        sky: compileProgram(gl, BAND_VERTEX, skyFragment(this.light)),
        haze: compileProgram(gl, BAND_VERTEX, HAZE_FRAGMENT),
        none: gl.createVertexArray(),
      };
    } catch (error) {
      // The dark stage is behind the map, and the city stands against that.
      logger.warn("[RunFlyover] sky not drawn", error);
    }
  }

  onRemove(_map: MapLibreMap, gl: WebGL2RenderingContext) {
    const { held } = this;
    this.map = null;
    this.held = null;
    if (!held) return;
    gl.deleteProgram(held.sky.program);
    gl.deleteProgram(held.haze.program);
    gl.deleteVertexArray(held.none);
  }

  /** Gives a program this frame's light; it is the one in use. */
  shine(gl: WebGL2RenderingContext, { at }: GlProgram) {
    if (!this.frame) return;
    // The waves lie flat, so over hills there are none.
    const water = this.effects.water && !this.map?.getTerrain();
    setLight(gl, at, this.frame, { ...this.effects, water });
  }

  /** Before anything is drawn, so that the ground and the buildings of this
   *  frame have this frame's light. */
  prerender = (gl: WebGL2RenderingContext, args: CustomRenderMethodInput) => {
    if (!this.map) return;
    this.frame = this.see(this.map, gl, args);
    for (const program of this.city()) {
      gl.useProgram(program.program);
      this.shine(gl, program);
    }
  };

  private see(
    map: MapLibreMap,
    gl: WebGL2RenderingContext,
    { fov, projectionMatrix }: CustomRenderMethodInput
  ): LightFrame {
    const middle = map.getCenter();
    this.from ??= { lng: middle.lng, lat: middle.lat };
    const wide = Math.cos((middle.lat * Math.PI) / 180);
    const far = map.getCanvas().clientHeight / 2 / Math.tan(fov / 2);
    const metrePx = (512 * 2 ** map.getZoom()) / (360 * DEGREE_M * wide);
    return lightFrame(this.light, {
      bearing: map.getBearing(),
      pitch: map.getPitch(),
      fov,
      offset: { x: projectionMatrix[8], y: projectionMatrix[9] },
      width: gl.drawingBufferWidth,
      height: gl.drawingBufferHeight,
      far,
      farM: far / metrePx,
      upM: map.getCenterElevation(),
      atM: {
        x: (middle.lng - this.from.lng) * DEGREE_M * wide,
        y: (middle.lat - this.from.lat) * DEGREE_M,
      },
      timeSec: this.still ? 0 : now() / 1000,
    });
  }

  /** Draws one of the two across the picture. */
  private band(
    gl: WebGL2RenderingContext,
    program: GlProgram,
    [from, to]: readonly [number, number],
    settings?: (at: GlProgram["at"]) => void
  ) {
    if (!this.held || from >= 1) return;
    gl.useProgram(program.program);
    this.shine(gl, program);
    settings?.(program.at);
    gl.uniform2f(program.at("u_band"), from, Math.min(1, to));
    gl.disable(gl.STENCIL_TEST);
    gl.disable(gl.CULL_FACE);
    gl.bindVertexArray(this.held.none);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    gl.bindVertexArray(null);
  }

  render = (gl: WebGL2RenderingContext) => {
    const { held, frame, map } = this;
    if (!held || !frame || !map) return;
    const horizon = frame.strip[1];
    // Held at the very back: it paints only where there is no ground, which
    // over hills can be some way under the horizon.
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
    gl.depthMask(false);
    gl.depthRange(1, 1);
    gl.disable(gl.BLEND);
    const from = horizon - (map.getTerrain() ? 0.4 : 0.02);
    this.band(gl, held.sky, [from, 1]);
  };

  /** The second layer, for the map to draw just under the buildings. Hills
   *  have the haze already, in their own shader. */
  haze(): CustomLayerInterface {
    return {
      id: HAZE_LAYER_ID,
      type: "custom",
      renderingMode: "2d",
      render: (gl) => {
        const { held, frame, map } = this;
        if (!held || !frame || !map || map.getTerrain()) return;
        gl.disable(gl.DEPTH_TEST);
        gl.enable(gl.BLEND);
        gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
        this.band(gl, held.haze, frame.strip, (at) =>
          gl.uniform2f(at("u_scale"), ...frame.strip)
        );
      },
    };
  }
}

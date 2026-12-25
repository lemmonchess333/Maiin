/**
 * The light in one frame of the flight: what the sky, the haze and the
 * shaders written into the map's own (`cityPatch.ts`) all have to agree on.
 * Worked out once a frame, so the far city, the ground under it and the sky
 * above it are one colour where they meet.
 */
import type { GlProgram } from "./glProgram";
import { hazeTowards, rgb, type FlightLight, type Rgb } from "./light";

/** The camera, from the map's public numbers. */
export interface CameraNow {
  /** Degrees. */
  bearing: number;
  pitch: number;
  /** Radians, the lens's height. */
  fov: number;
  /** How far the padding moves the middle of the picture: the third column
   *  of the projection, as shares of half a screen. */
  offset: { x: number; y: number };
  /** The drawing buffer's pixels. */
  width: number;
  height: number;
  /** From the camera to what it looks at, in the map's pixels, and in
   *  metres. */
  far: number;
  farM: number;
  /** How high what it looks at stands over the sea, metres. */
  upM: number;
  /** Metres east and north of the flight's first middle. */
  atM: { x: number; y: number };
  timeSec: number;
}

export interface LightFrame {
  viewport: [number, number];
  lens: [number, number, number, number];
  /** The camera's right, up and back in the world: east, north, up. */
  axes: number[];
  sun: Rgb;
  camera: [number, number, number];
  far: number;
  timeSec: number;
  /** Where the haze starts and where nothing is left, on a scale that is 0
   *  at the distance of what the camera looks at and 1 at the horizon. It
   *  runs evenly up the screen. */
  haze: [number, number];
  hazeLeft: Rgb;
  hazeRight: Rgb;
  /** The light round the sun. */
  glow: Rgb;
  /** The same two on the screen, -1 at the foot and 1 at the top. */
  strip: [number, number];
}

const RAD = Math.PI / 180;
/** MapLibre stops drawing the ground this share of the way up to the true
 *  horizon, and no nearer to it than this. */
const GROUND_STOPS = 0.85;
const GROUND_STOPS_RAD = 0.75 * RAD;
/** It draws a hundredth past that. */
const PAST = 1.01;
/** The haze starts this share of the way to where the ground stops. */
const HAZE_FROM = 0.24;

/** How far up the scale of `haze` the ground stops. Padding moves it: it
 *  is measured from the middle of the picture, which padding moves, and
 *  the finish's horizon is half as far away for it. High ground moves it
 *  too, the other way: it is measured down to the sea. */
export function groundStops({
  pitch,
  fov,
  offset,
  farM,
  upM,
}: Pick<CameraNow, "pitch" | "fov" | "offset" | "farM" | "upM">): number {
  const tilt = Math.tan(pitch * RAD);
  if (tilt < 1e-3) return 1;
  const horizon = GROUND_STOPS / tilt;
  const angle = Math.max(
    GROUND_STOPS_RAD,
    Math.atan(horizon) * (1 + (offset.y * Math.tan(fov / 2)) / horizon)
  );
  const reached = Math.min(0.98, Math.tan(angle) * tilt);
  const toSea = 1 + Math.max(0, upM) / (Math.cos(pitch * RAD) * farM);
  return 1 - (1 - reached) / (PAST * toSea);
}

export function lightFrame(light: FlightLight, now: CameraNow): LightFrame {
  const bearing = now.bearing * RAD;
  const pitch = now.pitch * RAD;
  const half = Math.tan(now.fov / 2);
  const wide = (half * now.width) / now.height;
  const forward = [
    Math.sin(bearing) * Math.sin(pitch),
    Math.cos(bearing) * Math.sin(pitch),
    -Math.cos(pitch),
  ];
  const right = [Math.cos(bearing), -Math.sin(bearing), 0];
  const up = [
    Math.sin(bearing) * Math.cos(pitch),
    Math.cos(bearing) * Math.cos(pitch),
    Math.sin(pitch),
  ];
  const azimuth = light.sun.azimuth * RAD;
  const altitude = light.sun.altitude * RAD;
  const stops = groundStops(now);
  const haze: [number, number] = [stops * HAZE_FROM, stops];
  const onScreen = (share: number) =>
    share / (Math.max(1e-3, Math.tan(pitch)) * half) - now.offset.y;
  // How far to the side the picture's two edges look.
  const aside = Math.atan(wide) / RAD;
  return {
    viewport: [now.width, now.height],
    lens: [1 / wide, 1 / half, now.offset.x, now.offset.y],
    axes: [...right, ...up, -forward[0], -forward[1], -forward[2]],
    sun: [
      Math.sin(azimuth) * Math.cos(altitude),
      Math.cos(azimuth) * Math.cos(altitude),
      Math.sin(altitude),
    ],
    camera: [
      now.atM.x - forward[0] * now.farM,
      now.atM.y - forward[1] * now.farM,
      -forward[2] * now.farM,
    ],
    far: now.far,
    timeSec: now.timeSec,
    haze,
    hazeLeft: hazeTowards(light, now.bearing - aside),
    hazeRight: hazeTowards(light, now.bearing + aside),
    glow: rgb(light.glow),
    strip: [onScreen(haze[0]), onScreen(haze[1])],
  };
}

/** Which effects are worth their cost on this phone (`quality.ts`). */
export interface Effects {
  water: boolean;
  windows: boolean;
}

/**
 * What a shader needs to take the light. It asks for full precision itself:
 * MapLibre's fragment shaders run at half where they can, and a phone,
 * unlike a computer, means it. Waves and windows come out as blocks.
 */
export const LIGHT_GLSL = `precision highp float;
uniform vec2 t_viewport, t_haze;
uniform vec4 t_lens;
uniform mat3 t_axes;
uniform vec3 t_sun, t_camera, t_hazeLeft, t_hazeRight;
uniform float t_far, t_time, t_water, t_windows, t_horizon;
uniform vec3 t_glow;
// The way this pixel looks: one unit away along the camera's own axis.
vec3 lookingFrom(vec2 px) {
  vec2 at = px / t_viewport * 2.0 - 1.0;
  return t_axes * vec3((at + t_lens.zw) / t_lens.xy, -1.0);
}
// The way the sky here is, by the horizon that is drawn: it is nearer than
// the true one, and the sky is measured up from the one that is seen.
vec3 skyward() {
  float up = gl_FragCoord.y / t_viewport.y * 2.0 - 1.0 - t_horizon;
  return normalize(vec3(normalize(lookingFrom(gl_FragCoord.xy).xy), up / t_lens.y));
}
// The light round the sun, over whatever is there. Laid over and not added:
// an orange sky has no red left to add to, and more of the rest is green.
vec3 sunlit(vec3 c, vec3 d) {
  float sunward = max(dot(d, t_sun), 0.0);
  float near = 0.21 * pow(sunward, 24.0) + 0.5 * pow(sunward, 400.0);
  return 1.0 - (1.0 - c) * (1.0 - t_glow * near);
}
// The horizon's colour, the same in the sky and in what fades into it.
vec3 hazeColor() {
  return sunlit(mix(t_hazeLeft, t_hazeRight, gl_FragCoord.x / t_viewport.x), skyward());
}
// How far off what is drawn here is, on the scale of t_haze.
float distanceHere() { return 1.0 - t_far * gl_FragCoord.w; }
float hazeAt(float d) { return smoothstep(t_haze.x, t_haze.y, d); }
// The same number between 0 and 1 for the same place, and no pattern in them.
float hash(vec2 p) {
  vec3 q = fract(p.xyx * 0.1031);
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}
`;

/** Sets it all on one program, the one in use. A setting its shader has no
 *  use for has no place, which WebGL takes and ignores. */
export function setLight(
  gl: WebGL2RenderingContext,
  at: GlProgram["at"],
  frame: LightFrame,
  effects: Effects
) {
  gl.uniform2fv(at("t_viewport"), frame.viewport);
  gl.uniform2fv(at("t_haze"), frame.haze);
  gl.uniform4fv(at("t_lens"), frame.lens);
  gl.uniformMatrix3fv(at("t_axes"), false, frame.axes);
  gl.uniform3fv(at("t_sun"), frame.sun);
  gl.uniform3fv(at("t_camera"), frame.camera);
  gl.uniform3fv(at("t_hazeLeft"), frame.hazeLeft);
  gl.uniform3fv(at("t_hazeRight"), frame.hazeRight);
  gl.uniform3fv(at("t_glow"), frame.glow);
  gl.uniform1f(at("t_horizon"), frame.strip[1]);
  gl.uniform1f(at("t_far"), frame.far);
  gl.uniform1f(at("t_time"), frame.timeSec);
  gl.uniform1f(at("t_water"), effects.water ? 1 : 0);
  gl.uniform1f(at("t_windows"), effects.windows ? 1 : 0);
}

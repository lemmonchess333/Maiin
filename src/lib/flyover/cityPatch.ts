/**
 * The run's light on the city: written into MapLibre's own shaders as it
 * links them, because its style has no words for it. Its fog reaches hills
 * and never flat ground or a building, its buildings have no windows and
 * no warm side, its water is one flat colour, and it casts no shadows.
 *
 * It leans on the exact text of MapLibre's shaders, so it is made to miss
 * safely. A text it does not know is left as it is, and so is one a phone's
 * driver will not take with ours in it: the map then draws what it always
 * did. `cityPatch.test.ts` reads the installed library, so an upgrade that
 * moves the text fails there and not on a phone.
 */
import { logger } from "@/lib/logger";
import type { GlProgram } from "./glProgram";
import { rgb, type FlightLight, type Rgb } from "./light";
import { LIGHT_GLSL } from "./lightFrame";

/** The lines ours go beside, as MapLibre ships them. */
export const MAPLIBRE_LINES = {
  /** The buildings, and their shadows, which are the same shapes again. */
  extrusionOut: "out vec4 v_color;",
  extrusionSlide: "vec2 posInTile=a_pos+u_fill_translate;",
  extrusionPlace:
    "gl_Position=u_projection_matrix*vec4(posInTile,elevation,1.0);",
  extrusionLit: "v_color*=u_opacity;}",
  extrusionPaint: "in vec4 v_color;void main() {fragColor=v_color;",
  /** Water is drawn by the fill of any flat area. */
  fillPlace: "gl_Position=projectTile(a_pos+u_fill_translate,a_pos);",
  fillPaint: "fragColor=color*opacity;",
  /** Hills: the ground's picture laid over their shape. */
  hillsPaint:
    "vec4 surface_color=texture(u_texture,vec2(v_texture_pos.x,1.0-v_texture_pos.y));",
} as const;

type Part = "buildings" | "shadows" | "water" | "hills";
interface Shaders {
  vertex: string;
  fragment: string;
}

const glslFloat = (x: number) => x.toFixed(4);
const glslColor = (color: Rgb) => `vec3(${color.map(glslFloat).join(",")})`;
/** A light's own hue, without making what it falls on darker. */
const tint = (hex: string): Rgb => {
  const [r, g, b] = rgb(hex);
  const luma = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  return [r / luma, g / luma, b / luma];
};

/** What is lit indoors, and by the lamps in the street. */
const LAMPLIGHT = glslColor(rgb("#FFBD6B"));

const MAIN = "void main() {";
/** Puts ours before the shader's own `main`, which stays the last. */
const before = (source: string, ours: string) => {
  const at = source.lastIndexOf(MAIN);
  return `${source.slice(0, at)}\n${ours}\n${source.slice(at)}`;
};

/** How many tile units a metre is, on the level the buildings come on. A
 *  tile is 8192 across, and `zoomLevelsToOverscale` keeps it whole. */
const metresPerUnit = (lat: number) =>
  (40_075_016.686 / 2 ** 14 / 8192) * Math.cos((lat * Math.PI) / 180);

function buildings(
  { vertex, fragment }: Shaders,
  light: FlightLight,
  lat: number
) {
  const { sunPower } = light;
  return {
    vertex: vertex
      .replace(
        MAPLIBRE_LINES.extrusionOut,
        // Along the wall, metres up it, how tall it is, and 1 on a wall.
        `${MAPLIBRE_LINES.extrusionOut}out vec4 v_wall;`
      )
      .replace(
        MAPLIBRE_LINES.extrusionLit,
        `float t_roof=a_normal_ed.z!=0?1.0:0.0;
float t_faced=clamp(dot(normalForLighting,u_lightpos),0.0,1.0);
v_wall=vec4(float(a_normal_ed.w),elevation-height_terrain3d_offset,height-height_terrain3d_offset,1.0-t_roof);
v_color.rgb=(color.rgb-0.03)*(${glslColor(tint(light.skylight))}*${glslFloat(1.08 - sunPower)}*mix(0.8,1.12,t_roof)
  +${glslColor(tint(light.sunlight))}*${glslFloat(sunPower)}*t_faced);
${MAPLIBRE_LINES.extrusionLit}`
      ),
    fragment: before(
      fragment.replace(
        MAPLIBRE_LINES.extrusionPaint,
        `in vec4 v_color;${MAIN}fragColor=vec4(lit(v_color.rgb),v_color.a);`
      ),
      `${LIGHT_GLSL}
in vec4 v_wall;
vec3 lit(vec3 c) {
  if (v_wall.w > 0.5) {
    // Rooms 3.4 m wide on floors 3.6 m high. Further off than a window is
    // wide on screen, they are one low glow.
    vec2 cell = vec2(v_wall.x * ${metresPerUnit(lat).toFixed(5)} / 3.4, v_wall.y / 3.6);
    vec2 soft = fwidth(cell);
    if (t_windows > 0.5 && v_wall.z > 4.0) {
      vec2 q = fract(cell);
      vec2 inside = smoothstep(vec2(0.2, 0.26), vec2(0.2, 0.26) + soft, q)
        * (1.0 - smoothstep(vec2(0.8, 0.76) - soft, vec2(0.8, 0.76), q));
      float seen = clamp(1.0 - max(soft.x, soft.y) * 1.6, 0.0, 1.0);
      float room = hash(floor(cell) + floor(v_wall.z + 0.37) * 7.0);
      float on = mix(0.13, step(0.62, room) * (0.55 + 0.9 * fract(room * 37.0)) * inside.x * inside.y, seen);
      c += ${LAMPLIGHT} * on * ${glslFloat(light.windows * 1.15)};
    }
    // The top edge of a wall takes the sky. Its foot takes the street's
    // dark, and the lamps in it once they are on.
    c += ${glslColor(rgb(light.high))} * 0.3 * (1.0 - smoothstep(0.0, 2.5, v_wall.z - v_wall.y));
    c *= mix(0.62, 1.0, smoothstep(0.0, 14.0, v_wall.y));
    c += ${LAMPLIGHT} * ${glslFloat(light.windows * 0.2)} * (1.0 - smoothstep(0.0, 9.0, v_wall.y));
  }
  return mix(c, hazeColor(), hazeAt(distanceHere()));
}`
    ),
  };
}

/** A building's shadow is the building again, each corner slid away from the
 *  sun by its own height and laid on the ground. */
function shadows({ vertex, fragment }: Shaders) {
  return {
    vertex: vertex
      .replace(
        MAPLIBRE_LINES.extrusionSlide,
        "vec2 posInTile=a_pos+u_fill_translate*elevation;"
      )
      .replace(
        MAPLIBRE_LINES.extrusionPlace,
        "gl_Position=u_projection_matrix*vec4(posInTile,0.0,1.0);gl_Position.z=gl_Position.w*0.99999;"
      )
      .replace(
        MAPLIBRE_LINES.extrusionLit,
        `v_color.rgb=color.rgb-0.03;${MAPLIBRE_LINES.extrusionLit}`
      ),
    // All the way out into the haze, or they lift a pale strip above it.
    fragment: before(
      fragment.replace(
        MAPLIBRE_LINES.extrusionPaint,
        `in vec4 v_color;${MAIN}fragColor=v_color*(1.0-hazeAt(distanceHere()));`
      ),
      LIGHT_GLSL
    ),
  };
}

function water({ vertex, fragment }: Shaders, light: FlightLight) {
  return {
    vertex,
    fragment: before(
      fragment.replace(
        MAPLIBRE_LINES.fillPaint,
        `${MAPLIBRE_LINES.fillPaint}
if (t_water>0.5&&distance(color.rgb,${glslColor(rgb(light.water))})<0.004) fragColor.rgb=water(fragColor.rgb);`
      ),
      `${LIGHT_GLSL}
float ripple(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x),
    mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
}
vec3 water(vec3 c) {
  vec3 d = lookingFrom(gl_FragCoord.xy);
  if (d.z > -0.001) return c;
  float reach = t_camera.z / -d.z;
  vec2 at = t_camera.xy + d.xy * reach;
  d = normalize(d);
  vec2 ahead = normalize(d.xy + 1e-5);
  // Waves lie across the line of sight, and those far off are too small to
  // be drawn one by one.
  vec2 q = vec2(dot(at, ahead) * 0.12, dot(at, vec2(-ahead.y, ahead.x)) * 0.035);
  float near = 1.0 / (1.0 + reach / 900.0);
  float wave = (ripple(q * 2.0 + t_time * 0.25)
    + 0.5 * ripple(q * 5.3 - t_time * 0.4) * near) / 1.5;
  // From up over the whole route no wave is to be seen, only the light on
  // them all: drawn there, they were smears across a river.
  float calm = smoothstep(350.0, 750.0, t_camera.z);
  float lit = mix(0.5, smoothstep(0.35, 0.65, wave), 0.4 * (1.0 - calm));
  float sunward = max(dot(ahead, normalize(t_sun.xy + 1e-5)), 0.0);
  float shallow = pow(1.0 - abs(d.z), 4.0);
  float path = pow(sunward, 180.0) * lit * 0.9 + pow(sunward, 16.0) * 0.12;
  return mix(c, ${glslColor(rgb(light.high))}, shallow * 0.35)
    + ${glslColor(rgb(light.glow))} * path * (0.35 + 0.65 * shallow) * 0.8
    + (wave - 0.5) * 0.024 * (1.0 - calm);
}`
    ),
  };
}

function hills({ vertex, fragment }: Shaders) {
  return {
    vertex,
    fragment: before(
      fragment.replace(
        MAPLIBRE_LINES.hillsPaint,
        // The haze every other part has, in place of MapLibre's own.
        `${MAPLIBRE_LINES.hillsPaint}
fragColor=vec4(mix(surface_color.rgb,hazeColor(),hazeAt(distanceHere())),surface_color.a);
if (t_far>0.0) return;`
      ),
      LIGHT_GLSL
    ),
  };
}

/** Which of MapLibre's programs these two shaders are, if one of ours. */
function partOf({ vertex, fragment }: Shaders): Part | null {
  if (vertex.includes("a_normal_ed") && !vertex.includes("u_pixel_coord"))
    // The shadows' layer is the one with a single colour.
    return vertex.includes("#define HAS_UNIFORM_u_color")
      ? "shadows"
      : "buildings";
  if (fragment.includes("u_fog_ground_blend")) return "hills";
  if (
    vertex.includes("in vec2 a_pos;") &&
    vertex.includes("u_fill_translate") &&
    fragment.includes("color*opacity") &&
    fragment.includes("#define HAS_UNIFORM_u_color")
  )
    return "water";
  return null;
}

const LEANS_ON: Record<Part, { [K in keyof Shaders]: readonly string[] }> = {
  buildings: {
    vertex: [
      MAPLIBRE_LINES.extrusionOut,
      MAPLIBRE_LINES.extrusionLit,
      // Its own names for what ours read.
      "height_terrain3d_offset",
      "vec3 normalForLighting=",
      "float elevation=",
    ],
    fragment: [MAPLIBRE_LINES.extrusionPaint],
  },
  shadows: {
    vertex: [
      MAPLIBRE_LINES.extrusionSlide,
      MAPLIBRE_LINES.extrusionPlace,
      MAPLIBRE_LINES.extrusionLit,
    ],
    fragment: [MAPLIBRE_LINES.extrusionPaint],
  },
  water: {
    vertex: [MAPLIBRE_LINES.fillPlace],
    fragment: [MAPLIBRE_LINES.fillPaint],
  },
  hills: { vertex: [], fragment: [MAPLIBRE_LINES.hillsPaint] },
};

/** The two shaders with the light in them; `null` for a program that is
 *  none of ours, and `shaders: null` for one whose text has moved. */
export function lightShaders(
  own: Shaders,
  light: FlightLight,
  lat: number
): { part: Part; shaders: Shaders | null } | null {
  const part = partOf(own);
  if (!part) return null;
  const needs = LEANS_ON[part];
  const known =
    needs.vertex.every((line) => own.vertex.includes(line)) &&
    needs.fragment.every((line) => own.fragment.includes(line));
  if (!known) return { part, shaders: null };
  const shaders = {
    buildings: () => buildings(own, light, lat),
    shadows: () => shadows(own),
    water: () => water(own, light),
    hills: () => hills(own),
  }[part]();
  return { part, shaders };
}

export interface CityPatch {
  /** MapLibre's programs with the light in them, as they come to be. */
  readonly programs: readonly GlProgram[];
}

/**
 * Takes over how `gl` links a program, for a map just made that has linked
 * none. `onLinked` gives a new program this frame's light, or it would draw
 * once without; `onMissed` hears of a part that stays as MapLibre drew it.
 */
export function patchCity(
  gl: WebGL2RenderingContext,
  light: FlightLight,
  lat: number,
  {
    onLinked,
    onMissed,
  }: { onLinked: (program: GlProgram) => void; onMissed: (part: Part) => void }
): CityPatch {
  const programs: GlProgram[] = [];
  const link = gl.linkProgram;
  const write = (shader: WebGLShader, source: string) => {
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    return gl.getShaderParameter(shader, gl.COMPILE_STATUS) === true;
  };

  // Both halves are known only here, and both have compiled as MapLibre
  // wrote them: ours go in their place, and out again if they are refused.
  gl.linkProgram = function (program) {
    const attached = gl.getAttachedShaders(program) ?? [];
    const of = (type: number) =>
      attached.find((s) => gl.getShaderParameter(s, gl.SHADER_TYPE) === type);
    const vertex = of(gl.VERTEX_SHADER);
    const fragment = of(gl.FRAGMENT_SHADER);
    const own = {
      vertex: (vertex && gl.getShaderSource(vertex)) ?? "",
      fragment: (fragment && gl.getShaderSource(fragment)) ?? "",
    };
    const ours = lightShaders(own, light, lat);
    if (!vertex || !fragment || !ours) return link.call(gl, program);

    if (
      ours.shaders &&
      write(vertex, ours.shaders.vertex) &&
      write(fragment, ours.shaders.fragment)
    ) {
      link.call(gl, program);
      if (gl.getProgramParameter(program, gl.LINK_STATUS)) {
        const found = new Map<string, WebGLUniformLocation | null>();
        const linked: GlProgram = {
          program,
          at(name) {
            if (!found.has(name))
              found.set(name, gl.getUniformLocation(program, name));
            return found.get(name) ?? null;
          },
        };
        programs.push(linked);
        // MapLibre keeps count of the program in use, so it is put back.
        const inUse = gl.getParameter(
          gl.CURRENT_PROGRAM
        ) as WebGLProgram | null;
        gl.useProgram(program);
        onLinked(linked);
        gl.useProgram(inUse);
        return;
      }
    }
    logger.warn(
      `[RunFlyover] ${ours.part} not lit`,
      gl.getShaderInfoLog(vertex) || gl.getShaderInfoLog(fragment) || ""
    );
    write(vertex, own.vertex);
    write(fragment, own.fragment);
    link.call(gl, program);
    onMissed(ours.part);
  };
  return { programs };
}

/**
 * The run's line and the marks on it, as the graphics card draws them.
 * Every length that is a size on screen is in the drawing buffer's pixels;
 * every length on the ground is in metres.
 */

/** A phone takes the matrix in 32 bits, so it is already the route's own
 *  (`ribbonGeometry.ts`): metres from its first point to the screen. */
const COMMON = `#version 300 es
precision highp float;
uniform mat4 u_matrix;
uniform vec2 u_viewport;
uniform float u_lift;
`;

/** Into the distance with the city it runs through. */
const FADING = `
uniform float u_far;      // the distance the camera looks from, as w
float clearAt(float w) {
  return 1.0 - 0.88 * smoothstep(1.5, 4.0, w / u_far);
}
`;

/** How much of the pale end behind the runner is laid over gold. In full the
 *  fastest kilometre would be gold only once it was left behind, and it is
 *  while they run it that the flight names it. */
export const WARM_OVER_GOLD = 0.25;

/** The line's own colour along the run: gold over the fastest kilometre. */
const INK = `
uniform vec3 u_color, u_warm, u_gold;
uniform vec2 u_best;      // where the fastest kilometre starts and ends
uniform float u_soft;     // metres either side in which it turns to it
float bestAt(float dist) {
  return smoothstep(u_best.x - u_soft, u_best.x + u_soft, dist)
    * (1.0 - smoothstep(u_best.y - u_soft, u_best.y + u_soft, dist));
}
vec3 inkAt(float dist, float heat) {
  float best = bestAt(dist);
  return mix(mix(u_color, u_gold, best), u_warm,
    heat * mix(1.0, ${WARM_OVER_GOLD}, best));
}
`;

/** How wide the line is where it is, and how much of it is left to see. */
const LINE_SIZE = `${FADING}
uniform float u_focal;    // px a metre covers, times the distance it is at
uniform float u_widthM, u_minPx, u_maxPx, u_bias;
uniform float u_slope;    // 1 on hills, 0 where the ground is flat
// Times the distance: the part from metres is then one number at any depth.
float widthAt(float w) {
  return clamp(u_widthM * u_focal, u_minPx * w, u_maxPx * w);
}
// Lies flat, so on a slope the uphill half of it is under the ground. Its
// depth is the line's own, raised by as much as it is wide: whole along a
// hillside, still behind the hill in front.
float depthAt(vec4 p, float reach) {
  vec4 up = u_matrix[2] * u_slope * reach / u_focal;
  return (p.z + up.z) / (p.w + up.w) - u_bias;
}
`;

export const LINE_VERTEX = `${COMMON}${LINE_SIZE}${INK}
layout(location=0) in vec4 a_prev;  // metres east, metres south, distance, edge
layout(location=1) in vec4 a_pos;
layout(location=2) in vec4 a_next;
layout(location=3) in float z_prev;
layout(location=4) in float z_pos;
layout(location=5) in float z_next;
uniform float u_rest;     // 1 once the flight rests over the whole route
uniform float u_goldPx;
out float v_dist, v_side, v_end, v_half, v_clear;
void main() {
  vec4 p = u_matrix * vec4(a_pos.xy, z_pos + u_lift, 1.0);
  vec4 a = u_matrix * vec4(a_prev.xy, z_prev + u_lift, 1.0);
  vec4 b = u_matrix * vec4(a_next.xy, z_next + u_lift, 1.0);
  // Which way the line runs on the screen, left multiplied through by both
  // distances: a point behind the camera stays on its own side of it, where
  // dividing by its distance would have mirrored it across the picture.
  vec2 middle = u_viewport * 0.5;
  vec2 u = (p.xy * a.w - a.xy * p.w) * middle;
  vec2 v = (b.xy * p.w - p.xy * b.w) * middle;
  float lu = length(u), lv = length(v);
  u = lu > 1e-4 ? u / lu : (lv > 1e-4 ? v / lv : vec2(1.0, 0.0));
  v = lv > 1e-4 ? v / lv : u;
  vec2 t = u + v;
  t = length(t) > 1e-3 ? normalize(t) : v;
  vec2 n = vec2(-t.y, t.x);
  // The outside of a corner is further from its middle. Held, or a tight
  // one would throw a spike across the picture.
  float miter = 1.0 / max(0.625, dot(n, vec2(-v.y, v.x)));

  float edge = abs(a_pos.w);
  v_side = sign(a_pos.w);
  v_end = edge > 1.5 ? 1.0 : 0.0;
  float beyond = edge > 2.5 ? 1.0 : (edge > 1.5 ? -1.0 : 0.0);

  // Half the width, and one px to spare for the soft edge. At rest the
  // fastest kilometre is a stretch of a thin line and has to be found on it.
  float w = max(p.w, 0.0);
  float gold = u_rest * bestAt(a_pos.z);
  float wide = max(widthAt(w) * (1.0 + 0.4 * gold), u_goldPx * gold * w);
  float reach = 0.5 * wide + w;
  v_half = reach / max(p.w, 1.0);
  p.xy += (n * v_side * miter + t * beyond) * reach / middle;
  v_clear = clearAt(p.w);
  p.z = depthAt(p, reach) * p.w;
  gl_Position = p;
  v_dist = a_pos.z;
}`;

/** The run so far, or the road still to come. */
export const LINE_FRAGMENT = `#version 300 es
precision highp float;
${INK}
uniform bool u_ahead;
uniform float u_head;     // how far the runner has got, metres
uniform float u_tail;     // how long the warm end behind them is, metres
uniform float u_heat;     // how warm it is, 0 once the flight has landed
uniform float u_alpha;
uniform float u_ridge;    // how pale it is down its middle
in float v_dist, v_side, v_end, v_half, v_clear;
out vec4 o;
void main() {
  float behind = u_head - v_dist;
  if (u_ahead ? behind > 0.0 : behind < 0.0) discard;
  // 0 down the middle of the line, 1 at its edge, and round at its ends.
  float r = length(vec2(v_side, v_end));
  float inside = clamp(v_half * (1.0 - r), 0.0, 1.0);
  if (inside <= 0.0) discard;
  vec3 c = vec3(1.0);
  if (!u_ahead) {
    float heat = u_heat * exp(-behind / u_tail);
    float ridge = u_ridge * (1.0 - smoothstep(0.1, 0.85, r));
    c = mix(inkAt(v_dist, heat * 0.95), c, ridge);
  }
  o = vec4(c, 1.0) * inside * u_alpha * v_clear;
}`;

/**
 * The line's light, first of two passes: how near each pixel is to the
 * line, written into the picture's alpha and nowhere else, the nearest
 * stretch winning.
 *
 * Drawn as a wide strip like the line, it grew thorns: at five times the
 * line's width it is wider than the line's own steps, so it folds over
 * itself at every corner, and light laid on light shows. A run of laps
 * turned it white. The nearest stretch winning has no corners and no laps.
 */
export const GLOW_VERTEX = `${COMMON}${LINE_SIZE}${INK}
// A hillside under the lower half of the light is nearer the camera than the
// line is, and further along a slope this shallow than it looks. Raised by
// as little as the line, the light had teeth along that side.
const float RAISED = 8.0;
uniform float u_head;
uniform vec2 u_spread;   // the light's width in the line's: a thin one, a wide
// Close by, the line is wide enough to be seen for itself.
float lightAt(float w) {
  float px = widthAt(w) / w;
  return 0.5 * px * mix(u_spread.x, u_spread.y,
    smoothstep(0.5, 1.0, px / u_maxPx));
}
uniform bool u_part;     // the fastest kilometre's light, or all the rest
layout(location=0) in vec4 a_from;  // one stretch between two points
layout(location=1) in vec4 a_to;
layout(location=2) in float z_from;
layout(location=3) in float z_to;
flat out vec4 v_ends;    // px
flat out vec2 v_reach;   // px, at each end
flat out vec2 v_clear;
flat out vec2 v_along;   // metres along the run, at each end
void main() {
  gl_Position = vec4(2.0, 2.0, 2.0, 1.0);  // off the picture
  v_ends = vec4(0.0);
  v_reach = v_clear = v_along = vec2(1.0);
  // The strip's round ends and neighbours, and the break between two
  // pieces, are not stretches; nor is what has not been run.
  if (abs(a_from.w) > 1.5 || abs(a_to.w) > 1.5 || a_from.z >= u_head) return;
  // Nor is a stretch that is all the other part's.
  bool apart = a_to.z < u_best.x - u_soft || a_from.z > u_best.y + u_soft;
  bool within = a_from.z > u_best.x + u_soft && a_to.z < u_best.y - u_soft;
  if (u_part ? apart : within) return;
  float run = min(1.0, (u_head - a_from.z) / max(a_to.z - a_from.z, 1e-3));
  vec4 a = u_matrix * vec4(a_from.xy, z_from + u_lift, 1.0);
  vec4 b = u_matrix * vec4(
    mix(a_from.xy, a_to.xy, run), mix(z_from, z_to, run) + u_lift, 1.0);
  // Cut at the camera, or an end behind it lands on the wrong side.
  float near = 0.05 * u_far;
  if (max(a.w, b.w) < near) return;
  if (a.w < near) a = mix(a, b, (near - a.w) / (b.w - a.w));
  if (b.w < near) b = mix(b, a, (near - b.w) / (a.w - b.w));

  vec2 pa = (a.xy / a.w * 0.5 + 0.5) * u_viewport;
  vec2 pb = (b.xy / b.w * 0.5 + 0.5) * u_viewport;
  v_ends = vec4(pa, pb);
  v_reach = vec2(lightAt(a.w), lightAt(b.w));
  v_clear = vec2(clearAt(a.w), clearAt(b.w));
  v_along = vec2(a_from.z, mix(a_from.z, a_to.z, run));

  vec2 along = pb - pa;
  along = dot(along, along) > 1e-6 ? normalize(along) : vec2(1.0, 0.0);
  float side = float(gl_VertexID & 1) * 2.0 - 1.0;
  bool last = gl_VertexID > 1;
  vec2 corner = (last ? pb + along * v_reach.y : pa - along * v_reach.x)
    + vec2(-along.y, along.x) * side * max(v_reach.x, v_reach.y);
  gl_Position = vec4(
    corner / u_viewport * 2.0 - 1.0,
    last ? depthAt(b, RAISED * v_reach.y * b.w)
      : depthAt(a, RAISED * v_reach.x * a.w),
    1.0);
}`;

export const GLOW_FRAGMENT = `#version 300 es
precision highp float;
${INK}
uniform float u_alpha;
uniform bool u_part;
flat in vec4 v_ends;
flat in vec2 v_reach, v_clear, v_along;
out vec4 o;
void main() {
  vec2 along = v_ends.zw - v_ends.xy;
  vec2 from = gl_FragCoord.xy - v_ends.xy;
  float long2 = dot(along, along);
  float t = long2 > 1e-6 ? clamp(dot(from, along) / long2, 0.0, 1.0) : 0.0;
  float r = length(from - along * t) / mix(v_reach.x, v_reach.y, t);
  if (r >= 1.0) discard;
  float g = 1.0 - r;
  g = g * g * (3.0 - 2.0 * g);
  float best = bestAt(mix(v_along.x, v_along.y, t));
  g *= g * (u_part ? best : 1.0 - best);
  o = vec4(0.0, 0.0, 0.0, g * u_alpha * mix(v_clear.x, v_clear.y, t));
}`;

/**
 * The second pass, over the whole picture: paints the light through that
 * alpha, warm around the runner, and makes the picture whole again. What is
 * under it darkens by as much, so the line stands out on a pale roof too.
 */
export const WASH_VERTEX = `${COMMON}
uniform vec3 u_at;        // the runner
out vec2 v_px;
flat out vec2 v_runner;   // px
void main() {
  vec2 corner = vec2(gl_VertexID & 1, gl_VertexID >> 1);
  v_px = corner * u_viewport;
  vec4 runner = u_matrix * vec4(u_at.xy, u_at.z + u_lift, 1.0);
  v_runner = runner.w > 0.0
    ? (runner.xy / runner.w * 0.5 + 0.5) * u_viewport
    : vec2(-1e5);
  gl_Position = vec4(corner * 2.0 - 1.0, 0.0, 1.0);
}`;

export const WASH_FRAGMENT = `#version 300 es
precision highp float;
uniform float u_reach;    // px the warmth goes from the runner
uniform float u_heat, u_strength;
uniform vec3 u_color, u_warm;
in vec2 v_px;
flat in vec2 v_runner;
out vec4 o;
void main() {
  float heat = u_heat * exp(-distance(v_px, v_runner) / u_reach);
  o = vec4(mix(u_color, u_warm, heat) * u_strength * (1.0 + heat), 1.0);
}`;

/** A round mark standing at one place, the same size however far it is. */
export const MARK_VERTEX = `${COMMON}
uniform vec3 u_at;
uniform float u_size;     // px across
out vec2 v_px;
void main() {
  vec2 corner = vec2(gl_VertexID & 1, gl_VertexID >> 1) - 0.5;
  v_px = corner * u_size;
  gl_Position = u_matrix * vec4(u_at.xy, u_at.z + u_lift, 1.0);
  gl_Position.xy += corner * u_size / u_viewport * 2.0 * gl_Position.w;
}`;

export const MARK_FRAGMENT = `#version 300 es
precision highp float;
uniform float u_size, u_disc, u_ring;   // px: across, and the two radii
uniform vec4 u_fill, u_edge, u_glow;    // each colour, and its strength
in vec2 v_px;
out vec4 o;
void main() {
  float r = length(v_px);
  float disc = clamp(u_disc - r + 0.5, 0.0, 1.0);
  float ring = clamp(u_ring - r + 0.5, 0.0, 1.0) - disc;
  float glow = max(0.0, 1.0 - r / (u_size * 0.5));
  glow = glow * glow * u_glow.a * (1.0 - disc - ring);
  // The light around it is half paint, so it reads on a pale roof too.
  o = vec4(u_glow.rgb, 0.5) * glow
    + vec4(u_edge.rgb, 1.0) * ring * u_edge.a
    + vec4(u_fill.rgb, 1.0) * disc * u_fill.a;
}`;

/** A post: a picture standing on its foot, one size however far it is. It is
 *  as far away as the middle of it would be, up in the air: at its foot, half
 *  the hills it stands on would be in front of it. */
export const POST_VERTEX = `${COMMON}${FADING}
uniform float u_focal;    // px a metre covers, times the distance it is at
uniform vec3 u_at;
uniform vec2 u_size;      // px
uniform vec2 u_cell;      // where in the sheet it is, across: from and to
uniform float u_bias;
out vec2 v_uv;
out float v_clear;
void main() {
  vec2 corner = vec2(gl_VertexID & 1, gl_VertexID >> 1);
  v_uv = vec2(mix(u_cell.x, u_cell.y, corner.x), 1.0 - corner.y);
  gl_Position = u_matrix * vec4(u_at.xy, u_at.z + u_lift, 1.0);
  float w = gl_Position.w;
  v_clear = clearAt(w);
  gl_Position.xy += (corner - vec2(0.5, 0.0)) * u_size / u_viewport * 2.0 * w;
  vec4 up = u_matrix[2] * 0.5 * u_size.y * max(w, 0.0) / u_focal;
  gl_Position.z = ((gl_Position.z + up.z) / (w + up.w) - u_bias) * w;
}`;

export const POST_FRAGMENT = `#version 300 es
precision highp float;
uniform sampler2D u_sheet;
uniform float u_alpha;
uniform float u_whole;    // 1 for one the distance does not dim
in vec2 v_uv;
in float v_clear;
out vec4 o;
void main() {
  o = texture(u_sheet, v_uv) * u_alpha * max(v_clear, u_whole);
}`;

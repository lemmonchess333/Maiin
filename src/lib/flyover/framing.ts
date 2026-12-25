/**
 * What the flight's camera sees: where a place on the ground lands on the
 * screen, and the closest it can stand with the whole route in the part of
 * the screen the words leave free. MapLibre's own fit forgets the tilt, and
 * stands half to one zoom level further off than it need.
 */
import { clamp, mix } from "./curves";

const RAD = Math.PI / 180;
/** Metres to a degree of latitude. */
export const DEGREE_M = 111_195;
const EARTH_ROUND_M = 40_075_016.7;

/** The map draws hills this much taller than they are, which is its own
 *  `TERRAIN_EXAGGERATION`: the map's file is too much to read here. */
export const HILLS_TALLER = 1.35;

/** The lens, as tall as it sees. MapLibre's own 37 degrees is a long one: it
 *  flattens a city, and shows no sky from here. */
export const LENS_DEG = 50;

/** Metres east and north of the route's first point, and how far over the
 *  ground the camera looks at, on a route with hills. */
export type Place = readonly [east: number, north: number, up?: number];

/** The screen, and the part of it the words leave free. CSS pixels. */
export interface FlightFrame {
  width: number;
  height: number;
  /** Down to here is the title's, in flight. */
  top: number;
  /** Up to here from the foot of the screen is the figures'. */
  bottom: number;
  /** How far down the screen the camera's look point is. */
  anchor: number;
  /** The whole route keeps this far from each side. */
  side: number;
}

/** The look point is two thirds of the way down what is free: two thirds
 *  of the road is ahead. */
const LOOK_ROOM = 0.667;
export const UNDER_TITLE_PX = 12;
/** At rest the route keeps clear of the title by this much more, which is a
 *  post standing on its furthest point. */
const REST_CLEAR_PX = 40;
/** And of the words at the foot by the shade they stand on, which goes on
 *  this far over them: a white dot in it was a grey one. No more than this
 *  much of what is free, which the largest text leaves little of. */
const SHADE_PX = 50;
const SHADE_MOST = 0.17;
const SIDE_PX = 36;
/** No part of it further off than this many times as far as what the camera
 *  looks at: the haze starts there, and past it the ground does not reach
 *  the horizon. */
const FURTHEST = 2.2;
/** The most of the screen each may take from the picture: with the largest
 *  text on the smallest phone the words would leave none. */
const HEAD_MOST = 0.3;
const FOOT_MOST = 0.55;

/** The frame for a screen whose words take `headPx` at its top and `footPx`
 *  at its foot, and stand `sidePx` in from its sides. */
export function frameFor(
  width: number,
  height: number,
  words: { headPx: number; footPx: number; sidePx?: number }
): FlightFrame {
  const top = Math.min(words.headPx + UNDER_TITLE_PX, height * HEAD_MOST);
  const bottom = Math.min(words.footPx, height * FOOT_MOST);
  return {
    width,
    height,
    top,
    bottom,
    anchor: top + LOOK_ROOM * (height - top - bottom),
    side: words.sidePx ?? SIDE_PX,
  };
}

/** What puts MapLibre's centre at the frame's look point. */
export function paddingFor({ height, anchor }: FlightFrame) {
  const lower = 2 * anchor - height;
  return {
    top: Math.max(0, lower),
    bottom: Math.max(0, -lower),
    left: 0,
    right: 0,
  };
}

/** How far the camera is from what it looks at, in pixels of the screen. */
export const cameraPx = (height: number) =>
  height / 2 / Math.tan((LENS_DEG * RAD) / 2);

/** Pixels to a metre at the look point, and the zoom that has it. */
export const pxPerMetre = (zoom: number, lat: number) =>
  (512 * 2 ** zoom) / (EARTH_ROUND_M * Math.cos(lat * RAD));
export const zoomFor = (pxM: number, lat: number) =>
  Math.log2((pxM * EARTH_ROUND_M * Math.cos(lat * RAD)) / 512);

/** Where a place `east` and `north` metres from the look point is on the
 *  screen: pixels right of it and up from it. Null behind the camera. */
export function onScreen(
  east: number,
  north: number,
  view: { bearing: number; pitch: number; pxM: number; cameraPx: number }
): { right: number; up: number } | null {
  const turn = view.bearing * RAD;
  const tilt = view.pitch * RAD;
  const right = (east * Math.cos(turn) - north * Math.sin(turn)) * view.pxM;
  const ahead = (east * Math.sin(turn) + north * Math.cos(turn)) * view.pxM;
  const depth = view.cameraPx + ahead * Math.sin(tilt);
  if (depth <= 1) return null;
  const shrink = view.cameraPx / depth;
  return { right: right * shrink, up: ahead * Math.cos(tilt) * shrink };
}

/** The route's outermost points. A flat shape seen from anywhere keeps its
 *  outermost points outermost, so these are all a fit has to look at. */
export function outline(places: readonly Place[]): Place[] {
  const sorted = [...places].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  if (sorted.length < 3) return sorted;
  const half = (from: Place[]) => {
    const kept: Place[] = [];
    for (const p of from) {
      while (kept.length > 1) {
        const [a, b] = kept.slice(-2);
        const turn =
          (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]);
        if (turn > 0) break;
        kept.pop();
      }
      kept.push(p);
    }
    return kept.slice(0, -1);
  };
  return [...half(sorted), ...half(sorted.reverse())];
}

export interface Fit {
  /** What it looks at, metres from the route's first point. */
  east: number;
  north: number;
  pxM: number;
  /** Pixels to a metre at the route's own middle: how large it is seen. */
  size: number;
}

/** No closer than about zoom 17.7: past it there is no map left to see. */
const CLOSEST_PX_M = 3.2;

/** The closest the camera can stand, at this bearing and tilt, with every
 *  one of `places` in the free part of the frame, and still have them there
 *  when it sways `swayDeg` either way about what it looks at.
 *
 *  Each edge of the free part is a plane through the camera, and where the
 *  camera can be with every place inside four planes is worked out rather
 *  than searched for. How far it is from the route is what counts, and not
 *  from what it looks at: far enough in front of a route, a camera that
 *  stands close to the ground has all of it in a line on the horizon. */
export function fitWhole(
  places: readonly Place[],
  bearing: number,
  pitch: number,
  frame: FlightFrame,
  swayDeg: number
): Fit {
  const far = cameraPx(frame.height);
  const sin = Math.sin(pitch * RAD);
  const cos = Math.cos(pitch * RAD);
  const side = frame.width / 2 - frame.side;
  const up = Math.min(
    frame.anchor - frame.top - REST_CLEAR_PX,
    ((far * cos) / sin) * (1 - 1 / FURTHEST)
  );
  const free = frame.height - frame.bottom - frame.top;
  const down =
    frame.height -
    frame.bottom -
    frame.anchor -
    Math.min(SHADE_PX, SHADE_MOST * free);
  const turnE = Math.cos(bearing * RAD);
  const turnN = Math.sin(bearing * RAD);
  /** Metres right of the route's first point and ahead of it, as it looks.
   *  A place up a hill is seen where the ground behind it would be. */
  const seen = places.map(([east, north, over = 0]): Place => [
    east * turnE - north * turnN,
    east * turnN + north * turnE + (over * sin) / cos,
  ]);

  /** Swaying one way is the route turning the other, about the look point. */
  const swayed = (about: Place): Place[] =>
    [-swayDeg, 0, swayDeg].flatMap((turned) => {
      const c = Math.cos(turned * RAD);
      const s = Math.sin(turned * RAD);
      return seen.map(([right, ahead]): Place => {
        const [r, a] = [right - about[0], ahead - about[1]];
        return [about[0] + r * c - a * s, about[1] + r * s + a * c];
      });
    });

  /** Where to look, and from how far, for these to fit. */
  const stand = (all: readonly Place[]) => {
    let [near, last] = [Infinity, -Infinity];
    let [toRight, toLeft] = [-Infinity, -Infinity];
    for (const [r, a] of all) {
      near = Math.min(near, a);
      last = Math.max(last, a);
      toRight = Math.max(toRight, far * r - side * a * sin);
      toLeft = Math.max(toLeft, -far * r - side * a * sin);
    }
    // Between the sides. `depth` is from the camera to the first point's own
    // distance along the way it looks.
    const wide = (toRight + toLeft) / (2 * side);
    // Between the title and the foot, `spare` pixels inside both.
    const above = (spare: number) =>
      (up - spare) / (far * cos - (up - spare) * sin);
    const below = (spare: number) =>
      (down - spare) / (far * cos + (down - spare) * sin);
    const tall = (spare: number) =>
      (last * (1 - below(spare) * sin) - near * (1 + above(spare) * sin)) /
      (above(spare) + below(spare));
    const depth = Math.max(wide, tall(0));
    // A wide route has room over it and under it: the same of each.
    let [spare, most] = [0, (up + down) / 2 - 0.5];
    for (let i = 0; i < 16; i++) {
      const more = (spare + most) / 2;
      if (tall(more) <= depth) spare = more;
      else most = more;
    }
    const away = Math.max(
      (depth + last * sin) / (1 + above(spare) * sin),
      far / CLOSEST_PX_M
    );
    const ahead =
      away > far / CLOSEST_PX_M
        ? last - above(spare) * away
        : (last - above(0) * away + near + below(0) * away) / 2;
    const at: Place = [(toRight - toLeft) / (2 * far), ahead];
    return { at, away, middle: (near + last) / 2 };
  };

  // The sway is about a point that depends on the fit: a few rounds and it
  // no longer moves.
  let fit = stand(seen);
  if (swayDeg > 0) for (let i = 0; i < 6; i++) fit = stand(swayed(fit.at));
  const [right, ahead] = fit.at;
  return {
    east: right * turnE + ahead * turnN,
    north: ahead * turnE - right * turnN,
    pxM: far / fit.away,
    size: far / (fit.away + (fit.middle - ahead) * sin),
  };
}

/** Where the camera is, and how it looks. */
export interface Pose {
  lon: number;
  lat: number;
  zoom: number;
  /** Degrees, unwrapped: it may pass 360, so two moments always turn the
   *  short way between them. */
  bearing: number;
  pitch: number;
}

/** `share` of the way from one pose to another as one move. The zoom is
 *  even, which looks even; the look point goes with the width of the
 *  picture, so every place on the ground crosses the screen in a straight
 *  line. */
export function between(from: Pose, to: Pose, share: number): Pose {
  const levels = (from.zoom - to.zoom) * Math.LN2;
  const across =
    Math.abs(levels) < 1e-3
      ? share
      : Math.expm1(share * levels) / Math.expm1(levels);
  return {
    lon: mix(from.lon, to.lon, across),
    lat: mix(from.lat, to.lat, across),
    zoom: mix(from.zoom, to.zoom, share),
    bearing: mix(from.bearing, to.bearing, share),
    pitch: mix(from.pitch, to.pitch, share),
  };
}

/** Held to the zooms a map of streets has something to show at. */
export const holdZoom = (zoom: number) => clamp(zoom, 12.8, 17);

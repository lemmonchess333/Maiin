/**
 * How the camera stands over hills. Left to itself MapLibre keeps the middle
 * of the view on the ground, frame by frame, and at a kilometre a second the
 * whole country heaved with every ridge that passed under it. An aeroplane
 * does not do that: this one knows what is coming, and rises for a hill
 * before it is there. It knows what is behind it too: going down a hill the
 * camera, half a kilometre back, was in the hill.
 */
import { LngLat, type Map as MapLibreMap } from "maplibre-gl";
import { clamp, onSpline } from "./curves";
import { DEGREE_M, pxPerMetre, type Pose } from "./framing";

const RAD = Math.PI / 180;

export interface Stance {
  /** What it looks at is this high, metres. */
  height: number;
  /** It looks this much further down than the plan has it, degrees. */
  tilt: number;
}

type HeightAt = (place: { lon: number; lat: number }) => number;

/** The land is read this often along the film, and evened out over this
 *  many of those either side: a ridge is gone from it, a mountain is not. */
const STEP_MS = 100;
const SIDE = 9;
const WEIGHTS = Array.from(
  { length: 2 * SIDE - 1 },
  (_, i) => Math.cos((Math.PI * (i + 1 - SIDE)) / (2 * SIDE)) ** 2
);
/** The camera keeps this much of its distance to the runner clear of the
 *  land under it, and less the nearer the runner that is. */
const CLEAR = 0.1;
/** Places between the two the land is read at. */
const LOOKS = 6;
/** It looks no further down than this for any hill, degrees. */
const LEAST_PITCH = 35;

/** Each worked out once, when it is first wanted. */
function kept(work: (i: number) => number): (i: number) => number {
  const known = new Map<number, number>();
  return (i) => {
    let value = known.get(i);
    if (value === undefined) known.set(i, (value = work(i)));
    return value;
  };
}

/** The values about `i` evened out, by what is known of them. */
function evened(value: (i: number) => number, i: number): number {
  let sum = 0;
  let weights = 0;
  WEIGHTS.forEach((weight, k) => {
    const here = value(i + k + 1 - SIDE);
    if (Number.isNaN(here)) return;
    sum += weight * here;
    weights += weight;
  });
  return weights > 0 ? sum / weights : NaN;
}

/** How to stand over the land at any time of one film. Null where none of
 *  the land is known: MapLibre says 0 for what has not come. `eyePx` is how
 *  far the camera is from what it looks at, in pixels. */
export function stanceOver(
  way: (ms: number) => Pose,
  heightAt: HeightAt,
  eyePx: number
): (ms: number) => Stance | null {
  const poseAt = (i: number) => way(Math.max(0, i * STEP_MS));
  const land = kept((i) => heightAt(poseAt(i)) || NaN);
  const height = kept((i) => evened(land, i));
  /** How far down it has to look for the land behind what it looks at to
   *  be under the way it looks. */
  const needed = kept((i) => {
    const { lon, lat, zoom, bearing, pitch } = poseAt(i);
    const off = eyePx / pxPerMetre(zoom, lat);
    const back = off * Math.sin(pitch * RAD);
    let rise = 0;
    for (let k = 1; k <= LOOKS; k++) {
      const share = k / LOOKS;
      const north = -back * share * Math.cos(bearing * RAD);
      const east = -back * share * Math.sin(bearing * RAD);
      const there = heightAt({
        lon: lon + east / (DEGREE_M * Math.cos(lat * RAD)),
        lat: lat + north / DEGREE_M,
      });
      if (there === 0) continue;
      const above = there - height(i) + CLEAR * off * share;
      rise = Math.max(rise, Math.atan2(above, back * share) / RAD);
    }
    return clamp(rise - (90 - pitch), 0, Math.max(0, pitch - LEAST_PITCH)) || 0;
  });
  // The most of what is near, evened out, is never less than is needed.
  const most = kept((i) => {
    let at = 0;
    for (let k = 1 - SIDE; k < SIDE; k++) at = Math.max(at, needed(i + k));
    return at;
  });
  const tilt = kept((i) => evened(most, i));
  return (ms) => {
    const i = Math.floor(ms / STEP_MS);
    const u = ms / STEP_MS - i;
    const up = onSpline(height, i, u);
    return Number.isNaN(up) ? null : { height: up, tilt: onSpline(tilt, i, u) };
  };
}

/** What is different when the land itself changes, as a closer height tile
 *  comes or the camera goes to look elsewhere, is let go of at this rate a
 *  second, as the camera's own moves are. */
const SETTLES = 4;

/** The land as one film sees it, with the height tiles there are. */
interface Over {
  way: (ms: number) => Pose;
  zoom: number;
  at: (ms: number) => Stance | null;
}

export class SteadyGround {
  private over: Over | null = null;
  /** How the camera was put last. Null when that was not done here. */
  private last: { ms: number; atMs: number; stance: Stance } | null = null;
  private off: Stance = { height: 0, tilt: 0 };
  private offSince = 0;
  private fresh = false;

  /** A height tile has come. */
  changed() {
    this.over = null;
  }

  /** The next picture is a new one: nothing is carried over to it. */
  cut() {
    this.last = null;
    this.fresh = true;
  }

  /** The map is in someone's hands: it is where they leave it. */
  letGo() {
    this.last = null;
  }

  /** How to stand when the film is at `ms`, with the camera going `way`.
   *  Null where the map is to say: on the flat, and before it has any
   *  heights. */
  stance(
    map: MapLibreMap,
    way: (ms: number) => Pose,
    ms: number,
    atMs: number,
    eyePx: number
  ): Stance | null {
    const before = this.over;
    const over = this.read(map, way, eyePx);
    const now = over?.at(ms);
    if (!over || !now) {
      this.last = null;
      return null;
    }
    const { last } = this;
    if (!last) {
      // From where the map had it. It has 0 until the first tile comes, and
      // then the whole country goes up at once: the camera with it.
      const was = map.getCameraTargetElevation();
      const asIs = this.fresh || was === 0;
      this.off = asIs
        ? { height: 0, tilt: 0 }
        : { height: was - now.height, tilt: -now.tilt };
      this.offSince = atMs;
    } else if (over !== before) {
      const again = over.at(last.ms) ?? now;
      this.off = {
        height: last.stance.height - again.height,
        tilt: last.stance.tilt - again.tilt,
      };
      this.offSince = last.atMs;
    }
    this.fresh = false;
    const sec = Math.max(0, atMs - this.offSince) / 1000;
    const left = (1 + SETTLES * sec) * Math.exp(-SETTLES * sec);
    const stance = {
      height: now.height + this.off.height * left,
      tilt: now.tilt + this.off.tilt * left,
    };
    this.last = { ms, atMs, stance };
    return stance;
  }

  private read(
    map: MapLibreMap,
    way: (ms: number) => Pose,
    eyePx: number
  ): Over | null {
    const terrain = map.getTerrain() ? map.terrain : null;
    if (!terrain) return (this.over = null);
    // The closest tiles this zoom draws, as MapLibre asks for its own.
    const zoom = Math.floor(map.getZoom());
    if (this.over?.way === way && this.over.zoom === zoom) return this.over;
    const heightAt: HeightAt = ({ lon, lat }) =>
      terrain.getElevationForLngLatZoom(new LngLat(lon, lat), zoom);
    return (this.over = { way, zoom, at: stanceOver(way, heightAt, eyePx) });
  }
}

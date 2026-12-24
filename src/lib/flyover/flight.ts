/**
 * One run's flight, planned before it flies: the track, the camera's path
 * along it, and the clock they share. The screen plays it and the video
 * records it, from the same plan.
 */
import type { GPSPoint } from "@/lib/gps";
import {
  buildFlyoverCamera,
  buildFlyoverTrack,
  finishFlightMs,
  flightTiming,
  sampleFlyover,
} from "@/lib/runFlyover";
import { createFlightClock, momentOf } from "./clock";
import { lightFor } from "./light";

/** The run as it is flown. */
export interface FlownRun {
  /** The route with its private parts cut out. */
  points: GPSPoint[];
  /** The run's distance, metres: what the count lands on. The route is
   *  flown without its private ends, so its own length is less. */
  distanceM: number;
  durationSec: number;
  avgPaceSecPerKm: number;
}

/** Where the camera looks, as MapLibre's `jumpTo` takes it. */
export interface FlightView {
  center: [number, number];
  zoom: number;
  pitch: number;
  bearing: number;
  padding: { top: number; bottom: number; left: number; right: number };
}

/** Low enough for the horizon to be in the picture, and the sky over it. */
const CHASE_PITCH_DEG = 70;
/** The lens, as tall as it sees. MapLibre's own 37 degrees is a long one: it
 *  flattens a city, and shows no sky from here. */
export const LENS_DEG = 50;
export const OVERVIEW_PITCH_DEG = 40;
/** How far the camera rises over the middle of the flight, zoom levels. */
const CRUISE_RISE = 0.5;
/** The finish's words stand over the foot of the map, so its camera holds
 *  the runner above the middle, px. The player's runner is in the middle. */
const FINISH_PADDING = { top: 60, bottom: 240, left: 0, right: 0 };
const NO_PADDING = { top: 0, bottom: 0, left: 0, right: 0 };

/** Null for a route too short to fly. `finish` is the flight a run's finish
 *  opens on; `still` (Reduce Motion) starts at its end. */
export function planFlight(
  run: FlownRun,
  { finish, still }: { finish: boolean; still: boolean }
) {
  const track = buildFlyoverTrack(
    run.points,
    run.durationSec,
    run.avgPaceSecPerKm,
    run.distanceM
  );
  if (!track) return null;
  const cruiseMs = finish
    ? finishFlightMs(track.totalDistM)
    : track.defaultDurationMs;
  const timing = flightTiming(cruiseMs);
  const clock = createFlightClock(still ? timing.durationMs : 0);
  const cameraAt = buildFlyoverCamera(track);
  const padding = finish ? FINISH_PADDING : NO_PADDING;
  return {
    run,
    track,
    timing,
    clock,
    /** The light the run had, which the whole map is drawn in. */
    light: lightFor(run.points),
    padding,
    /** Metres of the run a second of film. */
    cruiseMps: track.totalDistM / (cruiseMs / 1000),
    now: momentOf(clock, (ms) => sampleFlyover(track, timing.progressAt(ms))),
    /** The chase, at one place along the run. */
    chaseView(progress: number): FlightView {
      const look = cameraAt(progress);
      return {
        center: [look.lon, look.lat],
        bearing: look.bearing,
        pitch: CHASE_PITCH_DEG,
        zoom: track.chaseZoom - CRUISE_RISE * Math.sin(progress * Math.PI),
        padding,
      };
    },
  };
}

export type PlannedFlight = NonNullable<ReturnType<typeof planFlight>>;

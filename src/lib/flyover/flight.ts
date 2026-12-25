/**
 * One run's flight: the track, the film planned over it (`shots.ts`) and the
 * clock they share. The screen plays it and the video records it.
 */
import type { GPSPoint } from "@/lib/gps";
import {
  acrossTheDateLine,
  buildFlyoverTrack,
  sampleFlyover,
  type FlyoverSample,
  type FlyoverTrack,
} from "@/lib/runFlyover";
import { lapMetresFor } from "@/lib/distanceUnits";
import { createFlightClock, momentOf, type FlightClock } from "./clock";
import type { RunTotals } from "./figures";
import { paddingFor, type FlightFrame, type Pose } from "./framing";
import { lightFor } from "./light";
import {
  captionsFor,
  fastestLap,
  lapStretch,
  momentsOf,
  postsFor,
  type FlightCaption,
  type FlightSplit,
  type FlightMoment,
} from "./moments";
import { shapeOf } from "./shape";
import { FILM_SWAY_DEG, planShots, type FlightShots } from "./shots";

/** The run as it is flown. Its totals are its page's: the route is flown
 *  without its private ends, so its own length and climb are less. */
export interface FlownRun extends RunTotals {
  /** The route with its private parts cut out. */
  points: GPSPoint[];
  durationSec: number;
  /** The run's whole laps of `unit`, as its page lists them. Without them
   *  no kilometre is the fastest, and no lap has a time. */
  splits?: readonly FlightSplit[];
}

/** Where the camera looks, as MapLibre's `jumpTo` takes it. */
export interface FlightView {
  center: [number, number];
  zoom: number;
  pitch: number;
  bearing: number;
  padding: { top: number; bottom: number; left: number; right: number };
}

/** A lap's time stands for this long after it is passed, and for no more
 *  than this much of the next, or there is always one there and none is news.
 *  Only in a film slow enough for each to be read. */
const LAP_SHOWN_MS = 1_400;
const LAP_SHOWN_SHARE = 0.4;
const LAPS_APART_MS = 1_250;
/** The fastest is said while it is gold on the road, and then let go. */
const BEST_LINGERS_MS = 300;

/** What the flight is before the screen has been measured for it: over the
 *  route's first point. Nothing is drawn from it. */
function unplanned(lon: number, lat: number, totalDistM: number): FlightShots {
  const rest = { lon, lat, zoom: 14, bearing: 0, pitch: 0 };
  return {
    durationMs: 0,
    landedMs: 0,
    rest,
    cruiseMps: 0,
    moments: [],
    whole: () => rest,
    at: (ms) => ({ ...rest, distM: ms > 0 ? totalDistM : 0 }),
    msAtDistance: (distM) => (distM > 0 ? 1 : 0),
  };
}

/** The run as every film of it has it. */
interface FlownTrack {
  track: FlyoverTrack;
  lapM: number;
  moments: FlightMoment[];
  laps: ReturnType<typeof captionsFor>;
  /** The number of its fastest kilometre. */
  fastest: number | null;
}

/** One film of the run with a clock of its own: the one on the screen, or
 *  the one a video is made of. */
function createReel(
  { track, lapM, moments, laps, fastest }: FlownTrack,
  clock: FlightClock
) {
  const { totalDistM } = track;
  let shots = unplanned(track.points[0].lon, track.points[0].lat, totalDistM);
  let frame: FlightFrame | null = null;
  const reading = () =>
    momentOf(clock, (ms): FlyoverSample =>
      sampleFlyover(track, shots.at(ms).distM / totalDistM)
    );
  let moment = reading();
  const now = () => moment();
  return {
    clock,
    /** The film as it stands, and the part of the screen it is planned for. */
    get shots() {
      return shots;
    },
    get frame() {
      return frame;
    },
    now,
    /** Another film, with its clock at `ms`: the old time says another place
     *  in it. */
    load(film: FlightShots, onFrame: FlightFrame, ms: number) {
      shots = film;
      frame = onFrame;
      moment = reading();
      clock.set(ms);
    },
    /** A pose as MapLibre takes it. */
    viewOf: ({ lon, lat, zoom, bearing, pitch }: Pose): FlightView => ({
      center: [lon, lat],
      zoom,
      bearing,
      pitch,
      padding: frame
        ? paddingFor(frame)
        : { top: 0, bottom: 0, left: 0, right: 0 },
    }),
    /** What is worth saying at this moment, in one line. `held` is a flight
     *  that is not flying: it says which lap the runner stands in. The same
     *  object for as long as it says the same. */
    caption(held: boolean): FlightCaption | null {
      const { ms } = clock;
      // Over the whole route, the best of it.
      if (ms >= shots.landedMs && ms > 0) return moments[0]?.caption ?? null;
      const slowed = shots.moments.find(
        ({ fromMs, toMs }) => ms >= fromMs && ms <= toMs
      );
      if (slowed)
        return moments.find(({ kind }) => kind === slowed.kind)!.caption;
      const { distM } = now();
      const lap = Math.floor(distM / lapM);
      // Gold in the words for as long as it is gold on the road.
      if (held || lap + 1 === fastest) return laps[lap] ?? null;
      if (lap === 0) return null;
      const lapMs = (lapM / shots.cruiseMps) * 1000;
      const shownMs =
        lap === fastest
          ? BEST_LINGERS_MS
          : lapMs < LAPS_APART_MS
            ? 0
            : Math.min(LAP_SHOWN_MS, lapMs * LAP_SHOWN_SHARE);
      return ms - shots.msAtDistance(lap * lapM) < shownMs
        ? (laps[lap - 1] ?? null)
        : null;
    },
  };
}

export type Reel = ReturnType<typeof createReel>;

/** Null for a route too short to fly. `finish` is the flight a run's finish
 *  opens on; `still` (Reduce Motion) starts at its end. */
export function planFlight(
  flown: FlownRun,
  { finish, still }: { finish: boolean; still: boolean }
) {
  // The ghost is found on these points, so they go on as the track does.
  const run = { ...flown, points: acrossTheDateLine(flown.points) };
  const track = buildFlyoverTrack(
    run.points,
    run.durationSec,
    run.avgPaceSecPerKm,
    run.distanceM
  );
  if (!track) return null;
  const { totalDistM } = track;
  const moments = momentsOf(track, run.splits, run.unit);
  const fastest = fastestLap(run.splits);
  const best = fastest && lapStretch(fastest, run.unit);
  const asFlown: FlownTrack = {
    track,
    lapM: lapMetresFor(run.unit),
    moments,
    laps: captionsFor(run.splits, run.unit),
    fastest: fastest?.km ?? null,
  };
  const reel = createReel(asFlown, createFlightClock(still ? 1 : 0));
  const { clock, now, load } = reel;
  return Object.assign(reel, {
    run,
    track,
    /** The light the run had, which the whole map is drawn in. */
    light: lightFor(run.points),
    /** The fastest kilometre, the posts and the timeline's shape: what is
     *  drawn of the run beside its line. */
    best,
    posts: postsFor(totalDistM, run.unit, best),
    shape: shapeOf(track),
    /** Plans the film for a screen, or again for another speed, and goes on
     *  from the same place in the run. A tenth of a second's work on an old
     *  phone: never while something is being drawn. */
    layOut(onFrame: FlightFrame, speed: number) {
      const { distM } = now();
      const landed = clock.ms >= reel.shots.landedMs && clock.ms > 0;
      const kind = finish ? "finish" : "player";
      const film = planShots(track, { kind, frame: onFrame, moments, speed });
      load(film, onFrame, landed ? film.durationMs : film.msAtDistance(distM));
    },
    /** The film a video is made of, whichever flight asked for it. The one
     *  on the screen stays where it is. */
    film(onFrame: FlightFrame): Reel {
      const film = createReel(asFlown, createFlightClock());
      const shots = planShots(track, {
        kind: "finish",
        frame: onFrame,
        moments,
        swayDeg: FILM_SWAY_DEG,
      });
      film.load(shots, onFrame, 0);
      return film;
    },
  });
}

export type PlannedFlight = NonNullable<ReturnType<typeof planFlight>>;

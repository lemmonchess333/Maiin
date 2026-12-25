/**
 * Makes the video of a flight. It is one film whichever screen asks for it:
 * the finish's, in a story's frame under a story's words, resting on the
 * whole route at its end with the final figures over it.
 *
 * The map draws each picture at its own time (`setNow`) and the video waits
 * until everything in it has loaded, so a slow phone's film has the same
 * pictures in it as a quick one's. A phone with no encoder of that kind
 * (iOS before 16.4) has the flight recorded as it plays.
 */
import type { Map as MapLibreMap } from "maplibre-gl";
import { basemapCreditText } from "@/lib/basemap";
import { distanceUnitLabel } from "@/lib/distanceUnits";
import {
  createFlyoverVideoRecorder,
  drawFlyoverExportFrame,
  FLYOVER_VIDEO_WIDTH,
  flyoverVideoFilename,
} from "@/lib/flyoverVideoExport";
import { flightFigureScale } from "@/lib/runFlyover";
import { distanceValue } from "@/lib/runLabels";
import { clamp } from "./curves";
import { flightFigures, saidDay } from "./figures";
import { canEncodeFilm, encodeFilm, FILM_FPS, FILM_SIZES } from "./filmEncoder";
import { FilmSet, type LentMap } from "./filmSet";
import { FILM_FACES, filmFrameFor, type FilmWords } from "./filmWords";
import type { PlannedFlight } from "./flight";
import type { FlightCaption } from "./moments";
import { flownParts } from "./shape";
import { fetchWay } from "./warm";

/** The film rests on the whole route for this long before it ends, ms, with
 *  its sway: time to read what it says. */
const REST_MS = 1_800;
/** Longer than this over a film, and it is made smaller. */
const MOST_MS = 45_000;
/** The longest one picture waits for its tiles, ms. */
const TILES_MS = 1_500;
const LOOK_AGAIN_MS = 50;
/** A caption comes in over the first of these and goes over the second, as
 *  on the screen (`FlightCaptionLine`). */
const CAPTION_IN_MS = 150;
const CAPTION_OUT_MS = 250;

export interface FilmJob {
  flight: PlannedFlight;
  title: string;
  lent: LentMap;
  /** How much of it there is, 0 to 1. */
  onShare: (share: number) => void;
  /** The map is back on its screen by the time an abort returns. */
  signal: AbortSignal;
}

/** The film as a file; null when it could not be made, or is not wanted. */
export async function filmFlight(job: FilmJob): Promise<File | null> {
  const { flight, title, lent, signal } = job;
  await loadFaces(title);
  if (signal.aborted) return null;
  const set = new FilmSet(lent, flight.film(filmFrameFor(title)));
  const leave = () => set.leave();
  signal.addEventListener("abort", leave);
  try {
    fetchWay(set.map, set.reel, signal);
    return (await encoded(job, set)) ?? (await recorded(job, set));
  } finally {
    signal.removeEventListener("abort", leave);
    leave();
  }
}

const lengthOf = ({ reel }: FilmSet) => reel.shots.durationMs + REST_MS;

/** A canvas draws the faces that have loaded, and falls back without a word. */
async function loadFaces(title: string) {
  await Promise.all(
    FILM_FACES.map((face) => document.fonts?.load(face, `0123456789${title}`))
  ).catch(() => []);
}

async function encoded(job: FilmJob, set: FilmSet): Promise<File | null> {
  if (!canEncodeFilm()) return null;
  const { title, signal, onShare } = job;
  const lengthMs = lengthOf(set);
  const count = Math.ceil((lengthMs * FILM_FPS) / 1000);
  for (const size of FILM_SIZES) {
    const { width, height } = size;
    set.start(width);
    const say = wordsFor(job, set);
    // The map's clock goes on from the time it is: what is fading or
    // flowing on it knows no time before that.
    const startMs = performance.now();
    const draw = async (i: number, onto: CanvasRenderingContext2D) => {
      if (signal.aborted) return 0;
      const ms = (i * 1000) / FILM_FPS;
      const waited = await drawWhole(set, ms, startMs + ms, signal);
      if (signal.aborted) return waited;
      // In the task the map drew in: its canvas is empty after it.
      const picture = set.map.getCanvas();
      drawFlyoverExportFrame(onto, width, height, picture, say(ms));
      onShare((i + 1) / count);
      return waited;
    };
    // The smallest takes as long as it takes.
    const mostMs = size === FILM_SIZES[0] ? MOST_MS : undefined;
    const video = await encodeFilm(size, { count, draw, signal }, mostMs);
    if (signal.aborted) return null;
    if (video instanceof Blob)
      return new File([video], flyoverVideoFilename(title, "mp4"), {
        type: "video/mp4",
      });
  }
  return null;
}

/** Draws the map at `ms` of the film, with all its tiles where they come in
 *  time. Says how long it stood waiting. */
async function drawWhole(
  set: FilmSet,
  ms: number,
  atMs: number,
  signal: AbortSignal
): Promise<number> {
  const { map } = set;
  const from = performance.now();
  const waited = () => performance.now() - from;
  set.stopClock(atMs);
  set.draw(ms, atMs);
  while (!map.areTilesLoaded() && waited() < TILES_MS) {
    await somethingCame(map);
    if (signal.aborted) break;
    // The ground may have come with it, and the camera stands on that. Only
    // drawing it has the map look again at what it still lacks.
    set.draw(ms, atMs);
  }
  return waited();
}

/** Until the map has a tile more, or it is time to look again. */
function somethingCame(map: MapLibreMap) {
  return new Promise<void>((done) => {
    const come = () => {
      clearTimeout(again);
      map.off("data", come);
      done();
    };
    const again = setTimeout(come, LOOK_AGAIN_MS);
    map.on("data", come);
  });
}

/** The words at each time of the film, asked for in order: a caption comes
 *  and goes over a few pictures. */
function wordsFor(
  { flight, title }: FilmJob,
  { reel, map }: FilmSet
): (ms: number) => FilmWords {
  const { run, track, best, shape } = flight;
  const value = (distM: number) => distanceValue(distM, run.unit, 2);
  const always = {
    title,
    day: saidDay(run.points),
    distanceUnit: distanceUnitLabel(run.unit),
    figureScale: flightFigureScale(value(track.totalDistM)),
    shape,
    parts: flownParts(best, track.totalDistM),
    creditText: basemapCreditText(map),
  };
  // The run so far, as the finish has it.
  const figures = flightFigures(run, "average");
  let caption: FlightCaption | null = null;
  let captionStrength = 0;
  let before = 0;
  return (ms) => {
    const at = reel.now();
    const said = reel.caption(false);
    const gap = ms - before;
    before = ms;
    if (said) caption = said;
    captionStrength = clamp(
      captionStrength + (said ? gap / CAPTION_IN_MS : -gap / CAPTION_OUT_MS),
      0,
      1
    );
    return {
      ...always,
      caption,
      captionStrength,
      distanceValue: value(at.distM),
      figures: figures.map(({ say, label }) => ({ figure: say(at), label })),
      progress: at.progress,
    };
  };
}

/** The flight recorded as it plays, at the rate this phone draws it. */
function recorded(job: FilmJob, set: FilmSet): Promise<File | null> {
  const { title, signal, onShare } = job;
  const recorder = signal.aborted ? null : createFlyoverVideoRecorder(title);
  if (!recorder) return Promise.resolve(null);
  const lengthMs = lengthOf(set);
  set.start(FLYOVER_VIDEO_WIDTH);
  const say = wordsFor(job, set);
  return new Promise((done) => {
    let frame = 0;
    let from = 0;
    signal.addEventListener("abort", () => {
      cancelAnimationFrame(frame);
      recorder.cancel();
      done(null);
    });
    const draw = (atMs: number) => {
      from ||= atMs;
      const ms = Math.min(lengthMs, atMs - from);
      set.draw(ms, atMs);
      recorder.drawFrame(set.map.getCanvas(), say(ms));
      onShare(ms / lengthMs);
      if (ms < lengthMs) frame = requestAnimationFrame(draw);
      else void recorder.stop().then(done, () => done(null));
    };
    frame = requestAnimationFrame(draw);
  });
}

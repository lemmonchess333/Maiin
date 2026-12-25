/**
 * Makes the video of a flight. It is one film whichever screen asks for it:
 * the finish's, in a story's frame under a story's words, resting on the
 * whole route at its end with the final figures over it. It opens on that
 * end too, for a moment: a phone, a chat or a feed shows a video by its first
 * picture, and the film's own first says 0.00 km.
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
  FLYOVER_VIDEO_HEIGHT,
  FLYOVER_VIDEO_WIDTH,
  flyoverVideoFilename,
} from "@/lib/flyoverVideoExport";
import { flightFigureScale } from "@/lib/runFlyover";
import { distanceValue } from "@/lib/runLabels";
import { clamp, smoother, smoothstep } from "./curves";
import { flightFigures, saidDay } from "./figures";
import { canEncodeFilm, encodeFilm, FILM_FPS, FILM_SIZES } from "./filmEncoder";
import { FilmSet, type LentMap } from "./filmSet";
import { FILM_FACES, filmFrameFor, type FilmWords } from "./filmWords";
import type { PlannedFlight } from "./flight";
import type { FlightCaption } from "./moments";
import { flownParts } from "./shape";
import { fetchWay } from "./warm";

/** The video holds the finished run for this long, ms, and dissolves out of
 *  it into the start over as long as this. */
const COVER_MS = 700;
const DISSOLVE_MS = 450;
/** The film rests on the whole route for this long before it ends, ms, with
 *  its sway: time to read what it says. */
const REST_MS = 1_800;
/** Longer than this over a film, and it is made smaller. */
const MOST_MS = 45_000;
/** The longest one picture waits for its tiles, ms. The first is the one the
 *  video is known by, and a phone may have to fetch all of it. */
const TILES_MS = 1_500;
const COVER_TILES_MS = 5_000;
/** And the longest all of them do, ms, whatever the sizes tried. On a
 *  connection where tiles stay on their way for good, a second and a half at
 *  every picture came to nine minutes with the phone held awake. */
const ALL_TILES_MS = 20_000;
const LOOK_AGAIN_MS = 50;
/** A caption comes in over the first of these and goes over the second, as
 *  on the screen (`FlightCaptionLine`). */
const CAPTION_IN_MS = 150;
const CAPTION_OUT_MS = 250;
/** The count is final, and closes up from a counter's spacing to the face's
 *  own over this long. */
const SETTLES_MS = 600;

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

const lengthOf = ({ reel }: FilmSet) =>
  COVER_MS + reel.shots.durationMs + REST_MS;

/** The time of the film the video shows at `ms` of its own, and how much of
 *  its cover is still over that, 0 to 1. */
function cutAt({ reel }: FilmSet, ms: number) {
  if (ms < COVER_MS) return { filmMs: reel.shots.durationMs, over: 0 };
  const filmMs = ms - COVER_MS;
  return { filmMs, over: 1 - smoother(filmMs / DISSOLVE_MS) };
}

/** The video's first picture, kept to be dissolved out of. */
function coverOf(
  width: number,
  height: number,
  map: HTMLCanvasElement,
  words: FilmWords
): HTMLCanvasElement | null {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  drawFlyoverExportFrame(ctx, width, height, map, words);
  return canvas;
}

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
  const patience = { leftMs: ALL_TILES_MS };
  for (const size of FILM_SIZES) {
    const { width, height } = size;
    set.start(width);
    const say = wordsFor(job, set);
    // The map's clock goes on from the time it is: what is fading or
    // flowing on it knows no time before that.
    const startMs = performance.now();
    let cover: HTMLCanvasElement | null = null;
    const draw = async (i: number, onto: CanvasRenderingContext2D) => {
      if (signal.aborted) return 0;
      const ms = (i * 1000) / FILM_FPS;
      const { filmMs, over } = cutAt(set, ms);
      const mostMs = i === 0 ? COVER_TILES_MS : TILES_MS;
      const waited = await drawWhole(
        set,
        { filmMs, atMs: startMs + ms, mostMs },
        patience,
        signal
      );
      if (signal.aborted) return waited;
      // In the task the map drew in: its canvas is empty after it.
      const picture = set.map.getCanvas();
      const words = say(filmMs);
      if (i === 0) cover = coverOf(width, height, picture, words);
      drawFlyoverExportFrame(onto, width, height, picture, words, {
        picture: cover,
        strength: over,
      });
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

/** Draws the map at `filmMs`, with all its tiles where they come in time and
 *  `patience` lasts. Says how long it stood waiting, which is the network's
 *  doing: what the drawing took is this phone's, and tells how long the rest
 *  of the film will take. */
async function drawWhole(
  set: FilmSet,
  { filmMs, atMs, mostMs }: { filmMs: number; atMs: number; mostMs: number },
  patience: { leftMs: number },
  signal: AbortSignal
): Promise<number> {
  const { map } = set;
  set.stopClock(atMs);
  set.draw(filmMs, atMs);
  const from = performance.now();
  const waited = () => performance.now() - from;
  const longest = Math.min(mostMs, patience.leftMs);
  while (!map.areTilesLoaded() && waited() < longest) {
    await somethingCame(map);
    if (signal.aborted) break;
    // The ground may have come with it, and the camera stands on that. Only
    // drawing it has the map look again at what it still lacks.
    set.draw(filmMs, atMs);
  }
  patience.leftMs -= waited();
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
 *  and goes over a few pictures. Asked for an earlier time, it is another
 *  picture, with its caption there or not. */
function wordsFor(
  { flight, title }: FilmJob,
  { reel, map }: FilmSet
): (ms: number) => FilmWords {
  const { run, track, best, shape } = flight;
  const { landedMs } = reel.shots;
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
  let before = Infinity;
  return (ms) => {
    const at = reel.now();
    const said = reel.caption(false);
    const cut = ms < before;
    const gap = cut ? Infinity : ms - before;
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
      counting: 1 - smoothstep((ms - landedMs) / SETTLES_MS),
      figures: figures.map(({ say, shown, label }) => ({
        figure: say(at),
        label,
        strength: shown(at),
      })),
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
  // An encoder that gave up part way left the clock where it was, and by a
  // stopped one no post ever came up and the landing never settled.
  set.runClock();
  set.start(FLYOVER_VIDEO_WIDTH);
  const say = wordsFor(job, set);
  let cover: HTMLCanvasElement | null = null;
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
      const { filmMs, over } = cutAt(set, ms);
      set.draw(filmMs, atMs);
      const picture = set.map.getCanvas();
      const words = say(filmMs);
      cover ??= coverOf(
        FLYOVER_VIDEO_WIDTH,
        FLYOVER_VIDEO_HEIGHT,
        picture,
        words
      );
      recorder.drawFrame(picture, words, { picture: cover, strength: over });
      onShare(ms / lengthMs);
      if (ms < lengthMs) frame = requestAnimationFrame(draw);
      else void recorder.stop().then(done, () => done(null));
    };
    frame = requestAnimationFrame(draw);
  });
}

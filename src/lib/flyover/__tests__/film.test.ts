import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { FilmPictures, FilmSize } from "../filmEncoder";
import type { LentMap } from "../filmSet";
import type { FilmWords } from "../filmWords";
import { planFlight, type PlannedFlight } from "../flight";
import { frameFor } from "../framing";
import { fixesOf, loop } from "./flightRoutes";

/** The clock every map there is goes by: null while it runs. */
const mapClock = vi.hoisted(() => ({ stoppedAt: null as number | null }));
const encoder = vi.hoisted(() => ({
  can: true,
  /** What it says to each size it is asked for, after the film is drawn. */
  says: [] as (Blob | "late" | null)[],
  asked: [] as { size: FilmSize; mostMs?: number }[],
  /** Pictures of each film it takes. */
  takes: Infinity,
}));
const video = vi.hoisted(() => ({
  drawn: [] as { width: number; words: FilmWords }[],
  recorder: null as null | Record<string, unknown>,
}));

vi.mock("maplibre-gl", () => ({
  setNow: (ms: number) => (mapClock.stoppedAt = ms),
  restoreNow: () => (mapClock.stoppedAt = null),
}));
vi.mock("@/lib/basemap", () => ({
  TERRAIN_DEM_SOURCE_ID: "dem",
  basemapCreditText: () => "OpenFreeMap © OpenMapTiles",
}));
vi.mock("@/lib/flyoverVideoExport", () => ({
  FLYOVER_VIDEO_WIDTH: 720,
  flyoverVideoFilename: (title: string, ext: string) => `${title}.${ext}`,
  createFlyoverVideoRecorder: () => video.recorder,
  drawFlyoverExportFrame: (
    _onto: unknown,
    width: number,
    _height: number,
    _map: unknown,
    words: FilmWords
  ) => video.drawn.push({ width, words }),
}));
vi.mock("../warm", () => ({ fetchWay: vi.fn() }));
vi.mock("../filmEncoder", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../filmEncoder")>()),
  canEncodeFilm: () => encoder.can,
  encodeFilm: async (
    size: FilmSize,
    { count, draw, signal }: FilmPictures,
    mostMs?: number
  ) => {
    encoder.asked.push({ size, mostMs });
    for (let i = 0; i < Math.min(count, encoder.takes); i++) {
      if (signal.aborted) return null;
      await draw(i, {} as CanvasRenderingContext2D);
      // The page has a turn after each, as it does from the real one.
      await new Promise<void>((done) => {
        const { port1, port2 } = new MessageChannel();
        port1.onmessage = () => {
          port1.close();
          done();
        };
        port2.postMessage(null);
      });
    }
    return signal.aborted ? null : (encoder.says.shift() ?? null);
  },
}));

import { filmFlight } from "../film";

/** A map that says what was done to it. */
function lentMap(over: Record<string, unknown> = {}) {
  const heard = new Map<string, Set<(e: object) => void>>();
  const container = document.createElement("div");
  const did: string[] = [];
  const map = {
    getCenter: () => ({ lng: 1, lat: 2 }),
    getZoom: () => 13,
    getBearing: () => 40,
    getPitch: () => 50,
    getCenterElevation: () => 0,
    getPadding: () => ({ top: 90, bottom: 180, left: 0, right: 0 }),
    getCenterClampedToGround: () => true,
    setCenterClampedToGround: vi.fn(),
    getPixelRatio: () => 2,
    setPixelRatio: vi.fn(),
    resize: vi.fn(),
    getCanvas: () => ({}),
    getTerrain: () => null,
    areTilesLoaded: () => true,
    jumpTo: vi.fn(),
    redraw: vi.fn(() => did.push("draw")),
    on: (name: string, fn: (e: object) => void) =>
      heard.set(name, (heard.get(name) ?? new Set()).add(fn)),
    off: (name: string, fn: (e: object) => void) => heard.get(name)?.delete(fn),
    ...over,
  };
  const ribbon = { moveTo: vi.fn(), showGhost: vi.fn(), cut: vi.fn() };
  const dress = vi.fn();
  let gone = false;
  const lent = {
    map,
    ribbon,
    container,
    still: false,
    dress,
    there: () => !gone,
  } as unknown as LentMap;
  const say = (name: string, e: object = {}) =>
    [...(heard.get(name) ?? [])].forEach((fn) => fn(e));
  const listening = () =>
    [...heard.values()].reduce((n, { size }) => n + size, 0);
  return {
    lent,
    map,
    ribbon,
    container,
    dress,
    did,
    say,
    listening,
    lose: () => (gone = true),
  };
}

const PHONE = frameFor(393, 852, { headPx: 103, footPx: 180 });
function landed(): PlannedFlight {
  const flight = planFlight(
    {
      points: fixesOf(loop(5_000)),
      distanceM: 5_000,
      durationSec: 1_500,
      avgPaceSecPerKm: 300,
      climbM: 0,
      unit: "km",
      splits: [310, 305, 280, 300, 305].map((paceSeconds, i) => ({
        km: i + 1,
        paceSeconds,
      })),
    },
    { finish: false, still: false }
  )!;
  flight.layOut(PHONE, 1);
  flight.clock.set(flight.shots.durationMs);
  return flight;
}

function film(
  stage: ReturnType<typeof lentMap>,
  {
    flight = landed(),
    signal = new AbortController().signal,
    /** Done as the third picture is. */
    then = () => {},
  } = {}
) {
  const shares: number[] = [];
  const file = filmFlight({
    flight,
    title: "Tempo 5K",
    lent: stage.lent,
    signal,
    onShare: (share) => {
      if (shares.push(share) === 3) then();
    },
  });
  return { file, shares, flight };
}

/** As it was handed over: its clock running, its size and view its own. */
function expectGivenBack(stage: ReturnType<typeof lentMap>) {
  expect(mapClock.stoppedAt).toBeNull();
  expect(stage.container.style.width).toBe("");
  expect(stage.map.setPixelRatio).toHaveBeenLastCalledWith(2);
  expect(stage.map.jumpTo).toHaveBeenLastCalledWith(
    expect.objectContaining({ center: { lng: 1, lat: 2 }, zoom: 13 })
  );
  expect(stage.dress).toHaveBeenLastCalledWith(null);
  // Drawn there, before anybody sees it.
  expect(stage.did.at(-1)).toBe("draw");
  expect(stage.listening()).toBe(0);
}

const MP4 = new Blob(["film"]);

beforeEach(() => {
  mapClock.stoppedAt = null;
  Object.assign(encoder, {
    can: true,
    says: [MP4],
    asked: [],
    takes: Infinity,
  });
  video.drawn = [];
  video.recorder = null;
});
afterEach(() => vi.useRealTimers());

describe("filming a flight", () => {
  it("draws every picture at its own time, to the end of its rest", async () => {
    const stage = lentMap();
    const { file, shares, flight } = film(stage);
    expect((await file)?.name).toBe("Tempo 5K.mp4");
    // The film, and 1.8 s over the whole route, thirty to a second.
    const { durationMs } = flight.film(PHONE).shots;
    expect(video.drawn.length).toBeGreaterThan(290);
    expect(video.drawn.length).toBeCloseTo((durationMs + 1_800) * 0.03, -1);
    const distances = video.drawn.map(({ words }) =>
      Number(words.distanceValue)
    );
    expect(distances[0]).toBe(0);
    expect(distances.at(-1)).toBe(5);
    expect(distances).toEqual([...distances].sort((a, b) => a - b));
    expect(shares.at(-1)).toBe(1);
    expectGivenBack(stage);
  });

  it("opens as a new picture, with nothing fading out of the landing", async () => {
    const stage = lentMap();
    stage.ribbon.moveTo.mockImplementation((m) => stage.did.push(`run ${m}`));
    stage.ribbon.cut.mockImplementation(() => stage.did.push("cut"));
    encoder.takes = 2;
    await film(stage).file;
    expect(stage.did.slice(0, 3)).toEqual(["run 0", "cut", "draw"]);
    expect(stage.ribbon.cut).toHaveBeenCalledTimes(1);
  });

  it("says the run in the finish's words, with the map's credit", async () => {
    const stage = lentMap();
    await film(stage).file;
    expect(video.drawn.at(-1)!.words).toMatchObject({
      title: "Tempo 5K",
      distanceValue: "5.00",
      distanceUnit: "km",
      progress: 1,
      caption: { kind: "fastest", figure: "4:40" },
      captionStrength: 1,
      figures: [
        { figure: "25:00", label: "time" },
        { figure: "5:00", label: "/km" },
      ],
      creditText: "OpenFreeMap © OpenMapTiles",
    });
  });

  it("brings a caption in and takes it out over a few pictures", async () => {
    const stage = lentMap();
    await film(stage).file;
    const strengths = video.drawn.map(({ words }) => words.captionStrength);
    expect(strengths[0]).toBe(0);
    const steps = strengths.slice(1).map((now, i) => now - strengths[i]);
    // 150 ms in and 250 ms out, at 33 ms a picture.
    expect(Math.max(...steps)).toBeCloseTo(100 / 3 / 150, 3);
    expect(Math.min(...steps)).toBeCloseTo(-100 / 3 / 250, 3);
  });

  it("leaves the flight on the screen where it was", async () => {
    const stage = lentMap();
    const { file, flight } = film(stage);
    const { shots } = flight;
    const { ms } = flight.clock;
    await file;
    expect(flight.shots).toBe(shots);
    expect(flight.clock.ms).toBe(ms);
    expect(flight.frame).toBe(PHONE);
  });

  it("is a story's size, and smaller on a phone that would be too long", async () => {
    encoder.says = ["late", MP4];
    encoder.takes = 15;
    const stage = lentMap();
    expect(await film(stage).file).not.toBeNull();
    expect(
      encoder.asked.map(({ size, mostMs }) => [size.width, mostMs])
    ).toEqual([
      [1080, 45_000],
      [720, undefined],
    ]);
    // Three pixels to one of the map's own, then two, then the screen's.
    expect(stage.map.setPixelRatio.mock.calls).toEqual([[3], [2], [2]]);
    // From the top again, at the size it will be.
    expect(video.drawn[15]).toMatchObject({
      width: 720,
      words: { distanceValue: "0.00" },
    });
  });

  it("waits for the tiles of a picture, and draws it with them", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "performance"] });
    encoder.takes = 1;
    let loaded = false;
    const stage = lentMap({ areTilesLoaded: () => loaded });
    const { file } = film(stage);
    await vi.advanceTimersByTimeAsync(400);
    expect(video.drawn).toHaveLength(0);
    loaded = true;
    stage.say("data");
    await vi.advanceTimersByTimeAsync(1);
    expect(video.drawn).toHaveLength(1);
    expect(stage.did.length).toBeGreaterThan(2);
    await file;
    // A tile that never comes holds a picture for a second and a half.
    encoder.says = [MP4];
    const never = lentMap({ areTilesLoaded: () => false });
    const held = film(never).file;
    await vi.advanceTimersByTimeAsync(1_400);
    expect(video.drawn).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(200);
    expect(video.drawn).toHaveLength(2);
    await held;
    expectGivenBack(never);
  });

  it("starts the map's clock again when it is cancelled, or fails", async () => {
    const stage = lentMap();
    const stop = new AbortController();
    let draws = 0;
    const { file } = film(stage, {
      signal: stop.signal,
      then: () => {
        expect(mapClock.stoppedAt).not.toBeNull();
        stop.abort();
        // By the time Cancel returns, not when the film finds out.
        expectGivenBack(stage);
        draws = stage.did.length;
      },
    });
    expect(await file).toBeNull();
    expect(draws).toBeGreaterThan(3);
    expect(mapClock.stoppedAt).toBeNull();
    expect(stage.did).toHaveLength(draws);

    const broken = lentMap();
    broken.ribbon.moveTo.mockImplementation(() => {
      throw new Error("lost");
    });
    await expect(film(broken).file).rejects.toThrow("lost");
    expectGivenBack(broken);
  });

  it("asks nothing of a map that has gone", async () => {
    const stage = lentMap();
    const stop = new AbortController();
    const { file } = film(stage, {
      signal: stop.signal,
      then: () => {
        stage.map.jumpTo.mockClear();
        stage.lose();
        stop.abort();
      },
    });
    expect(await file).toBeNull();
    expect(mapClock.stoppedAt).toBeNull();
    expect(stage.map.jumpTo).not.toHaveBeenCalled();
  });

  it("is recorded as it plays where nothing encodes it", async () => {
    encoder.says = [null, null];
    encoder.takes = 0;
    const clip = new File(["clip"], "clip.mp4");
    const drawFrame = vi.fn();
    const cancel = vi.fn();
    video.recorder = { drawFrame, cancel, stop: () => Promise.resolve(clip) };
    let at = 0;
    vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) =>
      setTimeout(() => cb((at += 1_000)), 0)
    );
    const stage = lentMap();
    expect(await film(stage).file).toBe(clip);
    vi.unstubAllGlobals();
    expect(cancel).not.toHaveBeenCalled();
    expect(drawFrame.mock.lastCall![1]).toMatchObject({
      distanceValue: "5.00",
      creditText: "OpenFreeMap © OpenMapTiles",
    });
    // By the map's own clock, which was never stopped for it.
    expect(mapClock.stoppedAt).toBeNull();
    expectGivenBack(stage);

    // And with nothing to record it either, there is no video.
    video.recorder = null;
    encoder.can = false;
    expect(await film(lentMap()).file).toBeNull();
  });
});

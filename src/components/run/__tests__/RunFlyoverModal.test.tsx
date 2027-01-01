import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import type { GPSPoint } from "@/lib/gps";
import type { GhostRace, RouteRun } from "@/lib/runGhost";

const reduced = vi.hoisted(() => ({ value: false }));
const exportSupport = vi.hoisted(() => ({ value: false }));
const shareFileMock = vi.hoisted(() => vi.fn());
const applyTerrainMock = vi.hoisted(() =>
  vi.fn<(...args: unknown[]) => boolean>(() => true)
);
const toastMock = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
const recorderMocks = vi.hoisted(() => ({
  drawFrame: vi.fn(),
  cancel: vi.fn(),
  stop: vi.fn<() => Promise<File | null>>(),
}));
/** A phone whose graphics driver will not compile the run's own layer. */
const ribbonFails = vi.hoisted(() => ({ value: false }));
/** The ground under the flight, metres, where the map has hills. */
const hillsMock = vi.hoisted(() => ({
  under: null as null | ((lat: number) => number),
  clamp: vi.fn(),
}));
const mapMock = vi.hoisted(() => ({
  jumpTo: vi.fn(),
  setData: vi.fn(),
  markerSetLngLat: vi.fn(),
  markersMade: vi.fn(),
  addLayer: vi.fn(),
  on: vi.fn<(event: string, heard: () => void) => void>(),
  /** What the map was made with. */
  made: vi.fn<(options: Record<string, unknown>) => void>(),
  remove: vi.fn(),
  // No graphics card behind it: what is asked of one is `cityPatch.test.ts`.
  getCanvas: vi.fn(() => ({
    width: 720,
    height: 1280,
    getContext: () => null,
  })),
  setPixelRatio: vi.fn(),
  redraw: vi.fn(),
}));

vi.mock("@/lib/maplibreWorker", () => ({}));
vi.mock("maplibre-gl/dist/maplibre-gl.css", () => ({}));
vi.mock("@/lib/basemap", () => ({
  TERRAIN_DEM_SOURCE_ID: "tropos-terrain-dem",
  basemapStyle: () => "https://example.test/style.json",
  addBasemapCredit: () => () => {},
  applyFlyoverTerrain: (...args: unknown[]) => applyTerrainMock(...args),
  basemapCreditText: () => "OpenFreeMap © OpenMapTiles Data from OpenStreetMap",
}));
vi.mock("@/lib/flyoverVideoSupport", () => ({
  canMakeFlyoverVideo: () => exportSupport.value,
}));
/* What it reads ahead, and for how long: `warm.test.ts`. Here it is all to
   hand, unless a test holds it back. */
const warm = vi.hoisted(() => ({
  held: false,
  readAhead: vi.fn<(map: unknown, film: unknown) => void>(),
  fetchFrom: vi.fn(),
  warm: vi.fn<(limitMs: number, onWarm: () => void) => void>(),
  stop: vi.fn(),
}));
vi.mock("@/lib/flyover/warm", () => ({
  readAhead: (map: unknown, film: unknown) => {
    warm.readAhead(map, film);
    return {
      fetchFrom: warm.fetchFrom,
      warm: (limitMs: number, onWarm: () => void) => {
        warm.warm(limitMs, onWarm);
        if (!warm.held) onWarm();
      },
      stop: warm.stop,
    };
  },
  fetchWay: vi.fn(),
}));
vi.mock("@/lib/flyoverVideoExport", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/flyoverVideoExport")>()),
  createFlyoverVideoRecorder: () =>
    exportSupport.value
      ? {
          mimeType: "video/mp4",
          ext: "mp4" as const,
          drawFrame: recorderMocks.drawFrame,
          stop: recorderMocks.stop,
          cancel: recorderMocks.cancel,
        }
      : null,
}));
vi.mock("@/lib/shareFile", () => ({
  shareFile: (...args: unknown[]) => shareFileMock(...args),
}));
vi.mock("@/lib/toast", () => ({
  toast: toastMock,
}));
vi.mock("@/hooks/useReducedMotion", () => ({
  useReducedMotion: () => reduced.value,
}));
vi.mock("@/lib/haptic", () => ({ haptic: vi.fn() }));
const backDismissRef = vi.hoisted(() => ({
  handler: null as null | (() => void),
}));
vi.mock("@/lib/backDismiss", () => ({
  useBackDismiss: (active: boolean, onDismiss: () => void) => {
    backDismissRef.handler = active ? onDismiss : null;
  },
}));
vi.mock("maplibre-gl", () => {
  class MockMarker {
    constructor() {
      mapMock.markersMade();
    }
    setLngLat = (...args: unknown[]) => {
      mapMock.markerSetLngLat(...args);
      return this;
    };
    addTo = () => this;
    remove = vi.fn();
  }
  class MockMap {
    painter = {};
    constructor(options: Record<string, unknown>) {
      mapMock.made(options);
    }
    loaded = () => true;
    setVerticalFieldOfView = vi.fn();
    style = {};
    setPixelRatio = mapMock.setPixelRatio;
    getPixelRatio = () => 2;
    resize = vi.fn();
    redraw = mapMock.redraw;
    areTilesLoaded = () => true;
    getPadding = () => ({ top: 0, bottom: 0, left: 0, right: 0 });
    getCenterElevation = () => 0;
    getCenterClampedToGround = () => true;
    triggerRepaint = vi.fn();
    setSourceTileLodParams = vi.fn();
    getStyle = () => ({ layers: [{ id: "ground" }] });
    getLayer = (id: string) => (id === "buildings" ? { id } : undefined);
    on = mapMock.on;
    off = vi.fn();
    addSource = vi.fn();
    addLayer = (layer: { type: string; failed?: boolean }, before?: string) => {
      if (ribbonFails.value && layer.type === "custom") layer.failed = true;
      mapMock.addLayer(...(before ? [layer, before] : [layer]));
    };
    removeLayer = vi.fn();
    getSource = () => ({ setData: mapMock.setData });
    getCanvas = mapMock.getCanvas;
    jumpTo = mapMock.jumpTo;
    getContainer = () => ({ clientWidth: 393, clientHeight: 852 });
    getCenter = () => ({ lng: -0.12, lat: 51.52 });
    getZoom = () => 14;
    getBearing = () => 10;
    getPitch = () => 20;
    getTerrain = () => (hillsMock.under ? {} : null);
    terrain = {
      getElevationForLngLatZoom: ({ lat }: { lat: number }) =>
        hillsMock.under?.(lat) ?? 0,
    };
    getCameraTargetElevation = () => 0;
    setCenterClampedToGround = hillsMock.clamp;
    remove = mapMock.remove;
  }
  class LngLat {
    lng: number;
    lat: number;
    constructor(lng: number, lat: number) {
      this.lng = lng;
      this.lat = lat;
    }
  }
  return {
    Map: MockMap,
    Marker: MockMarker,
    LngLat,
    now: () => performance.now(),
    setNow: vi.fn(),
    restoreNow: vi.fn(),
  };
});

import RunFlyoverModal from "../RunFlyoverModal";
import { RibbonLayer } from "@/lib/flyover/ribbonLayer";
// The app loads this with the first video asked for. Loaded here, so that
// the first test to ask for one does not count that wait as its flight.
import "@/lib/flyover/film";

interface View {
  center: [number, number];
  zoom: number;
  bearing: number;
  pitch: number;
  padding: { top: number; bottom: number };
  elevation?: number;
}
/** Where the camera was last put. */
const lastView = () => mapMock.jumpTo.mock.lastCall![0] as View;
/** Every place it has been put, in order. */
const views = () => mapMock.jumpTo.mock.calls.map(([view]) => view as View);

/** The run as the map was given it: one layer, drawn by the graphics card
 *  (`ribbonLayer.test.ts` holds what it draws). */
function ribbon(): RibbonLayer {
  const layers = mapMock.addLayer.mock.calls
    .map(([layer]) => layer)
    .filter((layer) => layer instanceof RibbonLayer);
  expect(layers).toHaveLength(1);
  return layers[0];
}

/** North, `step` of a degree at a time: 1.2 km of it, or as far as asked. */
function sampleRoute(step = 0.001): GPSPoint[] {
  return Array.from({ length: 12 }, (_, i) => ({
    lat: 51.5 + i * step,
    lon: -0.1,
    rawLat: 51.5 + i * step,
    rawLon: -0.1,
    altitude: 80 + i * 2,
    accuracy: 5,
    speed: 3.4,
    timestamp: i * 30_000,
  }));
}

beforeEach(() => {
  vi.stubGlobal("innerWidth", 393);
  vi.stubGlobal("innerHeight", 852);
  reduced.value = false;
  exportSupport.value = false;
  ribbonFails.value = false;
  warm.held = false;
  hillsMock.under = null;
  vi.clearAllMocks();
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("RunFlyoverModal — interactive 3D MapLibre flyover", () => {
  it("renders accessible 3D flyover dialog with HUD, speed/camera toggles, timeline scrubber, and Escape close", () => {
    const onClose = vi.fn();
    render(
      <RunFlyoverModal
        points={sampleRoute()}
        title="Morning 10K"
        distanceM={1220}
        durationSec={330}
        avgPaceSecPerKm={300}
        climbM={22}
        unit="km"
        onClose={onClose}
      />
    );

    expect(
      screen.getByRole("dialog", { name: "Morning 10K 3D flyover" })
    ).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Morning 10K" })).toBeVisible();
    expect(screen.getByTestId("flight-distance")).toHaveTextContent("0.00");
    // No video is offered when MediaRecorder/captureStream is unavailable
    expect(screen.queryByRole("button", { name: "Share video" })).toBeNull();

    // Pause / Play toggle
    fireEvent.click(screen.getByRole("button", { name: "Pause" }));
    expect(screen.getByRole("button", { name: "Play" })).toBeInTheDocument();

    // Speed cycles 1x → 2x → 0.5x → 1x
    const speedBtn = screen.getByRole("button", { name: "Playback speed 1x" });
    fireEvent.click(speedBtn);
    expect(
      screen.getByRole("button", { name: "Playback speed 2x" })
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Playback speed 2x" }));
    fireEvent.click(
      screen.getByRole("button", { name: "Playback speed 0.5x" })
    );
    expect(
      screen.getByRole("button", { name: "Playback speed 1x" })
    ).toBeInTheDocument();

    // The camera's button says where it will go: up, and back again.
    fireEvent.click(screen.getByRole("button", { name: "Overview" }));
    fireEvent.click(screen.getByRole("button", { name: "Follow" }));
    expect(
      screen.getByRole("button", { name: "Overview" })
    ).toBeInTheDocument();

    // Scrubber keyboard Home / End moves timeline cleanly
    const slider = screen.getByRole("slider", { name: "Flyover timeline" });
    fireEvent.keyDown(slider, { key: "End" });
    expect(slider).toHaveAttribute("aria-valuenow", "100");
    expect(screen.getByRole("button", { name: "Replay" })).toBeInTheDocument();

    // Escape closes modal
    fireEvent.keyDown(window, { key: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("draws the runner once, in the map, so the 3D ground shows one dot", () => {
    render(
      <RunFlyoverModal
        points={sampleRoute()}
        title="Morning 10K"
        distanceM={1220}
        durationSec={330}
        avgPaceSecPerKm={300}
        climbM={22}
        unit="km"
        onClose={vi.fn()}
      />
    );
    // The line, the ghost and the runner are one layer, and nothing else
    // on the map is a mark: no source to fill, no marker over it.
    expect(ribbon().headM).toBe(0);
    expect(mapMock.addLayer).toHaveBeenCalledTimes(1);
    expect(mapMock.setData).not.toHaveBeenCalled();
    expect(mapMock.markersMade).not.toHaveBeenCalled();

    const slider = screen.getByRole("slider", { name: "Flyover timeline" });
    fireEvent.keyDown(slider, { key: "End" });
    expect(ribbon().headM).toBe(1220);
  });

  it("still draws the run where the phone will not take our layer", () => {
    ribbonFails.value = true;
    render(
      <RunFlyoverModal
        points={sampleRoute().map((p, i) => ({ ...p, altitude: i * 20 }))}
        title="Morning 10K"
        distanceM={1220}
        durationSec={330}
        avgPaceSecPerKm={300}
        climbM={22}
        unit="km"
        onClose={vi.fn()}
      />
    );
    const plain = mapMock.addLayer.mock.calls
      .map(([layer]) => (layer as { id: string }).id)
      .filter((id) => id !== "flyover-run");
    expect(plain).toEqual([
      "flyover-run-plain-glow",
      "flyover-run-plain-line",
      "flyover-run-plain-ghost",
      "flyover-run-plain-runner",
    ]);
    // On the flat: over hills the buildings would hide a line like this.
    expect(applyTerrainMock).not.toHaveBeenCalled();
    fireEvent.keyDown(
      screen.getByRole("slider", { name: "Flyover timeline" }),
      { key: "End" }
    );
    expect(mapMock.setData).toHaveBeenCalled();
  });

  it("opens in calm Overview at full route under Reduce Motion", () => {
    reduced.value = true;
    render(
      <RunFlyoverModal
        points={sampleRoute()}
        title="Easy Loop"
        distanceM={1220}
        durationSec={330}
        avgPaceSecPerKm={300}
        climbM={22}
        unit="km"
        onClose={vi.fn()}
      />
    );

    expect(
      screen.getByRole("button", { name: "Overview" })
    ).toBeInTheDocument();
    expect(
      screen.getByRole("slider", { name: "Flyover timeline" })
    ).toHaveAttribute("aria-valuenow", "100");
    // The whole line, with nothing on it still to settle.
    expect(ribbon().headM).toBe(1220);
    // Nothing plays. The runner is moved by hand, and the map stays put.
    expect(screen.queryByRole("button", { name: /Play|Replay/ })).toBeNull();
    const resting = lastView();
    fireEvent.keyDown(
      screen.getByRole("slider", { name: "Flyover timeline" }),
      { key: "Home" }
    );
    expect(ribbon().headM).toBe(0);
    expect(lastView()).toEqual(resting);

    // The one camera there is brings the whole route back, at once.
    const map = document.querySelector('[data-map-theme="dark"]')!;
    fireEvent.wheel(map);
    mapMock.jumpTo.mockClear();
    fireEvent.click(screen.getByRole("button", { name: "Overview" }));
    expect(views()[0]).toEqual(resting);
  });

  it("exports a 9:16 flyover video, supports Cancel, and offers Share video recovery when native share is gesture-blocked", async () => {
    exportSupport.value = true;
    const exportedFile = new File(["video"], "tropos-flyover-morning-10k.mp4", {
      type: "video/mp4",
    });
    recorderMocks.stop.mockResolvedValue(exportedFile);
    shareFileMock
      .mockResolvedValueOnce("blocked")
      .mockResolvedValueOnce("shared");

    // Capture rAF callbacks so we can advance export frames deterministically
    const rafQueue: FrameRequestCallback[] = [];
    vi.spyOn(window, "requestAnimationFrame").mockImplementation((cb) => {
      rafQueue.push(cb);
      return rafQueue.length;
    });
    vi.spyOn(window, "cancelAnimationFrame").mockImplementation(() => {});

    render(
      <RunFlyoverModal
        points={sampleRoute()}
        title="Morning 10K"
        distanceM={1220}
        durationSec={330}
        avgPaceSecPerKm={300}
        climbM={22}
        unit="km"
        onClose={vi.fn()}
      />
    );

    // Start export, then cancel cleanly
    rafQueue.length = 0;
    fireEvent.click(screen.getByRole("button", { name: "Share video" }));
    expect(screen.getByTestId("flyover-export-progress")).toBeInTheDocument();
    // The flight is the video's until it is made: nothing to play it with.
    expect(screen.queryByRole("button", { name: "Play" })).toBeNull();
    expect(
      screen.getByRole("slider", { name: "Flyover timeline" })
    ).toHaveAttribute("aria-disabled", "true");
    await waitFor(() => expect(rafQueue.length).toBeGreaterThan(0));
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(recorderMocks.cancel).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId("flyover-export-progress")).toBeNull();

    // Start export again and drive timestamps through completion
    rafQueue.length = 0;
    fireEvent.click(screen.getByRole("button", { name: "Share video" }));
    await waitFor(() => expect(rafQueue.length).toBeGreaterThan(0));
    act(() => {
      const firstFrame = rafQueue.pop();
      firstFrame?.(1000);
    });
    act(() => {
      const finalFrame = rafQueue.pop();
      finalFrame?.(20_000);
    });

    await waitFor(() =>
      expect(shareFileMock).toHaveBeenCalledWith(exportedFile)
    );
    expect(recorderMocks.drawFrame).toHaveBeenCalled();
    expect(toastMock.success).toHaveBeenCalledWith(
      "Video ready. Tap Share video."
    );

    // Tapping the ready "Share video" button provides the fresh tap iOS needs
    fireEvent.click(screen.getByRole("button", { name: "Share video" }));
    await waitFor(() => expect(shareFileMock).toHaveBeenCalledTimes(2));
    expect(toastMock.success).toHaveBeenCalledWith("Flyover video shared");
  });

  it("cancels an in-flight export on back-dismiss and ignores a late stop() resolution after cancel", async () => {
    exportSupport.value = true;
    let resolveStop!: (file: File | null) => void;
    recorderMocks.stop.mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveStop = resolve;
        })
    );
    const rafQueue: FrameRequestCallback[] = [];
    vi.spyOn(window, "requestAnimationFrame").mockImplementation((cb) => {
      rafQueue.push(cb);
      return rafQueue.length;
    });
    vi.spyOn(window, "cancelAnimationFrame").mockImplementation(() => {});

    const onClose = vi.fn();
    render(
      <RunFlyoverModal
        points={sampleRoute()}
        title="Morning 10K"
        distanceM={1220}
        durationSec={330}
        avgPaceSecPerKm={300}
        climbM={22}
        unit="km"
        onClose={onClose}
      />
    );

    // Start export and drive to stop() without resolving stop() yet.
    rafQueue.length = 0;
    fireEvent.click(screen.getByRole("button", { name: "Share video" }));
    await waitFor(() => expect(rafQueue.length).toBeGreaterThan(0));
    act(() => {
      rafQueue.pop()?.(1000);
    });
    act(() => {
      rafQueue.pop()?.(20_000);
    });
    act(() => {
      rafQueue.pop()?.(20_016);
    });
    expect(recorderMocks.stop).toHaveBeenCalledTimes(1);

    // Trigger Android/iOS back-dismiss while stop() is still awaiting.
    act(() => {
      backDismissRef.handler?.();
    });
    expect(onClose).toHaveBeenCalledTimes(1);

    // Resolving stop() after cancellation must neither share nor toast an error.
    await act(async () => {
      resolveStop(null);
    });
    expect(shareFileMock).not.toHaveBeenCalled();
    expect(toastMock.error).not.toHaveBeenCalled();
  });
});

/* Run32 step 1: the ghost, a past run of yours on this route, raced along
   the line as a faded dot, with the gap in the HUD. */
describe("RunFlyoverModal — the ghost", () => {
  /** A race that holds the ghost level with the runner, `gapSec` apart. */
  function race(gapSec: number): GhostRace {
    return {
      ghost: {} as RouteRun,
      at: (clockMs: number) => ({ gapSec, ghostClockMs: clockMs }),
    };
  }

  function renderWith(ghost: Parameters<typeof RunFlyoverModal>[0]["ghost"]) {
    return render(
      <RunFlyoverModal
        points={sampleRoute()}
        title="Morning 10K"
        distanceM={1220}
        durationSec={330}
        avgPaceSecPerKm={300}
        climbM={22}
        unit="km"
        onClose={vi.fn()}
        ghost={ghost}
      />
    );
  }

  it("draws the ghost on the line, where you were when level with it", () => {
    renderWith({ race: race(12), choice: "best" });
    expect(ribbon().ghost).toEqual({ lat: 51.5, lon: -0.1 });
    const slider = screen.getByRole("slider", { name: "Flyover timeline" });
    fireEvent.keyDown(slider, { key: "End" });
    expect(ribbon().ghost?.lon).toBeCloseTo(-0.1, 6);
    expect(ribbon().ghost?.lat).toBeCloseTo(51.511, 6);
  });

  it("says how far apart the two runs were, against your best", () => {
    renderWith({ race: race(12), choice: "best" });
    expect(screen.getByTestId("flyover-ghost")).toHaveTextContent(
      "12 s behind your best"
    );
  });

  it("switches to last time, and says so", () => {
    const onSwitch = vi.fn();
    const { rerender } = renderWith({
      race: race(-12),
      choice: "best",
      onSwitch,
    });
    expect(screen.getByTestId("flyover-ghost")).toHaveTextContent(
      "12 s ahead of your best"
    );
    fireEvent.click(screen.getByRole("button", { name: "Race last time" }));
    expect(onSwitch).toHaveBeenCalledTimes(1);
    rerender(
      <RunFlyoverModal
        points={sampleRoute()}
        title="Morning 10K"
        distanceM={1220}
        durationSec={330}
        avgPaceSecPerKm={300}
        climbM={22}
        unit="km"
        onClose={vi.fn()}
        ghost={{ race: race(5), choice: "last", onSwitch }}
      />
    );
    expect(screen.getByTestId("flyover-ghost")).toHaveTextContent(
      "5 s behind last time"
    );
    expect(
      screen.getByRole("button", { name: "Race your best" })
    ).toBeInTheDocument();
  });

  it("offers no switch when your best was last time", () => {
    renderWith({ race: race(0), choice: "last" });
    expect(screen.getByTestId("flyover-ghost")).toHaveTextContent(
      "Level with last time"
    );
    expect(screen.queryByRole("button", { name: /^Race / })).toBeNull();
  });

  it("shows no ghost for a route run once", () => {
    renderWith(null);
    expect(screen.queryByTestId("flyover-ghost")).toBeNull();
    expect(ribbon().ghost).toBeNull();
  });

  it("leaves the ghost out of the exported video", async () => {
    exportSupport.value = true;
    recorderMocks.stop.mockImplementation(() => new Promise(() => {}));
    const rafQueue: FrameRequestCallback[] = [];
    vi.spyOn(window, "requestAnimationFrame").mockImplementation((cb) => {
      rafQueue.push(cb);
      return rafQueue.length;
    });
    vi.spyOn(window, "cancelAnimationFrame").mockImplementation(() => {});
    renderWith({ race: race(12), choice: "best" });
    expect(ribbon().ghost).not.toBeNull();

    rafQueue.length = 0;
    fireEvent.click(screen.getByRole("button", { name: "Share video" }));
    expect(screen.queryByTestId("flyover-ghost")).toBeNull();
    // Gone at once, before the first frame is drawn.
    expect(ribbon().ghost).toBeNull();
    await waitFor(() => expect(rafQueue.length).toBeGreaterThan(0));
    act(() => {
      rafQueue.pop()?.(1000);
    });
    expect(recorderMocks.drawFrame).toHaveBeenCalled();
    expect(ribbon().ghost).toBeNull();
  });
});

/** A phone whose clock and screen the test moves by hand. */
let now = 0;
let asked = 0;
const frames = new Map<number, FrameRequestCallback>();

function holdTheClock() {
  now = 1_000;
  frames.clear();
  vi.spyOn(performance, "now").mockImplementation(() => now);
  vi.spyOn(window, "requestAnimationFrame").mockImplementation((cb) => {
    frames.set(++asked, cb);
    return asked;
  });
  vi.spyOn(window, "cancelAnimationFrame").mockImplementation((id) => {
    frames.delete(id);
  });
}

/** Lets the flight run for `ms`, a frame every 50 ms. */
function fly(ms: number) {
  const until = now + ms;
  while (now < until && frames.size > 0) {
    now += 50;
    const due = [...frames.values()];
    frames.clear();
    act(() => due.forEach((cb) => cb(now)));
  }
}

/* Whose the camera is, in the player. */
describe("RunFlyoverModal: the camera", () => {
  beforeEach(holdTheClock);

  function renderPlayer() {
    render(
      <RunFlyoverModal
        points={sampleRoute(0.004)}
        title="Morning 10K"
        distanceM={5000}
        durationSec={1500}
        avgPaceSecPerKm={300}
        climbM={22}
        unit="km"
        onClose={vi.fn()}
      />
    );
    return document.querySelector('[data-map-theme="dark"]')!;
  }
  const press = (name: string) =>
    fireEvent.click(screen.getByRole("button", { name }));
  const covered = () => ribbon().headM;

  it("goes up over the route and back while the runner goes on", () => {
    renderPlayer();
    fly(6_000);
    const [near, from] = [lastView(), covered()];
    press("Overview");
    fly(2_500);
    expect(lastView().zoom).toBeLessThan(near.zoom - 0.5);
    // Seen the way it was flying: up is no turn at all.
    expect(lastView().bearing).toBeCloseTo(near.bearing, 6);
    expect(covered()).toBeGreaterThan(from);
    press("Follow");
    fly(2_500);
    expect(lastView().zoom).toBeGreaterThan(near.zoom - 0.5);
  });

  it("gives the map to a finger that moves it, and takes it back", () => {
    const map = renderPlayer();
    fly(6_000);
    fireEvent.pointerDown(map, { clientX: 100, clientY: 400 });
    mapMock.jumpTo.mockClear();
    const from = covered();
    // It waits under the finger, with the runner going on.
    fly(300);
    expect(mapMock.jumpTo).not.toHaveBeenCalled();
    fireEvent.pointerMove(map, { clientX: 140, clientY: 400 });
    fireEvent.pointerUp(map);
    fly(1_000);
    expect(mapMock.jumpTo).not.toHaveBeenCalled();
    expect(covered()).toBeGreaterThan(from);
    // From where they left it, and not from where it was.
    press("Follow");
    expect(lastView().pitch).toBeCloseTo(20, 1);
    fly(4_000);
    expect(lastView().pitch).toBeGreaterThan(50);
  });

  it("passes over the hills in flight, and stands on them in the hand", () => {
    // A ridge every 60 m of the way: the ground goes up and down by 40 m.
    hillsMock.under = (lat) => 300 + 20 * Math.sin(lat * 10_000);
    const map = renderPlayer();
    fly(6_000);
    const heights = views().flatMap(({ elevation }) => elevation ?? []);
    expect(heights.length).toBeGreaterThan(50);
    const steps = heights.slice(1).map((h, i) => Math.abs(h - heights[i]));
    expect(heights.at(-1)).toBeGreaterThan(280);
    expect(Math.max(...steps)).toBeLessThan(4);
    expect(hillsMock.clamp).toHaveBeenLastCalledWith(false);

    const dragged = mapMock.on.mock.calls.find(
      ([name]) => name === "dragstart"
    )![1] as () => void;
    dragged();
    expect(hillsMock.clamp).toHaveBeenLastCalledWith(false);
    fireEvent.pointerDown(map, { clientX: 100, clientY: 400 });
    fireEvent.pointerMove(map, { clientX: 140, clientY: 400 });
    dragged();
    expect(hillsMock.clamp).toHaveBeenLastCalledWith(true);
  });

  it("leaves the height to the map where there are no hills", () => {
    renderPlayer();
    fly(2_000);
    expect(lastView()).not.toHaveProperty("elevation");
    expect(hillsMock.clamp).toHaveBeenLastCalledWith(true);
  });

  it("takes nothing from a tap", () => {
    const map = renderPlayer();
    fly(6_000);
    fireEvent.pointerDown(map, { clientX: 100, clientY: 400 });
    fireEvent.pointerUp(map);
    mapMock.jumpTo.mockClear();
    fly(500);
    expect(mapMock.jumpTo).toHaveBeenCalled();
    expect(
      screen.getByRole("button", { name: "Overview" })
    ).toBeInTheDocument();
  });

  it("changes speed where it is, with no jump", () => {
    renderPlayer();
    fly(6_000);
    const [before, from] = [lastView(), covered()];
    press("Playback speed 1x");
    expect(covered()).toBeCloseTo(from, 0);
    fly(50);
    expect(Math.abs(lastView().zoom - before.zoom)).toBeLessThan(0.15);
    expect(Math.abs(lastView().bearing - before.bearing)).toBeLessThan(3);
    const [slow, fast] = [from / 6, covered()];
    fly(1_000);
    expect(covered() - fast).toBeGreaterThan(slow);
  });

  it("says how each kilometre went, and where it stands when held", () => {
    render(
      <RunFlyoverModal
        points={sampleRoute(0.004)}
        title="Morning 10K"
        distanceM={5000}
        durationSec={1500}
        avgPaceSecPerKm={300}
        climbM={22}
        unit="km"
        splits={[300, 302, 299, 301, 298].map((paceSeconds, i) => ({
          km: i + 1,
          paceSeconds,
        }))}
        onClose={vi.fn()}
      />
    );
    const caption = screen.getByTestId("flight-caption");
    while (covered() < 1_010) fly(50);
    expect(caption).toHaveTextContent("Km 1 5:00");
    expect(caption).toHaveAttribute("aria-hidden", "false");
    // Put on another by hand, it is that one's time.
    const slider = screen.getByRole("slider", { name: "Flyover timeline" });
    fireEvent.keyDown(slider, { key: "End" });
    // An even run has no fastest kilometre to end on.
    expect(caption).toHaveAttribute("aria-hidden", "true");
    for (let i = 0; i < 5; i++) fireEvent.keyDown(slider, { key: "ArrowLeft" });
    expect(caption).toHaveTextContent("Km 4 5:01");
    expect(slider).toHaveAttribute("aria-valuenow", "75");
    expect(slider.getAttribute("aria-valuetext")).toMatch(
      /^3\.8 km of 5\.0 km, 18:4\d, \d+ m up$/
    );
  });

  it("ends on the run's own figures, after the pace of each place", () => {
    renderPlayer();
    expect(screen.getAllByRole("listitem")[1].textContent).toMatch(
      /^\d:\d\d \/km now$/
    );
    fireEvent.keyDown(
      screen.getByRole("slider", { name: "Flyover timeline" }),
      { key: "End" }
    );
    expect(screen.getByTestId("flight-distance")).toHaveTextContent("5.00");
    expect(
      screen.getAllByRole("listitem").map((item) => item.textContent)
    ).toEqual(["25:00 time", "5:00 /km", "22 m up"]);
  });

  it("goes where the timeline is put, and lands at its end", () => {
    renderPlayer();
    fly(3_000);
    const slider = screen.getByRole("slider", { name: "Flyover timeline" });
    fireEvent.keyDown(slider, { key: "Home" });
    expect(covered()).toBe(0);
    expect(screen.getByRole("button", { name: "Play" })).toBeInTheDocument();
    fly(1_000);
    expect(covered()).toBe(0);
    fireEvent.keyDown(slider, { key: "End" });
    expect(covered()).toBe(5000);
    press("Replay");
    expect(covered()).toBe(0);
    fly(4_000);
    expect(covered()).toBeGreaterThan(0);
  });
});

/* The flight a run's finish opens on (`useFinishFlight`). */
describe("RunFlyoverModal: the finish's flight", () => {
  beforeEach(holdTheClock);

  function renderFinish(
    over: Partial<Parameters<typeof RunFlyoverModal>[0]> = {}
  ) {
    const finish = { onReady: vi.fn(), onSave: vi.fn() };
    const onClose = vi.fn();
    const element = (points: GPSPoint[]) => (
      <RunFlyoverModal
        points={points}
        title="Morning 10K"
        distanceM={5000}
        durationSec={1500}
        avgPaceSecPerKm={300}
        climbM={22}
        unit="km"
        onClose={onClose}
        finish={finish}
        {...over}
      />
    );
    const view = render(element(sampleRoute()));
    return {
      ...view,
      finish,
      onClose,
      renderAgain: () => view.rerender(element(sampleRoute())),
    };
  }

  const distance = () => screen.getByTestId("flight-distance").textContent;

  it("counts up to the run's own distance, then offers the save", () => {
    const { finish } = renderFinish();
    expect(finish.onReady).toHaveBeenCalledTimes(1);
    expect(distance()).toBe("0.00");
    expect(screen.queryByRole("button", { name: "Save run" })).toBeNull();
    // None of the player's controls: it plays by itself.
    expect(screen.queryByRole("slider")).toBeNull();
    expect(screen.queryByRole("button", { name: "Pause" })).toBeNull();

    fly(4_000);
    expect(Number(distance())).toBeGreaterThan(0.5);
    expect(Number(distance())).toBeLessThan(5);

    fly(20_000);
    expect(distance()).toBe("5.00");
    expect(screen.getByText("25:00")).toBeInTheDocument();
    // Up over the whole route, which is north of where it opened.
    expect(lastView().center[1]).toBeCloseTo(51.5055, 2);
    fireEvent.click(screen.getByRole("button", { name: "Save run" }));
    expect(finish.onSave).toHaveBeenCalledTimes(1);
  });

  it("says the fastest kilometre as it slows for it, and at the end", () => {
    renderFinish({
      splits: [310, 305, 280, 300, 305].map((paceSeconds, i) => ({
        km: i + 1,
        paceSeconds,
      })),
    });
    const caption = screen.getByTestId("flight-caption");
    expect(caption).toHaveAttribute("aria-hidden", "true");
    let said = "";
    for (let i = 0; i < 200 && Number(distance()) < 2.6; i++) {
      fly(50);
      if (caption.getAttribute("aria-hidden") === "false")
        said = caption.textContent!;
    }
    expect(said).toBe("Fastest km 4:40");
    fly(24_000);
    expect(caption).toHaveAttribute("aria-hidden", "false");
    expect(caption).toHaveTextContent("Fastest km 4:40");
  });

  it("can be skipped from its first frame", () => {
    const { onClose, finish } = renderFinish();
    fireEvent.click(screen.getByRole("button", { name: "Skip" }));
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(finish.onSave).not.toHaveBeenCalled();
  });

  it("does not start again when the page under it draws again", () => {
    const { renderAgain } = renderFinish();
    fly(4_000);
    const reached = Number(distance());
    renderAgain();
    expect(mapMock.remove).not.toHaveBeenCalled();
    fly(200);
    expect(Number(distance())).toBeGreaterThanOrEqual(reached);
  });

  it("offers the video once it has landed, where one can be made", () => {
    exportSupport.value = true;
    renderFinish();
    expect(screen.queryByRole("button", { name: "Share video" })).toBeNull();
    fly(24_000);
    expect(
      screen.getByRole("button", { name: "Share video" })
    ).toBeInTheDocument();
  });

  it("makes the video under its own words, and leaves Save run clear", async () => {
    exportSupport.value = true;
    const clip = new File(["video"], "clip.mp4", { type: "video/mp4" });
    recorderMocks.stop.mockResolvedValue(clip);
    shareFileMock.mockResolvedValue("blocked");
    renderFinish();
    fly(24_000);
    expect(screen.getByRole("button", { name: "Share video" })).not.toHaveClass(
      "bg-stage-foreground"
    );
    fireEvent.click(screen.getByRole("button", { name: "Share video" }));
    expect(screen.getByText(/Making your video/)).toBeInTheDocument();
    await waitFor(() => expect(frames.size).toBeGreaterThan(0));
    fly(24_000);
    await waitFor(() => expect(shareFileMock).toHaveBeenCalledWith(clip));
    // What the screen says: the run's distance, its pace and its climb.
    expect(recorderMocks.drawFrame.mock.lastCall![1]).toMatchObject({
      distanceValue: "5.00",
      figures: [
        { figure: "25:00", label: "time" },
        { figure: "5:00", label: "/km" },
        { figure: "22 m", label: "up" },
      ],
    });
    expect(toastMock.success).not.toHaveBeenCalled();
    // An iPhone may want another tap before it shows the share sheet, so the
    // screen says so for everyone, and the button to tap stands out.
    const ready = await screen.findByText("Your video is ready to share.");
    expect(ready).not.toHaveClass("sr-only");
    expect(screen.getByRole("button", { name: "Share video" })).toHaveClass(
      "bg-stage-foreground"
    );
    expect(screen.getByRole("button", { name: "Save run" })).toBeEnabled();
  });

  it("ends the video where its own flight ends, over the whole route", async () => {
    exportSupport.value = true;
    recorderMocks.stop.mockResolvedValue(null);
    renderFinish();
    fly(24_000);
    fireEvent.click(screen.getByRole("button", { name: "Share video" }));
    await waitFor(() => expect(frames.size).toBeGreaterThan(0));
    mapMock.jumpTo.mockClear();
    // Its cover is 0.7 s, the film of a 5 km run is 10.5 s, and it rests for
    // 1.8 s at its end.
    fly(12_700);
    expect(recorderMocks.stop).not.toHaveBeenCalled();
    fly(1_000);
    expect(recorderMocks.stop).toHaveBeenCalledTimes(1);
    // It pulled back in the flight, not after it.
    const wide = Math.min(...views().map((v) => v.zoom));
    const close = Math.max(...views().map((v) => v.zoom));
    expect(close - wide).toBeGreaterThan(0.5);
  });

  it("goes back to where it landed when the video is cancelled", async () => {
    exportSupport.value = true;
    renderFinish();
    fly(80_000);
    const landed = lastView();
    fireEvent.click(screen.getByRole("button", { name: "Share video" }));
    await waitFor(() => expect(frames.size).toBeGreaterThan(0));
    fly(3_000);
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(recorderMocks.cancel).toHaveBeenCalledTimes(1);
    expect(distance()).toBe("5.00");
    expect(lastView()).toEqual(landed);
    expect(screen.getByRole("button", { name: "Save run" })).toBeEnabled();
  });

  it("leaves what the screen says alone while the video is made", async () => {
    exportSupport.value = true;
    renderFinish();
    fly(24_000);
    fireEvent.click(screen.getByRole("button", { name: "Share video" }));
    await waitFor(() => expect(frames.size).toBeGreaterThan(0));
    fly(3_000);
    // The video's run is a few hundred metres in. This one has landed.
    const [, first] = recorderMocks.drawFrame.mock.lastCall!;
    expect(Number(first.distanceValue)).toBeLessThan(4);
    expect(ribbon().headM).toBeLessThan(4_000);
    expect(distance()).toBe("5.00");
    expect(screen.getByRole("button", { name: "Details" })).toBeEnabled();
    // The map is a story's shape, behind the picture it had.
    const map = document.querySelector<HTMLElement>("[data-map-theme]")!;
    // Reduce Motion's rule for every change would leave it its old size for
    // the first pictures.
    expect(map).toHaveClass("transition-none", "[&_canvas]:transition-none");
    expect(map.style.width).toBe("360px");
    expect(map.style.height).toBe("640px");
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(map.style.width).toBe("");
    expect(mapMock.setPixelRatio.mock.calls).toEqual([[2], [2]]);
    expect(ribbon().headM).toBe(5_000);
  });

  it("keeps the phone awake while it makes one, and lets it sleep after", async () => {
    exportSupport.value = true;
    const lock = { addEventListener: vi.fn(), release: vi.fn(async () => {}) };
    const request = vi.fn(async () => lock);
    vi.stubGlobal("navigator", { ...navigator, wakeLock: { request } });
    renderFinish();
    fly(24_000);
    expect(request).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Share video" }));
    expect(request).toHaveBeenCalledWith("screen");
    await waitFor(() => expect(frames.size).toBeGreaterThan(0));
    expect(lock.release).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(lock.release).toHaveBeenCalledTimes(1);
  });

  it("stops the video when the phone takes the drawing away, and says so", async () => {
    exportSupport.value = true;
    renderFinish();
    fly(24_000);
    fireEvent.click(screen.getByRole("button", { name: "Share video" }));
    await waitFor(() => expect(frames.size).toBeGreaterThan(0));
    fly(1_000);
    const lost = mapMock.on.mock.calls.filter(
      ([event]) => event === "webglcontextlost"
    );
    expect(lost).toHaveLength(1);
    act(() => lost[0][1]());
    expect(recorderMocks.cancel).toHaveBeenCalledTimes(1);
    expect(toastMock.error).toHaveBeenCalledTimes(1);
    expect(screen.queryByText(/Making your video/)).toBeNull();
    await act(async () => {});
    expect(shareFileMock).not.toHaveBeenCalled();
  });

  it("hands focus from Share video to Cancel, and back", async () => {
    exportSupport.value = true;
    renderFinish();
    fly(24_000);
    const share = () => screen.getByRole("button", { name: "Share video" });
    share().focus();
    fireEvent.click(share());
    const cancel = screen.getByRole("button", { name: "Cancel" });
    expect(document.activeElement).toBe(cancel);
    await waitFor(() => expect(frames.size).toBeGreaterThan(0));
    fireEvent.click(cancel);
    expect(document.activeElement).toBe(share());
    // Somewhere else by the time it ends, it is left there.
    fireEvent.click(share());
    await waitFor(() => expect(frames.size).toBeGreaterThan(0));
    const out = screen.getByRole("button", { name: "Details" });
    out.focus();
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(document.activeElement).toBe(out);
  });

  it("stops the video when the app is left, keeps nothing, and says so", async () => {
    exportSupport.value = true;
    renderFinish();
    fly(24_000);
    fireEvent.click(screen.getByRole("button", { name: "Share video" }));
    await waitFor(() => expect(frames.size).toBeGreaterThan(0));
    fly(3_000);
    const hidden = vi.spyOn(document, "hidden", "get").mockReturnValue(true);
    fireEvent(document, new Event("visibilitychange"));
    hidden.mockReturnValue(false);
    expect(recorderMocks.cancel).toHaveBeenCalledTimes(1);
    expect(toastMock.error).toHaveBeenCalledWith(
      "The video stopped when you left the app. Tap Share video to make it again."
    );
    expect(screen.queryByText(/Making your video/)).toBeNull();
    expect(screen.getByRole("button", { name: "Share video" })).toBeEnabled();
    await act(async () => {});
    expect(shareFileMock).not.toHaveBeenCalled();
    // Left again with nothing being made, it has nothing to say.
    hidden.mockReturnValue(true);
    fireEvent(document, new Event("visibilitychange"));
    expect(toastMock.error).toHaveBeenCalledTimes(1);
  });

  it("stays dark until what it flies over first has been read", () => {
    warm.held = true;
    const { finish } = renderFinish();
    // The finish is told at once: it waits only so long for a map.
    expect(finish.onReady).toHaveBeenCalledTimes(1);
    expect(warm.readAhead.mock.lastCall![1]).toHaveProperty("shots");
    const [limitMs, onWarm] = warm.warm.mock.lastCall!;
    expect(limitMs).toBeLessThanOrEqual(1_200);
    fly(2_000);
    expect(distance()).toBe("0.00");
    act(() => onWarm());
    fly(4_000);
    expect(Number(distance())).toBeGreaterThan(0.2);
    // One made again for a flight in the air has nobody wait in the dark.
    const restored = mapMock.on.mock.calls.find(
      ([event]) => event === "webglcontextrestored"
    )![1];
    act(() => restored());
    expect(warm.readAhead).toHaveBeenCalledTimes(1);
  });

  it("starts to read as soon as the map knows where its tiles are", () => {
    warm.held = true;
    renderFinish();
    const onSource = mapMock.on.mock.calls.find(
      ([event]) => event === "sourcedata"
    )![1] as (e: object) => void;
    warm.fetchFrom.mockClear();
    onSource({
      sourceId: "basemap",
      sourceDataType: "content",
    });
    expect(warm.fetchFrom).not.toHaveBeenCalled();
    onSource({ sourceId: "basemap", sourceDataType: "metadata" });
    expect(warm.fetchFrom).toHaveBeenCalledTimes(1);
  });

  it("draws a frame for each move of the camera and no more", () => {
    renderFinish();
    // MapLibre fades its labels in for 300 ms after every move, and goes on
    // drawing for as long. There are none, and the sway was drawn at sixty
    // frames a second for the 48 seconds of it, not at its thirty.
    expect(mapMock.made.mock.lastCall![0]).toMatchObject({ fadeDuration: 0 });
  });

  it("stops reading ahead when it is closed", () => {
    warm.held = true;
    renderFinish().unmount();
    expect(warm.stop).toHaveBeenCalled();
  });

  it("is one move from the opening to the landing", () => {
    renderFinish();
    fly(80_000);
    const steps = views()
      .slice(1)
      .map((view, i) => ({
        turn: Math.abs(view.bearing - views()[i].bearing),
        rise: Math.abs(view.zoom - views()[i].zoom),
      }));
    // A frame here is a twentieth of a second.
    expect(Math.max(...steps.map((s) => s.turn))).toBeLessThan(28 / 20 + 0.1);
    expect(Math.max(...steps.map((s) => s.rise))).toBeLessThan(2 / 20 + 0.01);
    // It sways over the landing, and then nothing moves.
    expect(frames.size).toBe(0);
  });

  it("is not to be taken in hand until it has landed", () => {
    renderFinish();
    fly(2_000);
    const map = document.querySelector('[data-map-theme="dark"]')!;
    fireEvent.pointerDown(map, { clientX: 100, clientY: 400 });
    mapMock.jumpTo.mockClear();
    fly(200);
    expect(mapMock.jumpTo).toHaveBeenCalled();
    fireEvent.pointerUp(map);

    // Landed, it only sways until somebody comes.
    fly(20_000);
    fireEvent.pointerDown(map, { clientX: 100, clientY: 400 });
    mapMock.jumpTo.mockClear();
    fly(1_000);
    expect(mapMock.jumpTo).not.toHaveBeenCalled();
    expect(distance()).toBe("5.00");
  });

  it("stands a hilly run on its hills, with the city on them", () => {
    renderFinish();
    // 22 m from lowest to highest: nothing to show for the height tiles.
    expect(applyTerrainMock).not.toHaveBeenCalled();
    cleanup();
    renderFinish({
      points: sampleRoute().map((p, i) => ({ ...p, altitude: 80 + i * 6 })),
    });
    expect(applyTerrainMock).toHaveBeenLastCalledWith(
      expect.anything(),
      expect.objectContaining({ enabled: true, beforeLayerId: "path" })
    );
    // The buildings are in the map's first style, and nothing takes them
    // out of it over the hills.
    const { style } = mapMock.made.mock.lastCall![0] as {
      style: { layers: { id: string; type: string; layout?: object }[] };
    };
    expect(style.layers.at(-1)).toMatchObject({
      id: "flyover-buildings",
      type: "fill-extrusion",
    });
    expect(style.layers.at(-1)!.layout).toBeUndefined();
  });

  it("puts the sky behind the ground, and the haze under the city", () => {
    renderFinish();
    const styled = mapMock.on.mock.calls.find(
      ([event]) => event === "style.load"
    )![1];
    mapMock.addLayer.mockClear();
    act(() => styled());
    expect(
      mapMock.addLayer.mock.calls.map(([layer, before]) => [
        (layer as { id: string }).id,
        before,
      ])
    ).toEqual([
      ["flyover-sky", "ground"],
      ["flyover-haze", "flyover-buildings"],
    ]);
  });

  it("goes on from where it was when the phone takes the drawing away", () => {
    renderFinish();
    fly(4_000);
    const counted = distance();
    expect(Number(counted)).toBeGreaterThan(0.2);
    const from = mapMock.jumpTo.mock.lastCall![0] as { center: number[] };
    const restored = mapMock.on.mock.calls.find(
      ([event]) => event === "webglcontextrestored"
    )![1];
    mapMock.jumpTo.mockClear();
    mapMock.addLayer.mockClear();
    act(() => restored());
    // A map of its own again, opened on the same place with the run on it.
    expect(mapMock.remove).toHaveBeenCalledTimes(1);
    expect(mapMock.made).toHaveBeenCalledTimes(2);
    expect(mapMock.jumpTo.mock.calls[0][0]).toMatchObject({
      center: from.center,
    });
    expect(ribbon().headM).toBeGreaterThan(200);
    expect(distance()).toBe(counted);
    fly(1_000);
    expect(Number(distance())).toBeGreaterThan(Number(counted));
  });

  it("holds the runner above the words from its very first frame", () => {
    // What a finish's title and foot take on a 393 px phone.
    vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockImplementation(
      function (this: HTMLElement) {
        if (this.hasAttribute("data-flight-head")) return 103;
        return this.hasAttribute("data-flight-foot") ? 330 : 0;
      }
    );
    renderFinish();
    const [opening] = views();
    // MapLibre looks at the middle of what its padding leaves.
    const { top, bottom } = opening.padding;
    const look = (top + 852 - bottom) / 2;
    expect(look).toBeGreaterThan(103 + 200);
    expect(look).toBeLessThan(852 - 330 - 100);
    mapMock.jumpTo.mockClear();
    fly(50);
    // The flight takes the camera from there: no jump in between.
    expect(mapMock.jumpTo).toHaveBeenCalledTimes(1);
    expect(lastView().padding).toEqual(opening.padding);
    expect(lastView().center[1]).toBeCloseTo(opening.center[1], 4);
  });

  it("turns the phone's clock light while it is up", () => {
    const { unmount } = renderFinish();
    expect(document.documentElement).toHaveAttribute("data-stage");
    unmount();
    expect(document.documentElement).not.toHaveAttribute("data-stage");
  });
});

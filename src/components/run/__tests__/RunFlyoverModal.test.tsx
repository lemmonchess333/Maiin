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
/** Whether the map's camera is still on its way somewhere. */
const cameraMoving = vi.hoisted(() => ({ value: false }));
const mapMock = vi.hoisted(() => ({
  jumpTo: vi.fn(),
  fitBounds: vi.fn(),
  setData: vi.fn(),
  /** Each source's data, by the source's id. */
  sourceData: vi.fn<(id: string, data: unknown) => void>(),
  markerSetLngLat: vi.fn(),
  markersMade: vi.fn(),
  addLayer: vi.fn(),
  setLayoutProperty: vi.fn(),
  remove: vi.fn(),
  getCanvas: vi.fn(() => ({ width: 720, height: 1280 })),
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
  canRecordFlyoverVideo: () => exportSupport.value,
}));
vi.mock("@/lib/flyoverVideoExport", () => ({
  loadFlyoverVideoFonts: () => Promise.resolve(),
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
    loaded = () => true;
    isMoving = () => cameraMoving.value;
    on = vi.fn();
    off = vi.fn();
    addSource = vi.fn();
    addLayer = (...args: unknown[]) => mapMock.addLayer(...args);
    getLayer = (id: string) =>
      mapMock.addLayer.mock.calls.some(
        ([layer]) => (layer as { id: string }).id === id
      )
        ? { id }
        : undefined;
    setLayoutProperty = (...args: unknown[]) =>
      mapMock.setLayoutProperty(...args);
    getSource = (id: string) => ({
      setData: (data: unknown) => {
        mapMock.setData(data);
        mapMock.sourceData(id, data);
      },
    });
    getCanvas = mapMock.getCanvas;
    jumpTo = mapMock.jumpTo;
    fitBounds = mapMock.fitBounds;
    remove = mapMock.remove;
  }
  return { Map: MockMap, Marker: MockMarker };
});

import RunFlyoverModal from "../RunFlyoverModal";

function sampleRoute(): GPSPoint[] {
  return Array.from({ length: 12 }, (_, i) => ({
    lat: 51.5 + i * 0.001,
    lon: -0.1,
    rawLat: 51.5 + i * 0.001,
    rawLon: -0.1,
    altitude: 80 + i * 2,
    accuracy: 5,
    speed: 3.4,
    timestamp: i * 30_000,
  }));
}

beforeEach(() => {
  reduced.value = false;
  exportSupport.value = false;
  cameraMoving.value = false;
  vi.clearAllMocks();
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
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
        unit="km"
        onClose={onClose}
      />
    );

    expect(
      screen.getByRole("dialog", { name: "Morning 10K 3D flyover" })
    ).toBeInTheDocument();
    expect(screen.getByTestId("flyover-hud")).toBeInTheDocument();
    // Export button stays hidden when MediaRecorder/captureStream is unavailable
    expect(screen.queryByRole("button", { name: "Export" })).toBeNull();

    // Pause / Play toggle
    fireEvent.click(screen.getByRole("button", { name: "Pause" }));
    expect(screen.getByRole("button", { name: "Play" })).toBeInTheDocument();

    // Speed cycles 1x → 2x → 4x → 1x
    const speedBtn = screen.getByRole("button", { name: "Playback speed 1x" });
    fireEvent.click(speedBtn);
    expect(
      screen.getByRole("button", { name: "Playback speed 2x" })
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Playback speed 2x" }));
    expect(
      screen.getByRole("button", { name: "Playback speed 4x" })
    ).toBeInTheDocument();

    // Over the city until the hills are asked for, and never both: on the
    // hills the buildings hide the line.
    expect(applyTerrainMock).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Enable 3D hills" }));
    expect(applyTerrainMock).toHaveBeenLastCalledWith(
      expect.anything(),
      expect.objectContaining({ enabled: true })
    );
    expect(mapMock.setLayoutProperty).toHaveBeenCalledWith(
      "flyover-buildings",
      "visibility",
      "none"
    );
    const hillsBtn = screen.getByRole("button", { name: "Disable 3D hills" });
    expect(hillsBtn).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(hillsBtn);
    expect(applyTerrainMock).toHaveBeenLastCalledWith(
      expect.anything(),
      expect.objectContaining({ enabled: false })
    );
    expect(mapMock.setLayoutProperty).toHaveBeenLastCalledWith(
      "flyover-buildings",
      "visibility",
      "visible"
    );

    // Camera toggle switches between 3D Follow and Overview
    fireEvent.click(screen.getByRole("button", { name: "3D Follow" }));
    expect(
      screen.getByRole("button", { name: "Overview" })
    ).toBeInTheDocument();
    expect(mapMock.fitBounds).toHaveBeenCalled();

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
        unit="km"
        onClose={vi.fn()}
      />
    );
    const layerIds = mapMock.addLayer.mock.calls.map(
      ([layer]) => (layer as { id: string }).id
    );
    expect(layerIds).toContain("flyover-runner-dot");
    expect(mapMock.markersMade).not.toHaveBeenCalled();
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
    expect(mapMock.fitBounds).toHaveBeenCalled();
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
        unit="km"
        onClose={vi.fn()}
      />
    );

    // Start export, then cancel cleanly
    rafQueue.length = 0;
    fireEvent.click(screen.getByRole("button", { name: "Export" }));
    expect(screen.getByTestId("flyover-export-progress")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Play" })).toBeDisabled();
    await waitFor(() => expect(rafQueue.length).toBeGreaterThan(0));
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(recorderMocks.cancel).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId("flyover-export-progress")).toBeNull();

    // Start export again and drive timestamps through completion
    rafQueue.length = 0;
    fireEvent.click(screen.getByRole("button", { name: "Export" }));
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
        unit="km"
        onClose={onClose}
      />
    );

    // Start export and drive to stop() without resolving stop() yet.
    rafQueue.length = 0;
    fireEvent.click(screen.getByRole("button", { name: "Export" }));
    await waitFor(() => expect(rafQueue.length).toBeGreaterThan(0));
    act(() => {
      rafQueue.pop()?.(1000);
    });
    act(() => {
      rafQueue.pop()?.(20_000);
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

  /** The data the ghost's source was last given. */
  function lastGhostData() {
    const calls = mapMock.sourceData.mock.calls.filter(
      ([id]) => id === "flyover-past"
    );
    return calls.at(-1)?.[1] as
      | { type: string; geometry?: { coordinates: number[] } }
      | { type: "FeatureCollection"; features: unknown[] }
      | undefined;
  }

  function renderWith(ghost: Parameters<typeof RunFlyoverModal>[0]["ghost"]) {
    return render(
      <RunFlyoverModal
        points={sampleRoute()}
        title="Morning 10K"
        distanceM={1220}
        durationSec={330}
        avgPaceSecPerKm={300}
        unit="km"
        onClose={vi.fn()}
        ghost={ghost}
      />
    );
  }

  it("draws the ghost as a faded dot on the line, under the runner", () => {
    renderWith({ race: race(12), choice: "best" });
    const layerIds = mapMock.addLayer.mock.calls.map(
      ([layer]) => (layer as { id: string }).id
    );
    expect(layerIds.indexOf("flyover-past-dot")).toBeGreaterThanOrEqual(0);
    expect(layerIds.indexOf("flyover-past-dot")).toBeLessThan(
      layerIds.indexOf("flyover-runner-dot")
    );
    const data = lastGhostData();
    expect(data?.type).toBe("Feature");
    const [lon, lat] = (data as { geometry: { coordinates: number[] } })
      .geometry.coordinates;
    expect(lon).toBeCloseTo(-0.1, 6);
    expect(lat).toBeGreaterThanOrEqual(51.5);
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
    expect(lastGhostData()).toEqual({
      type: "FeatureCollection",
      features: [],
    });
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
    expect(lastGhostData()?.type).toBe("Feature");

    rafQueue.length = 0;
    fireEvent.click(screen.getByRole("button", { name: "Export" }));
    expect(screen.queryByTestId("flyover-ghost")).toBeNull();
    // Hidden in the style at once, before the first frame is drawn.
    expect(mapMock.setLayoutProperty).toHaveBeenLastCalledWith(
      "flyover-past-dot",
      "visibility",
      "none"
    );
    await waitFor(() => expect(rafQueue.length).toBeGreaterThan(0));
    act(() => {
      rafQueue.pop()?.(1000);
    });
    expect(recorderMocks.drawFrame).toHaveBeenCalled();
    expect(lastGhostData()).toEqual({
      type: "FeatureCollection",
      features: [],
    });
  });
});

/* The flight a run's finish opens on (`useFinishFlight`). */
describe("RunFlyoverModal: the finish's flight", () => {
  let now = 0;
  let frames: FrameRequestCallback[] = [];

  beforeEach(() => {
    now = 1_000;
    frames = [];
    vi.spyOn(performance, "now").mockImplementation(() => now);
    vi.spyOn(window, "requestAnimationFrame").mockImplementation((cb) => {
      frames.push(cb);
      return frames.length;
    });
    vi.spyOn(window, "cancelAnimationFrame").mockImplementation(() => {});
  });

  /** Lets the flight run for `ms`, a frame every 50 ms. */
  function fly(ms: number) {
    const until = now + ms;
    while (now < until && frames.length > 0) {
      now += 50;
      const due = frames;
      frames = [];
      act(() => due.forEach((cb) => cb(now)));
    }
  }

  function renderFinish(
    over: Partial<Parameters<typeof RunFlyoverModal>[0]> = {}
  ) {
    const finish = { climbM: 22, onReady: vi.fn(), onSave: vi.fn() };
    const onClose = vi.fn();
    const element = (points: GPSPoint[]) => (
      <RunFlyoverModal
        points={points}
        title="Morning 10K"
        distanceM={5000}
        durationSec={1500}
        avgPaceSecPerKm={300}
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
    // Back over the whole route.
    expect(mapMock.fitBounds).toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Save run" }));
    expect(finish.onSave).toHaveBeenCalledTimes(1);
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
    fireEvent.click(screen.getByRole("button", { name: "Share video" }));
    expect(screen.getByText(/Making your video/)).toBeInTheDocument();
    await waitFor(() => expect(frames.length).toBeGreaterThan(0));
    fly(24_000);
    await waitFor(() => expect(shareFileMock).toHaveBeenCalledWith(clip));
    // What the screen says: the run's distance, its pace and its climb.
    expect(recorderMocks.drawFrame).toHaveBeenLastCalledWith(
      expect.anything(),
      expect.objectContaining({
        distanceValue: "5.00",
        elapsedClock: "25:00",
        paceText: "5:00 /km",
        elevationText: "22 m up",
      })
    );
    expect(toastMock.success).not.toHaveBeenCalled();
    expect(
      await screen.findByText("Your video is ready to share.")
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Save run" })).toBeEnabled();
  });

  it("ends the video on the whole route, however late the camera gets there", async () => {
    exportSupport.value = true;
    recorderMocks.stop.mockResolvedValue(null);
    renderFinish();
    fly(24_000);
    fireEvent.click(screen.getByRole("button", { name: "Share video" }));
    await waitFor(() => expect(frames.length).toBeGreaterThan(0));
    // The slowest video is 9.5 s of flight and 2.3 s of pulling back.
    cameraMoving.value = true;
    fly(12_500);
    expect(recorderMocks.stop).not.toHaveBeenCalled();
    cameraMoving.value = false;
    fly(400);
    expect(recorderMocks.stop).not.toHaveBeenCalled();
    fly(400);
    expect(recorderMocks.stop).toHaveBeenCalledTimes(1);
  });

  it("does not wait for ever for a camera that never settles", async () => {
    exportSupport.value = true;
    recorderMocks.stop.mockResolvedValue(null);
    renderFinish();
    fly(24_000);
    fireEvent.click(screen.getByRole("button", { name: "Share video" }));
    await waitFor(() => expect(frames.length).toBeGreaterThan(0));
    cameraMoving.value = true;
    fly(16_000);
    expect(recorderMocks.stop).toHaveBeenCalledTimes(1);
  });

  it("goes back to where it landed when the video is cancelled", async () => {
    exportSupport.value = true;
    renderFinish();
    fly(24_000);
    fireEvent.click(screen.getByRole("button", { name: "Share video" }));
    await waitFor(() => expect(frames.length).toBeGreaterThan(0));
    fly(3_000);
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(recorderMocks.cancel).toHaveBeenCalledTimes(1);
    expect(distance()).toBe("5.00");
    expect(screen.getByRole("button", { name: "Save run" })).toBeEnabled();
  });

  it("opens a properly hilly run on its hills, and any other on the city", () => {
    renderFinish();
    expect(applyTerrainMock).not.toHaveBeenCalled();
    cleanup();
    renderFinish({
      points: sampleRoute().map((p, i) => ({ ...p, altitude: 80 + i * 20 })),
    });
    expect(applyTerrainMock).toHaveBeenLastCalledWith(
      expect.anything(),
      expect.objectContaining({ enabled: true })
    );
    expect(mapMock.setLayoutProperty).toHaveBeenCalledWith(
      "flyover-buildings",
      "visibility",
      "none"
    );
  });

  it("turns the phone's clock light while it is up", () => {
    const { unmount } = renderFinish();
    expect(document.documentElement).toHaveAttribute("data-stage");
    unmount();
    expect(document.documentElement).not.toHaveAttribute("data-stage");
  });
});

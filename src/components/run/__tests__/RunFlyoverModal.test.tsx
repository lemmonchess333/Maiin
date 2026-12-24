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
/** A phone whose graphics driver will not compile the run's own layer. */
const ribbonFails = vi.hoisted(() => ({ value: false }));
const mapMock = vi.hoisted(() => ({
  jumpTo: vi.fn(),
  fitBounds: vi.fn(),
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
    constructor(options: Record<string, unknown>) {
      mapMock.made(options);
    }
    loaded = () => true;
    isMoving = () => cameraMoving.value;
    setVerticalFieldOfView = vi.fn();
    setPixelRatio = mapMock.setPixelRatio;
    triggerRepaint = vi.fn();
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
    fitBounds = mapMock.fitBounds;
    remove = mapMock.remove;
  }
  return { Map: MockMap, Marker: MockMarker };
});

import RunFlyoverModal from "../RunFlyoverModal";
import { RibbonLayer } from "@/lib/flyover/ribbonLayer";

/** The run as the map was given it: one layer, drawn by the graphics card
 *  (`ribbonLayer.test.ts` holds what it draws). */
function ribbon(): RibbonLayer {
  const layers = mapMock.addLayer.mock.calls
    .map(([layer]) => layer)
    .filter((layer) => layer instanceof RibbonLayer);
  expect(layers).toHaveLength(1);
  return layers[0];
}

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
  ribbonFails.value = false;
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
    // The whole line, with nothing on it still to settle.
    expect(ribbon().headM).toBe(1220);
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
    fireEvent.click(screen.getByRole("button", { name: "Export" }));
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
    renderFinish();
    const opening = mapMock.jumpTo.mock.calls[0][0] as {
      padding: { bottom: number };
      center: number[];
    };
    expect(opening.padding.bottom).toBeGreaterThan(200);
    mapMock.jumpTo.mockClear();
    fly(50);
    // The flight takes the camera from there: no jump in between.
    expect(mapMock.jumpTo).toHaveBeenCalledTimes(1);
    const first = mapMock.jumpTo.mock.calls[0][0] as typeof opening;
    expect(first.padding).toEqual(opening.padding);
    expect(first.center[1]).toBeCloseTo(opening.center[1], 4);
  });

  it("turns the phone's clock light while it is up", () => {
    const { unmount } = renderFinish();
    expect(document.documentElement).toHaveAttribute("data-stage");
    unmount();
    expect(document.documentElement).not.toHaveAttribute("data-stage");
  });
});

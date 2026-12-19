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
const mapMock = vi.hoisted(() => ({
  jumpTo: vi.fn(),
  fitBounds: vi.fn(),
  setData: vi.fn(),
  markerSetLngLat: vi.fn(),
  markersMade: vi.fn(),
  addLayer: vi.fn(),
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
    on = vi.fn();
    off = vi.fn();
    addSource = vi.fn();
    addLayer = (...args: unknown[]) => mapMock.addLayer(...args);
    getSource = () => ({ setData: mapMock.setData });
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
        durationSec={330}
        avgPaceSecPerKm={300}
        unit="km"
        darkMode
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

    // 3D hills enabled on load and toggleable live
    expect(applyTerrainMock).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ enabled: true, darkMode: true })
    );
    const hillsBtn = screen.getByRole("button", { name: "Disable 3D hills" });
    expect(hillsBtn).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(hillsBtn);
    expect(
      screen.getByRole("button", { name: "Enable 3D hills" })
    ).toHaveAttribute("aria-pressed", "false");
    expect(applyTerrainMock).toHaveBeenLastCalledWith(
      expect.anything(),
      expect.objectContaining({ enabled: false, darkMode: true })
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
        durationSec={330}
        avgPaceSecPerKm={300}
        unit="km"
        darkMode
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
        durationSec={330}
        avgPaceSecPerKm={300}
        unit="km"
        darkMode={false}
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
        durationSec={330}
        avgPaceSecPerKm={300}
        unit="km"
        darkMode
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
        durationSec={330}
        avgPaceSecPerKm={300}
        unit="km"
        darkMode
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

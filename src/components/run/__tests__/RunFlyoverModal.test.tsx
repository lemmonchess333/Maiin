import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { GPSPoint } from "@/lib/gps";

const reduced = vi.hoisted(() => ({ value: false }));
const mapMock = vi.hoisted(() => ({
  jumpTo: vi.fn(),
  fitBounds: vi.fn(),
  setData: vi.fn(),
  markerSetLngLat: vi.fn(),
  remove: vi.fn(),
}));

vi.mock("@/lib/maplibreWorker", () => ({}));
vi.mock("maplibre-gl/dist/maplibre-gl.css", () => ({}));
vi.mock("@/lib/basemap", () => ({
  basemapStyle: () => "https://example.test/style.json",
  addBasemapCredit: () => () => {},
}));
vi.mock("@/hooks/useReducedMotion", () => ({
  useReducedMotion: () => reduced.value,
}));
vi.mock("@/lib/haptic", () => ({ haptic: vi.fn() }));
vi.mock("@/lib/backDismiss", () => ({ useBackDismiss: vi.fn() }));
vi.mock("maplibre-gl", () => {
  class MockMarker {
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
    addLayer = vi.fn();
    getSource = () => ({ setData: mapMock.setData });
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
  vi.clearAllMocks();
});

afterEach(cleanup);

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

    // Pause / Play toggle
    fireEvent.click(screen.getByRole("button", { name: "Pause" }));
    expect(screen.getByRole("button", { name: "Play" })).toBeInTheDocument();

    // Speed cycles 1x → 2x → 4x → 1x
    const speedBtn = screen.getByRole("button", { name: "Playback speed 1x" });
    fireEvent.click(speedBtn);
    expect(
      screen.getByRole("button", { name: "Playback speed 2x" })
    ).toBeInTheDocument();
    fireEvent.click(
      screen.getByRole("button", { name: "Playback speed 2x" })
    );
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
});

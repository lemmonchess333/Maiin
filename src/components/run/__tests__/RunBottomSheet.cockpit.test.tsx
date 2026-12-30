import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { GPSPoint } from "@/lib/gps";
import { remove } from "@/lib/localStore";

vi.mock("@/hooks/useDistanceUnit", () => ({
  useDistanceUnit: () => "km" as const,
}));
vi.mock("@/hooks/useReducedMotion", () => ({
  useReducedMotion: () => true,
}));
const hapticMock = vi.fn();
vi.mock("@/lib/haptic", () => ({
  haptic: (...args: unknown[]) => hapticMock(...args),
}));

import RunBottomSheet from "../RunBottomSheet";

const DEG_PER_KM = 0.00901;

function makePoints(paces: number[]): GPSPoint[] {
  let timestamp = 1_700_000_000_000;
  let lat = 0;
  const pts: GPSPoint[] = [
    {
      lat,
      lon: 0,
      rawLat: lat,
      rawLon: 0,
      altitude: 0,
      accuracy: 5,
      speed: 3.3,
      timestamp,
    },
  ];
  for (const paceSec of paces) {
    for (let half = 0; half < 2; half++) {
      lat += DEG_PER_KM / 2;
      timestamp += (paceSec / 2) * 1000;
      pts.push({
        lat,
        lon: 0,
        rawLat: lat,
        rawLon: 0,
        altitude: 0,
        accuracy: 5,
        speed: 1000 / paceSec,
        timestamp,
      });
    }
  }
  return pts;
}

beforeEach(() => {
  remove("anon:tropos.run.hudHero");
  remove("u1:tropos.run.hudHero");
  remove("u2:tropos.run.hudHero");
  hapticMock.mockReset();
});

afterEach(() => cleanup());

describe("RunBottomSheet — Glanceable Live Run Cockpit", () => {
  it("swaps any secondary telemetry tile into the hero slot and remembers it per uid", () => {
    const pts = makePoints([300, 290]);
    const props = {
      elapsed: 620,
      distance: 2150,
      points: pts,
      pointsVersion: 2,
      formatTime: (s: number) =>
        `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`,
      onPause: vi.fn(),
      onLock: vi.fn(),
      isPaused: false,
      onResume: vi.fn(),
      onStop: vi.fn(),
      onDiscard: vi.fn(),
      weightKg: 70,
      uid: "u1",
      bpm: 162,
      hrZone: 4 as const,
      paceZone: { currentPace: 295, targetPace: 300, tolerance: 15 },
    };

    const { unmount } = render(<RunBottomSheet {...props} />);

    // Starts with Time in the hero slot and Distance, Pace, HR as tappable tiles
    expect(screen.getByTestId("run-hero-time")).toBeInTheDocument();
    expect(screen.getByTestId("live-split-sparkline")).toBeInTheDocument();
    expect(screen.getByText("On pace")).toBeInTheDocument();

    // Tap Live Pace tile -> swaps into hero slot with haptic feedback
    fireEvent.click(screen.getByTestId("run-metric-tile-pace"));
    expect(screen.getByTestId("run-hero-pace")).toBeInTheDocument();
    expect(screen.getByTestId("run-metric-tile-time")).toBeInTheDocument();
    expect(hapticMock).toHaveBeenCalledWith("select");

    // Tap HR tile -> swaps HR into hero slot
    fireEvent.click(screen.getByTestId("run-metric-tile-hr"));
    expect(screen.getByTestId("run-hero-hr")).toBeInTheDocument();
    expect(screen.getByTestId("hr-zone-dot")).toBeInTheDocument();

    // Persists chosen hero across remounts for the same uid
    unmount();
    const { rerender } = render(<RunBottomSheet {...props} />);
    expect(screen.getByTestId("run-hero-hr")).toBeInTheDocument();

    // Another account on the same device does not inherit u1's pinned metric
    rerender(<RunBottomSheet {...props} uid="u2" />);
    expect(screen.getByTestId("run-hero-time")).toBeInTheDocument();
  });

  it("reads each figure's value before what a tap on it does", () => {
    // The live pace is the last half-minute's: a fix a second at 5:00 /km.
    const [start] = makePoints([]);
    const steady = Array.from({ length: 40 }, (_, i) => ({
      ...start,
      lat: (i / 300) * DEG_PER_KM,
      timestamp: start.timestamp + i * 1000,
    }));
    const props = {
      elapsed: 620,
      distance: 2150,
      points: steady,
      pointsVersion: 2,
      formatTime: (s: number) =>
        `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`,
      onPause: vi.fn(),
      onLock: vi.fn(),
      isPaused: false,
      onResume: vi.fn(),
      onStop: vi.fn(),
      weightKg: 70,
      bpm: 162,
      hrZone: 4 as const,
    };
    const { rerender } = render(<RunBottomSheet {...props} />);
    const name = (key: string) =>
      screen.getByTestId(`run-metric-tile-${key}`).getAttribute("aria-label");
    expect(name("distance")).toBe("2.15 km. Pin distance as main figure");
    expect(name("pace")).toMatch(
      /^(4:59|5:00) Pace \/km\. Pin live pace as main figure$/
    );
    expect(name("hr")).toBe("162 HR Z4. Pin heart rate as main figure");

    // Paused there is no live pace, and "--:--" says nothing aloud.
    rerender(<RunBottomSheet {...props} isPaused />);
    expect(name("pace")).toBe(
      "Pace /km, no reading. Pin live pace as main figure"
    );

    fireEvent.click(screen.getByTestId("run-metric-tile-distance"));
    expect(name("time")).toBe("10:20 Paused. Pin elapsed time as main figure");
  });

  it("falls back to Time if persisted hero is HR and no live HR is streaming", () => {
    const props = {
      elapsed: 120,
      distance: 400,
      points: [],
      formatTime: (s: number) =>
        `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`,
      onPause: vi.fn(),
      onLock: vi.fn(),
      isPaused: false,
      onResume: vi.fn(),
      onStop: vi.fn(),
      weightKg: 70,
      uid: "u2",
      bpm: 155,
      hrZone: 3 as const,
    };
    const { rerender } = render(<RunBottomSheet {...props} />);
    fireEvent.click(screen.getByTestId("run-metric-tile-hr"));
    expect(screen.getByTestId("run-hero-hr")).toBeInTheDocument();

    rerender(<RunBottomSheet {...props} bpm={null} hrZone={null} />);
    expect(screen.getByTestId("run-hero-time")).toBeInTheDocument();

    // A guided run's name stands over the big figure, and no run has one
    // without it.
    expect(screen.queryByText("Easy half hour")).toBeNull();
    rerender(<RunBottomSheet {...props} name="Easy half hour" />);
    expect(screen.getByText("Easy half hour")).toBeVisible();
  });
});

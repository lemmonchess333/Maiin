import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import type { GPSPoint } from "@/lib/gps";

vi.mock("@/hooks/useDistanceUnit", () => ({
  useDistanceUnit: () => "km" as const,
}));

const reducedMotionMock = vi.hoisted(() => ({ current: true }));
vi.mock("@/hooks/useReducedMotion", () => ({
  useReducedMotion: () => reducedMotionMock.current,
}));

const hapticMock = vi.fn();
vi.mock("@/lib/haptic", () => ({
  haptic: (...args: unknown[]) => hapticMock(...args),
}));

import RunBottomSheet from "../RunBottomSheet";

// ~1,000 m per 0.00899322 deg latitude; add a tiny margin so floating point
// always crosses the 1,000 m split threshold cleanly.
const DEG_PER_KM = 0.00901;

function makePoints(splitPacesSec: number[]): GPSPoint[] {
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
  for (const paceSec of splitPacesSec) {
    // Two 500 m segments per km so speed & distance interpolate cleanly.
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

function baseProps(points: GPSPoint[], pointsVersion: number) {
  return {
    elapsed: 600,
    distance: Math.max(0, (points.length - 1) * 500),
    points,
    pointsVersion,
    formatTime: (s: number) =>
      `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`,
    onPause: vi.fn(),
    onLock: vi.fn(),
    isPaused: false,
    onResume: vi.fn(),
    onStop: vi.fn(),
    onDiscard: vi.fn(),
    weightKg: 72,
  };
}

beforeEach(() => {
  reducedMotionMock.current = true;
  hapticMock.mockReset();
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("RunBottomSheet — live split milestone banner", () => {
  it("stays silent on mount even when a resumed run already has completed splits", () => {
    const pts = makePoints([300]);
    render(<RunBottomSheet {...baseProps(pts, 1)} />);
    expect(screen.queryByTestId("live-split-banner")).not.toBeInTheDocument();
    expect(hapticMock).not.toHaveBeenCalled();
  });

  it("announces each new split with haptic feedback, fastest badge, signed delta, and 4.5s auto-dismiss", () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const startPts = makePoints([]);
    const { rerender } = render(<RunBottomSheet {...baseProps(startPts, 0)} />);
    expect(screen.queryByTestId("live-split-banner")).not.toBeInTheDocument();

    // Complete km 1 at ~5:00/km (300 s)
    const km1Pts = makePoints([300]);
    rerender(<RunBottomSheet {...baseProps(km1Pts, 1)} />);
    const banner1 = screen.getByTestId("live-split-banner");
    expect(banner1).toHaveTextContent(/km 1/i);
    expect(banner1).toHaveTextContent(/\/km/i);
    // The region around it reads the label out, so the pace is in it.
    expect(banner1).toHaveAccessibleName(/^km 1, \d:\d\d \/km\. Dismiss$/);
    expect(hapticMock).toHaveBeenCalledWith("split");

    // Auto-dismisses after 4.5s
    act(() => {
      vi.advanceTimersByTime(4500);
    });
    expect(screen.queryByTestId("live-split-banner")).not.toBeInTheDocument();

    // Complete km 2 faster (285 s) → shows "Fastest"
    const km2Pts = makePoints([300, 285]);
    rerender(<RunBottomSheet {...baseProps(km2Pts, 2)} />);
    const banner2 = screen.getByTestId("live-split-banner");
    expect(banner2).toHaveTextContent(/km 2/i);
    expect(banner2).toHaveTextContent("Fastest");
    expect(banner2).toHaveAccessibleName(
      /^km 2, 4:\d\d \/km, fastest\. Dismiss$/
    );

    // Complete km 3 slower (305 s) → shows positive signed delta "+20 s"
    const km3Pts = makePoints([300, 285, 305]);
    rerender(<RunBottomSheet {...baseProps(km3Pts, 3)} />);
    const banner3 = screen.getByTestId("live-split-banner");
    expect(banner3).toHaveTextContent(/km 3/i);
    expect(banner3).toHaveTextContent(/\+\d+ s/);
    expect(banner3).toHaveAccessibleName(/, \d+ s slower\. Dismiss$/);

    // Complete km 4 faster than km 3 (295 s) but not fastest overall → shows "−10 s"
    const km4Pts = makePoints([300, 285, 305, 295]);
    rerender(<RunBottomSheet {...baseProps(km4Pts, 4)} />);
    const banner4 = screen.getByTestId("live-split-banner");
    expect(banner4).toHaveTextContent(/km 4/i);
    expect(banner4).toHaveTextContent(/−\d+ s/);
    expect(banner4).toHaveAccessibleName(/, \d+ s faster\. Dismiss$/);

    // Tapping dismisses immediately
    fireEvent.click(banner4);
    expect(screen.queryByTestId("live-split-banner")).not.toBeInTheDocument();
  });

  it("animates exit cleanly when motion is enabled", async () => {
    reducedMotionMock.current = false;
    const { rerender } = render(
      <RunBottomSheet {...baseProps(makePoints([]), 0)} />
    );
    rerender(<RunBottomSheet {...baseProps(makePoints([300]), 1)} />);
    const banner = screen.getByTestId("live-split-banner");
    fireEvent.click(banner);
    await waitFor(() =>
      expect(screen.queryByTestId("live-split-banner")).not.toBeInTheDocument()
    );
  });
});

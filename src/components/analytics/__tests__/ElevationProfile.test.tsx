import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { GPSPoint } from "@/lib/gps";

const hapticMock = vi.fn();
vi.mock("@/lib/haptic", () => ({
  haptic: (...args: unknown[]) => hapticMock(...args),
}));
vi.mock("@/hooks/useDistanceUnit", () => ({
  useDistanceUnit: () => "km",
}));
vi.mock("@/hooks/useChartEntrance", () => ({
  useChartEntrance: () => ({ current: null }),
}));

import ElevationProfile from "../ElevationProfile";

afterEach(() => {
  cleanup();
  hapticMock.mockClear();
});

function climbPoints(): GPSPoint[] {
  // ~111 m per 0.001 deg latitude, steady climb from 100 m to 140 m over ~444 m
  const pt = (lat: number, altitude: number, timestamp: number): GPSPoint => ({
    lat,
    lon: -0.1,
    rawLat: lat,
    rawLon: -0.1,
    altitude,
    accuracy: 5,
    speed: 3.2,
    timestamp,
  });
  return [
    pt(51.5, 100, 1000),
    pt(51.501, 110, 2000),
    pt(51.502, 120, 3000),
    pt(51.503, 130, 4000),
    pt(51.504, 140, 5000),
  ];
}

describe("ElevationProfile — interactive touch/pointer scrubbing", () => {
  it("shows min-max at rest, live distance/altitude/grade on scrub, and syncs onScrubPoint", () => {
    const points = climbPoints();
    const onScrubPoint = vi.fn();
    render(<ElevationProfile points={points} onScrubPoint={onScrubPoint} />);

    // The two heights its lines stand at, named beside them.
    expect(screen.getByTestId("elevation-scale")).toHaveTextContent(
      /140 m100 m$/
    );
    expect(screen.queryByTestId("elevation-scrub-readout")).toBeNull();

    const surface = screen.getByTestId("elevation-scrub-surface");
    surface.getBoundingClientRect = () =>
      ({
        left: 0,
        top: 0,
        width: 200,
        height: 100,
        right: 200,
        bottom: 100,
        x: 0,
        y: 0,
        toJSON: () => ({}),
      }) as DOMRect;

    // Scrub to midpoint (index 2 → 120 m, ~+9.0% climb)
    fireEvent.pointerDown(surface, {
      clientX: 100,
      clientY: 50,
      pointerId: 1,
      pointerType: "touch",
    });
    const readout = screen.getByTestId("elevation-scrub-readout");
    expect(readout.textContent).toContain("120 m");
    expect(readout.textContent).toMatch(/km/);
    expect(readout.textContent).toMatch(/\+\d+\.\d%/);
    expect(onScrubPoint).toHaveBeenLastCalledWith(points[2]);
    expect(hapticMock).toHaveBeenCalledWith("select");

    // Drag to end (index 4 → 140 m)
    fireEvent.pointerMove(surface, {
      clientX: 200,
      clientY: 50,
      pointerId: 1,
      pointerType: "touch",
    });
    expect(screen.getByTestId("elevation-scrub-readout").textContent).toContain(
      "140 m"
    );
    expect(onScrubPoint).toHaveBeenLastCalledWith(points[4]);

    // Release clears scrub and notifies parent with null
    fireEvent.pointerUp(surface, { pointerId: 1 });
    expect(screen.queryByTestId("elevation-scrub-readout")).toBeNull();
    expect(onScrubPoint).toHaveBeenLastCalledWith(null);
  });
});

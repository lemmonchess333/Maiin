import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import RunLaunchShell from "../RunLaunchShell";
import type { GPSPoint } from "@/lib/gps";

const mockRunMap = vi.fn(
  (props: {
    currentPoint: GPSPoint | null;
    darkMode?: boolean;
    targetRoute?: GPSPoint[];
  }) => (
    <div
      data-testid="mock-run-map"
      data-dark={String(props.darkMode ?? false)}
      data-has-point={String(props.currentPoint !== null)}
      data-has-route={String((props.targetRoute?.length ?? 0) > 0)}
    />
  )
);

vi.mock("../RunMapLazy", () => ({
  default: (props: {
    currentPoint: GPSPoint | null;
    darkMode?: boolean;
    targetRoute?: GPSPoint[];
  }) => mockRunMap(props),
}));

vi.mock("@/lib/haptic", () => ({ haptic: vi.fn() }));

afterEach(() => {
  cleanup();
  mockRunMap.mockClear();
  document.documentElement.classList.remove("dark");
});

const SAMPLE_POINT: GPSPoint = {
  lat: 51.5074,
  lon: -0.1278,
  altitude: 12,
  accuracy: 6,
  speed: 0,
  timestamp: 1700000000000,
  rawLat: 51.5074,
  rawLon: -0.1278,
};

describe("RunLaunchShell", () => {
  it("renders the live outdoor map with warmPoint, darkMode, targetRoute, and GPS chip", () => {
    document.documentElement.classList.add("dark");
    render(
      <RunLaunchShell
        place="outdoor"
        onPlaceChange={vi.fn()}
        warmPoint={SAMPLE_POINT}
        gpsPermission="granted"
        targetRoute={[SAMPLE_POINT]}
        gpsSignal={<div data-testid="gps-chip">GPS ready</div>}
        onBack={vi.fn()}
        onHelp={vi.fn()}
      >
        <h1>Start a run</h1>
      </RunLaunchShell>
    );

    const map = screen.getByTestId("mock-run-map");
    expect(map).toHaveAttribute("data-dark", "true");
    expect(map).toHaveAttribute("data-has-point", "true");
    expect(map).toHaveAttribute("data-has-route", "true");
    expect(screen.getByTestId("gps-chip")).toBeInTheDocument();
    expect(screen.queryByTestId("run-launch-treadmill")).toBeNull();
    expect(screen.queryByTestId("run-launch-nogps")).toBeNull();
    expect(
      screen.getByRole("heading", { level: 1, name: "Start a run" })
    ).toBeInTheDocument();
  });

  it("renders the indoor treadmill cockpit and hides the map and GPS signal", () => {
    const onPlaceChange = vi.fn();
    render(
      <RunLaunchShell
        place="treadmill"
        onPlaceChange={onPlaceChange}
        warmPoint={SAMPLE_POINT}
        gpsPermission="granted"
        gpsSignal={<div data-testid="gps-chip">GPS ready</div>}
        onBack={vi.fn()}
      >
        <h1>Start a run</h1>
      </RunLaunchShell>
    );

    expect(screen.queryByTestId("mock-run-map")).toBeNull();
    expect(screen.queryByTestId("gps-chip")).toBeNull();
    expect(screen.getByTestId("run-launch-treadmill")).toBeInTheDocument();
    expect(screen.getByText("Indoor treadmill")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("radio", { name: "Outdoor" }));
    expect(onPlaceChange).toHaveBeenCalledWith("outdoor");
  });

  it("renders the denied-GPS fallback card with a one-tap switch to treadmill", () => {
    const onPlaceChange = vi.fn();
    render(
      <RunLaunchShell
        place="outdoor"
        onPlaceChange={onPlaceChange}
        gpsPermission="denied"
        gpsSignal={<div data-testid="gps-chip">GPS ready</div>}
        onBack={vi.fn()}
      >
        <h1>Start a run</h1>
      </RunLaunchShell>
    );

    expect(screen.queryByTestId("mock-run-map")).toBeNull();
    expect(screen.queryByTestId("gps-chip")).toBeNull();
    expect(screen.getByTestId("run-launch-nogps")).toBeInTheDocument();
    expect(screen.getByText("Location access is off")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Use treadmill" }));
    expect(onPlaceChange).toHaveBeenCalledWith("treadmill");
  });

  it("fires Back and Help actions cleanly from the top chrome", () => {
    const onBack = vi.fn();
    const onHelp = vi.fn();
    render(
      <RunLaunchShell
        place="outdoor"
        onPlaceChange={vi.fn()}
        onBack={onBack}
        onHelp={onHelp}
      >
        <h1>Start a run</h1>
      </RunLaunchShell>
    );

    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    fireEvent.click(screen.getByRole("button", { name: "How runs work" }));
    expect(onBack).toHaveBeenCalledTimes(1);
    expect(onHelp).toHaveBeenCalledTimes(1);
  });
});

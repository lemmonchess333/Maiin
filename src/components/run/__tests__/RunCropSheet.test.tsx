/**
 * The crop sheet says what a crop does to the run before it is saved, and
 * saves the crop's laps with it (the 28 November audit, #3593). The save
 * itself is `runCropSave.test.ts`'s.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { GPSPoint } from "@/lib/gps";
import type { RunToCrop } from "@/lib/runCrop";

const save = vi.hoisted(() =>
  vi.fn(async () => ({ shoeKm: 0, heartRateRemoved: true }))
);
vi.mock("@/lib/runCropSave", () => ({ saveCroppedRun: save }));
vi.mock("@/lib/haptic", () => ({ haptic: vi.fn() }));
vi.mock("@/lib/toast", () => ({
  toast: { success: vi.fn(), error: vi.fn() },
}));

import RunCropSheet from "../RunCropSheet";

const START = 1_700_000_000_000;
/** 61 fixes 10 s apart, about 33 m each: ten minutes and 2 km. */
const points: GPSPoint[] = Array.from({ length: 61 }, (_, i) => ({
  lat: 51.5 + i * 0.0003,
  lon: -0.1,
  rawLat: 51.5 + i * 0.0003,
  rawLon: -0.1,
  altitude: 10,
  accuracy: 5,
  speed: null,
  timestamp: START + i * 10_000,
}));
const laps = [
  {
    index: 1,
    label: "Lap 1",
    kind: "manual" as const,
    distanceMeters: 1000,
    durationSeconds: 300,
    paceSecondsPerKm: 300,
  },
  {
    index: 2,
    label: "Lap 2",
    kind: "manual" as const,
    distanceMeters: 1000,
    durationSeconds: 300,
    paceSecondsPerKm: 300,
  },
];

const run: RunToCrop = {
  points,
  distance: 2000,
  duration: 600,
  elevationGain: 0,
  calories: 140,
  splits: [],
  bestEfforts: [],
  lapSplits: laps,
  recordingStartedAtMs: START,
};

function open(
  hasHeartRate: boolean,
  of: RunToCrop = run,
  unit: "km" | "mi" = "km"
) {
  render(
    <RunCropSheet
      open
      onOpenChange={() => {}}
      uid="u1"
      runId="r1"
      run={of}
      weightKg={70}
      unit={unit}
      hasHeartRate={hasHeartRate}
      onCropped={() => {}}
    />
  );
}

afterEach(() => {
  cleanup();
  save.mockClear();
});

describe("RunCropSheet", () => {
  it("says a crop removes the run's heart rate, before it is saved", () => {
    open(true);
    expect(
      screen.getByText(/Cropping removes this run’s heart rate/)
    ).toBeInTheDocument();
    cleanup();
    open(false);
    expect(screen.queryByText(/heart rate/i)).not.toBeInTheDocument();
  });

  it("shows the saved distance less the end trimmed, not the route’s own length", () => {
    // The route kept is a privacy zone short of the run.
    open(false, {
      ...run,
      distance: 5000,
      duration: 1600,
      lapSplits: [],
      points: points.map((p, i) =>
        i < 30
          ? p
          : {
              ...p,
              timestamp: p.timestamp + 1_000_000,
              ...(i === 30 ? { breakBefore: true } : {}),
            }
      ),
    });
    expect(screen.getByText("5.00 km", { selector: "p" })).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("End"), { target: { value: "58" } });
    // Two steps of 33 m and ten seconds each.
    expect(screen.getByText("4.93 km", { selector: "p" })).toBeInTheDocument();
    expect(screen.getByText("26:20")).toBeInTheDocument();
    expect(screen.getByText("4.9 km in")).toBeInTheDocument();
  });

  it("shows the pace in miles that the run’s page shows", () => {
    // 27:47 over 5 km is 8:56.5 a mile, not the 8:56 a rounded 5:33 /km makes.
    open(
      false,
      { ...run, distance: 5000, duration: 1667, lapSplits: [] },
      "mi"
    );
    expect(screen.getByText("8:57", { exact: false })).toBeInTheDocument();
  });

  it("saves the laps the crop leaves with the cropped run", async () => {
    open(false);
    fireEvent.change(screen.getByLabelText("Start"), {
      target: { value: "40" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save crop" }));
    await vi.waitFor(() => expect(save).toHaveBeenCalledTimes(1));
    const [, , cropped] = save.mock.calls[0] as unknown as [
      string,
      string,
      { lapSplits: { label: string; durationSeconds: number }[] },
    ];
    expect(
      cropped.lapSplits.map((lap) => [lap.label, lap.durationSeconds])
    ).toEqual([["Lap 1", 200]]);
  });
});

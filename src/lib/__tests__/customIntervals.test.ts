// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  BUILT_IN_INTERVAL_PRESETS,
  deleteCustomInterval,
  formatPaceInput,
  parsePaceInputToSecPerKm,
  readCustomIntervals,
  resetCustomIntervalsCache,
  resolvePresetSpec,
  saveCustomInterval,
} from "../customIntervals";
import type { PaceTable } from "../runPaces";

describe("customIntervals", () => {
  beforeEach(() => {
    window.localStorage.clear();
    resetCustomIntervalsCache();
  });

  afterEach(() => {
    window.localStorage.clear();
    resetCustomIntervalsCache();
  });

  it("scales built-in presets from the runner's personalized pace table", () => {
    const paceTable: Pick<PaceTable, "interval" | "threshold"> = {
      interval: [240, 250],
      threshold: [265, 275],
    };

    const vo2 = BUILT_IN_INTERVAL_PRESETS.find((p) => p.id === "preset-5x1k")!;
    const cruise = BUILT_IN_INTERVAL_PRESETS.find(
      (p) => p.id === "preset-4x8min"
    )!;

    expect(resolvePresetSpec(vo2, paceTable).workPace).toBe(245);
    expect(resolvePresetSpec(cruise, paceTable).workPace).toBe(270);
    expect(resolvePresetSpec(cruise, paceTable).workDuration).toBe(480);
  });

  it("parses and formats target pace cleanly in both km and miles", () => {
    expect(parsePaceInputToSecPerKm("4:30", "km")).toBe(270);
    expect(formatPaceInput(270, "km")).toBe("4:30");

    // 7:15/mi ≈ 270 s/km
    const fromMi = parsePaceInputToSecPerKm("7:15", "mi");
    expect(fromMi).toBeGreaterThanOrEqual(269);
    expect(fromMi).toBeLessThanOrEqual(271);
    expect(formatPaceInput(fromMi, "mi")).toBe("7:15");
    expect(parsePaceInputToSecPerKm("bad", "km")).toBeUndefined();
  });

  it("saves, rejects duplicates, deletes, and uid-isolates custom workouts", () => {
    const created = saveCustomInterval("u1", "Track 12 × 400", {
      reps: 12,
      workDistance: 400,
      restDuration: 60,
      warmupDuration: 600,
      cooldownDuration: 300,
      workPace: 230,
    });
    expect(created).not.toBeNull();
    expect(
      saveCustomInterval("u1", "track 12 × 400", {
        reps: 12,
        workDistance: 400,
        restDuration: 60,
      })
    ).toBeNull();

    expect(readCustomIntervals("u1")).toHaveLength(1);
    expect(readCustomIntervals("u2")).toHaveLength(0);

    deleteCustomInterval("u1", created!.id);
    expect(readCustomIntervals("u1")).toHaveLength(0);
  });
});

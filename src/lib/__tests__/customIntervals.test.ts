// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { resetFirestore } from "@/test/firestoreHarness";

const signedIn = vi.hoisted(() => ({
  currentUser: { uid: "u1" } as { uid: string } | null,
}));
vi.mock("firebase/firestore");
vi.mock("@/lib/firebase", () => ({ db: {}, auth: signedIn }));

import {
  BUILT_IN_INTERVAL_PRESETS,
  deleteCustomInterval,
  formatPaceInput,
  parsePaceInputToSecPerKm,
  readCustomIntervals,
  resolvePresetSpec,
  saveCustomInterval,
} from "../customIntervals";
import type { PaceTable } from "../runPaces";

describe("customIntervals", () => {
  beforeEach(() => {
    resetFirestore();
    window.localStorage.clear();
    signedIn.currentUser = { uid: "u1" };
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

  it("refuses a twenty-first, and loses none of those there", () => {
    const spec = { reps: 6, workDistance: 400, restDuration: 60 };
    for (let n = 1; n <= 20; n += 1)
      expect(saveCustomInterval("u1", `Track ${n}`, spec)).not.toBeNull();
    expect(saveCustomInterval("u1", "One more", spec)).toBeNull();
    expect(readCustomIntervals("u1")).toHaveLength(20);
  });
});

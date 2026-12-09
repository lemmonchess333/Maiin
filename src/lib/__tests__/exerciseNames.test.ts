/**
 * The names injury swaps once wrote for seven catalogue lifts, and the
 * catalogue's for each (engine audit, 30 November 2026, S5): pinned to the
 * catalogue, so a rename there cannot leave a lift under a third name.
 */
import { describe, expect, it } from "vitest";
import { EXERCISES } from "../exercises";
import {
  RENAMED_EXERCISES,
  catalogueName,
  isOldExerciseName,
} from "../exerciseNames";

describe("a lift's old names", () => {
  it("each name the catalogue's for its lift, and no old name one", () => {
    const names = new Map(EXERCISES.map((e) => [e.id, e.name]));
    for (const [id, { name, was }] of Object.entries(RENAMED_EXERCISES)) {
      expect(names.get(id)).toBe(name);
      for (const old of was) expect(names.get(id)).not.toBe(old);
    }
  });

  it("reads an old name as the catalogue's on its own lift only", () => {
    expect(catalogueName("db-shoulder-press", "Seated DB Press")).toBe(
      "Dumbbell Shoulder Press"
    );
    // A lift the person named themselves keeps its name.
    expect(catalogueName("custom-123", "Seated DB Press")).toBe(
      "Seated DB Press"
    );
    expect(catalogueName(undefined, "Seated DB Press")).toBe("Seated DB Press");
    expect(catalogueName("bench-press", "Bench Press")).toBe("Bench Press");
  });

  it("knows an old name", () => {
    expect(isOldExerciseName("Incline DB Press")).toBe(true);
    expect(isOldExerciseName("Incline Dumbbell Press")).toBe(false);
  });
});

// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  createCustomExercise,
  deleteCustomExercise,
  isCustomExerciseId,
  readCustomExercises,
  resetCustomExercisesCache,
  updateCustomExercise,
} from "../customExercises";
import { getExerciseById, isBodyweightExerciseId } from "../exercises";

describe("customExercises", () => {
  beforeEach(() => {
    window.localStorage.clear();
    resetCustomExercisesCache();
  });

  afterEach(() => {
    window.localStorage.clear();
    resetCustomExercisesCache();
  });

  it("creates a custom exercise and registers it with getExerciseById", () => {
    const created = createCustomExercise("u1", {
      name: "Pendulum Squat",
      category: "Legs",
      equipment: "Machine",
      mechanic: "compound",
      tip: "Bottom pin 2, feet low",
    });

    expect(created).not.toBeNull();
    expect(isCustomExerciseId(created!.id)).toBe(true);
    expect(created!.muscleGroup).toBe("Quadriceps & Glutes");
    expect(getExerciseById(created!.id)?.name).toBe("Pendulum Squat");
    expect(getExerciseById(created!.id)?.equipment).toBe("Machine");
    expect(readCustomExercises("u1")).toHaveLength(1);
  });

  it("resolves bodyweight custom exercises through isBodyweightExerciseId", () => {
    const bw = createCustomExercise("u1", {
      name: "Ring Archer Push-Up",
      category: "Chest",
      equipment: "Bodyweight",
    });

    expect(bw).not.toBeNull();
    expect(isBodyweightExerciseId(bw!.id)).toBe(true);
  });

  it("rejects duplicate names (case-insensitive) for the same user", () => {
    const first = createCustomExercise("u1", {
      name: "Meadows Row",
      category: "Back",
      equipment: "Barbell",
    });
    const dup = createCustomExercise("u1", {
      name: "  meadows row ",
      category: "Back",
      equipment: "Barbell",
    });

    expect(first).not.toBeNull();
    expect(dup).toBeNull();
    expect(readCustomExercises("u1")).toHaveLength(1);
  });

  it("updates and deletes custom exercises cleanly", () => {
    const created = createCustomExercise("u1", {
      name: "Cable Y-Raise",
      category: "Shoulders",
      equipment: "Cable Machine",
      mechanic: "isolation",
    });
    expect(created).not.toBeNull();

    const updated = updateCustomExercise("u1", created!.id, {
      name: "Dual Cable Y-Raise",
      category: "Shoulders",
      equipment: "Cable Machine",
      mechanic: "isolation",
      tip: "Cross cables at hip height",
    });
    expect(updated?.name).toBe("Dual Cable Y-Raise");
    expect(getExerciseById(created!.id)?.name).toBe("Dual Cable Y-Raise");
    expect(getExerciseById(created!.id)?.tip).toBe("Cross cables at hip height");

    deleteCustomExercise("u1", created!.id);
    expect(readCustomExercises("u1")).toHaveLength(0);
    expect(getExerciseById(created!.id)).toBeUndefined();
  });

  it("isolates custom exercises per uid", () => {
    const u1Ex = createCustomExercise("u1", {
      name: "Belt Squat",
      category: "Legs",
      equipment: "Machine",
    });
    const u2Ex = createCustomExercise("u2", {
      name: "Belt Squat",
      category: "Legs",
      equipment: "Machine",
    });

    expect(u1Ex).not.toBeNull();
    expect(u2Ex).not.toBeNull();
    expect(readCustomExercises("u1")).toHaveLength(1);
    expect(readCustomExercises("u2")).toHaveLength(1);
    expect(readCustomExercises("u3")).toHaveLength(0);
  });
});

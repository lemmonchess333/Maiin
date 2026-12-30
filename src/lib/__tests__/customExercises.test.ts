// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { resetFirestore } from "@/test/firestoreHarness";

const signedIn = vi.hoisted(() => ({
  currentUser: { uid: "u1" } as { uid: string } | null,
}));
vi.mock("firebase/firestore");
vi.mock("@/lib/firebase", () => ({ db: {}, auth: signedIn }));

import {
  CUSTOM_EXERCISES_MAX,
  createCustomExercise,
  deleteCustomExercise,
  isCustomExerciseId,
  readCustomExercises,
  updateCustomExercise,
} from "../customExercises";
import { getExerciseById, isBodyweightExerciseId } from "../exercises";

describe("customExercises", () => {
  beforeEach(() => {
    resetFirestore();
    window.localStorage.clear();
    signedIn.currentUser = { uid: "u1" };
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
    expect(getExerciseById(created!.id)?.tip).toBe(
      "Cross cables at hip height"
    );

    deleteCustomExercise("u1", created!.id);
    expect(readCustomExercises("u1")).toHaveLength(0);
    expect(getExerciseById(created!.id)).toBeUndefined();
  });

  it("refuses one past the limit, and loses none of those there", () => {
    for (let n = 0; n < CUSTOM_EXERCISES_MAX; n += 1)
      createCustomExercise("u1", {
        name: `Lift ${n}`,
        category: "Legs",
        equipment: "Machine",
      });
    expect(
      createCustomExercise("u1", {
        name: "One more",
        category: "Legs",
        equipment: "Machine",
      })
    ).toBeNull();
    expect(readCustomExercises("u1")).toHaveLength(CUSTOM_EXERCISES_MAX);
  });

  it("isolates custom exercises per uid", () => {
    const u1Ex = createCustomExercise("u1", {
      name: "Belt Squat",
      category: "Legs",
      equipment: "Machine",
    });
    signedIn.currentUser = { uid: "u2" };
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

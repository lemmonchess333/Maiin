import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";

vi.mock("@/lib/haptic", () => ({ haptic: vi.fn() }));
vi.mock("@/lib/toast", () => ({
  toast: { success: vi.fn(), error: vi.fn() },
}));

import CreateExerciseSheet from "../CreateExerciseSheet";
import type { CustomExercise } from "@/lib/customExercises";

describe("CreateExerciseSheet", () => {
  afterEach(() => cleanup());

  it("submits name, category, equipment, mechanic, and setup cue", () => {
    const onSave = vi.fn(
      (input): CustomExercise => ({
        id: "custom-pendulum-squat-1",
        name: input.name,
        category: input.category,
        muscleGroup: "Quadriceps & Glutes",
        equipment: input.equipment,
        caloriesPerMinute: 6.5,
        tip: input.tip,
        custom: true,
        createdAtMs: 1,
      })
    );
    const onClose = vi.fn();

    render(
      <CreateExerciseSheet
        open
        initialName="Pendulum Squat"
        defaultCategory="Legs"
        onSave={onSave}
        onClose={onClose}
      />
    );

    const nameInput = screen.getByLabelText("Exercise name") as HTMLInputElement;
    expect(nameInput.value).toBe("Pendulum Squat");

    fireEvent.click(screen.getByRole("button", { name: "Barbell" }));
    fireEvent.click(screen.getByRole("button", { name: /Isolation/i }));
    fireEvent.change(screen.getByLabelText("Setup cue (optional)"), {
      target: { value: "Bottom pin 2, heels elevated" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Create exercise" }));

    expect(onSave).toHaveBeenCalledWith({
      name: "Pendulum Squat",
      category: "Legs",
      equipment: "Barbell",
      mechanic: "isolation",
      tip: "Bottom pin 2, heels elevated",
    });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("requires confirmation before deleting an existing custom exercise", () => {
    const onDelete = vi.fn();
    const onClose = vi.fn();
    const existing: CustomExercise = {
      id: "custom-belt-squat-1",
      name: "Belt Squat",
      category: "Legs",
      muscleGroup: "Quadriceps & Glutes",
      equipment: "Machine",
      caloriesPerMinute: 6.5,
      custom: true,
      createdAtMs: 1,
    };

    render(
      <CreateExerciseSheet
        open
        initial={existing}
        onSave={vi.fn(() => existing)}
        onDelete={onDelete}
        onClose={onClose}
      />
    );

    fireEvent.click(
      screen.getByRole("button", { name: "Delete custom exercise" })
    );
    expect(onDelete).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "Remove" }));
    expect(onDelete).toHaveBeenCalledWith("custom-belt-squat-1");
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});

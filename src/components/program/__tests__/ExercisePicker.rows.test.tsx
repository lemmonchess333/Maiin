/**
 * The picker's rows are memoised over a library of 150: a tick draws the row
 * it changes, and a row drawn long ago still acts for the plan on screen now.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

const drawn = vi.hoisted(() => ({ rows: 0 }));
vi.mock("@/lib/haptic", () => ({ haptic: vi.fn() }));
vi.mock("@/hooks/useWorkouts", () => {
  const read = { workouts: [], loading: false };
  return { useWorkouts: () => read };
});
vi.mock("@/components/program/ExerciseThumb", () => ({
  default: () => {
    drawn.rows += 1;
    return null;
  },
}));

import ExercisePicker from "../ExercisePicker";
import { EXERCISE_CATEGORIES, getExercisesByCategory } from "@/lib/exercises";

const library = EXERCISE_CATEGORIES.flatMap((c) => getExercisesByCategory(c));
const pushUps = library.find((e) => e.name === "Push-Ups")!;

const picker = (props: Partial<Parameters<typeof ExercisePicker>[0]> = {}) => (
  <MemoryRouter>
    <ExercisePicker open onSelect={vi.fn()} onClose={vi.fn()} {...props} />
  </MemoryRouter>
);

beforeEach(() => {
  drawn.rows = 0;
});

describe("ExercisePicker's rows", () => {
  it("draws the whole library, and a tick draws its own row alone", () => {
    render(picker());
    expect(screen.getAllByRole("checkbox")).toHaveLength(library.length);
    drawn.rows = 0;
    const row = screen.getByRole("checkbox", { name: "Push-Ups" });
    fireEvent.click(row);
    expect(row).toHaveAttribute("aria-checked", "true");
    // Its own row's picture, and its picture in the tray.
    expect(drawn.rows).toBe(2);
  });

  it("a row not drawn again acts for the plan on screen now", () => {
    const before = vi.fn();
    const now = vi.fn();
    const existingExerciseIds = [pushUps.id];
    const { rerender } = render(
      picker({ existingExerciseIds, onRemoveExercise: before })
    );
    rerender(picker({ existingExerciseIds, onRemoveExercise: now }));
    fireEvent.click(screen.getByRole("checkbox", { name: "Push-Ups" }));
    expect(now).toHaveBeenCalledWith(pushUps.id);
    expect(before).not.toHaveBeenCalled();
  });

  it("a search leaves its matches, and clearing it brings every row back", () => {
    render(picker());
    const field = screen.getByLabelText("Search exercises");
    fireEvent.change(field, { target: { value: "push-ups" } });
    const matches = library.filter((e) =>
      e.name.toLowerCase().includes("push-ups")
    );
    expect(screen.getAllByRole("checkbox")).toHaveLength(matches.length);
    fireEvent.change(field, { target: { value: "" } });
    expect(screen.getAllByRole("checkbox")).toHaveLength(library.length);
  });
});

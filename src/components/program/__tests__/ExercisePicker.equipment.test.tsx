import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

vi.mock("@/lib/haptic", () => ({ haptic: vi.fn() }));
vi.mock("@/lib/toast", () => ({ toast: { error: vi.fn() } }));
vi.mock("@/hooks/useWorkouts", () => ({
  useWorkouts: () => ({ workouts: [], loading: false }),
}));
vi.mock("@/components/ExerciseFormContent", () => ({
  default: () => null,
}));

import ExercisePicker from "../ExercisePicker";

const draw = () =>
  render(
    <MemoryRouter>
      <ExercisePicker
        open
        onSelect={vi.fn()}
        onClose={vi.fn()}
        headerTitle="Add exercise"
      />
    </MemoryRouter>
  );
const kit = () => screen.getByRole("combobox", { name: "Filter by equipment" });
const pickKit = (value: string) =>
  fireEvent.change(kit(), { target: { value } });

describe("ExercisePicker's equipment filter, beside the search", () => {
  afterEach(() => cleanup());

  it("narrows exercises to the kit picked and resets to Any kit", () => {
    draw();
    expect(screen.getByText("Bench Press")).toBeInTheDocument();
    expect(screen.getByText("Push-Ups")).toBeInTheDocument();

    pickKit("Bodyweight");
    expect(screen.queryByText("Bench Press")).toBeNull();
    expect(screen.getByText("Push-Ups")).toBeInTheDocument();

    pickKit("Barbell");
    expect(screen.getByText("Bench Press")).toBeInTheDocument();
    expect(screen.queryByText("Push-Ups")).toBeNull();

    pickKit("Any kit");
    expect(screen.getByText("Push-Ups")).toBeInTheDocument();
  });

  /* It narrows a search too, so a search cannot be missing exercises with
     nothing on screen saying why. */
  it("stays on screen, saying its kit, while a search is typed", () => {
    draw();
    pickKit("Barbell");
    const field = screen.getByRole("textbox", { name: "Search exercises" });
    fireEvent.change(field, { target: { value: "push-ups" } });
    expect(screen.getByText("No exercises found")).toBeInTheDocument();
    expect(kit()).toHaveValue("Barbell");
    fireEvent.click(screen.getByRole("button", { name: "Clear search" }));
    expect(field).toHaveValue("");
    expect(screen.queryByRole("button", { name: "Clear search" })).toBeNull();
  });

  it("Clear selection takes every tick off, and is there only with one", () => {
    draw();
    const clear = () =>
      screen.queryByRole("button", { name: "Clear selection" });
    expect(clear()).toBeNull();
    fireEvent.click(screen.getByRole("checkbox", { name: "Push-Ups" }));
    fireEvent.click(screen.getByRole("checkbox", { name: "Bench Press" }));
    expect(
      screen.getByRole("button", { name: "Add 2 exercises" })
    ).toBeInTheDocument();
    fireEvent.click(clear()!);
    expect(clear()).toBeNull();
    expect(screen.getByRole("checkbox", { name: "Push-Ups" })).toHaveAttribute(
      "aria-checked",
      "false"
    );
  });
});

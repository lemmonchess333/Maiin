import { afterEach, describe, expect, it, vi } from "vitest";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

vi.mock("@/lib/haptic", () => ({ haptic: vi.fn() }));
vi.mock("@/lib/toast", () => ({
  toast: Object.assign(vi.fn(), { error: vi.fn(), dismiss: vi.fn() }),
}));
vi.mock("@/hooks/useWorkouts", () => ({
  useWorkouts: () => ({ workouts: [], loading: false }),
}));
vi.mock("@/components/ExerciseFormContent", () => ({
  default: () => null,
}));

import ExercisePicker from "../ExercisePicker";
import { toast } from "@/lib/toast";

const sheet = (open = true) => (
  <MemoryRouter>
    <ExercisePicker
      open={open}
      onSelect={vi.fn()}
      onClose={vi.fn()}
      headerTitle="Add exercise"
    />
  </MemoryRouter>
);
const draw = () => render(sheet());
const kit = () => screen.getByRole("combobox", { name: "Filter by equipment" });
const pickKit = (value: string) =>
  fireEvent.change(kit(), { target: { value } });

describe("ExercisePicker's equipment filter, beside the search", () => {
  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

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
    const cross = screen.getByRole("button", { name: "Clear search" });
    cross.focus();
    fireEvent.click(cross);
    expect(field).toHaveValue("");
    // The cross goes with the words; the field is there to type in again.
    expect(field).toHaveFocus();
    expect(screen.queryByRole("button", { name: "Clear search" })).toBeNull();
  });

  it("names the kit when it hides the exercise searched for, and offers no copy of it", () => {
    draw();
    const field = screen.getByRole("textbox", { name: "Search exercises" });
    const search = (value: string) =>
      fireEvent.change(field, { target: { value } });
    pickKit("Dumbbells");
    search("bench press");
    expect(screen.queryByText("No exercises found")).toBeNull();

    search("Barbell squat");
    expect(
      screen.getByText("The kit is set to Dumbbells. Try Any kit")
    ).toBeVisible();
    expect(screen.queryByRole("button", { name: /^Create “/ })).toBeNull();
    pickKit("Any kit");
    expect(
      screen.getByRole("checkbox", { name: "Barbell Squat" })
    ).toBeVisible();

    // With its own kit on, it is the muscle that hides it.
    pickKit("Barbell");
    fireEvent.click(screen.getByRole("button", { name: "Chest" }));
    expect(
      screen.getByText("Try a different search term or muscle group")
    ).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "All" }));

    // One the library has not got can still be made.
    pickKit("Dumbbells");
    search("zercher carry");
    expect(
      screen.getByText(
        "The kit is set to Dumbbells. Try Any kit, or create it as a custom exercise"
      )
    ).toBeVisible();
    expect(
      screen.getByRole("button", { name: "Create “zercher carry”" })
    ).toBeVisible();
  });

  it("the muscles' row keeps its height when the screen is short", () => {
    draw();
    expect(
      screen.getByRole("button", { name: "Chest" }).parentElement
    ).toHaveClass("shrink-0");
  });

  it("Clear selection can be undone, for as long as the picker is open", () => {
    const { rerender } = draw();
    const box = (name: string) => screen.getByRole("checkbox", { name });
    const clear = () => screen.getByRole("button", { name: "Clear selection" });

    // One pick is one tap to put back.
    fireEvent.click(box("Push-Ups"));
    fireEvent.click(clear());
    expect(toast).not.toHaveBeenCalled();

    fireEvent.click(box("Push-Ups"));
    fireEvent.click(box("Bench Press"));
    fireEvent.click(clear());
    const [words, options] = vi.mocked(toast).mock.calls[0];
    expect(words).toBe("Selection cleared");
    fireEvent.click(box("Barbell Squat"));
    const undo = options!.action as { label: string; onClick: () => void };
    expect(undo.label).toBe("Undo");
    act(() => undo.onClick());
    expect(
      screen.getByRole("button", { name: "Add 3 exercises" })
    ).toBeInTheDocument();

    expect(toast.dismiss).not.toHaveBeenCalled();
    rerender(sheet(false));
    expect(toast.dismiss).toHaveBeenCalledWith(options!.id);
  });

  it("Clear selection hands a keyboard on to the list it cleared", () => {
    draw();
    fireEvent.click(screen.getByRole("checkbox", { name: "Push-Ups" }));
    const clear = screen.getByRole("button", { name: "Clear selection" });
    // The rows' card is a layer of its own, and took taps meant for this.
    expect(clear).toHaveClass("relative", "z-[1]");
    clear.focus();
    fireEvent.click(clear);
    expect(document.activeElement).toBe(clear.closest("section"));
    expect(document.activeElement).toHaveAccessibleName(/^All exercises/);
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

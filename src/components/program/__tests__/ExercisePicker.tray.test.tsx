/**
 * The tray over the picker's Add button: what is picked, in the order it was
 * ticked, each a tap away from being taken back out (§14az).
 */
import { describe, expect, it, vi } from "vitest";
import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

vi.mock("@/lib/haptic", () => ({ haptic: vi.fn() }));
vi.mock("@/hooks/useWorkouts", () => {
  const read = { workouts: [], loading: false };
  return { useWorkouts: () => read };
});

import ExercisePicker from "../ExercisePicker";
import { EXERCISE_CATEGORIES, getExercisesByCategory } from "@/lib/exercises";

const library = EXERCISE_CATEGORIES.flatMap((c) => getExercisesByCategory(c));
/* Last in the library, first, then one between, so pick order and library
   order cannot be mistaken for each other. */
const [late, early, middle] = [library.at(-1)!, library[0], library[40]];

type Props = Partial<Parameters<typeof ExercisePicker>[0]>;
const mount = (props: Props = {}) =>
  render(
    <MemoryRouter>
      <ExercisePicker open onSelect={vi.fn()} onClose={vi.fn()} {...props} />
    </MemoryRouter>
  );
const tick = (name: string) =>
  fireEvent.click(screen.getByRole("checkbox", { name }));
const tray = () => screen.queryByRole("list", { name: "Picked exercises" });
const inTray = () =>
  within(tray()!)
    .getAllByRole("button")
    .map((b) => b.getAttribute("aria-label"));

describe("the picked exercises", () => {
  it("are shown once there is one, in the order they were ticked", () => {
    mount();
    expect(tray()).toBeNull();
    [late, early, middle].forEach((e) => tick(e.name));
    expect(inTray()).toEqual(
      [late, early, middle].map((e) => `Remove ${e.name}`)
    );
  });

  it("are added in that order too", async () => {
    const onMultiSelect = vi.fn();
    mount({ onMultiSelect });
    [late, early, middle].forEach((e) => tick(e.name));
    fireEvent.click(screen.getByRole("button", { name: "Add 3 exercises" }));
    await waitFor(() => expect(onMultiSelect).toHaveBeenCalledTimes(1));
    expect(
      onMultiSelect.mock.calls[0][0].map((e: { id: string }) => e.id)
    ).toEqual([late.id, early.id, middle.id]);
  });

  it("come out with a tap, and the row in the list unticks", () => {
    mount();
    [late, early].forEach((e) => tick(e.name));
    fireEvent.click(
      screen.getByRole("button", { name: `Remove ${late.name}` })
    );
    expect(inTray()).toEqual([`Remove ${early.name}`]);
    expect(screen.getByRole("checkbox", { name: late.name })).toHaveAttribute(
      "aria-checked",
      "false"
    );
    expect(
      screen.getByRole("button", { name: "Add 1 exercise" })
    ).toBeInTheDocument();
  });

  it("stay in reach while the list is searched for something else", () => {
    mount();
    tick(late.name);
    fireEvent.change(screen.getByLabelText("Search exercises"), {
      target: { value: early.name },
    });
    expect(screen.queryByRole("checkbox", { name: late.name })).toBeNull();
    expect(inTray()).toEqual([`Remove ${late.name}`]);
  });

  it("hand keyboard focus to the one beside it", () => {
    mount();
    [late, early].forEach((e) => tick(e.name));
    const first = screen.getByRole("button", { name: `Remove ${late.name}` });
    first.focus();
    fireEvent.click(first);
    expect(
      screen.getByRole("button", { name: `Remove ${early.name}` })
    ).toHaveFocus();
  });

  it("leave out what the workout already has", () => {
    mount({ existingExerciseIds: [early.id], onRemoveExercise: vi.fn() });
    tick(late.name);
    expect(inTray()).toEqual([`Remove ${late.name}`]);
  });

  it("have no tray in a swap, which picks one", () => {
    mount({ pickAction: "Swap for today", currentExerciseId: early.id });
    expect(tray()).toBeNull();
  });
});

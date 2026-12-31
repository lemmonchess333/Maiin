import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import ExerciseRestSheet from "../ExerciseRestSheet";
import { EXERCISE_REST_PRESETS } from "@/lib/exerciseRestOverrides";

/** The rest between one exercise's sets, chosen from the button on its card. */
describe("ExerciseRestSheet", () => {
  function sheet(overrideSeconds: number | null = null) {
    const onSelect = vi.fn();
    const onClose = vi.fn();
    render(
      <ExerciseRestSheet
        open
        exerciseName="Skull Crushers"
        defaultSeconds={75}
        overrideSeconds={overrideSeconds}
        onSelect={onSelect}
        onClose={onClose}
      />
    );
    const dialog = within(
      screen.getByRole("dialog", { name: "Rest for Skull Crushers" })
    );
    const choices = dialog
      .getAllByRole("button")
      .filter((button) => button.hasAttribute("aria-pressed"));
    return { dialog, choices, onSelect, onClose };
  }

  it("writes every time as the rest bar's clock does", () => {
    // "45 s" beside "1:00" were two ways to write one thing.
    const { choices } = sheet();
    expect(choices.map((button) => button.textContent)).toEqual([
      "Plan default1:15",
      "0:45",
      "1:00",
      "1:15",
      "1:30",
      "2:00",
      "2:30",
      "3:00",
      "4:00",
    ]);
  });

  it("sets every choice in one size and weight, picked or not", () => {
    const { choices } = sheet(90);
    expect(
      choices.filter((button) => button.getAttribute("aria-pressed") === "true")
    ).toHaveLength(1);
    for (const button of choices)
      expect(button).toHaveClass("text-base", "font-semibold");
  });

  it("takes a choice and closes", () => {
    const { dialog, onSelect, onClose } = sheet();
    fireEvent.click(dialog.getByRole("button", { name: "1:30" }));
    expect(onSelect).toHaveBeenCalledExactlyOnceWith(EXERCISE_REST_PRESETS[3]);
    expect(onClose).toHaveBeenCalledOnce();
    fireEvent.click(dialog.getByRole("button", { name: /^Plan default/ }));
    expect(onSelect).toHaveBeenLastCalledWith(null);
  });
});

import { fireEvent, screen, within } from "@testing-library/react";
import { WORKOUT } from "@/test/journeyScreens";

/**
 * The workout screen's set controls, for its tests (owner, 5 December
 * 2026: one set in hand, its figures in two steppers, logged by the
 * screen's one button). A set is chosen by its chip, which brings its
 * figures and its fields up; only the set in hand has them.
 */

/** The screen's one button while a set is in hand: "Log set 2 · 60 kg ×
 *  8", "Log warm-up 1 · 20 kg × 5". */
export function logButton(): HTMLElement {
  return screen.getByRole("button", { name: WORKOUT.logSet });
}

/** The chips of the sets still to do on the exercise in hand, in order. */
export function outstandingChips(): HTMLElement[] {
  const sets = screen.getByRole("list", { name: "Sets" });
  return within(sets)
    .getAllByRole("button")
    .filter(
      (chip) =>
        chip.hasAttribute("data-chip") &&
        !chip.getAttribute("aria-label")?.startsWith("Edit completed")
    );
}

/** Chooses the set named ("Set 2", "Warm-up 1") by its chip, so its
 *  fields and figures are the ones on screen. */
export function chooseSet(name: string): void {
  const sets = screen.getByRole("list", { name: "Sets" });
  const chip = within(sets)
    .getAllByRole("button")
    .find((button) =>
      button.getAttribute("aria-label")?.startsWith(`${name}, `)
    );
  if (!chip) throw new Error(`No chip for ${name} still to do`);
  fireEvent.click(chip);
}

/** Logs the `k`-th set still to do on the exercise in hand (negative
 *  counts from the end): chosen by its chip, then logged. */
export function logOutstandingSet(k = 0): void {
  const chips = outstandingChips();
  const chip = k < 0 ? chips.at(k) : chips[k];
  if (!chip) throw new Error(`No set ${k} still to do`);
  fireEvent.click(chip);
  fireEvent.click(logButton());
}

/** A field of the set named, chosen first if it is not the one in hand:
 *  `setField("Set 2", "weight")`. */
export function setField(
  name: string,
  field: "weight" | "reps" | "seconds"
): HTMLInputElement {
  const label = `${name} ${field}`;
  if (!screen.queryByLabelText(label)) chooseSet(name);
  return screen.getByLabelText(label) as HTMLInputElement;
}

/** "Set 2" → "set 2", as the done chip's name has it. */
const lowerFirst = (text: string) =>
  text.charAt(0).toLowerCase() + text.slice(1);

/** The chip of a set already done ("Edit completed set 1"), or null. */
export function doneChip(name: string): HTMLElement | null {
  return screen.queryByRole("button", {
    name: `Edit completed ${lowerFirst(name)}`,
  });
}

/** Logs the set named: chosen by its chip unless it is in hand, then
 *  logged by the screen's button, as its row's tick logged it. */
export function logNamedSet(name: string): void {
  if (
    screen.queryAllByLabelText(new RegExp(`^${name} (weight|reps|seconds)$`))
      .length === 0
  )
    chooseSet(name);
  fireEvent.click(logButton());
}

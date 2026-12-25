import { fireEvent, screen, within } from "@testing-library/react";
import { WORKOUT } from "@/test/journeyScreens";

/**
 * The workout screen's set-table controls, for its tests: every set row is
 * rendered in the Hevy-style table (Set | Previous | kg/lb | Reps | ✓), and
 * the bottom action bar logs the active row ("Log set 2 · 60 kg × 8").
 */

/** The screen's bottom action button while a set is active: "Log set 2 · 60 kg ×
 *  8", "Log warm-up 1 · 20 kg × 5". */
export function logButton(): HTMLElement {
  return screen.getByRole("button", { name: WORKOUT.logSet });
}

/** "Mark set 2 complete", "Mark warm-up 1 complete". */
const MARK_COMPLETE = /^Mark .+ complete$/;

/** The completion check buttons of the sets still to do on the current exercise. */
export function outstandingChips(): HTMLElement[] {
  return screen.queryAllByRole("button", { name: MARK_COMPLETE });
}

/** Focuses the named set row ("Set 2", "Warm-up 1") so it becomes the active row. */
export function chooseSet(name: string): void {
  const input =
    screen.queryByLabelText(`${name} weight`) ??
    screen.queryByLabelText(`${name} reps`) ??
    screen.queryByLabelText(`${name} seconds`);
  if (!input) throw new Error(`No row for ${name} on screen`);
  fireEvent.focus(input);
}

/** Logs the `k`-th uncompleted set on the current exercise (negative counts from the end). */
export function logOutstandingSet(k = 0): void {
  const checks = outstandingChips();
  const check = k < 0 ? checks.at(k) : checks[k];
  if (!check) throw new Error(`No set ${k} still to do`);
  fireEvent.click(check);
}

/** A field of the set named (`setField("Set 2", "weight")`). */
export function setField(
  name: string,
  field: "weight" | "reps" | "seconds"
): HTMLInputElement {
  return screen.getByLabelText(`${name} ${field}`) as HTMLInputElement;
}

/** "Set 2" → "set 2", as the done check's accessible name has it. */
const lowerFirst = (text: string) =>
  text.charAt(0).toLowerCase() + text.slice(1);

/** The done check button of a completed set ("Edit completed set 1"), or null. */
export function doneChip(name: string): HTMLElement | null {
  return screen.queryByRole("button", {
    name: `Edit completed ${lowerFirst(name)}`,
  });
}

/** Logs the set named by clicking its row's completion box directly. */
export function logNamedSet(name: string): void {
  const input =
    screen.queryByLabelText(`${name} weight`) ??
    screen.queryByLabelText(`${name} reps`) ??
    screen.queryByLabelText(`${name} seconds`);
  const row = input?.closest<HTMLElement>("[data-set-row]");
  if (!row) throw new Error(`No row for ${name} on screen`);
  fireEvent.click(within(row).getByRole("button", { name: MARK_COMPLETE }));
}

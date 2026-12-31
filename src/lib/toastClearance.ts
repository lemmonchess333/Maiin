/**
 * Toasts over an open bottom sheet (owner's recording, 29 November 2026).
 *
 * A toast sat over the open meal sheet's Delete button, and it could not
 * take a tap of its own: the sheet is modal, so the page under it (the
 * toasts included) takes no pointer, and a tap on the toast's Undo went
 * through to Delete. A toast now takes its own taps (ToastProvider), and
 * while a sheet is open it stands above the sheet's top edge, over the
 * dimmed page, as it stands above the tab bar when none is open: nothing
 * over a sheet can hide or take a tap meant for its buttons.
 */

/** An open bottom sheet (BottomSheet, through vaul). */
export const OPEN_SHEET_SELECTOR = '[data-vaul-drawer][data-state="open"]';

/** The CSS variable the toaster's bottom offset reads, on the element round
 *  the toaster (ToastProvider, `useSheetClearance`). */
export const SHEET_CLEARANCE_VAR = "--toast-sheet-clearance";

/** The room a live run's buttons take at the foot of the screen, set by the
 *  run panel while it is up (RunBottomSheet). The panel is part of the page
 *  and not one of the sheets above, so a toast sat on its buttons: "Lap 1"
 *  covered Lock, Lap and Finish for the 3 s it was shown. */
export const RUN_CONTROLS_VAR = "--run-controls-height";

/**
 * How far above the screen's bottom edge the highest open sheet's top edge
 * stands, in px: 0 with no sheet open. Read from where the sheet rests
 * (`offsetTop`), not from where its slide in or a drag has it, so the
 * toast moves once and not with every frame of the sheet's own motion.
 */
export function openSheetClearance(
  doc: Document,
  viewportHeight: number
): number {
  let clearance = 0;
  for (const sheet of doc.querySelectorAll<HTMLElement>(OPEN_SHEET_SELECTOR)) {
    clearance = Math.max(clearance, viewportHeight - sheet.offsetTop);
  }
  return Math.max(0, Math.round(clearance));
}

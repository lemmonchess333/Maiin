import { useEffect, type RefObject } from "react";
import {
  OPEN_SHEET_SELECTOR,
  openSheetClearance,
  SHEET_CLEARANCE_VAR,
} from "@/lib/toastClearance";

/**
 * Keeps `--toast-sheet-clearance` on the toasts' own element (`toasts`) at
 * the open sheets' clearance, and clears it when none is open. A sheet is a
 * portal on `body`, so the body's children are watched; an open sheet's own
 * size, state and style (the keyboard lifts it) are watched while it is
 * there.
 *
 * On the toasts' element and never on the root: a variable on the root is
 * inherited by everything, so writing it made the phone work out the style
 * of the whole page again, once as each sheet opened and once as it closed.
 */
export function useSheetClearance(toasts: RefObject<HTMLElement | null>): void {
  useEffect(() => {
    const host = toasts.current;
    if (!host) return;
    let watched: HTMLElement[] = [];
    const sheetChanges = new MutationObserver(() => update());
    const resize =
      typeof ResizeObserver === "undefined"
        ? null
        : new ResizeObserver(() => update());

    const update = () => {
      // Asked first: reading the window's height lays the page out.
      const px = document.querySelector(OPEN_SHEET_SELECTOR)
        ? openSheetClearance(document, window.innerHeight)
        : 0;
      if (px > 0) host.style.setProperty(SHEET_CLEARANCE_VAR, `${px}px`);
      else host.style.removeProperty(SHEET_CLEARANCE_VAR);
    };

    function watch() {
      const sheets = [
        ...document.querySelectorAll<HTMLElement>("[data-vaul-drawer]"),
      ];
      if (
        sheets.length !== watched.length ||
        sheets.some((sheet, i) => sheet !== watched[i])
      ) {
        sheetChanges.disconnect();
        resize?.disconnect();
        for (const sheet of sheets) {
          sheetChanges.observe(sheet, {
            attributes: true,
            attributeFilter: ["data-state", "style", "class"],
          });
          resize?.observe(sheet);
        }
        watched = sheets;
      }
      update();
    }

    const portals = new MutationObserver(watch);
    portals.observe(document.body, { childList: true, subtree: false });
    window.addEventListener("resize", update);
    watch();
    return () => {
      portals.disconnect();
      sheetChanges.disconnect();
      resize?.disconnect();
      window.removeEventListener("resize", update);
      host.style.removeProperty(SHEET_CLEARANCE_VAR);
    };
  }, [toasts]);
}

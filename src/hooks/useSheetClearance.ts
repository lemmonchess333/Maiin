import { useEffect } from "react";
import { openSheetClearance, SHEET_CLEARANCE_VAR } from "@/lib/toastClearance";

/**
 * Keeps `--toast-sheet-clearance` on the root at the open sheets'
 * clearance, and clears it when none is open. A sheet is a portal on
 * `body`, so the body's children are watched; an open sheet's own size,
 * state and style (the keyboard lifts it) are watched while it is there.
 */
export function useSheetClearance(): void {
  useEffect(() => {
    if (typeof window === "undefined" || typeof document === "undefined") {
      return;
    }
    const root = document.documentElement;
    let watched: HTMLElement[] = [];
    const sheetChanges = new MutationObserver(() => update());
    const resize =
      typeof ResizeObserver === "undefined"
        ? null
        : new ResizeObserver(() => update());

    function update() {
      const px = openSheetClearance(document, window.innerHeight);
      if (px > 0) root.style.setProperty(SHEET_CLEARANCE_VAR, `${px}px`);
      else root.style.removeProperty(SHEET_CLEARANCE_VAR);
    }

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
      root.style.removeProperty(SHEET_CLEARANCE_VAR);
    };
  }, []);
}

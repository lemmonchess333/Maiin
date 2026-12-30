import { useEffect, useRef } from "react";
import {
  focusOverlayName,
  giveFocusBack,
  isCovered,
  overlayAround,
  rememberPlace,
  tabStops,
} from "@/lib/focusPlace";
import { useFocusPlace } from "./useFocusPlace";

/** The overlays trapping Tab now, the last opened last. */
const trapping: HTMLElement[] = [];

/**
 * Keeps Tab inside an overlay while it is open, and gives focus back when
 * it closes.
 *
 * `start` is where focus goes as the overlay opens: its first control; the
 * overlay itself (which then needs `tabIndex={-1}`), for one that plays by
 * itself and is heard by its name rather than by its way out; or its first
 * heading, for a whole screen. "read" is for one with something to read
 * before its first control: that control, unless reaching it scrolled the
 * words above it out of sight, then the overlay, at its top. Focus already
 * inside stays where it is, and so does focus in something opened over this
 * in the same moment.
 */
export function useFocusTrap<T extends HTMLElement = HTMLDivElement>(
  enabled = true,
  start: "first" | "overlay" | "heading" | "read" = "first"
) {
  const ref = useRef<T>(null);
  const place = useFocusPlace(enabled);

  useEffect(() => {
    if (!enabled || !place) return;

    const el = ref.current;
    if (!el) return;
    rememberPlace(el, place);
    trapping.push(el);

    /* A sheet beneath keeps focus with a trap of its own, on the document,
       and knows nothing of this overlay: it took focus straight back, and
       the keys went on working the sheet. So it never hears of focus that
       comes in here. */
    const holdFromSheet = (e: FocusEvent) => {
      const to = e.type === "focusin" ? e.target : e.relatedTarget;
      if (to instanceof Node && el.contains(to)) e.stopPropagation();
    };
    document.body.addEventListener("focusin", holdFromSheet);
    document.body.addEventListener("focusout", holdFromSheet);

    const active = document.activeElement;
    const over = overlayAround(active);
    if (!el.contains(active) && (!over || over === place.overlay)) {
      if (start === "overlay") el.focus({ preventScroll: true });
      else if (start === "heading") focusOverlayName(el);
      else tabStops(el)[0]?.focus();
      if (start === "read" && el.scrollTop > 0) {
        el.focus({ preventScroll: true });
        el.scrollTop = 0;
      }
    }

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "Tab" || isCovered(el)) return;

      const stops = tabStops(el);
      if (stops.length === 0) return;

      const first = stops[0];
      const last = stops[stops.length - 1];
      const at = document.activeElement;
      // What had focus has gone, and Tab would start from the page.
      const lost = at === document.body && trapping.at(-1) === el;

      if (e.shiftKey && (lost || at === first || at === el)) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && (lost || at === last)) {
        e.preventDefault();
        first.focus();
      }
    };

    document.addEventListener("keydown", handleKeyDown);
    return () => {
      trapping.splice(trapping.indexOf(el), 1);
      document.removeEventListener("keydown", handleKeyDown);
      document.body.removeEventListener("focusin", holdFromSheet);
      document.body.removeEventListener("focusout", holdFromSheet);
      giveFocusBack(place, el, { toField: true });
    };
  }, [enabled, start, place]);

  return ref;
}

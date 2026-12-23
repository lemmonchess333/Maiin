import { useEffect, useRef } from "react";

/**
 * `start` is where focus goes as the overlay opens: its first control, or
 * the overlay itself (which then needs `tabIndex={-1}`), for one that plays
 * by itself and is heard by its name rather than by its way out.
 */
export function useFocusTrap<T extends HTMLElement = HTMLDivElement>(
  enabled = true,
  start: "first" | "overlay" = "first"
) {
  const ref = useRef<T>(null);

  useEffect(() => {
    if (!enabled) return;

    const el = ref.current;
    if (!el) return;

    const focusableSelector =
      'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

    const previouslyFocused = document.activeElement as HTMLElement;

    if (start === "overlay") el.focus();
    else el.querySelector<HTMLElement>(focusableSelector)?.focus();

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "Tab") return;

      const currentFocusables =
        el.querySelectorAll<HTMLElement>(focusableSelector);
      if (currentFocusables.length === 0) return;

      const first = currentFocusables[0];
      const last = currentFocusables[currentFocusables.length - 1];

      const atStart =
        document.activeElement === first || document.activeElement === el;
      if (e.shiftKey && atStart) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    };

    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("keydown", handleKeyDown);
      previouslyFocused?.focus?.();
    };
  }, [enabled, start]);

  return ref;
}

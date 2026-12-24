import { useCallback, useSyncExternalStore } from "react";

/** Whether a CSS media query matches now, kept up to date. For a layout CSS
 *  cannot make alone, such as a line that moves to another container. */
export function useMediaQuery(query: string): boolean {
  const subscribe = useCallback(
    (onChange: () => void) => {
      const list = window.matchMedia?.(query);
      list?.addEventListener("change", onChange);
      return () => list?.removeEventListener("change", onChange);
    },
    [query]
  );
  return useSyncExternalStore(
    subscribe,
    () => window.matchMedia?.(query).matches ?? false
  );
}

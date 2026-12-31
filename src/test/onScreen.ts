import { act } from "@testing-library/react";
import { vi } from "vitest";

/**
 * A screen where nothing has been scrolled to yet. jsdom has no
 * IntersectionObserver, so code that asks what is on screen takes its "can't
 * be known" path in every other test. `reach(element)` says the person has
 * scrolled to it. Undo with `vi.unstubAllGlobals()`.
 */
export function nothingScrolledTo() {
  type Told = (entries: { isIntersecting: boolean }[]) => void;
  const watched = new Map<Element, (seen: boolean) => void>();
  vi.stubGlobal(
    "IntersectionObserver",
    class {
      told: Told;
      constructor(told: Told) {
        this.told = told;
      }
      observe(element: Element) {
        watched.set(element, (seen) => this.told([{ isIntersecting: seen }]));
        this.told([{ isIntersecting: false }]);
      }
      unobserve(element: Element) {
        watched.delete(element);
      }
      disconnect() {
        watched.clear();
      }
    }
  );
  return {
    reach(element: Element) {
      const tell = watched.get(element);
      if (!tell) throw new Error("nothing is watching that element");
      act(() => tell(true));
    },
  };
}

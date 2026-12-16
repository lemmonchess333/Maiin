import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, act } from "@testing-library/react";
import {
  useTabScrollRestore,
  resetTabScrollPositions,
} from "../useTabScrollRestore";

const TABS = ["/", "/program", "/food", "/history", "/social"] as const;

function Harness({ uid, pathname }: { uid: string; pathname: string }) {
  useTabScrollRestore(uid, pathname, TABS);
  return null;
}

describe("useTabScrollRestore", () => {
  let scrollY = 0;
  let scrollSpy: ReturnType<typeof vi.fn>;
  let rafQueue: FrameRequestCallback[] = [];

  beforeEach(() => {
    resetTabScrollPositions();
    scrollY = 0;
    rafQueue = [];
    Object.defineProperty(window, "scrollY", {
      configurable: true,
      get: () => scrollY,
    });
    scrollSpy = vi.fn((arg: ScrollToOptions | number, y?: number) => {
      scrollY = typeof arg === "number" ? (y ?? 0) : (arg.top ?? 0);
    });
    window.scrollTo = scrollSpy as unknown as typeof window.scrollTo;
    vi.spyOn(window, "requestAnimationFrame").mockImplementation((cb) => {
      rafQueue.push(cb);
      return rafQueue.length;
    });
    vi.spyOn(window, "cancelAnimationFrame").mockImplementation(() => {});
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  const flushRaf = () => {
    const next = rafQueue.splice(0);
    for (const cb of next) cb(performance.now());
  };

  it("does not call window.scrollTo when switching between fresh tabs at y=0", () => {
    const { rerender } = render(<Harness uid="u1" pathname="/food" />);
    rerender(<Harness uid="u1" pathname="/" />);
    flushRaf();
    expect(scrollSpy).not.toHaveBeenCalled();
  });

  it("remembers a tab's scroll offset and restores it when returning", () => {
    const { rerender } = render(<Harness uid="u1" pathname="/social" />);

    // User scrolls down the Social feed.
    scrollY = 740;
    act(() => {
      window.dispatchEvent(new Event("scroll"));
    });

    // Switch to Food (never scrolled): resets to top cleanly.
    rerender(<Harness uid="u1" pathname="/food" />);
    expect(scrollSpy).toHaveBeenCalledWith({ top: 0, behavior: "instant" });
    expect(scrollY).toBe(0);

    // Return to Social: restores 740px on rAF.
    scrollSpy.mockClear();
    rerender(<Harness uid="u1" pathname="/social" />);
    act(() => flushRaf());
    expect(scrollSpy).toHaveBeenCalledWith({ top: 740, behavior: "instant" });
    expect(scrollY).toBe(740);
  });

  it("isolates saved scroll positions per account uid", () => {
    const { rerender } = render(<Harness uid="u1" pathname="/social" />);
    scrollY = 600;
    act(() => {
      window.dispatchEvent(new Event("scroll"));
    });

    rerender(<Harness uid="u1" pathname="/food" />);
    scrollSpy.mockClear();

    // Another account opening /social should not inherit u1's offset.
    rerender(<Harness uid="u2" pathname="/social" />);
    act(() => flushRaf());
    expect(scrollSpy).not.toHaveBeenCalled();
  });

  it("does not fight /history/sessions or /training-history's own scroll restoration", () => {
    const { rerender } = render(<Harness uid="u1" pathname="/history" />);
    scrollY = 300;
    rerender(<Harness uid="u1" pathname="/history/sessions" />);
    act(() => flushRaf());
    expect(scrollSpy).not.toHaveBeenCalled();

    rerender(<Harness uid="u1" pathname="/training-history" />);
    act(() => flushRaf());
    expect(scrollSpy).not.toHaveBeenCalled();
  });
});

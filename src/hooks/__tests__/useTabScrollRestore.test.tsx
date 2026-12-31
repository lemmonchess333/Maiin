import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, act } from "@testing-library/react";
import {
  useTabScrollRestore,
  resetTabScrollPositions,
} from "../useTabScrollRestore";

const TABS = ["/", "/program", "/food", "/history", "/social"] as const;

function Harness({
  uid,
  pathname,
  nav = "PUSH",
}: {
  uid: string;
  pathname: string;
  nav?: "POP" | "PUSH" | "REPLACE";
}) {
  useTabScrollRestore(uid, pathname, TABS, nav);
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

    // Return to Social: restores 740px before paint.
    scrollSpy.mockClear();
    rerender(<Harness uid="u1" pathname="/social" />);
    act(() => flushRaf());
    expect(scrollSpy).toHaveBeenCalledWith({ top: 740, behavior: "instant" });
    expect(scrollY).toBe(740);
  });

  it("restores a primary tab's scroll offset after a full-screen route remounts Layout", () => {
    const { unmount } = render(<Harness uid="u1" pathname="/program" />);
    scrollY = 420;
    act(() => {
      window.dispatchEvent(new Event("scroll"));
    });
    unmount();

    // Simulate returning from /run (full-screen route outside Layout) at y=0.
    scrollY = 0;
    scrollSpy.mockClear();
    render(<Harness uid="u1" pathname="/program" nav="PUSH" />);
    act(() => flushRaf());
    expect(scrollSpy).toHaveBeenCalledWith({ top: 420, behavior: "instant" });
    expect(scrollY).toBe(420);
  });

  it("restores pushed sub-page scroll on POP but scrolls to top on fresh PUSH", () => {
    const { rerender } = render(
      <Harness uid="u1" pathname="/settings" nav="PUSH" />
    );
    scrollY = 510;
    act(() => {
      window.dispatchEvent(new Event("scroll"));
    });

    rerender(<Harness uid="u1" pathname="/settings/privacy" nav="PUSH" />);
    expect(scrollY).toBe(0);

    // Going Back (POP) restores Settings scroll position.
    scrollSpy.mockClear();
    rerender(<Harness uid="u1" pathname="/settings" nav="POP" />);
    act(() => flushRaf());
    expect(scrollSpy).toHaveBeenCalledWith({ top: 510, behavior: "instant" });
    expect(scrollY).toBe(510);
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

describe("returning while a page is still filling in", () => {
  let y: number;
  let maxY: number;
  let resize: () => void;
  let disconnect: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    resetTabScrollPositions();
    y = 0;
    maxY = 2000;
    disconnect = vi.fn();
    resize = () => {};
    vi.stubGlobal(
      "ResizeObserver",
      class {
        constructor(callback: () => void) {
          resize = callback;
        }
        observe() {}
        disconnect = disconnect;
      }
    );
    vi.stubGlobal("scrollY", 0);
    Object.defineProperty(window, "scrollY", {
      configurable: true,
      get: () => y,
    });
    vi.stubGlobal(
      "scrollTo",
      vi.fn(({ top }: ScrollToOptions) => {
        y = Math.min(top ?? 0, maxY);
      })
    );
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  function readingFeed() {
    const result = render(<Harness uid="u1" pathname="/social" />);
    y = 950;
    window.dispatchEvent(new Event("scroll"));
    return result;
  }

  it("keeps the offset from before a shorter page clamped the viewport", () => {
    const { rerender } = readingFeed();
    y = 0;
    rerender(<Harness uid="u1" pathname="/food" />);
    rerender(<Harness uid="u1" pathname="/social" />);
    expect(y).toBe(950);
  });

  it("settles on the saved row once the page grows and then stops watching", () => {
    const { rerender } = readingFeed();
    rerender(<Harness uid="u1" pathname="/food" />);
    maxY = 70;
    rerender(<Harness uid="u1" pathname="/social" />);
    expect(y).toBe(70);
    window.dispatchEvent(new Event("scroll"));
    maxY = 2100;
    resize();
    expect(y).toBe(950);
    expect(disconnect).toHaveBeenCalledOnce();
  });

  it.each(["wheel", "pointerdown", "keydown", "touchstart"])(
    "yields to %s before late rows arrive",
    (event) => {
      const { rerender } = readingFeed();
      rerender(<Harness uid="u1" pathname="/food" />);
      maxY = 70;
      rerender(<Harness uid="u1" pathname="/social" />);
      window.dispatchEvent(new Event(event));
      maxY = 2100;
      y = 30;
      resize();
      expect(y).toBe(30);
      expect(disconnect).toHaveBeenCalledOnce();
    }
  );

  it("settles on a shorter page without jumping when an unrelated panel opens later", () => {
    vi.useFakeTimers();
    const { rerender } = readingFeed();
    rerender(<Harness uid="u1" pathname="/food" />);
    maxY = 95;
    rerender(<Harness uid="u1" pathname="/social" />);
    vi.advanceTimersByTime(2100);
    maxY = 2000;
    resize();
    expect(y).toBe(95);
    rerender(<Harness uid="u1" pathname="/food" />);
    rerender(<Harness uid="u1" pathname="/social" />);
    expect(y).toBe(95);
    expect(disconnect).toHaveBeenCalledOnce();
  });

  it("drops a pending restore on navigation and keeps the original target", () => {
    const { rerender } = readingFeed();
    rerender(<Harness uid="u1" pathname="/food" />);
    maxY = 100;
    rerender(<Harness uid="u1" pathname="/social" />);
    window.dispatchEvent(new Event("scroll"));
    rerender(<Harness uid="u1" pathname="/" />);
    maxY = 2000;
    resize();
    expect(y).toBe(0);
    rerender(<Harness uid="u1" pathname="/social" />);
    expect(y).toBe(950);
  });

  it("starts at the top on a same-tab account change and restores the original account", () => {
    const { rerender } = readingFeed();
    rerender(<Harness uid="u2" pathname="/social" />);
    expect(y).toBe(0);
    rerender(<Harness uid="u1" pathname="/social" />);
    expect(y).toBe(950);
  });
});

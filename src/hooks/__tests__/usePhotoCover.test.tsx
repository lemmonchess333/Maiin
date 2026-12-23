/**
 * `usePhotoCover`: how far Home's photograph runs past its hero, the mark
 * on <html> that the status bar follows while the photograph is under it,
 * and Train's, which stays in its card.
 */
import { useRef } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render } from "@testing-library/react";
import { usePhotoCover } from "../usePhotoCover";

const root = document.documentElement;
let wide = false;
let scroll = 0;

function Hero({ card }: { card?: boolean }) {
  const hero = useRef<HTMLDivElement>(null);
  const words = useRef<HTMLDivElement>(null);
  usePhotoCover(hero, words, card);
  return (
    <div ref={hero} data-testid="hero">
      <div ref={words} data-testid="words" />
    </div>
  );
}

const rect = (left: number, top: number, width: number, height: number) =>
  ({
    left,
    top: top - scroll,
    width,
    height,
    right: left + width,
    bottom: top + height - scroll,
  }) as DOMRect;

function scrollTo(y: number) {
  scroll = y;
  act(() => void window.dispatchEvent(new Event("scroll")));
}

beforeEach(() => {
  wide = false;
  scroll = 0;
  vi.stubGlobal("matchMedia", () => ({
    get matches() {
      return wide;
    },
    addEventListener: () => {},
    removeEventListener: () => {},
  }));
  vi.spyOn(window, "scrollY", "get").mockImplementation(() => scroll);
  vi.spyOn(root, "clientWidth", "get").mockReturnValue(390);
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(
    function (this: HTMLElement) {
      if (this.dataset.testid === "hero") return rect(16, 139, 358, 410);
      return rect(16, 350, 358, 180);
    }
  );
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("usePhotoCover", () => {
  it("runs the photograph up to the top of the screen and out to its sides", () => {
    const { getByTestId } = render(<Hero />);
    const style = getByTestId("hero").style;
    expect(style.getPropertyValue("--cover-top")).toBe("139px");
    expect(style.getPropertyValue("--cover-left")).toBe("16px");
    expect(style.getPropertyValue("--cover-right")).toBe("16px");
    // From the words' top (350) to the hero's foot (549).
    expect(style.getPropertyValue("--cover-words")).toBe("199px");
  });

  it("measures from the page, wherever it is scrolled to", () => {
    scroll = 120;
    const { getByTestId } = render(<Hero />);
    expect(getByTestId("hero").style.getPropertyValue("--cover-top")).toBe(
      "139px"
    );
  });

  it("marks the status bar while the photograph is under it", () => {
    const { unmount } = render(<Hero />);
    expect(root.dataset.cover).toBe("top");
    scrollTo(200);
    expect(root.dataset.cover).toBe("under");
    // 549 less the status bar's 56: the page is under the clock now.
    scrollTo(493);
    expect(root.dataset.cover).toBeUndefined();
    scrollTo(0);
    expect(root.dataset.cover).toBe("top");
    unmount();
    expect(root.dataset.cover).toBeUndefined();
  });

  it("is a card on a wide screen: nothing past its edges, no mark", () => {
    wide = true;
    const { getByTestId } = render(<Hero />);
    const style = getByTestId("hero").style;
    for (const side of ["top", "left", "right"])
      expect(style.getPropertyValue(`--cover-${side}`)).toBe("0px");
    expect(root.dataset.cover).toBeUndefined();
  });

  it("keeps a card's photograph in its box on a phone, its words measured", () => {
    const { getByTestId } = render(<Hero card />);
    const style = getByTestId("hero").style;
    for (const side of ["top", "left", "right"])
      expect(style.getPropertyValue(`--cover-${side}`)).toBe("0px");
    expect(style.getPropertyValue("--cover-words")).toBe("199px");
  });

  /* Home stays mounted behind Train: Train's card must not clear the mark
     Home left, nor leave one of its own. */
  it("leaves the status bar's mark to Home", () => {
    root.dataset.cover = "top";
    const { unmount } = render(<Hero card />);
    scrollTo(200);
    unmount();
    expect(root.dataset.cover).toBe("top");
    delete root.dataset.cover;
    render(<Hero card />);
    scrollTo(0);
    expect(root.dataset.cover).toBeUndefined();
  });
});

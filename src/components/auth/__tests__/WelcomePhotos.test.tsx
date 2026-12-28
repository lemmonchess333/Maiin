/**
 * The welcome's photographs: the first is fetched with the screen, the
 * rest only once it has drawn, the cycle moves only to a photograph that
 * has loaded, and Reduce Motion keeps the first one still and never
 * fetches the others.
 */
import { act, cleanup, fireEvent, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import WelcomePhotos from "../WelcomePhotos";
import { WELCOME_PHOTOS, WELCOME_PHOTO_HOLD_MS } from "@/lib/welcomePhotos";
import { restoreRealTimers } from "@/test/fakeTimers";

const wasDark = document.documentElement.classList.contains("dark");
const realMatchMedia = window.matchMedia;
function reduceMotion(on: boolean) {
  const changes = new EventTarget();
  window.matchMedia = ((query: string) => ({
    matches: on && query.includes("prefers-reduced-motion"),
    media: query,
    onchange: null,
    addEventListener: changes.addEventListener.bind(changes),
    removeEventListener: changes.removeEventListener.bind(changes),
    addListener: () => {},
    removeListener: () => {},
    dispatchEvent: () => false,
  })) as typeof window.matchMedia;
  return (matches: boolean) => {
    changes.dispatchEvent(Object.assign(new Event("change"), { matches }));
  };
}

const images = (container: HTMLElement) =>
  Array.from(container.querySelectorAll<HTMLImageElement>("img.welcome-photo"));
const shown = (container: HTMLElement) =>
  images(container).findIndex((img) => img.dataset.shown === "true");

beforeEach(() => {
  vi.useFakeTimers();
  reduceMotion(false);
});

afterEach(async () => {
  cleanup();
  await restoreRealTimers();
  window.matchMedia = realMatchMedia;
  document.documentElement.classList.toggle("dark", wasDark);
});

describe("WelcomePhotos", () => {
  it.each([
    [true, "welcome-3-crew.webp"],
    [false, "run-street-crew.webp"],
  ] as const)(
    "starts with the group for dark mode %s",
    (dark, file) => {
      document.documentElement.classList.toggle("dark", dark);
      const { container } = render(<WelcomePhotos />);
      expect(images(container)).toHaveLength(1);
      expect(images(container)[0].src).toContain(file);
    }
  );

  it.each([false, true])(
    "falls back once on first image failure with reduced motion %s",
    (reduce) => {
      document.documentElement.classList.remove("dark");
      reduceMotion(reduce);
      const { container } = render(<WelcomePhotos />);
      fireEvent.error(images(container)[0]);
      const [replacement] = images(container);
      expect(images(container)).toHaveLength(1);
      expect(replacement).toHaveAttribute("src", WELCOME_PHOTOS[0].src);
      fireEvent.error(replacement);
      expect(images(container)[0]).toBe(replacement);
      fireEvent.load(replacement);
      expect(images(container)).toHaveLength(reduce ? 1 : WELCOME_PHOTOS.length);
    }
  );

  it("is decorative: hidden from assistive technology, with empty alt text", () => {
    const { container } = render(<WelcomePhotos />);
    expect(container.querySelector(".welcome-photos")).toHaveAttribute(
      "aria-hidden",
      "true"
    );
    for (const img of images(container)) expect(img).toHaveAttribute("alt", "");
  });

  it("fetches only the first photograph until it has drawn", () => {
    const { container } = render(<WelcomePhotos />);
    expect(images(container)).toHaveLength(1);
    expect(images(container)[0]).toHaveAttribute("fetchpriority", "high");
    // Not shown until it has loaded, so it fades in whole.
    expect(images(container)[0].dataset.ready).toBe("false");

    fireEvent.load(images(container)[0]);
    expect(images(container)[0].dataset.ready).toBe("true");
    expect(images(container)).toHaveLength(WELCOME_PHOTOS.length);
  });

  it("moves to the next photograph only once it has loaded", () => {
    const { container } = render(<WelcomePhotos />);
    fireEvent.load(images(container)[0]);
    expect(shown(container)).toBe(0);

    // The second has not loaded: the first holds.
    act(() => vi.advanceTimersByTime(WELCOME_PHOTO_HOLD_MS));
    expect(shown(container)).toBe(0);

    fireEvent.load(images(container)[1]);
    act(() => vi.advanceTimersByTime(WELCOME_PHOTO_HOLD_MS));
    expect(shown(container)).toBe(1);
  });

  it("goes round all five and back to the first", () => {
    const { container } = render(<WelcomePhotos />);
    fireEvent.load(images(container)[0]);
    for (const img of images(container)) fireEvent.load(img);
    for (let i = 1; i <= WELCOME_PHOTOS.length; i++) {
      act(() => vi.advanceTimersByTime(WELCOME_PHOTO_HOLD_MS));
      expect(shown(container)).toBe(i % WELCOME_PHOTOS.length);
    }
  });

  it("under Reduce Motion keeps the first photograph and never fetches the rest", () => {
    reduceMotion(true);
    const { container } = render(<WelcomePhotos />);
    fireEvent.load(images(container)[0]);
    act(() => vi.advanceTimersByTime(WELCOME_PHOTO_HOLD_MS * 3));
    expect(images(container)).toHaveLength(1);
    expect(shown(container)).toBe(0);
  });

  it("uses only the five strip photos on the website", () => {
    document.documentElement.classList.remove("dark");
    const { container } = render(<WelcomePhotos website />);
    fireEvent.load(images(container)[0]);
    expect(images(container).map((img) => img.getAttribute("src"))).toEqual(
      WELCOME_PHOTOS.map((photo) => photo.src)
    );
  });

  it("does not retry a failed night crew later in the fallback", () => {
    document.documentElement.classList.add("dark");
    const { container } = render(<WelcomePhotos />);
    const [crew] = images(container);
    fireEvent.error(crew);
    fireEvent.load(images(container)[0]);
    expect(images(container)).toHaveLength(WELCOME_PHOTOS.length - 1);
    expect(images(container).map((img) => img.src)).not.toContain(crew.src);
  });

  it("skips a failed image and keeps waiting for a slow one", () => {
    const { container } = render(<WelcomePhotos />);
    fireEvent.load(images(container)[0]);
    fireEvent.error(images(container)[1]);
    fireEvent.load(images(container)[3]);
    act(() => vi.advanceTimersByTime(WELCOME_PHOTO_HOLD_MS));
    expect(shown(container)).toBe(0);
    fireEvent.load(images(container)[2]);
    act(() => vi.advanceTimersByTime(WELCOME_PHOTO_HOLD_MS));
    expect(shown(container)).toBe(2);
  });

  it("shows the first picture when Reduce Motion changes mid-cycle", () => {
    const change = reduceMotion(false);
    const { container } = render(<WelcomePhotos />);
    fireEvent.load(images(container)[0]);
    fireEvent.load(images(container)[1]);
    act(() => vi.advanceTimersByTime(WELCOME_PHOTO_HOLD_MS));
    expect(shown(container)).toBe(1);
    act(() => change(true));
    expect(images(container)).toHaveLength(1);
    expect(shown(container)).toBe(0);
  });

  it("pauses while the page is hidden", () => {
    const { container } = render(<WelcomePhotos />);
    fireEvent.load(images(container)[0]);
    for (const img of images(container)) fireEvent.load(img);

    Object.defineProperty(document, "hidden", {
      configurable: true,
      value: true,
    });
    act(() => document.dispatchEvent(new Event("visibilitychange")));
    act(() => vi.advanceTimersByTime(WELCOME_PHOTO_HOLD_MS * 2));
    expect(shown(container)).toBe(0);

    Object.defineProperty(document, "hidden", {
      configurable: true,
      value: false,
    });
    act(() => document.dispatchEvent(new Event("visibilitychange")));
    act(() => vi.advanceTimersByTime(WELCOME_PHOTO_HOLD_MS));
    expect(shown(container)).toBe(1);
    delete (document as { hidden?: boolean }).hidden;
  });
});

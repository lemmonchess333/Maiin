/**
 * The website's motion rules (docs/website/design.md): nothing loops, nothing
 * runs a frame loop but the flight's film while it plays, and a live part plays once, from a finished state that
 * is what the page's HTML, Reduce Motion and a browser without a script all
 * show.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render, screen } from "@testing-library/react";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { useRef } from "react";
import { renderToString } from "react-dom/server";
import PlayAgain from "@/website/parts/PlayAgain";
import { usePlayOnce } from "@/website/parts/usePlayOnce";
import { restoreRealTimers } from "@/test/fakeTimers";

const FOLDER = join(process.cwd(), "src/website");

function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory())
      return name === "__tests__" ? [] : sources(path);
    return /\.(tsx?|css)$/.test(name) ? [path] : [];
  });
}

describe("the website's code", () => {
  const files = sources(FOLDER).map((path) => ({
    name: path.slice(FOLDER.length + 1),
    // What runs, without what is said about it.
    code: readFileSync(path, "utf8").replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, ""),
  }));

  it("has no animation that repeats and no frame loop", () => {
    expect(files.length).toBeGreaterThan(40);
    for (const { name, code } of files) {
      expect(code, name).not.toMatch(/\binfinite\b|iterations:\s*Infinity/);
      // The flight's film, whose line and figures follow it frame by frame
      // while it plays, for its 20 seconds, and are cancelled when it stops:
      // `timeupdate` comes four times a second, and the line would jerk.
      if (name === "parts/RouteFlight.tsx")
        expect(code.match(/cancelAnimationFrame/g), name).toHaveLength(1);
      else expect(code, name).not.toMatch(/requestAnimationFrame|setInterval/);
      // A shared card loading is the app's own skeleton.
      if (name !== "pages/SharedCard.tsx")
        expect(code, name).not.toMatch(/animate-(pulse|spin|bounce|ping)/);
    }
  });

  it("gives whatever plays past five seconds a way to stop it", () => {
    // A duration that isn't written out is taken as a long one, but for the
    // set log's, which fits its sets into five seconds (`useSetLog`).
    const long = files.filter(
      ({ name, code }) =>
        !/^parts\/use(PlayOnce|SetLog)\.ts$/.test(name) &&
        [...code.matchAll(/usePlayOnce\([^,]+,\s*\{([^}]*)/g)].some(
          ([, options]) => {
            const ms = /duration:\s*([\d_]+)\s*[,}]?/.exec(options)?.[1];
            return !(Number(ms?.replaceAll("_", "")) <= 5000);
          }
        )
    );
    expect(long.map(({ name }) => name)).toContain("running/GhostRace.tsx");
    for (const { name, code } of long)
      expect(code, name).toContain("<PlayAgain");
  });

  it("fades nothing in as the page scrolls", () => {
    for (const { name, code } of files)
      expect(code, name).not.toMatch(/animation-timeline|whileInView/);
  });
});

/** A stand-in for the observer, driven by the test. */
let see: (top: number, ratio: number) => void;
class FakeObserver {
  static live = 0;
  constructor(callback: IntersectionObserverCallback) {
    FakeObserver.live++;
    see = (top, ratio) =>
      callback(
        [
          {
            isIntersecting: ratio > 0,
            intersectionRatio: ratio,
            boundingClientRect: { top } as DOMRectReadOnly,
            intersectionRect: { height: ratio * 100 } as DOMRectReadOnly,
          } as IntersectionObserverEntry,
        ],
        this as unknown as IntersectionObserver
      );
  }
  observe() {}
  disconnect() {
    FakeObserver.live--;
  }
}

function Part() {
  const ref = useRef<HTMLDivElement>(null);
  const part = usePlayOnce(ref, { duration: 3000, beats: [500, 1500] });
  return (
    <div ref={ref}>
      <p data-testid="state">
        {part.phase} {part.beat}
      </p>
      <PlayAgain part={part} />
      <button type="button" onClick={part.stop}>
        Take over
      </button>
    </div>
  );
}
const state = () => screen.getByTestId("state").textContent;

describe("usePlayOnce", () => {
  const motion = (allowed: boolean) =>
    vi.stubGlobal("matchMedia", (query: string) => ({
      matches: query.includes("no-preference") ? allowed : !allowed,
      addEventListener: () => {},
      removeEventListener: () => {},
    }));

  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal("IntersectionObserver", FakeObserver);
    FakeObserver.live = 0;
    motion(true);
  });
  afterEach(() => {
    cleanup();
    restoreRealTimers();
    vi.unstubAllGlobals();
  });

  it("is finished in the page's HTML", () => {
    expect(renderToString(<Part />)).toMatch(/done.*2/);
  });

  it("resets below the window, plays once half in view, and rests finished", () => {
    render(<Part />);
    expect(state()).toBe("done 2");
    act(() => see(5000, 0));
    expect(state()).toBe("ready 0");
    act(() => see(700, 0.2));
    expect(state()).toBe("ready 0");
    act(() => see(500, 0.5));
    expect(state()).toBe("playing 0");
    act(() => vi.advanceTimersByTime(600));
    expect(state()).toBe("playing 1");
    expect(screen.queryByRole("button", { name: "Play again" })).toBeNull();
    screen.getByRole("button", { name: "Stop" });
    act(() => vi.advanceTimersByTime(2400));
    expect(state()).toBe("done 2");
    // Once: it has stopped watching.
    expect(FakeObserver.live).toBe(0);
    act(() => screen.getByRole("button", { name: "Play again" }).click());
    expect(state()).toBe("playing 0");
  });

  it("never resets a part someone can already see, or has scrolled past", () => {
    render(<Part />);
    act(() => see(400, 0.3));
    act(() => see(-900, 0));
    act(() => see(200, 1));
    expect(state()).toBe("done 2");
  });

  it("stands still with Reduce Motion", () => {
    motion(false);
    render(<Part />);
    expect(FakeObserver.live).toBe(0);
    expect(state()).toBe("done 2");
  });

  it("stops where it is when a visitor takes over", () => {
    render(<Part />);
    act(() => see(5000, 0));
    act(() => see(500, 0.6));
    act(() => vi.advanceTimersByTime(600));
    act(() => screen.getByRole("button", { name: "Take over" }).click());
    act(() => vi.advanceTimersByTime(5000));
    expect(state()).toBe("done 1");
  });
});

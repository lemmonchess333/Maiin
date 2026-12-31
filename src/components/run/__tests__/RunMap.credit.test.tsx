/**
 * The run maps draw OpenFreeMap's basemap and carry its credit, in a
 * corner the page's own controls leave clear.
 *
 * The live run's sheet covers the bottom of its map in every snap, so its
 * credit goes top-right; every other run map keeps the bottom-left clear
 * (RunDetail's Replay button sits bottom-right).
 */
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  options: [] as { style?: string; attributionControl?: unknown }[],
  corners: [] as string[],
  moves: [] as { padding?: { bottom: number } }[],
  failTiles: () => {},
}));
vi.mock("maplibre-gl", () => ({
  setWorkerUrl: vi.fn(),
  AttributionControl: class {},
  Map: class {
    painter = {};
    constructor(options: { style?: string; attributionControl?: unknown }) {
      state.options.push(options);
    }
    on(event: string, listener: () => void) {
      if (event === "error") state.failTiles = listener;
      return this;
    }
    once() {
      return this;
    }
    off() {
      return this;
    }
    addControl(_control: unknown, corner: string) {
      state.corners.push(corner);
      return this;
    }
    loaded() {
      return false;
    }
    easeTo(move: { padding?: { bottom: number } }) {
      state.moves.push(move);
      return this;
    }
    remove() {}
  },
}));
import RunMap from "../RunMap";

afterEach(() => {
  cleanup();
  state.options = [];
  state.corners = [];
  state.moves = [];
});

it("draws the dark OpenFreeMap style with MapLibre's own credit off", () => {
  render(<RunMap points={[]} currentPoint={null} darkMode />);
  expect(state.options).toHaveLength(1);
  expect(state.options[0].style).toBe(
    "https://tiles.openfreemap.org/styles/dark"
  );
  // Off, so the one credit is the one placed below rather than a second
  // in MapLibre's default corner.
  expect(state.options[0].attributionControl).toBe(false);
});

it("draws the light style on a light map", () => {
  render(<RunMap points={[]} currentPoint={null} darkMode={false} />);
  expect(state.options[0].style).toBe(
    "https://tiles.openfreemap.org/styles/positron"
  );
});

it("puts the live run's credit top-right, clear of the sheet", () => {
  render(<RunMap points={[]} currentPoint={null} interactive liveControls />);
  expect(state.corners).toEqual(["top-right"]);
});

it("leaves the missing map's note to a page that says it", () => {
  const tell = vi.fn();
  const { rerender } = render(
    <RunMap
      points={[]}
      currentPoint={null}
      interactive
      liveControls
      onTilesUnavailable={tell}
    />
  );
  expect(tell).toHaveBeenLastCalledWith(false);
  act(() => state.failTiles());
  expect(tell).toHaveBeenLastCalledWith(true);
  expect(screen.queryByText(/^Map .*unavailable/)).toBeNull();
  // Any other map says it itself, and what to do about it.
  rerender(<RunMap points={[]} currentPoint={null} />);
  expect(
    screen.getByText("Map tiles unavailable. Check your connection.")
  ).toBeInTheDocument();
});

it("keeps the runner in the part of the map the run's panel leaves", () => {
  const live = (covered: number) => (
    <RunMap
      points={[]}
      currentPoint={null}
      interactive
      liveControls
      coveredBottom={covered}
    />
  );
  const { rerender } = render(live(0));
  expect(state.moves).toEqual([]);
  rerender(live(480));
  expect(state.moves.at(-1)?.padding?.bottom).toBe(480);
  // Lowered: the map's middle comes down with the panel.
  rerender(live(110));
  expect(state.moves.at(-1)?.padding?.bottom).toBe(110);
});

it("puts a saved run's credit bottom-left, clear of Replay", () => {
  render(<RunMap points={[]} currentPoint={null} interactive />);
  expect(state.corners).toEqual(["bottom-left"]);
});

it("marks which basemap it draws, for the credit's dark styling", () => {
  const dark = render(<RunMap points={[]} currentPoint={null} darkMode />);
  expect(
    dark.container
      .querySelector("[data-map-theme]")
      ?.getAttribute("data-map-theme")
  ).toBe("dark");
  dark.unmount();
  const light = render(
    <RunMap points={[]} currentPoint={null} darkMode={false} />
  );
  expect(
    light.container
      .querySelector("[data-map-theme]")
      ?.getAttribute("data-map-theme")
  ).toBe("light");
});

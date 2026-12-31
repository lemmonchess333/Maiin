/**
 * The run panel is as tall as its figures and buttons, and the map has the
 * rest. Until December 2026 it was always 91% of the screen, most of it
 * empty, over a strip of map too thin to read. It tells the page how much
 * of the map it covers, so the map can keep the runner in view above it.
 */
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import type { ComponentProps } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

vi.mock("@/hooks/useDistanceUnit", () => ({
  useDistanceUnit: () => "km" as const,
}));
vi.mock("@/lib/haptic", () => ({ haptic: vi.fn() }));

import RunBottomSheet from "../RunBottomSheet";
import { RUN_CONTROLS_VAR } from "@/lib/toastClearance";

const SCREEN = 852;
let content = 0;
let bar = 0;
let resized: (() => void)[] = [];

beforeEach(() => {
  resized = [];
  bar = 80;
  vi.stubGlobal("innerHeight", SCREEN);
  vi.stubGlobal(
    "ResizeObserver",
    class {
      constructor(run: () => void) {
        resized.push(run);
      }
      observe() {}
      disconnect() {}
    }
  );
  // jsdom lays nothing out; the handle is measured with the content.
  vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockImplementation(
    function (this: HTMLElement) {
      if ("sheetHandle" in this.dataset) return 24;
      if ("sheetBar" in this.dataset) return bar;
      return "sheetFoot" in this.dataset ? 144 : content;
    }
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function open(more: Partial<ComponentProps<typeof RunBottomSheet>> = {}) {
  const onCoverChange = vi.fn();
  render(
    <RunBottomSheet
      {...more}
      onCoverChange={onCoverChange}
      elapsed={600}
      distance={1800}
      points={[]}
      formatTime={String}
      onPause={vi.fn()}
      onLock={vi.fn()}
      isPaused={false}
      onResume={vi.fn()}
      onStop={vi.fn()}
      onDiscard={vi.fn()}
      weightKg={72}
    />
  );
  return onCoverChange;
}

it("covers its handle, its figures and its buttons, and no more", () => {
  content = 316;
  expect(open()).toHaveBeenLastCalledWith(484);
});

it("grows when a kilometre's bars arrive", () => {
  content = 316;
  const covered = open();
  content = 412;
  act(() => resized.forEach((run) => run()));
  expect(covered).toHaveBeenLastCalledWith(580);
});

it("stops at the top of the screen when there is more than fits", () => {
  content = 1400; // a small phone with intervals and a pace target
  expect(open()).toHaveBeenLastCalledWith(Math.round(0.91 * SCREEN));
});

it("keeps the buttons out of the part that scrolls", () => {
  content = 1400;
  open();
  const scrolls = document.querySelector("[data-sheet-scroll]");
  for (const name of ["Pause run", "Lock screen", "Hold to finish run"])
    expect(scrolls).not.toContainElement(screen.getByRole("button", { name }));
});

it("is never shorter than the splits view a drag lowers it to", () => {
  content = 120;
  expect(open()).toHaveBeenLastCalledWith(Math.round(0.42 * SCREEN + 1));
});

it("tells the toasts how much room its buttons take, while it is up", () => {
  content = 316;
  const room = () =>
    document.documentElement.style.getPropertyValue(RUN_CONTROLS_VAR);
  expect(room()).toBe("");
  open();
  // The foot: Lock, Lap and Finish, and Pause under them.
  expect(room()).toBe("144px");
  // Lowered, Pause is on the panel's top edge, so the whole panel.
  const handle = screen.getByRole("button", {
    name: "Drag to resize the run panel",
  });
  fireEvent.keyDown(handle, { key: "ArrowDown" });
  expect(room()).toBe(`${Math.round(0.42 * SCREEN)}px`);
  fireEvent.keyDown(handle, { key: "ArrowDown" });
  expect(room()).toBe(`${Math.round(0.13 * SCREEN)}px`);
  cleanup();
  expect(room()).toBe("");
});

it("lowers no further than its bar, on a short phone or at larger text", () => {
  vi.stubGlobal("innerHeight", 568);
  content = 316;
  const covered = open();
  const handle = screen.getByRole("button", {
    name: "Drag to resize the run panel",
  });
  fireEvent.keyDown(handle, { key: "ArrowDown" });
  fireEvent.keyDown(handle, { key: "ArrowDown" });
  // 13% of this phone is 74, and the bar with its handle is 104.
  expect(covered).toHaveBeenLastCalledWith(104);
  bar = 116;
  act(() => resized.forEach((run) => run()));
  expect(covered).toHaveBeenLastCalledWith(140);
});

it("keeps the pace gauge while it is up, and says when the page has to", () => {
  content = 316;
  const onLoweredChange = vi.fn();
  open({
    onLoweredChange,
    paceZone: { currentPace: 295, targetPace: 300, tolerance: 15 },
  });
  const gauge = () => document.querySelector("[data-on-pace]");
  expect(gauge()).not.toBeNull();
  expect(onLoweredChange).toHaveBeenLastCalledWith(false);
  fireEvent.keyDown(
    screen.getByRole("button", { name: "Drag to resize the run panel" }),
    { key: "ArrowDown" }
  );
  expect(gauge()).toBeNull();
  expect(onLoweredChange).toHaveBeenLastCalledWith(true);
});

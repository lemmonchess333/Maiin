/**
 * The form guide with a flipbook: it plays the rep, rests on the drawings,
 * and steps, drags and falls back as the guide without one does. The
 * animation frame clock is driven by hand. A video's own behaviour is in
 * ExerciseFormFrames.video.test.tsx.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import ExerciseFormFrames from "../ExerciseFormFrames";
import { sheetPosition, type HeroMotionSheet } from "@/lib/heroMotion";
import type { FormMotion } from "@/lib/formMotion";
import { restoreRealTimers } from "@/test/fakeTimers";

const reduced = vi.hoisted(() => ({ value: false }));
vi.mock("@/hooks/useReducedMotion", () => ({
  useReducedMotion: () => reduced.value,
}));

const sheet: HeroMotionSheet = {
  src: "form-art/motion/test.webp",
  still: "form-art/test.webp",
  frames: 30,
  fps: 12,
  frameWidth: 240,
  frameHeight: 480,
  cols: 6,
  sha256: "",
};
const motion: FormMotion = {
  frames: sheet.frames,
  fps: 10,
  picture: { kind: "sheet", sheet },
  box: { left: 0.25, top: 0, width: 0.5, height: 1 },
  beats: [15, 20, 25, 0, 5, 10],
};
const beats = Array.from({ length: 6 }, (_, i) => ({
  t: i / 5,
  label: `Position ${i + 1}`,
  cue: `Cue ${i + 1}`,
  image: `form-frames/test/${i + 1}.webp`,
}));

let decode: () => Promise<void>;
beforeEach(() => {
  reduced.value = false;
  decode = () => Promise.resolve();
  vi.useFakeTimers({
    toFake: [
      "setTimeout",
      "clearTimeout",
      "requestAnimationFrame",
      "cancelAnimationFrame",
      "performance",
    ],
  });
  Object.defineProperty(HTMLImageElement.prototype, "decode", {
    configurable: true,
    value: () => decode(),
  });
});
afterEach(async () => {
  cleanup();
  await restoreRealTimers();
  delete (HTMLImageElement.prototype as Partial<HTMLImageElement>).decode;
  vi.restoreAllMocks();
});

const play = (ms: number) =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
const open = async (props = {}) => {
  const view = render(
    <ExerciseFormFrames name="Squat" beats={beats} motion={motion} {...props} />
  );
  await act(async () => {});
  return view;
};
const clip = () => screen.getByTestId("form-clip");
const at = (frame: number) => sheetPosition(sheet, frame);
/** The frame the clip shows, read back from where the sheet sits. */
const frame = () =>
  Array.from({ length: 30 }, (_, i) => i).find(
    (i) => clip().style.backgroundPosition === at(i)
  );
const scrubber = () => screen.getByTestId("form-frames-scrubber");
const button = (name: string) => screen.getByRole("button", { name });

describe("form guide with a flipbook", () => {
  it("plays every frame of the rep, round and round, and says which step it is on", async () => {
    const steps: number[] = [];
    const view = await open({ onStep: (step: number) => steps.push(step) });
    const seen = new Set<number | undefined>();
    for (let i = 0; i < 65; i++) {
      await play(100);
      seen.add(frame());
    }
    expect(seen.size).toBe(30);
    expect(steps.slice(0, 8)).toEqual([0, 1, 2, 3, 4, 5, 0, 1]);
    // The drawings are not loaded behind it.
    expect(view.container.querySelectorAll("img")).toHaveLength(0);
    expect(screen.getByRole("img")).toBe(clip());
  });

  it("takes twice as long at the slower speed", async () => {
    await open();
    await play(1000);
    const normal = (frame()! - 15 + 30) % 30;
    fireEvent.click(button("Slower playback"));
    const from = frame()!;
    await play(2000);
    expect((frame()! - from + 30) % 30).toBeCloseTo(normal, -0.5);
    expect(normal).toBeGreaterThanOrEqual(8);
  });

  it("pauses on the very frame it was on, and plays on from there", async () => {
    await open();
    await play(720);
    fireEvent.click(button("Pause"));
    const held = frame();
    await play(3000);
    expect(frame()).toBe(held);
    expect(motion.beats).not.toContain(held);
    fireEvent.click(button("Play"));
    await play(300);
    expect(frame()).not.toBe(held);
  });

  it("steps through the frames between, then rests on the drawing", async () => {
    const view = await open({ autoPlay: false });
    fireEvent.load(view.container.querySelector("img")!);
    expect(screen.getByRole("img")).toHaveAttribute("alt", "Squat, Position 1");
    fireEvent.click(button("Next frame"));
    await play(100);
    expect(screen.getByRole("img")).toBe(clip());
    expect(frame()).toBeGreaterThan(15);
    expect(frame()).toBeLessThan(20);
    await play(400);
    expect(frame()).toBe(20);
    // The clip stays up until the sharper drawing has loaded.
    expect(screen.getByRole("img")).toBe(clip());
    fireEvent.load(view.container.querySelector("img")!);
    expect(screen.getByRole("img")).toHaveAttribute("alt", "Squat, Position 2");
    fireEvent.click(button("Previous frame"));
    await play(500);
    expect(frame()).toBe(15);
  });

  it("scrubs the clip under a finger on the figure, frame by frame", async () => {
    await open({ autoPlay: false });
    const stage = screen.getByTestId("form-frames-stage");
    vi.spyOn(stage, "getBoundingClientRect").mockReturnValue({
      width: 360,
    } as DOMRect);
    const point = { pointerId: 1, isPrimary: true, clientY: 100 };
    fireEvent.pointerDown(stage, { ...point, clientX: 100 });
    // 0.72 × 360 px is the whole rep: a tenth of it is half a step.
    fireEvent.pointerMove(stage, { ...point, clientX: 100 + 25.92 });
    expect(frame()).toBe(18);
    fireEvent.pointerMove(stage, { ...point, clientX: 100 + 259.2 });
    expect(frame()).toBe(10);
    expect(scrubber()).toHaveAttribute("aria-valuenow", "6");
    fireEvent.pointerUp(stage, { ...point, clientX: 100 + 259.2 });
    await play(2000);
    expect(frame()).toBe(10);
  });

  it("keeps the arrow keys on the six drawings", async () => {
    await open({ autoPlay: false });
    fireEvent.keyDown(scrubber(), { key: "End" });
    expect(frame()).toBe(10);
    fireEvent.keyDown(scrubber(), { key: "ArrowLeft" });
    expect(frame()).toBe(5);
    expect(scrubber()).toHaveAttribute("aria-valuenow", "5");
  });

  it("shows no cue it would flick past, and the step's own once paused", async () => {
    await open({ compact: true });
    await play(100);
    expect(
      screen.getByText("Pause or drag to read each step.")
    ).toBeInTheDocument();
    await play(1000);
    fireEvent.click(button("Pause"));
    expect(screen.getByText(/^Cue \d$/)).toBeInTheDocument();
  });

  it("stays on the drawings under Reduce Motion, and never asks for the clip", async () => {
    reduced.value = true;
    decode = vi.fn(() => Promise.resolve());
    await open();
    await play(5000);
    expect(screen.queryByTestId("form-clip")).toBeNull();
    expect(decode).not.toHaveBeenCalled();
    expect(screen.getByRole("img")).toHaveAttribute("alt", "Squat, Position 1");
  });

  it("holds the first drawing while the clip loads", async () => {
    decode = () => new Promise(() => {});
    const view = await open();
    view.container
      .querySelectorAll("img")
      .forEach((image) => fireEvent.load(image));
    await play(5000);
    expect(screen.queryByTestId("form-clip")).toBeNull();
    expect(screen.getByRole("img")).toHaveAttribute("alt", "Squat, Position 1");
  });

  it("steps through the drawings when the clip does not load", async () => {
    decode = () => Promise.reject(new Error("offline"));
    const view = await open();
    view.container
      .querySelectorAll("img")
      .forEach((image) => fireEvent.load(image));
    await play(1200);
    expect(screen.getByRole("img")).toHaveAttribute("alt", "Squat, Position 2");
  });

  it("plays on when only a drawing is missing", async () => {
    let arrive = () => {};
    decode = () => new Promise((resolve) => (arrive = resolve));
    const view = await open();
    fireEvent.error(view.container.querySelector("img")!);
    expect(screen.getByText("Couldn’t load this frame.")).toBeInTheDocument();
    await act(async () => arrive());
    await play(1000);
    expect(screen.queryByText("Couldn’t load this frame.")).toBeNull();
    expect(screen.queryByRole("button", { name: "Retry images" })).toBeNull();
    expect(frame()).not.toBe(15);
  });

  it("stops when the app is hidden", async () => {
    await open();
    await play(500);
    const hidden = vi
      .spyOn(document, "visibilityState", "get")
      .mockReturnValue("hidden");
    act(() => void document.dispatchEvent(new Event("visibilitychange")));
    const held = frame();
    await play(2000);
    expect(frame()).toBe(held);
    hidden.mockRestore();
  });
});

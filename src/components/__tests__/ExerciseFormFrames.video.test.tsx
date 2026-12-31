/**
 * The form guide with a video: the person sees the rep only once the video
 * is on the frame asked for, it plays itself and the guide follows, a drag
 * asks for one frame at a time, and a phone that will not play it gets the
 * drawings. jsdom plays nothing, so the video element is a small stand-in
 * for a real one: time passes while it plays, and a seek takes a moment.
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
import type { FormMotion } from "@/lib/formMotion";
import { restoreRealTimers } from "@/test/fakeTimers";

const reduced = vi.hoisted(() => ({ value: false }));
vi.mock("@/hooks/useReducedMotion", () => ({
  useReducedMotion: () => reduced.value,
}));

const FRAMES = 60;
const FPS = 20;
const SEEK_MS = 40;
const motion: FormMotion = {
  frames: FRAMES,
  fps: FPS,
  picture: { kind: "video", src: "form-art/clips/test.mp4" },
  box: { left: 0.25, top: 0, width: 0.5, height: 1 },
  beats: [30, 40, 50, 0, 10, 20],
};
/** A hold: down from the held position (0), low (15 to 25), up again by 40,
 *  and then one breath, from 60, which repeats. */
const BREATH = 30;
const hold: FormMotion = {
  ...motion,
  breath: BREATH,
  beats: [20, 30, 40, 0, 10, 15],
};
const beats = Array.from({ length: 6 }, (_, i) => ({
  t: i / 5,
  label: `Position ${i + 1}`,
  cue: `Cue ${i + 1}`,
  image: `form-frames/test/${i + 1}.webp`,
}));

/** What the stand-in video did, and how it should behave. */
let refuses = false;
let seeks: number[] = [];

const state = new WeakMap<
  HTMLVideoElement,
  { time: number; since: number | null; seeking: boolean; loaded: boolean }
>();
const of = (video: HTMLVideoElement) => {
  if (!state.has(video))
    state.set(video, { time: 0, since: null, seeking: false, loaded: false });
  return state.get(video)!;
};
const now = (video: HTMLVideoElement) => {
  const { time, since } = of(video);
  const played =
    since === null
      ? 0
      : ((performance.now() - since) / 1000) * video.playbackRate;
  return video.loop
    ? (time + played) % (FRAMES / FPS)
    : Math.min(time + played, (FRAMES + BREATH) / FPS);
};
/** A video that does not loop stops on its last frame, and says so. */
const runOut = (video: HTMLVideoElement) => {
  const { since } = of(video);
  if (video.loop || since === null) return;
  const left = (FRAMES + BREATH) / FPS - now(video);
  setTimeout(
    () => {
      if (of(video).since !== since) return;
      of(video).time = now(video);
      of(video).since = null;
      fireEvent(video, new Event("ended"));
    },
    (left / video.playbackRate) * 1000
  );
};

beforeEach(() => {
  reduced.value = false;
  refuses = false;
  seeks = [];
  vi.useFakeTimers({
    toFake: [
      "setTimeout",
      "clearTimeout",
      "requestAnimationFrame",
      "cancelAnimationFrame",
      "performance",
    ],
  });
  const media = HTMLMediaElement.prototype;
  vi.spyOn(media, "readyState", "get").mockImplementation(function (
    this: HTMLVideoElement
  ) {
    return of(this).loaded ? 4 : 0;
  });
  vi.spyOn(media, "seeking", "get").mockImplementation(function (
    this: HTMLVideoElement
  ) {
    return of(this).seeking;
  });
  vi.spyOn(media, "ended", "get").mockImplementation(function (
    this: HTMLVideoElement
  ) {
    return !this.loop && now(this) >= (FRAMES + BREATH) / FPS;
  });
  vi.spyOn(media, "currentTime", "get").mockImplementation(function (
    this: HTMLVideoElement
  ) {
    return now(this);
  });
  vi.spyOn(media, "currentTime", "set").mockImplementation(function (
    this: HTMLVideoElement,
    time: number
  ) {
    const video = of(this);
    seeks.push(Math.floor(time * FPS));
    video.time = time;
    if (video.since !== null) video.since = performance.now();
    runOut(this);
    video.seeking = true;
    setTimeout(() => {
      video.seeking = false;
      fireEvent(this, new Event("seeked"));
    }, SEEK_MS);
  });
  vi.spyOn(media, "play").mockImplementation(function (this: HTMLVideoElement) {
    if (refuses)
      return Promise.reject(new DOMException("no tap", "NotAllowedError"));
    if (this.ended) of(this).time = 0;
    of(this).since ??= performance.now();
    runOut(this);
    return Promise.resolve();
  });
  vi.spyOn(media, "pause").mockImplementation(function (
    this: HTMLVideoElement
  ) {
    of(this).time = now(this);
    of(this).since = null;
  });
});
afterEach(async () => {
  cleanup();
  await restoreRealTimers();
  vi.restoreAllMocks();
});

const play = (ms: number) =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
const video = () => document.querySelector("video")!;
const load = async () => {
  of(video()).loaded = true;
  fireEvent(video(), new Event("loadeddata"));
  await play(SEEK_MS);
};
const open = async (props = {}) => {
  const view = render(
    <ExerciseFormFrames name="Squat" beats={beats} motion={motion} {...props} />
  );
  await act(async () => {});
  return view;
};
const frame = () => Math.floor(now(video()) * FPS + 1e-6);
const clip = () => screen.queryByTestId("form-clip");
const shown = () => screen.getByRole("img");
const button = (name: string) => screen.getByRole("button", { name });

describe("form guide with a video", () => {
  it("asks for it silent and inline, the only way a phone plays one by itself", async () => {
    await open();
    expect(video()).toHaveAttribute("src", "/form-art/clips/test.mp4");
    expect(video().muted).toBe(true);
    expect(video()).toHaveAttribute("playsinline");
    expect(video()).toHaveAttribute("loop");
  });

  it("holds the first drawing until the video is on the first position", async () => {
    const view = await open();
    fireEvent.load(view.container.querySelector("img")!);
    of(video()).loaded = true;
    fireEvent(video(), new Event("loadeddata"));
    await play(SEEK_MS - 10);
    // Its own first frame is another part of the rep: never seen.
    expect(shown()).toHaveAttribute("alt", "Squat, Position 1");
    await play(10);
    expect(seeks).toEqual([30]);
    await play(200);
    expect(shown()).toBe(clip());
  });

  it("plays the rep round and round, and says which step it is on", async () => {
    const steps: number[] = [];
    await open({ onStep: (step: number) => steps.push(step) });
    await load();
    for (let i = 0; i < 60; i++) await play(100);
    expect(steps.slice(0, 8)).toEqual([0, 1, 2, 3, 4, 5, 0, 1]);
    // Two rounds of it, and it was never moved by hand.
    expect(seeks).toEqual([30]);
  });

  it("takes twice as long at the slower speed, from where it was", async () => {
    await open();
    await load();
    await play(500);
    fireEvent.click(button("Slower playback"));
    const from = frame();
    expect(from).toBeGreaterThanOrEqual(39);
    await play(1000);
    expect(frame() - from).toBeGreaterThanOrEqual(9);
    expect(frame() - from).toBeLessThanOrEqual(11);
  });

  it("pauses on the very frame it was on, and plays on from there", async () => {
    await open();
    await load();
    await play(720);
    fireEvent.click(button("Pause"));
    const held = frame();
    await play(3000);
    expect(frame()).toBe(held);
    expect(shown()).toBe(clip());
    fireEvent.click(button("Play"));
    await play(300);
    expect(frame()).toBeGreaterThan(held);
  });

  it("steps through the frames between, then rests on the drawing", async () => {
    const view = await open({ autoPlay: false });
    await load();
    fireEvent.load(view.container.querySelector("img")!);
    expect(shown()).toHaveAttribute("alt", "Squat, Position 1");
    fireEvent.click(button("Next frame"));
    await play(120);
    expect(shown()).toBe(clip());
    expect(frame()).toBeGreaterThan(30);
    expect(frame()).toBeLessThan(40);
    await play(500);
    expect(frame()).toBe(40);
    fireEvent.load(view.container.querySelector("img")!);
    expect(shown()).toHaveAttribute("alt", "Squat, Position 2");
    fireEvent.click(button("Previous frame"));
    await play(600);
    expect(frame()).toBe(30);
  });

  it("follows a finger, one frame at a time, and ends where the finger did", async () => {
    await open({ autoPlay: false });
    await load();
    seeks = [];
    const stage = screen.getByTestId("form-frames-stage");
    vi.spyOn(stage, "getBoundingClientRect").mockReturnValue({
      width: 360,
    } as DOMRect);
    const point = { pointerId: 1, isPrimary: true, clientY: 100 };
    fireEvent.pointerDown(stage, { ...point, clientX: 100 });
    // Twenty moves within one seek: 0.72 × 360 px is the whole rep.
    for (let i = 1; i <= 20; i++)
      fireEvent.pointerMove(stage, { ...point, clientX: 100 + i * 12.96 });
    fireEvent.pointerUp(stage, { ...point, clientX: 100 + 259.2 });
    await play(200);
    expect(frame()).toBe(20);
    expect(seeks).toHaveLength(2);
    expect(shown()).toBe(clip());
  });

  it("steps through the drawings when the phone will not play it", async () => {
    refuses = true;
    const view = await open();
    view.container
      .querySelectorAll("img")
      .forEach((image) => fireEvent.load(image));
    await load();
    view.container
      .querySelectorAll("img")
      .forEach((image) => fireEvent.load(image));
    await play(1200);
    expect(shown()).toHaveAttribute("alt", "Squat, Position 2");
    // Taking hold of the rep brings it back, and a tap on Play plays it:
    // no phone refuses that one.
    refuses = false;
    fireEvent.click(button("Next frame"));
    await play(SEEK_MS);
    expect(frame()).toBe(50);
    fireEvent.click(button("Play"));
    await play(200);
    expect(shown()).toBe(clip());
    expect(frame()).toBeGreaterThan(50);
  });

  it.each([false, true])(
    "retries the paused drawing on Play without a step or drag (still blocked: %s)",
    async (blocked) => {
      refuses = true;
      const view = await open();
      const drawings = () =>
        view.container
          .querySelectorAll("img")
          .forEach((image) => fireEvent.load(image));
      drawings();
      await load();
      drawings();
      await play(1200);
      expect(shown()).toHaveAttribute("alt", "Squat, Position 2");

      fireEvent.click(button("Pause"));
      await play(1500);
      expect(video().play).toHaveBeenCalledTimes(1);
      expect(shown()).toHaveAttribute("alt", "Squat, Position 2");
      expect(frame()).toBe(40);
      refuses = blocked;
      fireEvent.click(button("Play"));
      await play(200);
      expect(video().play).toHaveBeenCalledTimes(2);
      if (blocked) {
        drawings();
        expect(shown()).toHaveAttribute("alt", "Squat, Position 2");
        await play(1200);
        expect(shown()).toHaveAttribute("alt", "Squat, Position 3");
        expect(video().play).toHaveBeenCalledTimes(2);
      } else {
        expect(shown()).toBe(clip());
        expect(frame()).toBeGreaterThan(40);
        expect(frame()).toBeLessThan(50);
      }
    }
  );

  it("joins at the step on screen when it comes late", async () => {
    const view = await open();
    const drawings = () =>
      view.container
        .querySelectorAll("img")
        .forEach((image) => fireEvent.load(image));
    drawings();
    await play(4000);
    drawings();
    await play(1200);
    drawings();
    expect(shown()).toHaveAttribute("alt", "Squat, Position 2");
    seeks = [];
    await load();
    expect(seeks).toEqual([40]);
    await play(200);
    expect(shown()).toBe(clip());
  });

  it.each([
    ["does not load", () => fireEvent(video(), new Event("error"))],
    ["takes more than four seconds", () => {}],
  ])("steps through the drawings when it %s", async (_, happens) => {
    const view = await open();
    view.container
      .querySelectorAll("img")
      .forEach((image) => fireEvent.load(image));
    happens();
    await play(4000);
    view.container
      .querySelectorAll("img")
      .forEach((image) => fireEvent.load(image));
    await play(1200);
    expect(shown()).toHaveAttribute(
      "alt",
      expect.stringMatching(/Position [2-6]$/)
    );
  });

  it("stops when the guide is closed, and starts afresh when it opens again", async () => {
    const view = await open();
    await load();
    await play(500);
    view.rerender(
      <ExerciseFormFrames
        name="Squat"
        beats={beats}
        motion={motion}
        active={false}
      />
    );
    expect(document.querySelector("video")).toBeNull();
    view.rerender(
      <ExerciseFormFrames name="Squat" beats={beats} motion={motion} />
    );
    await act(async () => {});
    // A new element, so nothing of it is shown before it has loaded.
    expect(clip()).toHaveAttribute("aria-hidden", "true");
    await load();
    await play(300);
    expect(shown()).toBe(clip());
  });

  describe("of a hold", () => {
    const cue = () => screen.queryByText(/^Cue|^Pause or drag/)?.textContent;

    it("gets into it once, then breathes there for as long as it is watched", async () => {
      const steps: number[] = [];
      await open({
        motion: hold,
        compact: true,
        onStep: (step: number) => steps.push(step),
      });
      await load();
      expect(video()).not.toHaveAttribute("loop");
      await play(500);
      expect(cue()).toBe("Pause or drag to read each step.");
      for (let i = 0; i < 100; i++) {
        await play(100);
        // Never the way down, which is before the first step.
        expect(frame()).toBeGreaterThanOrEqual(20);
      }
      expect(steps).toEqual([0, 1, 2, 3]);
      // Back to the start of the breath each time, and only there.
      expect(seeks.length).toBeGreaterThan(4);
      expect(new Set(seeks.slice(1))).toEqual(new Set([FRAMES]));
      expect(shown()).toBe(clip());
      // The step stays, so its words can be read.
      expect(cue()).toBe("Cue 4");
    });

    it("comes down only when it is stepped to, and Replay gets into it again", async () => {
      await open({ motion: hold });
      await load();
      await play(4000);
      expect(button("Pause")).toBeInTheDocument();
      const breathing = frame();
      expect(breathing).toBeGreaterThan(FRAMES);
      seeks = [];
      fireEvent.click(button("Next frame"));
      await play(1000);
      // Down from the held position: not through the rest of a breath, nor in
      // one jump.
      expect(frame()).toBe(10);
      expect(Math.max(...seeks)).toBe(10);
      expect(seeks.length).toBeGreaterThan(2);
      fireEvent.click(button("Replay"));
      await play(400);
      expect(frame()).toBeGreaterThan(20);
      expect(frame()).toBeLessThan(30);
      await play(4000);
      expect(frame()).toBeGreaterThanOrEqual(FRAMES);
      fireEvent.click(button("Pause"));
      expect(button("Replay")).toBeInTheDocument();
    });

    it("starts again from the first step though a drag's last frame is still on its way", async () => {
      await open({ motion: hold, autoPlay: false });
      await load();
      const track = screen.getByTestId("form-frames-scrubber");
      fireEvent.keyDown(track, { key: "End" });
      fireEvent.click(button("Replay"));
      for (let i = 0; i < 40; i++) await play(100);
      expect(seeks).toEqual([20, 15, 20, FRAMES]);
    });

    it("goes on breathing when the speed changes just as a breath ends", async () => {
      await open({ motion: hold });
      await load();
      await play(3000);
      // The end has come, and the video has not said so yet.
      act(() => {
        of(video()).time = (FRAMES + BREATH) / FPS;
        of(video()).since = null;
      });
      seeks = [];
      fireEvent.click(button("Slower playback"));
      expect(seeks).toEqual([FRAMES]);
      await play(300);
      expect(frame()).toBeGreaterThan(FRAMES);
    });

    it("goes on breathing when the guide is opened again", async () => {
      const guide = (active: boolean) => (
        <ExerciseFormFrames
          name="Plank"
          beats={beats}
          motion={hold}
          active={active}
        />
      );
      const view = await open({ motion: hold });
      await load();
      await play(4000);
      view.rerender(guide(false));
      view.rerender(guide(true));
      await act(async () => {});
      await load();
      view.container
        .querySelectorAll("img")
        .forEach((image) => fireEvent.load(image));
      for (let i = 0; i < 20; i++) {
        await play(100);
        expect(frame()).toBeGreaterThanOrEqual(FRAMES);
      }
      expect(shown()).toBe(clip());
    });

    it("waits on its drawing when the phone will not play it", async () => {
      refuses = true;
      const view = await open({ motion: hold });
      const pass = async (ms: number) => {
        view.container
          .querySelectorAll("img")
          .forEach((image) => fireEvent.load(image));
        await play(ms);
      };
      await load();
      for (let i = 0; i < 12; i++) await pass(1200);
      expect(shown()).toHaveAttribute("alt", "Squat, Position 4");
      // A tap plays it: no phone refuses that one.
      refuses = false;
      fireEvent.click(button("Replay"));
      await pass(400);
      expect(shown()).toBe(clip());
      expect(frame()).toBeLessThan(30);
    });
  });

  it("stays on the drawings under Reduce Motion, and never asks for it", async () => {
    reduced.value = true;
    await open();
    await play(5000);
    expect(document.querySelector("video")).toBeNull();
    expect(shown()).toHaveAttribute("alt", "Squat, Position 1");
  });
});

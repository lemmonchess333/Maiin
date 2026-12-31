/**
 * The form guide's moving reps: which lifts have one, and how a place in
 * the six steps maps onto the clip and back.
 */
import { createHash } from "node:crypto";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { FORM_MOTION } from "../formMotion.data";
import { HERO_MOTION } from "../heroMotion.data";
import { getFormBeats } from "../formGuides";
import {
  FORM_CLIP_STAGE,
  beatOf,
  frameAt,
  frameAtTime,
  frameTime,
  getFormMotion,
  heldBeat,
  placeOf,
  type FormMotion,
} from "../formMotion";

// Starts at the bottom of the rep, so the round passes the clip's end.
const MOTION: FormMotion = {
  frames: 34,
  fps: 20,
  picture: { kind: "video", src: "form-art/clips/test.mp4" },
  box: { left: 0.2, top: 0, width: 0.5, height: 1 },
  beats: [18, 25, 28, 1, 9, 16],
};

/** What scripts/art/form-clip.ts wrote beside a video. */
function videoSize(src: string): [number, number] {
  const id = src.match(/([a-z0-9-]+)\.mp4$/)![1];
  const clip = JSON.parse(
    readFileSync(`docs/exercise-art/motion/${id}/clip.json`, "utf8")
  );
  const bytes = readFileSync(`public/${src}`);
  expect(clip.sha256).toBe(createHash("sha256").update(bytes).digest("hex"));
  // No sound track: a video with one would stop the person's music.
  expect(bytes.includes("mp4a")).toBe(false);
  expect(bytes.includes("soun")).toBe(false);
  return [clip.width, clip.height];
}

/** Lifts whose one rep is a chain of movements, and how long the chain may
 *  take. Hurried into four seconds they could not be followed. */
const LONG_REPS: Readonly<Record<string, number>> = {
  "man-maker": 5,
  "muscle-ups": 5,
  "sled-push-pull": 7,
  "turkish-get-up": 7,
  "zottman-curl": 6,
};

/** Holds: the figure breathes at the pace of a calm breath, twice while the
 *  six steps pass or, in one that is got into first, for as long as it is
 *  watched. */
const HOLD_SECONDS = 9;
const HOLDS: ReadonlySet<string> = new Set([
  "l-sit",
  "plank",
  "side-plank",
  "superman-hold",
  "weighted-plank",
]);
/** The holds that begin somewhere else, and the step each is held on. */
const HELD_ON: Readonly<Record<string, string>> = {
  "l-sit": "Hold",
  plank: "Hold and breathe",
  "superman-hold": "Hold",
};

describe("form motion", () => {
  it.each(Object.keys(FORM_MOTION))(
    "%s: six steps once round a clip that ships, over its drawings",
    (id) => {
      const motion = getFormMotion(id)!;
      const { beats, box, frames, picture } = motion;
      const { src } = picture.kind === "sheet" ? picture.sheet : picture;
      expect(existsSync(`public/${src}`)).toBe(true);
      expect(getFormBeats(id)).toHaveLength(6);
      expect(new Set(beats).size).toBe(6);
      const round = beats.reduce(
        (sum, beat, i) => sum + ((beats[(i + 1) % 6] - beat + frames) % frames),
        0
      );
      expect(round).toBe(frames);
      expect(box.width).toBeGreaterThan(0.2);
      expect(box.height).toBeGreaterThan(0.2);
      const [width, height] =
        picture.kind === "sheet"
          ? [picture.sheet.frameWidth, picture.sheet.frameHeight]
          : videoSize(src);
      expect(box.width / box.height).toBeCloseTo(width / height, 1);
      // A controlled rep, whichever way it is kept.
      expect(frames / motion.fps).toBeGreaterThan(3);
      expect(frames / motion.fps).toBeLessThan(
        HOLDS.has(id) ? HOLD_SECONDS : (LONG_REPS[id] ?? 4)
      );
    }
  );

  it("gets into a hold once and stays there", () => {
    // A hold that went round and round would look like reps of getting up.
    const breathing = Object.keys(FORM_MOTION).filter(
      (id) => getFormMotion(id)!.breath
    );
    expect(breathing.sort()).toEqual(Object.keys(HELD_ON).sort());
    for (const id of breathing) {
      const motion = getFormMotion(id)!;
      const step = heldBeat(motion)!;
      expect(getFormBeats(id)![step].label).toBe(HELD_ON[id]);
      // In and out, at the pace of a calm breath.
      expect(motion.breath! / motion.fps).toBeCloseTo(4.2);
      const clip = JSON.parse(
        readFileSync(`docs/exercise-art/motion/${id}/clip.json`, "utf8")
      );
      expect(clip.frames).toBe(motion.frames + motion.breath!);
      expect(clip.breath).toBe(motion.breath);
    }
    expect(heldBeat(getFormMotion("side-plank"))).toBeNull();
    expect(heldBeat(null)).toBeNull();
  });

  it("counts every frame of a hold's breath as the held step", () => {
    const hold = { ...MOTION, breath: 40, beats: [12, 18, 28, 0, 5, 8] };
    for (const frame of [0, 34, 50, 73]) {
      expect(placeOf(hold, frame)).toBe(3);
      expect(beatOf(hold, frame)).toBe(3);
      expect(frameAtTime(hold, frameTime(hold, frame))).toBe(frame);
    }
    // Its end is the end of a breath, not the way down.
    expect(frameAtTime(hold, 74 / 20)).toBe(73);
    expect(beatOf(hold, 5)).toBe(4);
  });

  it("plays the deadlift from behind, as its drawings are", () => {
    // Its flipbook, which Home and the Lock Screen use, is from the front.
    expect(HERO_MOTION["form-art/deadlift.webp"]).toBeDefined();
    expect(getFormMotion("deadlift")!.picture.kind).toBe("video");
    // An exercise someone made has no drawings, and nothing to play.
    expect(getFormMotion("one-of-my-own")).toBeNull();
  });

  it("hands back the same object each time, so a player never restarts", () => {
    expect(getFormMotion("squat")).toBe(getFormMotion("squat"));
  });

  it("shows each step's own frame, and the way between them", () => {
    MOTION.beats.forEach((frame, step) => {
      expect(frameAt(MOTION, step)).toBe(frame);
      expect(placeOf(MOTION, frame)).toBe(step);
      expect(beatOf(MOTION, frame)).toBe(step);
    });
    // Step 3 to step 4 goes over the clip's end: 28 … 33, 0, 1.
    expect(frameAt(MOTION, 2.5)).toBe(32);
    expect(placeOf(MOTION, 0)).toBeCloseTo(2 + 6 / 7);
    expect(beatOf(MOTION, 0)).toBe(3);
    // Past the last step it heads back to the first.
    expect(beatOf(MOTION, 17)).toBe(0);
  });

  it("ships no video the guide does not play", () => {
    const played = Object.values(FORM_MOTION).flatMap(({ video }) =>
      video ? [video.src.replace("form-art/clips/", "")] : []
    );
    expect(readdirSync("public/form-art/clips").sort()).toEqual(played.sort());
  });

  it("finds each frame of a video by its time, and its time by the frame", () => {
    for (let frame = 0; frame < MOTION.frames; frame++)
      expect(frameAtTime(MOTION, frameTime(MOTION, frame))).toBe(frame);
    // Right on a frame's first moment, and at the very end.
    expect(frameAtTime(MOTION, 7 / 20)).toBe(7);
    expect(frameAtTime(MOTION, 34 / 20)).toBe(0);
  });

  it("draws the videos on the stage's own colour, in both themes", () => {
    // Changing `--stage` means making every video again, or each one shows
    // as a box on it.
    const css = readFileSync("src/index.css", "utf8");
    const stages = [...css.matchAll(/^\s*--stage: (\d+) (\d+)% (\d+)%;/gm)];
    expect(stages.length).toBeGreaterThanOrEqual(2);
    for (const [, h, s, l] of stages) {
      const [hue, sat, light] = [Number(h), Number(s) / 100, Number(l) / 100];
      const channel = (n: number) => {
        const k = (n + hue / 30) % 12;
        const a = sat * Math.min(light, 1 - light);
        return Math.round(
          255 * (light - a * Math.max(-1, Math.min(k - 3, 9 - k, 1)))
        );
      };
      expect([channel(0), channel(8), channel(4)]).toEqual([
        ...FORM_CLIP_STAGE,
      ]);
    }
  });
});

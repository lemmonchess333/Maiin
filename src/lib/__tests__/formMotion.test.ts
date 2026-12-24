/**
 * The form guide's moving reps: which lifts have one, and how a place in
 * the six steps maps onto the clip and back.
 */
import { existsSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { FORM_MOTION } from "../formMotion.data";
import { HERO_MOTION } from "../heroMotion.data";
import { getFormBeats } from "../formGuides";
import {
  beatOf,
  frameAt,
  getFormMotion,
  placeOf,
  type FormMotion,
} from "../formMotion";

const SHEET = {
  src: "form-art/motion/test.webp",
  still: "form-art/test.webp",
  frames: 34,
  fps: 12,
  frameWidth: 240,
  frameHeight: 480,
  cols: 6,
  sha256: "",
};
// Starts at the bottom of the rep, so the round passes the clip's end.
const MOTION: FormMotion = {
  sheet: SHEET,
  box: { left: 0.2, top: 0, width: 0.5, height: 1 },
  beats: [18, 25, 28, 1, 9, 16],
};

describe("form motion", () => {
  it.each(Object.keys(FORM_MOTION))(
    "%s: six steps once round a clip that ships, over its drawings",
    (id) => {
      const motion = getFormMotion(id)!;
      const { beats, box, sheet } = motion;
      expect(existsSync(`public/${sheet.src}`)).toBe(true);
      expect(getFormBeats(id)).toHaveLength(6);
      expect(new Set(beats).size).toBe(6);
      const round = beats.reduce(
        (sum, beat, i) =>
          sum + ((beats[(i + 1) % 6] - beat + sheet.frames) % sheet.frames),
        0
      );
      expect(round).toBe(sheet.frames);
      expect(box.width).toBeGreaterThan(0.2);
      expect(box.height).toBeGreaterThan(0.2);
      expect(box.width / box.height).toBeCloseTo(
        sheet.frameWidth / sheet.frameHeight,
        1
      );
    }
  );

  it("keeps the deadlift on its drawings: its clip is from the front", () => {
    expect(HERO_MOTION["form-art/deadlift.webp"]).toBeDefined();
    expect(getFormMotion("deadlift")).toBeNull();
    expect(getFormMotion("plank")).toBeNull();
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
});

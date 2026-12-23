import { FORM_MOTION, type FormMotionFit } from "./formMotion.data";
import { heroMotionFor, type HeroMotionSheet } from "./heroMotion";

/** A lift's rep as a flipbook, fitted to its form guide's six drawings. */
export interface FormMotion extends FormMotionFit {
  sheet: HeroMotionSheet;
}

/** A rep in the form guide takes about 3.4 seconds, a controlled one: Home
 *  plays the same flipbook a little faster. "Slower" halves it. */
export const FORM_MOTION_FPS = 10;

/** The moving rep for a lift, or null where the guide steps through its
 *  drawings: no flipbook yet, or one that shows another angle or range
 *  (KEEPS_FRAMES in scripts/art/form-motion.ts). */
export function getFormMotion(exerciseId: string): FormMotion | null {
  return MOTIONS.get(exerciseId) ?? null;
}

const MOTIONS = new Map<string, FormMotion>(
  Object.entries(FORM_MOTION).flatMap(([id, fit]) => {
    const sheet = heroMotionFor(`form-art/${id}.webp`);
    return sheet ? [[id, { ...fit, sheet }] as const] : [];
  })
);

const wrap = (value: number, size: number) => ((value % size) + size) % size;

/** The frame shown at a place in the rep, where 0 is the first position,
 *  1 the second and 2.5 half way from the third to the fourth. */
export function frameAt(motion: FormMotion, place: number): number {
  const { beats, sheet } = motion;
  const from = Math.floor(place);
  const start = beats[wrap(from, beats.length)];
  const end = beats[wrap(from + 1, beats.length)];
  const between = wrap(end - start, sheet.frames);
  return wrap(Math.round(start + (place - from) * between), sheet.frames);
}

/** The place in the rep a frame shows: `frameAt` the other way round. */
export function placeOf(motion: FormMotion, frame: number): number {
  const { beats, sheet } = motion;
  for (let beat = 0; beat < beats.length; beat++) {
    const next = beats[(beat + 1) % beats.length];
    const between = wrap(next - beats[beat], sheet.frames);
    const past = wrap(frame - beats[beat], sheet.frames);
    if (past < between) return beat + past / between;
  }
  return 0;
}

/** Which of the guide's positions a frame is nearest. */
export function beatOf(motion: FormMotion, frame: number): number {
  return Math.round(placeOf(motion, frame)) % motion.beats.length;
}

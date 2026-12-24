import { FORM_MOTION, type FormMotionFit } from "./formMotion.data";
import { heroMotionFor, type HeroMotionSheet } from "./heroMotion";

/** A lift's rep in motion, fitted to its form guide's six drawings. */
export interface FormMotion extends FormMotionFit {
  /** Pictures in one round of the rep. */
  frames: number;
  /** Pictures a second at the normal speed. "Slower" halves it. */
  fps: number;
  /** A small video (scripts/art/form-clip.ts), or for the lifts made
   *  first, before 24 December 2026, a flipbook in one image. */
  picture:
    { kind: "video"; src: string } | { kind: "sheet"; sheet: HeroMotionSheet };
}

/** A flipbook's rep takes about 3.4 seconds, a controlled one: it was
 *  packed to play a little faster. A video carries its own speed, chosen
 *  for the same length of rep. */
export const FORM_SHEET_FPS = 10;

/** The guide's stage (`--stage` in index.css, the same in both themes),
 *  which every video is drawn on: a video is laid over the stage as it is,
 *  with no blend mode, so its backdrop has to be the stage's own colour. */
export const FORM_CLIP_STAGE = [17, 17, 19] as const;

/** The moving rep for a lift, or null where the guide steps through its
 *  drawings: none made yet, or one that shows another angle or range
 *  (KEEPS_FRAMES in scripts/art/form-motion.ts). */
export function getFormMotion(exerciseId: string): FormMotion | null {
  return MOTIONS.get(exerciseId) ?? null;
}

function motionOf(id: string, fit: FormMotionFit): FormMotion | null {
  if (fit.video) {
    const { src, frames, fps } = fit.video;
    return { ...fit, frames, fps, picture: { kind: "video", src } };
  }
  const sheet = heroMotionFor(`form-art/${id}.webp`);
  return (
    sheet && {
      ...fit,
      frames: sheet.frames,
      fps: FORM_SHEET_FPS,
      picture: { kind: "sheet", sheet },
    }
  );
}

const MOTIONS = new Map<string, FormMotion>(
  Object.entries(FORM_MOTION).flatMap(([id, fit]) => {
    const motion = motionOf(id, fit);
    return motion ? [[id, motion] as const] : [];
  })
);

const wrap = (value: number, size: number) => ((value % size) + size) % size;

/** The frame shown at a place in the rep, where 0 is the first position,
 *  1 the second and 2.5 half way from the third to the fourth. */
export function frameAt(motion: FormMotion, place: number): number {
  const { beats, frames } = motion;
  const from = Math.floor(place);
  const start = beats[wrap(from, beats.length)];
  const end = beats[wrap(from + 1, beats.length)];
  const between = wrap(end - start, frames);
  return wrap(Math.round(start + (place - from) * between), frames);
}

/** The place in the rep a frame shows: `frameAt` the other way round. */
export function placeOf(motion: FormMotion, frame: number): number {
  const { beats, frames } = motion;
  for (let beat = 0; beat < beats.length; beat++) {
    const next = beats[(beat + 1) % beats.length];
    const between = wrap(next - beats[beat], frames);
    const past = wrap(frame - beats[beat], frames);
    if (past < between) return beat + past / between;
  }
  return 0;
}

/** Which of the guide's positions a frame is nearest. */
export function beatOf(motion: FormMotion, frame: number): number {
  return Math.round(placeOf(motion, frame)) % motion.beats.length;
}

/** The moment in a video that shows a frame: its middle, so rounding never
 *  lands on the frame beside it. */
export const frameTime = (motion: FormMotion, frame: number): number =>
  (frame + 0.5) / motion.fps;

/** The frame a video shows at a moment. */
export const frameAtTime = (motion: FormMotion, seconds: number): number =>
  wrap(Math.floor(seconds * motion.fps + 1e-6), motion.frames);

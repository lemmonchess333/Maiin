import { FORM_MOTION, type FormMotionFit } from "./formMotion.data";
import { heroMotionFor, type HeroMotionSheet } from "./heroMotion";

/** A lift's rep in motion, fitted to its form guide's six drawings. */
export interface FormMotion extends FormMotionFit {
  /** Pictures in one round of the rep. */
  frames: number;
  /** For a hold: the pictures of one breath, after the round. The round
   *  begins (frame 0) and ends in the held position, and the breath repeats
   *  there: going round again would make reps of a hold. */
  breath?: number;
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
 *  drawings, because it has none. */
export function getFormMotion(exerciseId: string): FormMotion | null {
  return MOTIONS.get(exerciseId) ?? null;
}

function motionOf(id: string, fit: FormMotionFit): FormMotion | null {
  if (fit.video) {
    const { src, ...clip } = fit.video;
    return { ...fit, ...clip, picture: { kind: "video", src } };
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

/** A frame's place in the round: a breath is taken in the held position,
 *  where the round begins. */
export const inRound = (motion: FormMotion, frame: number): number =>
  frame < motion.frames ? frame : 0;

/** The place in the rep a frame shows: `frameAt` the other way round. */
export function placeOf(motion: FormMotion, frame: number): number {
  const { beats, frames } = motion;
  const at = inRound(motion, frame);
  for (let beat = 0; beat < beats.length; beat++) {
    const next = beats[(beat + 1) % beats.length];
    const between = wrap(next - beats[beat], frames);
    const past = wrap(at - beats[beat], frames);
    if (past < between) return beat + past / between;
  }
  return 0;
}

/** Which of the guide's positions a frame is nearest. */
export function beatOf(motion: FormMotion, frame: number): number {
  return Math.round(placeOf(motion, frame)) % motion.beats.length;
}

/** The position a hold is held in, or null for a lift that repeats. */
export const heldBeat = (motion: FormMotion | null): number | null =>
  motion?.breath ? beatOf(motion, 0) : null;

/** The moment in a video that shows a frame: its middle, so rounding never
 *  lands on the frame beside it. */
export const frameTime = (motion: FormMotion, frame: number): number =>
  (frame + 0.5) / motion.fps;

/** The frame a video shows at a moment. A rep's end is its start again; a
 *  hold's is the last picture of its breath. */
export function frameAtTime(motion: FormMotion, seconds: number): number {
  const { frames, breath, fps } = motion;
  const frame = Math.floor(seconds * fps + 1e-6);
  return breath ? Math.min(frame, frames + breath - 1) : wrap(frame, frames);
}

import { useCallback, useEffect, useRef, useState } from "react";
import {
  beatOf,
  frameAt,
  inRound,
  placeOf,
  type FormMotion,
} from "@/lib/formMotion";
import { sheetPosition } from "@/lib/heroMotion";
import { useClipVideo } from "@/hooks/useClipVideo";
import { useOnScreen } from "@/hooks/useOnScreen";
import { useSheetLoad } from "@/hooks/useSheetLoad";

/** Previous and Next play the few frames between two steps, so a step
 *  shows the movement that leads to it: at this pace a whole rep would
 *  take 1.4 seconds. */
const STEP_REP_MS = 1400;

interface Options {
  /** Null for a lift that steps through its drawings. */
  motion: FormMotion | null;
  /** Where a flipbook's image is, for a lift whose rep is one. */
  sheetUrl: string | null;
  /** Load it: the guide is open. */
  open: boolean;
  /** The rep is playing. */
  playing: boolean;
  slow: boolean;
  /** The position the guide is on. */
  beat: number;
  /** The position now nearest changed while the rep played by itself. */
  onBeat: (beat: number) => void;
}

/**
 * The form guide's moving rep. It holds one place in the clip, whatever
 * moved it there: playing, a step, or a finger dragging through the rep.
 * On one of the six positions it rests, and the guide shows the drawing
 * itself, sharper than the clip and the picture its words are about.
 */
export function useFormClip({
  motion,
  sheetUrl,
  open,
  playing,
  slow,
  beat,
  onBeat,
}: Options) {
  const ref = useRef<HTMLDivElement>(null);
  const sheet = motion?.picture.kind === "sheet" ? motion.picture.sheet : null;
  const load = useSheetLoad(sheetUrl, open && sheet !== null);
  const frame = useRef(motion ? motion.beats[beat] : 0);
  const video = useClipVideo(motion, open, frame);
  const ready = sheet ? load === "ready" : video.ready;
  const seen = useOnScreen(ref, ready);
  // While the guide steps through its drawings the clip keeps up with it, so
  // one that comes late joins at the step on screen.
  useEffect(() => {
    if (motion && !ready) frame.current = motion.beats[beat];
  }, [motion, ready, beat]);
  // Which rest on a position this is, counted from 1, and below 0 between
  // two: each rest draws its picture afresh and waits for it to load, with
  // the clip still showing.
  const [rest, setRest] = useState(1);
  const beginRest = useCallback(
    () => setRest((now) => (now > 0 ? now : 1 - now)),
    []
  );
  const endRest = useCallback(
    () => setRest((now) => (now > 0 ? -now : now)),
    []
  );
  const [step, setStep] = useState<{ frames: number } | null>(null);
  const report = useRef(onBeat);
  useEffect(() => {
    report.current = onBeat;
  }, [onBeat]);

  const { show: showVideo, play: playVideo, frame: videoFrame } = video;
  const show = useCallback(
    (next: number) => {
      if (!motion) return;
      const { frames } = motion;
      frame.current = ((next % frames) + frames) % frames;
      if (!sheet) showVideo();
      else if (ref.current)
        ref.current.style.backgroundPosition = sheetPosition(
          sheet,
          frame.current
        );
    },
    [motion, sheet, showVideo]
  );

  // A flipbook's layer mounts once it has loaded, on whatever frame it was
  // left. A video is ready only when it is already on its frame.
  useEffect(() => {
    if (ready && sheet) show(frame.current);
  }, [ready, sheet, show]);

  const moving = ready && playing && seen;
  // A video plays itself: this follows it, to say which step it is on.
  useEffect(() => {
    if (!motion || sheet || !moving || step) return;
    let request = 0;
    // In the hold already: breathe there, or it would play coming down.
    if (motion.breath && frame.current === 0) {
      frame.current = motion.frames;
      showVideo();
    }
    const from = frame.current;
    const stop = playVideo(slow ? 0.5 : 1);
    const tick = () => {
      const now = videoFrame();
      if (now !== frame.current) {
        const before = beatOf(motion, frame.current);
        frame.current = now;
        if (now !== from) endRest();
        const beat = beatOf(motion, now);
        if (beat !== before) report.current(beat);
      }
      request = window.requestAnimationFrame(tick);
    };
    request = window.requestAnimationFrame(tick);
    return () => {
      window.cancelAnimationFrame(request);
      stop();
    };
  }, [
    motion,
    sheet,
    moving,
    step,
    slow,
    showVideo,
    playVideo,
    videoFrame,
    endRest,
  ]);

  // A flipbook is moved frame by frame, and so is a step in either.
  useEffect(() => {
    if (!motion || !ready || !(step || (moving && sheet))) return;
    let request = 0;
    let last: number | null = null;
    let carry = 0;
    let left = step ? Math.abs(step.frames) : Infinity;
    const direction = step && step.frames < 0 ? -1 : 1;
    const wait = step
      ? STEP_REP_MS / motion.frames
      : 1000 / (slow ? motion.fps / 2 : motion.fps);
    const tick = (now: number) => {
      if (last !== null) carry += now - last;
      last = now;
      if (carry >= wait && left > 0) {
        const due = Math.min(left, Math.floor(carry / wait));
        carry -= due * wait;
        left -= due;
        const before = beatOf(motion, frame.current);
        show(frame.current + due * direction);
        if (step) {
          if (left === 0) {
            setStep(null);
            beginRest();
            return;
          }
        } else {
          endRest();
          const beat = beatOf(motion, frame.current);
          if (beat !== before) report.current(beat);
        }
      }
      request = window.requestAnimationFrame(tick);
    };
    request = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(request);
  }, [motion, sheet, ready, moving, step, slow, show, beginRest, endRest]);

  /** Rest on a position at once. */
  const restOn = (beat: number) => {
    if (!motion) return;
    setStep(null);
    beginRest();
    show(motion.beats[beat]);
  };

  /** Move to the position before or after, through the frames between. */
  const stepTo = (beat: number, direction: 1 | -1) => {
    if (!motion) return;
    if (!ready || !seen) return restOn(beat);
    const { frames } = motion;
    frame.current = inRound(motion, frame.current);
    const gap = (motion.beats[beat] - frame.current) * direction;
    const between = ((gap % frames) + frames) % frames;
    if (between === 0) return restOn(beat);
    endRest();
    setStep({ frames: between * direction });
  };

  /** Follow a finger: `place` counts positions, with the way between. */
  const dragTo = (place: number): number => {
    if (!motion) return 0;
    setStep(null);
    endRest();
    show(frameAt(motion, place));
    return beatOf(motion, frame.current);
  };

  return {
    ref,
    /** The video to draw, for a lift whose rep is one. */
    video: { ref: video.ref, src: video.src },
    /** The clip did not load or will not play, so the guide steps through
     *  its drawings. */
    failed: sheet ? load === "failed" : video.failed,
    ready,
    moving,
    /** This rest on a position, or null between two of them. */
    rest: ready && rest < 0 ? null : Math.abs(rest),
    restOn,
    stepTo,
    dragTo,
    place: () => (motion ? placeOf(motion, frame.current) : 0),
  };
}

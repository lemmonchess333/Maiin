import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type RefObject,
} from "react";

export type PlayPhase =
  /** The finished state: what the server sends, and what the part ends on. */
  | "done"
  /** Reset and waiting, while no one can see it. */
  | "ready"
  | "playing";

export interface PlayOnce {
  phase: PlayPhase;
  /** How many of `beats` have passed: all of them when done, none when
   *  ready. Draw from this and the part can be read at any moment. */
  beat: number;
  /** The part has played, so "Play again" (`PlayAgain`) may be offered. */
  played: boolean;
  replay: () => void;
  /** Ends the playing where it stands: the visitor has taken over. */
  stop: () => void;
}

function motionAllowed(): boolean {
  return (
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: no-preference)").matches
  );
}

/**
 * A live part that plays once, when half of it is on screen, and rests on
 * its finished state (docs/website/design.md, "Motion").
 *
 * The finished state is what the page's HTML holds, so it reads complete
 * with no script, with Reduce Motion, and before the script has run. The
 * part is put back to its start only while it is wholly off screen below,
 * so nothing a visitor can see jumps back. `beats` are the moments, in
 * milliseconds, at which something in it changes; `duration` is when it
 * is done.
 */
export function usePlayOnce(
  ref: RefObject<Element | null>,
  {
    duration,
    beats = NO_BEATS,
  }: { duration: number; beats?: readonly number[] }
): PlayOnce {
  const [phase, setPhase] = useState<PlayPhase>("done");
  const [beat, setBeat] = useState(beats.length);
  const [played, setPlayed] = useState(false);
  const timers = useRef<number[]>([]);
  // A list written at the call site is a new one each render; its moments
  // are what matter.
  const moments = beats.join();

  const clear = useCallback(() => {
    for (const timer of timers.current) window.clearTimeout(timer);
    timers.current = [];
  }, []);

  const finish = useCallback(
    (beat: number) => {
      clear();
      setPhase("done");
      setBeat(beat);
      setPlayed(true);
    },
    [clear]
  );

  const play = useCallback(() => {
    clear();
    const at = moments === "" ? [] : moments.split(",").map(Number);
    setPhase("playing");
    setBeat(0);
    timers.current = [
      ...at.map((ms, i) => window.setTimeout(() => setBeat(i + 1), ms)),
      window.setTimeout(() => finish(at.length), duration),
    ];
  }, [clear, duration, finish, moments]);

  useEffect(() => {
    const el = ref.current;
    if (!el || typeof IntersectionObserver === "undefined" || !motionAllowed())
      return;
    let waiting = false;
    const watch = new IntersectionObserver(
      ([entry]) => {
        if (!waiting) {
          const below = entry.boundingClientRect.top > window.innerHeight;
          if (entry.isIntersecting || !below) return;
          waiting = true;
          setPhase("ready");
          setBeat(0);
        } else if (
          // Half of it, or as much of a part taller than the window as
          // the window can show.
          entry.intersectionRatio >= 0.5 ||
          entry.intersectionRect.height >= window.innerHeight * 0.5
        ) {
          watch.disconnect();
          play();
        }
      },
      { threshold: [0, 0.1, 0.2, 0.3, 0.4, 0.5] }
    );
    watch.observe(el);
    return () => {
      watch.disconnect();
      clear();
    };
  }, [ref, play, clear]);

  return {
    phase,
    beat,
    played,
    replay: play,
    stop: useCallback(() => finish(beat), [finish, beat]),
  };
}

const NO_BEATS: readonly number[] = [];

import { useCallback, useMemo, useState, type RefObject } from "react";
import { usePlayOnce } from "@/website/parts/usePlayOnce";

export interface SetLog {
  sets: number;
  /** How many of them are ticked. */
  logged: number;
  /** Counts each repetition of the picture beside the log: a change is the
   *  figure's cue to do one more (`LiftFigure`). */
  rep: number;
  /** The visitor has pressed something, so a change may be read out. */
  taken: boolean;
  /** Ticks the next set. Pressed while the part plays, it takes over. */
  log: () => void;
  restart: () => void;
}

/** One set of the playing: the figure lifts, then the row ticks. */
const REP_MS = 1100;
const FIRST_MS = 500;
const SET_MS = 2400;
const REST_MS = 300;
/** What is left of five seconds for the sets between the first and last. */
const ROOM_MS = 5000 - FIRST_MS - REP_MS - REST_MS;

/**
 * A workout's log that starts itself (`SetLogger`). Once half in view it
 * does every set but the last, about 5 seconds, and leaves that one to the
 * visitor. All sets are ticked in the page's HTML and with Reduce Motion.
 */
export function useSetLog(
  ref: RefObject<Element | null>,
  sets: number
): SetLog {
  const beats = useMemo(() => {
    // Under five seconds however many sets there are, so it needs no way
    // to be stopped (WCAG 2.2.2).
    const each = Math.min(SET_MS, ROOM_MS / Math.max(1, sets - 2));
    return Array.from({ length: Math.max(0, sets - 1) }, (_, i) => [
      FIRST_MS + i * each,
      FIRST_MS + i * each + REP_MS,
    ]).flat();
  }, [sets]);
  const { phase, beat, played, stop } = usePlayOnce(ref, {
    beats,
    duration: (beats.at(-1) ?? 0) + REST_MS,
  });
  const [own, setOwn] = useState<number | null>(null);
  const [presses, setPresses] = useState(0);

  const untouched = phase === "done" && !played;
  const logged = own ?? (untouched ? sets : Math.floor(beat / 2));

  return {
    sets,
    logged,
    rep: presses + (untouched ? 0 : Math.ceil(beat / 2)),
    taken: own !== null,
    log: useCallback(() => {
      stop();
      setOwn(Math.min(sets, logged + 1));
      setPresses((n) => n + 1);
    }, [stop, sets, logged]),
    restart: useCallback(() => {
      stop();
      setOwn(0);
    }, [stop]),
  };
}

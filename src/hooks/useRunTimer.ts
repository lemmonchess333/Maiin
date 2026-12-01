import { useState, useRef, useCallback, useEffect } from "react";
import { formatClock } from "@/utils/formatters";

export function useRunTimer() {
  const [elapsed, setElapsed] = useState(0);
  const [isRunning, setIsRunning] = useState(false);
  const intervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const startTimeRef = useRef(0);
  const accumulatedRef = useRef(0);
  /* `isRunning`, readable inside the stable callbacks below. The timer has
     two states and each of `pause` and `resume` is legal from one of them:
     a pause while paused would bank the time since the last start a second
     time, and a resume while running would drop the time not yet banked.
     Both are refused here, so no caller has to check first. */
  const runningRef = useRef(false);

  /**
   * Start the clock, from `at` (epoch ms) when the instant it starts on has
   * already passed, as a GPS run's first good fix has by the time the page
   * acts on it (Run25 call 2). Never from later than now. A no-op while
   * running: starting again would drop the time not yet banked.
   */
  const start = useCallback((at?: number) => {
    if (runningRef.current) return;
    const now = Date.now();
    startTimeRef.current =
      typeof at === "number" && Number.isFinite(at) ? Math.min(at, now) : now;
    runningRef.current = true;
    setIsRunning(true);
  }, []);
  /* A pause draws the time it banked. Auto-pause stops the clock from a
     GPS point, which the phone's background watcher delivers with the
     screen locked while the interval below is held back, so the second
     last ticked can be minutes behind (audit H1). */
  const pause = useCallback(() => {
    if (!runningRef.current) return;
    accumulatedRef.current += (Date.now() - startTimeRef.current) / 1000;
    runningRef.current = false;
    setElapsed(Math.floor(accumulatedRef.current));
    setIsRunning(false);
  }, []);
  const resume = useCallback(() => {
    if (runningRef.current) return;
    startTimeRef.current = Date.now();
    runningRef.current = true;
    setIsRunning(true);
  }, []);
  const reset = useCallback(() => {
    accumulatedRef.current = 0;
    startTimeRef.current = 0;
    runningRef.current = false;
    setElapsed(0);
    setIsRunning(false);
  }, []);

  /**
   * Phase B3: rehydrate the timer from a persisted snapshot.
   * Sets the internal refs in a single synchronous block so the
   * next render reads consistent state. Caller chooses whether to
   * leave the timer running (active) or paused — pass `isRunning`
   * accordingly.
   *
   * `accumulatedSeconds` is what `accumulatedRef` held at write
   * time. `startedAt` is the original run-start epoch — kept around
   * so the timer's elapsed math (`accumulatedRef + (Date.now() -
   * startTimeRef) / 1000`) stays continuous from where it left off.
   *
   * When `isRunning` is true, we set `startTimeRef.current` to
   * `Date.now()` (not the original startedAt) so the running
   * portion of the elapsed only counts post-rehydrate seconds —
   * the gap between last-write and now is correctly absorbed
   * into accumulatedRef by the write-cadence semantics.
   */
  const rehydrate = useCallback(
    (args: { accumulatedSeconds: number; isRunning: boolean }) => {
      accumulatedRef.current = args.accumulatedSeconds;
      startTimeRef.current = Date.now();
      runningRef.current = args.isRunning;
      setElapsed(Math.floor(args.accumulatedSeconds));
      setIsRunning(args.isRunning);
    },
    []
  );

  /**
   * The run's seconds as the clock stands now, not rounded: the time
   * banked, and while running the time since the last start. Read from
   * the refs, never from `isRunning`, which is the last render's: read
   * straight after a pause, the state still said running and counted the
   * time since the start a second time. Run.tsx snapshots the timer with
   * it (Phase B3) and reads the run's whole seconds from it wherever
   * `elapsed`, the second last drawn, could be behind.
   */
  const getAccumulatedSeconds = useCallback(() => {
    if (runningRef.current) {
      return (
        accumulatedRef.current + (Date.now() - startTimeRef.current) / 1000
      );
    }
    return accumulatedRef.current;
  }, []);

  /** Draw the clock as it stands now, running or paused (call after the
   *  page becomes visible: the interval was throttled meanwhile). */
  const recalcNow = useCallback(() => {
    setElapsed(Math.floor(getAccumulatedSeconds()));
  }, [getAccumulatedSeconds]);

  useEffect(() => {
    if (isRunning) {
      intervalRef.current = setInterval(() => {
        setElapsed(
          Math.floor(
            accumulatedRef.current + (Date.now() - startTimeRef.current) / 1000
          )
        );
      }, 1000);
    } else if (intervalRef.current) clearInterval(intervalRef.current);
    return () => {
      if (intervalRef.current) clearInterval(intervalRef.current);
    };
  }, [isRunning]);

  const formatTime = useCallback(
    (secs: number): string => formatClock(secs),
    []
  );

  return {
    elapsed,
    isRunning,
    start,
    pause,
    resume,
    reset,
    rehydrate,
    recalcNow,
    formatTime,
    getAccumulatedSeconds,
  };
}

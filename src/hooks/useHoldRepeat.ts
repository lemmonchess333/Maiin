import { useCallback, useEffect, useRef, type PointerEvent } from "react";

const HOLD_INITIAL_DELAY_MS = 350;
const HOLD_REPEAT_MS = 120;
const HOLD_FAST_MS = 65;
const HOLD_FAST_AFTER_TICKS = 6;

/**
 * Press-and-hold repeat with gentle two-stage acceleration (350 ms initial
 * hold → 120 ms repeat → 65 ms after 6 steps). Preserves standard single-tap
 * and keyboard Enter/Space `onClick` while suppressing the trailing click
 * after a hold already stepped.
 *
 * Shared by workout `LoadStepper` and nutrition `EditServingsSheet` steppers.
 */
export function useHoldRepeat(onStep: () => void, enabled: boolean) {
  const stepRef = useRef(onStep);
  const enabledRef = useRef(enabled);
  const timerRef = useRef<number | null>(null);
  const didRepeatRef = useRef(false);
  const ticksRef = useRef(0);

  const stop = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  useEffect(() => {
    stepRef.current = onStep;
    enabledRef.current = enabled;
    if (!enabled) stop();
  }, [onStep, enabled, stop]);

  useEffect(() => stop, [stop]);

  const onPointerDown = useCallback(
    (e: PointerEvent<HTMLButtonElement>) => {
      if (!enabledRef.current) return;
      if (e.pointerType === "mouse" && e.button !== 0) return;
      didRepeatRef.current = false;
      ticksRef.current = 0;
      stop();

      const queue = (delayMs: number) => {
        timerRef.current = window.setTimeout(() => {
          timerRef.current = null;
          if (!enabledRef.current) return;
          didRepeatRef.current = true;
          ticksRef.current += 1;
          stepRef.current();
          queue(
            ticksRef.current >= HOLD_FAST_AFTER_TICKS
              ? HOLD_FAST_MS
              : HOLD_REPEAT_MS
          );
        }, delayMs);
      };

      queue(HOLD_INITIAL_DELAY_MS);
    },
    [stop]
  );

  const onClick = useCallback(() => {
    stop();
    if (didRepeatRef.current) {
      didRepeatRef.current = false;
      return;
    }
    if (enabledRef.current) stepRef.current();
  }, [stop]);

  return {
    onPointerDown,
    onPointerUp: stop,
    onPointerLeave: stop,
    onPointerCancel: stop,
    onBlur: stop,
    onClick,
  };
}

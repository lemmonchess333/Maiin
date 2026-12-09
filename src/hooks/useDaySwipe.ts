import { useCallback, useRef } from "react";
import type {
  MouseEvent as ReactMouseEvent,
  TouchEvent as ReactTouchEvent,
} from "react";
import { animate, useMotionValue, type MotionValue } from "framer-motion";
import { SPRING_SNAP } from "@/lib/motion";
import { haptic } from "@/lib/haptic";
import { useReducedMotion } from "@/hooks/useReducedMotion";
import {
  DAY_SWIPE_COMMIT_PX,
  daySwipeOffset,
  resolveDaySwipe,
  resolveSwipeAxis,
  type SwipeAxis,
} from "@/lib/daySwipeGesture";

export interface UseDaySwipeOptions {
  canGoBack: boolean;
  canGoForward: boolean;
  onStep: (delta: -1 | 1) => void;
  enabled?: boolean;
}

export interface UseDaySwipeReturn {
  /** Compositor-driven horizontal offset in px (0 when reduced motion is on). */
  offsetX: MotionValue<number>;
  bindProps: {
    onTouchStart: (e: ReactTouchEvent) => void;
    onTouchMove: (e: ReactTouchEvent) => void;
    onTouchEnd: (e: ReactTouchEvent) => void;
    onTouchCancel: () => void;
    onClickCapture: (e: ReactMouseEvent) => void;
  };
}

/**
 * One-handed horizontal day-swipe gesture hook (MacroFactor / Apple Calendar
 * pattern). Drives a Framer Motion `MotionValue` directly with zero per-frame
 * React re-renders, disambiguates cleanly against vertical page scroll and
 * pull-to-refresh, suppresses synthetic click-through after a horizontal drag,
 * and honours `prefers-reduced-motion` (stepping days without translation).
 */
export function useDaySwipe({
  canGoBack,
  canGoForward,
  onStep,
  enabled = true,
}: UseDaySwipeOptions): UseDaySwipeReturn {
  const reducedMotion = useReducedMotion() === true;
  const offsetX = useMotionValue(0);

  const startXRef = useRef(0);
  const startYRef = useRef(0);
  const startTimeRef = useRef(0);
  const lastDxRef = useRef(0);
  const axisRef = useRef<SwipeAxis>("none");
  const activeRef = useRef(false);
  const crossedThresholdRef = useRef(false);
  const suppressClickUntilRef = useRef(0);

  const settleBack = useCallback(() => {
    if (reducedMotion) {
      offsetX.set(0);
      return;
    }
    animate(offsetX, 0, SPRING_SNAP);
  }, [offsetX, reducedMotion]);

  const onTouchStart = useCallback(
    (e: ReactTouchEvent) => {
      if (!enabled || e.touches.length !== 1) return;
      const touch = e.touches[0];
      startXRef.current = touch.clientX;
      startYRef.current = touch.clientY;
      startTimeRef.current = Date.now();
      lastDxRef.current = 0;
      axisRef.current = "none";
      activeRef.current = true;
      crossedThresholdRef.current = false;
    },
    [enabled]
  );

  const onTouchMove = useCallback(
    (e: ReactTouchEvent) => {
      if (!activeRef.current || e.touches.length !== 1) return;
      const touch = e.touches[0];
      const dx = touch.clientX - startXRef.current;
      const dy = touch.clientY - startYRef.current;

      if (axisRef.current === "none") {
        axisRef.current = resolveSwipeAxis(dx, dy);
      }
      if (axisRef.current !== "horizontal") return;

      lastDxRef.current = dx;
      const canMove = dx > 0 ? canGoBack : canGoForward;
      if (!reducedMotion) {
        offsetX.set(daySwipeOffset(dx, canMove));
      }

      if (
        canMove &&
        Math.abs(dx) >= DAY_SWIPE_COMMIT_PX &&
        !crossedThresholdRef.current
      ) {
        crossedThresholdRef.current = true;
        haptic("light");
      }
    },
    [canGoBack, canGoForward, offsetX, reducedMotion]
  );

  const finishGesture = useCallback(
    (commit: boolean) => {
      if (!activeRef.current) return;
      const wasHorizontal = axisRef.current === "horizontal";
      const dx = lastDxRef.current;
      const elapsedMs = Math.max(1, Date.now() - startTimeRef.current);

      activeRef.current = false;
      axisRef.current = "none";
      lastDxRef.current = 0;

      if (!wasHorizontal) return;
      suppressClickUntilRef.current = Date.now() + 250;

      if (commit) {
        const delta = resolveDaySwipe({
          dx,
          velocityX: dx / elapsedMs,
          canGoBack,
          canGoForward,
        });
        if (delta !== 0) {
          if (!crossedThresholdRef.current) {
            haptic("light");
          }
          offsetX.set(0);
          onStep(delta);
          return;
        }
      }
      settleBack();
    },
    [canGoBack, canGoForward, offsetX, onStep, settleBack]
  );

  const onTouchEnd = useCallback(
    (e: ReactTouchEvent) => {
      // Update final dx from changedTouches if touchmove didn't fire right before release.
      if (activeRef.current && e.changedTouches.length > 0) {
        const touch = e.changedTouches[0];
        const dx = touch.clientX - startXRef.current;
        const dy = touch.clientY - startYRef.current;
        if (axisRef.current === "none") {
          axisRef.current = resolveSwipeAxis(dx, dy);
        }
        if (axisRef.current === "horizontal") {
          lastDxRef.current = dx;
        }
      }
      finishGesture(true);
    },
    [finishGesture]
  );

  const onTouchCancel = useCallback(() => {
    finishGesture(false);
  }, [finishGesture]);

  const onClickCapture = useCallback((e: ReactMouseEvent) => {
    if (Date.now() < suppressClickUntilRef.current) {
      e.preventDefault();
      e.stopPropagation();
    }
  }, []);

  return {
    offsetX,
    bindProps: {
      onTouchStart,
      onTouchMove,
      onTouchEnd,
      onTouchCancel,
      onClickCapture,
    },
  };
}

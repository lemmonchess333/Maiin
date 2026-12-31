import { SPRING_SNAP } from "@/lib/motion";
import { useCallback, useEffect, useRef, useState } from "react";
import type { Ref, TouchEvent as ReactTouchEvent } from "react";
import { animate, useMotionValue, type MotionValue } from "framer-motion";
import { haptic } from "@/lib/haptic";
import { useReducedMotion } from "@/hooks/useReducedMotion";

/* Pull-to-refresh gesture hook — shared across all five primary tabs
   (Home, Train, Food, Progress, and Social). Extracted from duplicated
   inline implementations in Social.tsx + History.tsx so every tab shares
   one touch-handler state machine and visual indicator.

   Behaviour preserved verbatim from the existing implementations:

   - touchstart captures the start X/Y
   - touchmove fires when scrollY <= 0 (we're at the top of the
     scrollable area) AND the finger is moving downward; sets the
     "is swiping" flag and preventDefault so the browser's overscroll
     bounce doesn't fight the gesture. If horizontal movement dominates
     before vertical pull locks in, the gesture yields to horizontal
     pagers/strips for that touch sequence.
   - touchend: if pulled past `threshold` AND we're not already
     refreshing, fire onRefresh and surface `isRefreshing` until it
     settles

   Why we hand the touchmove listener directly to the DOM via
   useEffect rather than using onTouchMove on the bound element:
   React's synthetic touch events are passive in React 18+, which
   means preventDefault inside them is a no-op. We need the
   non-passive listener attached via addEventListener with
   { passive: false } so the preventDefault call actually suppresses
   browser overscroll. Using a callback ref ensures pages that render a
   skeleton before mounting PageShell (Home, Train) still attach the
   listener the moment their container mounts.

   The pull is drawn, since the browser's own bounce is held off: `pull`
   is how far the indicator has come down, rubber-banded from the
   finger's travel, so it follows the finger and slows as it goes
   (PullToRefreshIndicator draws it). Crossing the threshold ticks a
   light haptic once, as iOS does; letting go past it holds the
   indicator at PULL_HOLD while the refresh runs, and short of it the
   indicator springs back. */
export interface UsePullToRefreshOptions {
  /** Refresh action invoked when the gesture commits. May return a
   *  promise; the hook awaits it and holds isRefreshing true for
   *  the lifetime of that promise (and at least `minDisplayMs`). */
  onRefresh: () => Promise<void> | void;
  /** Pixels of downward pull before the gesture commits. Mirrors the
   *  existing inline implementations' 80px constant. */
  threshold?: number;
  /** Minimum time isRefreshing stays true after onRefresh resolves —
   *  smooths the spinner so a near-instant refresh doesn't flash.
   *  Defaults to 0 (rely on the promise's own timing). Pages whose
   *  refresh action is fire-and-forget (no settling promise — e.g.
   *  History's `refreshRuns()` against `useRunningStats`) pass a
   *  value here instead of wrapping the call in a manual timer. */
  minDisplayMs?: number;
  /** CSS selector matched against the touchstart target's ancestors;
   *  the gesture is suppressed if any ancestor matches. Used by Food
   *  page to exclude FoodRow swipe-to-delete starting points so a
   *  row-drag doesn't also fire pull-to-refresh when the user is at
   *  scroll-top. */
  excludeSelector?: string;
  /** When false, pull gestures are suppressed (e.g. while Train's
   *  drag-to-reorder mode is active). Defaults to true. */
  enabled?: boolean;
}

export interface UsePullToRefreshReturn {
  /** True while a refresh is in-flight; pages render their indicator
   *  from this. */
  isRefreshing: boolean;
  /** How far the indicator has come down, in px: follows the finger
   *  through a pull, PULL_HOLD while refreshing, 0 at rest. */
  pull: MotionValue<number>;
  /** The pull at which a release refreshes (the threshold's travel). */
  readyAt: number;
  /** Manually trigger the refresh (no gesture required). Honours the
   *  same isRefreshing guard so a programmatic trigger can't race
   *  with an in-flight gesture-triggered refresh. Used by Social's
   *  `tropos:social-tab-retap` event handler. */
  triggerRefresh: () => Promise<void>;
  /** Spread onto the outer scrollable container. The callback ref lets
   *  the hook attach the non-passive touchmove listener even when the
   *  container mounts after an initial loading skeleton; the touchstart,
   *  touchend and touchcancel handlers are React-synthetic. */
  bindProps: {
    ref: Ref<HTMLDivElement>;
    onTouchStart: (e: ReactTouchEvent) => void;
    onTouchEnd: (e: ReactTouchEvent) => void;
    /** The system took the touch (a call, Notification Center): no
     *  touchend follows, so the indicator goes back up from here. */
    onTouchCancel: () => void;
  };
}

const DEFAULT_THRESHOLD = 80;
const HORIZONTAL_LOCK_PX = 10;

/** The furthest the indicator comes down, however far the finger goes. */
export const PULL_MAX = 120;
/** Where the indicator waits while a refresh runs. */
export const PULL_HOLD = 56;

/**
 * How far the indicator has come for a finger that has travelled `diff`
 * px: half the travel at first, slowing towards PULL_MAX, so a long pull
 * feels held rather than stopped at a wall.
 */
export function pullDistance(diff: number): number {
  if (diff <= 0) return 0;
  return PULL_MAX * (1 - Math.exp(-(diff * 0.5) / PULL_MAX));
}

const SPRING = SPRING_SNAP;

export function usePullToRefresh({
  onRefresh,
  threshold = DEFAULT_THRESHOLD,
  minDisplayMs = 0,
  excludeSelector,
  enabled = true,
}: UsePullToRefreshOptions): UsePullToRefreshReturn {
  const [isRefreshing, setIsRefreshing] = useState(false);
  const cleanupTouchMoveRef = useRef<(() => void) | null>(null);
  const pullStartX = useRef(0);
  const pullStartY = useRef(0);
  const isSwiping = useRef(false);
  const suppressed = useRef(false);
  const pull = useMotionValue(0);
  const armed = useRef(false);
  /** The touch began with the page at its top. */
  const startedAtTop = useRef(true);
  const mountedRef = useRef(true);
  /** The refresh the indicator is up for. A tab left mid-refresh stops
   *  waiting for it, and its late answer must not end the next one. */
  const runRef = useRef(0);
  const minDisplayTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const minDisplayResolveRef = useRef<(() => void) | null>(null);
  const pullAnimRef = useRef<ReturnType<typeof animate> | null>(null);
  const reduced = useReducedMotion();
  const reducedRef = useRef(reduced);
  useEffect(() => {
    reducedRef.current = reduced;
  }, [reduced]);
  const settlePull = useCallback(
    (to: number) => {
      if (!mountedRef.current) return;
      pullAnimRef.current?.stop();
      pullAnimRef.current = null;
      if (reducedRef.current) pull.set(to);
      else pullAnimRef.current = animate(pull, to, SPRING);
    },
    [pull]
  );

  /* Stash the latest onRefresh in a ref so the touchend handler
     always sees the freshest callback without re-binding listeners
     on every render. Pattern matches the React FAQ for stable
     event-handler identity over time-varying logic. */
  const onRefreshRef = useRef(onRefresh);
  useEffect(() => {
    onRefreshRef.current = onRefresh;
  }, [onRefresh]);
  /* The imperative touchmove listener reads these without re-binding. */
  const thresholdRef = useRef(threshold);
  const refreshingRef = useRef(isRefreshing);
  const enabledRef = useRef(enabled);
  useEffect(() => {
    thresholdRef.current = threshold;
    refreshingRef.current = isRefreshing;
    enabledRef.current = enabled;
    if (!enabled) {
      suppressed.current = true;
      if (isSwiping.current && !isRefreshing) settlePull(0);
      isSwiping.current = false;
      armed.current = false;
    }
  }, [threshold, isRefreshing, enabled, settlePull]);

  /* Also runs when the tab is hidden: Layout keeps a left tab mounted and
     only cleans its effects up. A refresh still under way then used to
     finish unseen, with nothing left to say so, and the tab came back with
     its spinner up for good and the pull dead (owner's recording, 31
     December 2026). So leaving puts the indicator away; the refresh itself
     goes on, and its data lands as it would have. */
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      runRef.current += 1;
      refreshingRef.current = false;
      setIsRefreshing(false);
      pull.set(0);
      cleanupTouchMoveRef.current?.();
      cleanupTouchMoveRef.current = null;
      if (minDisplayTimerRef.current !== null) {
        clearTimeout(minDisplayTimerRef.current);
        minDisplayTimerRef.current = null;
      }
      minDisplayResolveRef.current?.();
      minDisplayResolveRef.current = null;
      pullAnimRef.current?.stop();
      pullAnimRef.current = null;
    };
  }, [pull]);

  const runRefresh = useCallback(async () => {
    if (isRefreshing || !mountedRef.current) return;
    const run = (runRef.current += 1);
    setIsRefreshing(true);
    settlePull(PULL_HOLD);
    const start = Date.now();
    try {
      await onRefreshRef.current();
    } finally {
      if (run === runRef.current) {
        const elapsed = Date.now() - start;
        const wait = Math.max(0, minDisplayMs - elapsed);
        if (wait > 0) {
          await new Promise<void>((resolve) => {
            minDisplayResolveRef.current = resolve;
            minDisplayTimerRef.current = setTimeout(() => {
              minDisplayTimerRef.current = null;
              minDisplayResolveRef.current = null;
              resolve();
            }, wait);
          });
        }
        if (run === runRef.current) {
          setIsRefreshing(false);
          settlePull(0);
        }
      }
    }
  }, [isRefreshing, minDisplayMs, settlePull]);

  const handleTouchStart = useCallback(
    (e: ReactTouchEvent) => {
      if (!enabledRef.current || !e.touches.length) {
        suppressed.current = true;
        isSwiping.current = false;
        armed.current = false;
        return;
      }
      pullStartX.current = e.touches[0].clientX ?? 0;
      pullStartY.current = e.touches[0].clientY;
      startedAtTop.current = window.scrollY <= 0;
      isSwiping.current = false;
      armed.current = false;
      /* Exclusion guard: if the touchstart originated inside an
         element matching excludeSelector (e.g. a Food page swipeable
         row), suppress the gesture for this whole touch sequence.
         Cleared on next touchstart. */
      if (excludeSelector && e.target instanceof Element) {
        suppressed.current = !!e.target.closest(excludeSelector);
      } else {
        suppressed.current = false;
      }
    },
    [excludeSelector]
  );

  const attachContainer = useCallback(
    (el: HTMLDivElement | null) => {
      cleanupTouchMoveRef.current?.();
      cleanupTouchMoveRef.current = null;
      if (!el) return;
      const handler = (e: TouchEvent) => {
        if (!enabledRef.current || suppressed.current || !e.touches.length)
          return;
        const y = e.touches[0].clientY;
        let diff = y - pullStartY.current;
        if (!isSwiping.current) {
          const dx = (e.touches[0].clientX ?? 0) - pullStartX.current;
          if (
            Math.abs(dx) > Math.abs(diff) &&
            Math.abs(dx) > HORIZONTAL_LOCK_PX
          ) {
            suppressed.current = true;
            return;
          }
        }
        if (diff > 0 && window.scrollY <= 0) {
          if (!isSwiping.current && !startedAtTop.current) {
            /* A touch that scrolled the page up into its top is counted
               from there: the finger had already come a long way down,
               and the indicator jumped out ready to refresh. */
            pullStartY.current = y;
            startedAtTop.current = true;
            diff = 0;
          }
          isSwiping.current = true;
          // Once the browser has begun its own scroll, the move is not
          // ours to stop (and asking only logs a warning).
          if (e.cancelable) e.preventDefault();
          if (!refreshingRef.current) pull.set(pullDistance(diff));
          const ready = diff > thresholdRef.current;
          if (ready && !armed.current && !refreshingRef.current)
            haptic("light");
          armed.current = ready;
        } else if (isSwiping.current && !refreshingRef.current) {
          // Back up past where it started: the indicator goes with it.
          pull.set(0);
          armed.current = false;
        }
      };
      el.addEventListener("touchmove", handler, { passive: false });
      cleanupTouchMoveRef.current = () => {
        el.removeEventListener("touchmove", handler);
      };
    },
    [pull]
  );

  const handleTouchEnd = useCallback(() => {
    if (suppressed.current || !enabledRef.current) {
      suppressed.current = false;
      return;
    }
    // Refreshes when the indicator said it would: the haptic tick and
    // the release read the same `armed`.
    if (armed.current && isSwiping.current && !isRefreshing) {
      void runRefresh();
    } else if (isSwiping.current && !isRefreshing) {
      settlePull(0);
    }
    isSwiping.current = false;
    armed.current = false;
  }, [isRefreshing, runRefresh, settlePull]);

  const handleTouchCancel = useCallback(() => {
    suppressed.current = false;
    if (isSwiping.current && !isRefreshing) settlePull(0);
    isSwiping.current = false;
    armed.current = false;
  }, [isRefreshing, settlePull]);

  return {
    isRefreshing,
    pull,
    readyAt: pullDistance(threshold),
    triggerRefresh: runRefresh,
    bindProps: {
      ref: attachContainer,
      onTouchStart: handleTouchStart,
      onTouchEnd: handleTouchEnd,
      onTouchCancel: handleTouchCancel,
    },
  };
}

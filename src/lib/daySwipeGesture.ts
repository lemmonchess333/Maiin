/**
 * Pure horizontal day-swipe gesture maths (Apple Calendar / MacroFactor
 * pattern). Keeps direction locking, rubber-band resistance at date bounds,
 * and release commit decisions deterministic and independently testable.
 */

/** Minimum horizontal travel (px) before the gesture locks horizontally. */
const DAY_SWIPE_LOCK_PX = 12;
/** Minimum horizontal distance (px) to commit a day change on slow release. */
export const DAY_SWIPE_COMMIT_PX = 56;
/** Minimum horizontal velocity (px/ms) for a crisp flick commit. */
const DAY_SWIPE_FLICK_VELOCITY = 0.45;
/** Minimum travel (px) required even on a fast flick to avoid noisy taps. */
const DAY_SWIPE_FLICK_MIN_PX = 28;
/** Maximum visual follow (px) when the swipe direction is allowed. */
const DAY_SWIPE_MAX_FOLLOW_PX = 48;
/** Maximum rubber-band resistance (px) when at a hard boundary (e.g. Today). */
const DAY_SWIPE_EDGE_MAX_PX = 14;

export type SwipeAxis = "none" | "horizontal" | "vertical";

/** Decide whether pointer movement has locked into horizontal day-swiping or
 *  vertical page scrolling. Horizontal requires a 1.25:1 advantage so slight
 *  diagonal scrolling never hijacks the page. */
export function resolveSwipeAxis(dx: number, dy: number): SwipeAxis {
  const absX = Math.abs(dx);
  const absY = Math.abs(dy);
  if (absX < DAY_SWIPE_LOCK_PX && absY < DAY_SWIPE_LOCK_PX) return "none";
  if (absX >= DAY_SWIPE_LOCK_PX && absX > absY * 1.25) return "horizontal";
  return "vertical";
}

/** Visual horizontal displacement (px) for a live drag of `dx` pixels.
 *  When `canMove` is false (at Today or the 90-day floor), applies tight
 *  exponential rubber-band resistance instead of free follow. */
export function daySwipeOffset(dx: number, canMove: boolean): number {
  if (!Number.isFinite(dx) || dx === 0) return 0;
  const sign = Math.sign(dx);
  const abs = Math.abs(dx);
  if (!canMove) {
    return sign * DAY_SWIPE_EDGE_MAX_PX * (1 - Math.exp(-abs / 90));
  }
  return sign * Math.min(abs * 0.45, DAY_SWIPE_MAX_FOLLOW_PX);
}

/** Decide which day delta (`-1` previous, `+1` next, `0` stay) a completed
 *  horizontal swipe commits. Natural calendar direction: swiping right pulls
 *  yesterday into view (`-1`); swiping left advances toward today (`+1`). */
export function resolveDaySwipe({
  dx,
  velocityX,
  canGoBack,
  canGoForward,
}: {
  dx: number;
  velocityX: number;
  canGoBack: boolean;
  canGoForward: boolean;
}): -1 | 0 | 1 {
  const absX = Math.abs(dx);
  const absV = Math.abs(velocityX);
  const committed =
    absX >= DAY_SWIPE_COMMIT_PX ||
    (absX >= DAY_SWIPE_FLICK_MIN_PX &&
      absV >= DAY_SWIPE_FLICK_VELOCITY &&
      Math.sign(dx) === Math.sign(velocityX));

  if (!committed) return 0;
  if (dx > 0) return canGoBack ? -1 : 0;
  if (dx < 0) return canGoForward ? 1 : 0;
  return 0;
}

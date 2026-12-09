/**
 * Where a food row's swipe settles when the finger lifts: open on its
 * Delete panel, or closed. It reads where the row is and how fast it was
 * moving, not how far this one drag travelled: from distance alone a slow
 * 40 px drag counted as "closed", left the row at -40 with red showing
 * (nothing animated, as the state had not changed), and nudging an open
 * row further left closed it.
 *
 * `position` is the row's x (0 closed, negative open); `velocity` is the
 * release speed in px/s, negative leftwards. A flick decides by its
 * direction; otherwise the row goes where it would coast to.
 */
export function swipeSettlesOpen(
  position: number,
  velocity: number,
  openThreshold: number
): boolean {
  const FLICK = 500;
  if (velocity < -FLICK) return true;
  if (velocity > FLICK) return false;
  return position + velocity * 0.15 < openThreshold;
}

/**
 * Whether a rightward swipe on a closed food row commits "+1" (repeat
 * serving). Fires once dragged past `commitThreshold` or on a brisk
 * intentional rightward flick past half the threshold. Never runs while a
 * row's Delete panel was open at drag start (closing Delete stays a close).
 */
export function swipeCommitsRepeat(
  position: number,
  velocity: number,
  commitThreshold: number
): boolean {
  const FLICK = 500;
  if (position >= commitThreshold) return true;
  return position >= commitThreshold * 0.5 && velocity > FLICK;
}

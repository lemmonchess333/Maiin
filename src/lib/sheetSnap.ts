/**
 * Bottom-sheet snap projection for the active-run panel.
 *
 * Given where the sheet's top edge is right now (px), the release velocity
 * (px/s, +down), and the candidate snap tops, project a short distance along
 * the throw and return the index of the nearest snap. Pulled out as a pure
 * function so the momentum behaviour is unit-tested (the drag itself is
 * pointer-driven and can't be exercised in jsdom).
 */
export function projectAndSnap(
  currentTop: number,
  velocity: number,
  snapTops: number[],
  projectionSeconds = 0.12
): number {
  const projected = currentTop + velocity * projectionSeconds;
  let best = 0;
  let bestDist = Infinity;
  for (let i = 0; i < snapTops.length; i++) {
    const d = Math.abs(projected - snapTops[i]);
    if (d < bestDist) {
      bestDist = d;
      best = i;
    }
  }
  return best;
}

/**
 * How far a sheet moves for a finger that has gone `overshoot` px past
 * its last stop, in a space `dimension` px tall: iOS's rubber band
 * (`(x · d · c) / (d + c · x)`, c = 0.55). A little at first, less and
 * less after, and never as far as the finger, so the edge gives rather
 * than stopping dead.
 */
export function rubberBand(overshoot: number, dimension: number): number {
  if (overshoot <= 0 || dimension <= 0) return 0;
  const c = 0.55;
  return (overshoot * dimension * c) / (dimension + c * overshoot);
}

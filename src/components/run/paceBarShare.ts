/** The pace a half of the bar's width stands for, in seconds per km. Fixed,
 *  so an evenly run hour still looks even: 5 s/km either way is a short
 *  stub, and only a lap half a minute off reaches the edge. */
export const PACE_BAR_REACH_S = 30;

/** How far a lap is from the average, as a share of a half: 1 at the edge,
 *  positive for faster. */
export function paceBarShare(
  paceSeconds: number,
  averageSeconds: number,
  reachSeconds: number = PACE_BAR_REACH_S
): number {
  const share = (averageSeconds - paceSeconds) / reachSeconds;
  return Math.max(-1, Math.min(1, share));
}

/**
 * Proactive recalibration moments (D7).
 *
 * Goal/days/injuries DRIFT over a season, while return-from-gap prompts are
 * owned by `LiftReturnSheet` and `RunReturnSheet`. This invites a gentle,
 * per-block check-in every 4 weeks (a mesocycle boundary) with a per-seam
 * `tipKey` so each boundary can surface once even after an earlier one was
 * dismissed.
 */
export interface RecalibrationCheckIn {
  /** Per-seam dismiss-once key (re-surfaces at the next distinct seam). */
  tipKey: string;
  title: string;
  description: string;
}

const BLOCK_WEEKS = 4;

export function recalibrationCheckIn(input: {
  weekNumber?: number | null;
}): RecalibrationCheckIn | null {
  const week = Math.max(0, Math.floor(input.weekNumber ?? 0));

  if (week >= BLOCK_WEEKS && week % BLOCK_WEEKS === 0) {
    return {
      tipKey: `recal-block-w${week}`,
      title: "Still on track?",
      description: "A few weeks in. Same goal and training days?",
    };
  }

  return null;
}

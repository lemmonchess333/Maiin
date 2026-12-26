/** One lift of a session, as a share card lists it. */
export interface ShareCardLift {
  name: string;
  /** Its catalogue id: a kettlebell reads in whole bells in lb. */
  exerciseId?: string;
  /** 0 for a lift with no load on it. */
  weightKg: number;
  /** Reps, or seconds where `timed`. */
  reps: number;
  timed?: boolean;
  /** A new best, which the card draws in gold. */
  best?: boolean;
}

/** What the finish screen and a saved workout each know of an exercise:
 *  its heaviest working set. */
export interface SessionLiftRow {
  name: string;
  exerciseId?: string;
  bestWeight: number;
  bestReps: number;
  repUnit?: string;
}

/** The most a card lists: a fifth row pushes the drawing off a story. */
export const SHARE_CARD_LIFTS = 4;

/**
 * The lifts a card names: the session's new bests first, as they are what
 * the card is sent for, then the rest in the order they were done. An
 * exercise with no set done is not one.
 */
export function shareCardLifts(
  rows: readonly SessionLiftRow[],
  bestNames: Iterable<string> = []
): ShareCardLift[] {
  const bests = new Set(bestNames);
  const lifts = rows
    .filter((row) => row.name.trim() && row.bestReps > 0)
    .map((row): ShareCardLift => {
      const lift: ShareCardLift = {
        name: row.name,
        weightKg: Math.max(0, row.bestWeight),
        reps: row.bestReps,
      };
      if (row.exerciseId) lift.exerciseId = row.exerciseId;
      if (row.repUnit === "seconds") lift.timed = true;
      if (bests.has(row.name)) lift.best = true;
      return lift;
    });
  return [
    ...lifts.filter((lift) => lift.best),
    ...lifts.filter((lift) => !lift.best),
  ].slice(0, SHARE_CARD_LIFTS);
}

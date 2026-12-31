/** The only time base for a rest, shared by the draft, the two timer
 * views and the phone. Pausing freezes the absolute clock to the ms.
 * Resume advances the start by exactly the interval spent paused. */
export interface LiftRest {
  startedAt: number;
  target: number;
  pausedAt?: number;
}

export const restEnd = (rest: LiftRest) => rest.startedAt + rest.target * 1000;

export const restLeft = (rest: LiftRest, now: number) =>
  Math.max(0, Math.ceil((restEnd(rest) - (rest.pausedAt ?? now)) / 1000));

/** The set the rest leads to: "Set 2" or "Warm-up 3", its weight and
 *  reps as planned ("15 kg × 10"), and its exercise for the drawing. */
export interface RestNextSet {
  exerciseId: string;
  name: string;
  round?: string;
  load: string;
  exerciseName?: string;
  /** True when the upcoming set belongs to the exercise already on screen,
   *  whose next set the Log button names. */
  sameExercise?: boolean;
}

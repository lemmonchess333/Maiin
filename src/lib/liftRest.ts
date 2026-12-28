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

export function toggleRest<T extends LiftRest>(rest: T, now: number): T {
  if (rest.pausedAt !== undefined) {
    return {
      ...rest,
      startedAt: rest.startedAt + Math.max(0, now - rest.pausedAt),
      pausedAt: undefined,
    };
  }
  return restEnd(rest) <= now ? rest : { ...rest, pausedAt: now };
}

/** When rest has already ended, adding time starts a fresh countdown
 * from now. Time spent past zero is never subtracted from the new rest. */
export function adjustedRestTarget(
  rest: LiftRest,
  extra: number,
  now: number
): number {
  const elapsed = Math.max(
    0,
    Math.floor(((rest.pausedAt ?? now) - rest.startedAt) / 1000)
  );
  return Math.max(elapsed, Math.max(elapsed, rest.target) + extra);
}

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

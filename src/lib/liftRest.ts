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

/** Durations are measured from the tap, even if the old rest ended minutes
 * ago. A preset chosen while paused stays paused with the full time left. */
export function restartRestClock<T extends LiftRest>(
  rest: T,
  target: number,
  now: number
): T {
  return {
    ...rest,
    startedAt: now,
    target,
    pausedAt: rest.pausedAt === undefined ? undefined : now,
  };
}

/** The watch and both phone controls change the same deadline. Once it
 * expires, +15 is a new 15-second rest, including its dial and restart. */
export function adjustRest<T extends LiftRest>(
  rest: T,
  extra: number,
  now: number
): T {
  if (restLeft(rest, now) === 0)
    return extra > 0 ? restartRestClock(rest, extra, now) : rest;
  const elapsed = Math.max(
    0,
    Math.floor(((rest.pausedAt ?? now) - rest.startedAt) / 1000)
  );
  const target = Math.max(elapsed, rest.target + extra);
  const updated = { ...rest, target };
  // Subtracting the last seconds completes a paused timer too.
  return rest.pausedAt !== undefined && target === elapsed
    ? toggleRest(updated, now)
    : updated;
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

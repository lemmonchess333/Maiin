import { restEnd, restLeft, type LiftRest } from "@/lib/liftRest";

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

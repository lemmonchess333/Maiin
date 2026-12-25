/**
 * Whether the fitness a race is paced from was measured before a break
 * (F3). The race card called it "recent running" whatever had happened
 * since: three weeks off in the last months of a plan left the same time at
 * the top of the card.
 *
 * It is the break that is asked about, not what it cost: a card says where
 * its time came from and puts the slower plan first.
 */
import {
  lastBreak,
  type RunningBreak,
} from "@/features/program/layoffDetection";
import { localDateString } from "./dateHelpers";
import type { RunFitnessInput } from "./runPaces";

/**
 * The breaks a race is still close to: two weeks off that ended in the last
 * 7 weeks, or three in the last 16. Of 43,933 marathon finishers, 7 days or
 * more without a run in the 16 weeks before went with finishes 5 to 8%
 * slower (Feely 2022, doi 10.3389/fspor.2022.1096124, full text; finishers
 * only, and more than half had such a gap). A week off is too common to say
 * anything by, so the lengths, and the 7 weeks, are Tropos heuristics.
 */
const RACE_BREAKS = [
  { daysOff: 14, within: 7 * 7 },
  { daysOff: 21, within: 16 * 7 },
] as const;

/** How far back the runs are read for them, days: 26 weeks, so a break that
 *  ended 16 weeks ago shows the run before it when it was up to ten weeks
 *  long. A longer one, ended that long ago, is not seen. */
export const RACE_BREAK_READ_DAYS = 26 * 7;

/** The latest break the race is still close to, or null. `days` are the days
 *  a run that counts was saved on. */
export function breakBeforeRace(
  days: readonly string[],
  today: string
): RunningBreak | null {
  const found = RACE_BREAKS.flatMap(
    ({ daysOff, within }) => lastBreak(days, today, daysOff, within) ?? []
  );
  return found.sort((a, b) => b.lastDay.localeCompare(a.lastDay))[0] ?? null;
}

/** The benchmark as the profile keeps it, with when it was measured. */
type DatedFitness = RunFitnessInput & {
  updatedAt?: string;
  sourceRunAt?: string;
};

/**
 * Whether the race is close to a break and nothing has been measured since
 * it: no paces taken from a run since, and none typed in. True while the
 * break is still on.
 */
export function pacedFromBeforeBreak(
  days: readonly string[],
  today: string,
  fitness: DatedFitness | null | undefined
): boolean {
  const gap = breakBeforeRace(days, today);
  if (!gap) return false;
  if (gap.backDay === null) return true;
  const measured = fitness?.sourceRunAt ?? fitness?.updatedAt;
  if (!measured || fitness?.pendingConfirmation) return true;
  const at = new Date(measured);
  return !Number.isFinite(at.getTime()) || localDateString(at) < gap.backDay;
}

import { differenceInCalendarDays } from "date-fns";
import {
  addLocalDays,
  localDateString,
  localWeekKey,
  parseLocalDate,
  wholeWeeksBetween,
} from "@/lib/dateHelpers";
import type { ProgramState } from "@/features/program/programTypes";
import { planWeek } from "@/lib/homeHero";
import { racePlanWeek } from "@/lib/racePlanWeek";

/**
 * What a finished week is called: "Week one", "Week nine", "Week 14".
 *
 * A training block and a race plan count weeks of their own, and Home's
 * header says which ("Week 3 of 12"), so the week goes by the plan's number
 * where it has one. Without a plan that counts, weeks are counted from the
 * one the account began in. A week neither can number is "Last week".
 */
const NUMBERS = [
  "zero",
  "one",
  "two",
  "three",
  "four",
  "five",
  "six",
  "seven",
  "eight",
  "nine",
  "ten",
  "eleven",
  "twelve",
];

/** A week with no number to go by. */
export const LAST_WEEK = "Last week";

export interface WeekName {
  /** "Week nine", or "Last week" where it has no number to go by. */
  title: string;
  /** Above the title on Home: "Your first week", "Last week". */
  kicker: string;
  /** The number in the title, or null for a week without one. */
  number: number | null;
}

/** Which week of the account `weekKey` (a Monday) starts, from 1. Someone
 *  who joined on a Saturday or a Sunday starts their first week on the
 *  Monday after. Null when the start is unknown, or the week came before
 *  the first. */
export function accountWeek(
  startKey: string | null,
  weekKey: string
): number | null {
  if (!startKey) return null;
  const start = parseLocalDate(startKey);
  const weekend = start.getDay() === 0 || start.getDay() === 6;
  const first = parseLocalDate(
    localWeekKey(weekend ? addLocalDays(start, 2) : start)
  );
  const days = differenceInCalendarDays(parseLocalDate(weekKey), first);
  return days < 0 ? null : days / 7 + 1;
}

/** The number the plan had for the week `weekKey` starts, or null where it
 *  had none. A training block counts from its first day, so it knows any
 *  week's. A race plan holds only the number of the week it stands at,
 *  which Monday's rollover has moved on, so a week looked back on counts
 *  from the week its run days are in. */
function planNumber(
  state: ProgramState | null | undefined,
  weekKey: string
): number | null {
  const runPlan = state?.runPlan;
  const race = state?.trainingBlock
    ? null
    : racePlanWeek({
        raceGoal: runPlan?.raceGoal ?? null,
        runPlan,
        todayKey: weekKey,
      });
  if (!race) return planWeek(state, weekKey);
  // "Recovery week 1 of 4" is not the plan's week one.
  if (race.kind !== "plan" || race.week == null) return null;
  const standsAt =
    state?.runDays?.find((run) => run.weekKey)?.weekKey ??
    runPlan?.emptyRunWeekKey;
  if (!standsAt) return null;
  const number = race.week + wholeWeeksBetween(standsAt, weekKey);
  return number >= 1 ? number : null;
}

/** The name of the week `weekKey` starts, looked back on. */
export function weekName(
  weekKey: string,
  startKey: string | null,
  programState: ProgramState | null | undefined
): WeekName {
  const ofAccount = accountWeek(startKey, weekKey);
  const first = ofAccount === 1;
  const kicker = first ? "Your first week" : LAST_WEEK;
  const ofPlan = planNumber(programState, weekKey);
  /* A plan that began inside the week, or a training block now over, has
     numbered other weeks for this person: the account's count beside it
     would say two things at once. */
  const planCounts =
    !!programState?.trainingBlock ||
    planWeek(
      programState,
      localDateString(addLocalDays(parseLocalDate(weekKey), 7))
    ) !== null;
  const number = ofPlan ?? (planCounts ? null : ofAccount);
  if (number === null)
    return {
      title: first ? "Your first week" : LAST_WEEK,
      kicker: "Weekly review",
      number,
    };
  return { title: `Week ${NUMBERS[number] ?? number}`, kicker, number };
}

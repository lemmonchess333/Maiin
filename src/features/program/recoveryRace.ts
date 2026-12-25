/**
 * The race behind a plan, and the easy weeks it asks for.
 *
 * Its own file because the weeks after a race read it from the engine
 * (`afterRace.ts`), and `rollingAfterRecovery.ts` reaches the profile, which
 * reaches the engine: an import there would be a circle.
 *
 * A race's recovery is easy running for weeks (`scheduleRecoveryWeekV2`), and
 * booking the next race ended it: a new race takes its place on the plan
 * (Run9 R3). After a 5K, a 10K or a half that stands. After a marathon or
 * longer it put intervals four days after the race, so there a race plan
 * keeps the first two weeks of the recovery, whatever it builds to. The plan
 * holds the race on `recoveryRace`, and its own weeks carry on from the third.
 *
 * Two is a Tropos heuristic. In 20 trained runners a marker of muscle damage
 * was still raised five days after a marathon, in some past seven (James
 * 2024, doi 10.14814/phy2.70155), the muscle's stored fuel was a third down
 * at two days and back at seven (Asp 1997, doi 10.1152/jappl.1997.83.5.1482),
 * and jump power was 12% down at five (Petersen 2007, doi
 * 10.1007/s00421-007-0504-x). All three were read as abstracts and none
 * tested when to run hard again. The plan's own recovery after a marathon is
 * four weeks for anyone who books nothing.
 */
import {
  addLocalDays,
  localDateString,
  localWeekKey,
  parseLocalDate,
} from "@/lib/dateHelpers";
import type { RunPlan } from "./programTypes";

export interface RaceBehind {
  distance: string;
  targetDate: string;
}

/** The race a recovery week is graded from (`scheduleRecoveryWeekV2`'s
 *  `race`): a race plan's own, or the one a goal with no race date waits
 *  on. */
export function recoveryRaceOf(
  plan: Partial<Pick<RunPlan, "raceGoal" | "recoveryRace">> | null | undefined
): RaceBehind | null {
  return plan?.raceGoal ?? plan?.recoveryRace ?? null;
}

/** The whole weeks kept easy after a marathon or longer, whatever race is
 *  booked next. */
export const EASY_WEEKS_AFTER = 2;

const LONG_RACES: ReadonlySet<string> = new Set([
  "marathon",
  "50k",
  "50mi",
  "100k",
]);

/** The Monday a race plan's own weeks carry on from after a marathon or
 *  longer: the first past two whole weeks. Null after a shorter race, which
 *  keeps its own recovery until the next race is booked. */
export function easyUntil(race: RaceBehind | null | undefined): string | null {
  if (!race || !LONG_RACES.has(race.distance)) return null;
  const day = parseLocalDate(race.targetDate);
  if (Number.isNaN(day.getTime())) return null;
  return localDateString(
    addLocalDays(parseLocalDate(localWeekKey(day)), (EASY_WEEKS_AFTER + 1) * 7)
  );
}

/** Whether the week starting `weekKey` is one of them, the rest of the race's
 *  own week included. */
export function isEasyWeekAfter(
  race: RaceBehind | null | undefined,
  weekKey: string
): boolean {
  const until = easyUntil(race);
  return (
    until !== null &&
    weekKey < until &&
    weekKey >= localWeekKey(parseLocalDate(race!.targetDate))
  );
}

/** How many of a race plan's weeks are kept easy: `weeks` of them, the last
 *  the week of `targetDate`. Race week is never one. */
export function easyWeeksIn(
  race: RaceBehind | null | undefined,
  targetDate: string,
  weeks: number
): number {
  if (easyUntil(race) === null) return 0;
  const raceWeek = parseLocalDate(localWeekKey(parseLocalDate(targetDate)));
  return Array.from({ length: Math.max(0, weeks - 1) }, (_, k) =>
    localDateString(addLocalDays(raceWeek, -(k + 1) * 7))
  ).filter((weekKey) => isEasyWeekAfter(race, weekKey)).length;
}

/**
 * The race behind a plan being made for the race on `targetDate`, where it
 * keeps weeks easy: the race just run, still on the plan it replaces, or the
 * one that plan was already easing back from. Kept for the life of the plan
 * it is on, so a week built again counts the same weeks to build in.
 */
export function raceBehindPlan(
  plan:
    | Partial<Pick<RunPlan, "raceGoal" | "recoveryRace" | "phase" | "mode">>
    | null
    | undefined,
  targetDate: string,
  today: string
): RaceBehind | null {
  const thisWeek = localWeekKey(parseLocalDate(today));
  const goal = plan?.raceGoal;
  const goalRun =
    !!goal &&
    goal.targetDate !== targetDate &&
    (goal.targetDate < today ||
      (goal.targetDate === today && plan?.phase === "recovery"));
  if (goalRun && isEasyWeekAfter(goal, thisWeek))
    return { distance: goal.distance, targetDate: goal.targetDate };
  const before = plan?.recoveryRace;
  if (!before || easyUntil(before) === null) return null;
  // The plan's own, for as long as it lasts; a plan after it only while the
  // weeks do.
  const carries = plan.mode === "race_prep" && !goalRun;
  return carries || isEasyWeekAfter(before, thisWeek)
    ? { distance: before.distance, targetDate: before.targetDate }
    : null;
}

/** The race a race plan is easing back from in the week starting `weekKey`,
 *  or null: what Train says of the week, and of each run in it. */
export function easingBackFrom(
  plan:
    | {
        mode?: string | null;
        raceGoal?: { targetDate?: string } | null;
        recoveryRace?: RaceBehind | null;
      }
    | null
    | undefined,
  weekKey: string
): RaceBehind | null {
  const race = plan?.mode === "race_prep" ? plan.recoveryRace : null;
  return race && isEasyWeekAfter(race, weekKey) ? race : null;
}

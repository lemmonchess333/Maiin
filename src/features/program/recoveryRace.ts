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
 * keeps the first two weeks of the recovery, whatever it builds to. The week
 * after them steps back up: easy runs only, each about halfway between the
 * recovery's and the plan's own (`isStepUpWeek`), and one more such week
 * after 50 miles or 100K. Straight from three 20-minute runs, the plan's own
 * week was 56 km with two hard sessions in it. The plan holds the race on
 * `recoveryRace`, and its own weeks carry on from there.
 *
 * All of it needs the race to have been run (`raceWasRun`), never its date
 * alone: someone who was ill in race week lost two weeks of the build to a
 * race they never started.
 *
 * Two is a Tropos heuristic, as the step up is. In 20 trained runners a
 * marker of muscle damage was still raised five days after a marathon, in
 * some past seven (James 2024, doi 10.14814/phy2.70155), the muscle's stored
 * fuel was a third down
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
import { isTreadmillRun } from "@/lib/runGuards";
import { RACE_DISTANCE_RATIO } from "@/lib/scheduledRunCompletion";
import type { RunPlace } from "@/types/run";
import type { RaceDistance, RunPlan } from "./programTypes";
import { RACE_KM_BY_DISTANCE, TAPER_WEEKS_BY_DISTANCE } from "./runPlanTiming";

export interface RaceBehind {
  distance: string;
  targetDate: string;
}

/** A week's planned runs and the ones marked done by hand, as far as
 *  whether the race among them was run. */
interface PlannedWeek {
  runDays?: readonly {
    id?: string;
    date?: string;
    completed?: boolean;
    status?: string;
  }[];
  manualCompletions?: Readonly<Record<string, unknown>>;
}

/** The programme, as far as the race behind it. A `ProgramState` is one. */
export interface RaceRecord extends PlannedWeek {
  runWeekHistory?: readonly PlannedWeek[];
  runPlan?: Partial<
    Pick<
      RunPlan,
      "raceGoal" | "recoveryRace" | "phase" | "mode" | "completedRaces"
    >
  > | null;
  recoveringFrom?: RaceBehind;
}

/** A saved run, as far as whether it was the race. */
export interface RanRun {
  date?: string;
  /** Metres. */
  distance?: number;
  isInvalid?: boolean;
  savedAnyway?: boolean;
  activityType?: string;
  place?: RunPlace | string | null;
}

/**
 * Whether the race was run, by what the app holds and never by its date
 * alone: the plan went into its recovery, its run day is done (by a saved
 * run or by hand), or a run of about its distance was saved that day. The
 * share is race day's own (`RACE_DISTANCE_RATIO`), and a treadmill run or
 * one flagged as wrong is not it, as on the server
 * (`functions/lib/raceDayCompletion.js`). A day skipped or marked a no-show
 * is neither.
 */
export function raceWasRun(
  race: RaceBehind,
  record: RaceRecord,
  recentRuns: readonly RanRun[] | null | undefined
): boolean {
  const plan = record.runPlan;
  if (
    plan?.phase === "recovery" &&
    recoveryRaceOf(plan)?.targetDate === race.targetDate
  )
    return true;
  const done = [...(record.runWeekHistory ?? []), record].some((week) =>
    (week.runDays ?? []).some(
      (run) =>
        run.date === race.targetDate &&
        (run.completed === true ||
          run.status?.startsWith("completed") === true ||
          (!!run.id &&
            (!!week.manualCompletions?.[run.id] ||
              plan?.completedRaces?.includes(run.id) === true)))
    )
  );
  if (done) return true;
  const metres =
    (RACE_KM_BY_DISTANCE[race.distance as RaceDistance] ?? Infinity) * 1000;
  return (recentRuns ?? []).some(
    (run) =>
      run.date === race.targetDate &&
      !run.isInvalid &&
      !run.savedAnyway &&
      !isTreadmillRun(run) &&
      (run.distance ?? 0) >= metres * RACE_DISTANCE_RATIO
  );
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

/** The weeks after those that step back up, before the plan's own. */
const STEP_UP_WEEKS: Record<string, number> = {
  marathon: 1,
  "50k": 1,
  "50mi": 2,
  "100k": 2,
};

/** The Monday the plan's own weeks carry on from, and how many of the weeks
 *  that step back up there was no room for: each comes only before the next
 *  race's taper. Null after a shorter race. */
export function planCarriesOn(
  race: RaceBehind | null | undefined,
  next: { distance?: string; targetDate?: string } | null | undefined
): { from: string; stepUpsLost: number } | null {
  const until = easyUntil(race);
  if (!race || until === null) return null;
  const start = parseLocalDate(until);
  const usual = STEP_UP_WEEKS[race.distance] ?? 0;
  const taper = next?.targetDate
    ? localDateString(
        addLocalDays(
          parseLocalDate(localWeekKey(parseLocalDate(next.targetDate))),
          -7 * (TAPER_WEEKS_BY_DISTANCE[next.distance as RaceDistance] ?? 0)
        )
      )
    : "9999";
  let given = 0;
  while (
    given < usual &&
    localDateString(addLocalDays(start, given * 7)) < taper
  )
    given += 1;
  return {
    from: localDateString(addLocalDays(start, given * 7)),
    stepUpsLost: usual - given,
  };
}

/** Whether the week starting `weekKey` is one that steps back up between the
 *  easy weeks after `race` and the plan for `next`. */
export function isStepUpWeek(
  race: RaceBehind | null | undefined,
  next: { distance?: string; targetDate?: string } | null | undefined,
  weekKey: string
): boolean {
  const own = planCarriesOn(race, next);
  return own !== null && weekKey >= easyUntil(race)! && weekKey < own.from;
}

/** Whether the week is one of the easy weeks or one that steps back up. */
export function isEasingWeek(
  race: RaceBehind | null | undefined,
  next: { distance?: string; targetDate?: string } | null | undefined,
  weekKey: string
): boolean {
  return isEasyWeekAfter(race, weekKey) || isStepUpWeek(race, next, weekKey);
}

/** The race a race plan steps back up from in the week starting `weekKey`,
 *  or null. */
export function steppingUpFrom(
  plan: Parameters<typeof easingBackFrom>[0],
  weekKey: string
): RaceBehind | null {
  const race = plan?.mode === "race_prep" ? plan.recoveryRace : null;
  return race && isStepUpWeek(race, plan?.raceGoal, weekKey) ? race : null;
}

/**
 * The race behind a plan being made for the race on `targetDate`, where it
 * keeps weeks easy: the race just run, still on the plan it replaces, or the
 * one that plan was already easing back from. Kept for the life of the plan
 * it is on, so a week built again counts the same weeks to build in, and
 * through a save with no race on it (`ProgramState.recoveringFrom`).
 */
export function raceBehindPlan(
  record: RaceRecord | null | undefined,
  next: { distance: string; targetDate: string },
  today: string,
  recentRuns: readonly RanRun[] | null | undefined
): RaceBehind | null {
  if (!record) return null;
  const thisWeek = localWeekKey(parseLocalDate(today));
  const plan = record.runPlan;
  const easing = (race: RaceBehind) => isEasingWeek(race, next, thisWeek);
  const own = ({ distance, targetDate }: RaceBehind): RaceBehind => ({
    distance,
    targetDate,
  });
  const goal = plan?.raceGoal;
  const goalRun =
    !!goal &&
    goal.targetDate !== next.targetDate &&
    goal.targetDate <= today &&
    raceWasRun(goal, record, recentRuns);
  if (goalRun && easing(goal)) return own(goal);
  const before = plan?.recoveryRace;
  // The plan's own, for as long as it lasts; a plan after it only while the
  // weeks do.
  if (before && easyUntil(before) !== null) {
    const carries = plan?.mode === "race_prep" && !goalRun;
    if (carries || easing(before)) return own(before);
  }
  const remembered = record.recoveringFrom;
  return remembered && easing(remembered) ? own(remembered) : null;
}

/** A marathon or longer on the plan whose easy weeks a new race would keep,
 *  that nothing says was run: the race editor asks for it to be logged. Not
 *  one the person skipped. */
export function raceNotLogged(
  record: RaceRecord | null | undefined,
  next: { distance: string; targetDate: string },
  today: string,
  recentRuns: readonly RanRun[] | null | undefined
): RaceBehind | null {
  const goal = record?.runPlan?.raceGoal;
  if (
    !record ||
    !goal ||
    record.runPlan?.mode !== "race_prep" ||
    goal.targetDate === next.targetDate ||
    goal.targetDate > today ||
    !isEasingWeek(goal, next, localWeekKey(parseLocalDate(today))) ||
    raceWasRun(goal, record, recentRuns)
  )
    return null;
  const skipped = (record.runDays ?? []).some(
    (run) => run.date === goal.targetDate && run.status === "skipped"
  );
  return skipped
    ? null
    : { distance: goal.distance, targetDate: goal.targetDate };
}

/** The race a race plan is easing back from in the week starting `weekKey`,
 *  or null: what Train says of the week, and of each run in it. */
export function easingBackFrom(
  plan:
    | {
        mode?: string | null;
        raceGoal?: { distance?: string; targetDate?: string } | null;
        recoveryRace?: RaceBehind | null;
      }
    | null
    | undefined,
  weekKey: string
): RaceBehind | null {
  const race = plan?.mode === "race_prep" ? plan.recoveryRace : null;
  return race && isEasyWeekAfter(race, weekKey) ? race : null;
}

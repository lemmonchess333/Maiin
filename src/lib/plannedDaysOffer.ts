/**
 * "You’ve been running two or three times a week. Plan for three?" (D3)
 *
 * Someone who plans five runs and does two or three fell behind every week,
 * and the plan kept asking for five. Its long run and its faster runs land
 * on days they don't run. When three of the last four weeks came in at 60%
 * of the planned runs or fewer, this offers the number they do run, once a
 * block. Taking it opens the run plan with that number chosen, and nothing
 * changes until they save it.
 *
 * WHERE THE NUMBERS COME FROM. The 60% and the three weeks of four are
 * Tropos heuristics: one short week is a week, and three in a month is how
 * someone runs. The number offered is the most they ran in the short weeks,
 * never under the two a week a plan needs (`MIN_RACE_RUN_DAYS`), nor under
 * three with a half or longer ahead, where a two-run week is mostly its long
 * run. The three is a Tropos heuristic too. A plan already at its fewest has
 * no smaller number to offer, so someone on three runs a week for a marathon
 * who does two was never asked: any run short is short there, and what it
 * asks about is the race.
 *
 * Not a word of it to someone who was away or unwell: a week with no run is
 * the welcome back's to speak to, a week the runs were eased or off (D2) was
 * the plan's doing, and in a taper there is nothing left to re-plan.
 *
 * Pure. `runWeekHistory` keeps the four weeks.
 */
import type { DatedRun } from "@/features/program/layoffDetection";
import { buildWeeksLeft } from "@/features/program/nearRace";
import type {
  ProgramState,
  RaceDistance,
} from "@/features/program/programTypes";
import type { UserProfile } from "./auth";
import {
  addLocalDays,
  localDateString,
  localWeekKey,
  parseLocalDate,
} from "./dateHelpers";
import { MIN_RACE_RUN_DAYS } from "./raceGoalPlanner";
import { runsOffInWeek } from "./runPause";
import { resolveRunPlan } from "./runPlanResolver";
import { isVolumeEligible } from "./runStatsEligibility";
import { getWeeklyRunTarget } from "./scheduleUtils";

/** A Tropos heuristic (module header). */
export const SHORT_WEEK_SHARE = 0.6;
/** Tropos heuristics: how many weeks are read, and how many must be short. */
export const WEEKS_READ = 4;
export const SHORT_WEEKS_NEEDED = 3;
/** A Tropos heuristic: the fewest run days offered for a half or longer. */
export const FEWEST_DAYS_FOR_A_HALF = 3;
const isHalfOrLonger = (distance: RaceDistance) =>
  distance !== "5k" && distance !== "10k";

/** Where the run plan opens with a number of run days chosen. */
export const RUN_DAYS_PARAM = "runDays";
export const runDaysPath = (days: number): string =>
  `/settings/run-plan?${RUN_DAYS_PARAM}=${days}`;

export interface PlannedDaysOffer {
  /** The fewest and the most they ran in the short weeks. */
  low: number;
  high: number;
  /** The run days on the plan now, and the number offered: null where the
   *  race can't be planned on fewer, and the race is what to look at. */
  planned: number;
  offered: number | null;
  /** One per block: the race, or the count on a plan with no race. */
  dismissKey: string;
}

type OfferProfile = Pick<
  UserProfile,
  "runMode" | "raceGoal" | "weeklyRunDaysTarget" | "weeklyRunsTarget"
>;

export function plannedDaysOffer(input: {
  profile: OfferProfile | null | undefined;
  programState: ProgramState | null | undefined;
  recentRuns: readonly DatedRun[] | null | undefined;
  /** Local "YYYY-MM-DD". */
  today: string;
}): PlannedDaysOffer | null {
  const { profile, programState, recentRuns, today } = input;
  const runPlan = programState?.runPlan;
  if (!profile || !programState || !runPlan || !recentRuns) return null;
  if (runPlan.mode !== "race_prep" && runPlan.mode !== "rolling") return null;
  if (runPlan.pause) return null;

  const plan = resolveRunPlan(profile, programState, today);
  const raceDate =
    runPlan.mode === "race_prep" ? profile.raceGoal?.targetDate : undefined;
  if (runPlan.mode === "race_prep") {
    if (!profile.raceGoal || plan.isElapsed || plan.inRecovery) return null;
    const left = buildWeeksLeft(profile.raceGoal, today);
    if (left === null || left <= 0) return null;
  }

  const thisWeek = parseLocalDate(localWeekKey(parseLocalDate(today)));
  const weekKeys = Array.from({ length: WEEKS_READ }, (_, i) =>
    localDateString(addLocalDays(thisWeek, -7 * (WEEKS_READ - i)))
  );
  // Back from a pause inside those weeks (D2): they were eased for it.
  const back = runPlan.comingBack;
  if (back?.pausedFrom && back.back >= weekKeys[0]) return null;

  const weeks: { done: number; planned: number }[] = [];
  for (const weekKey of weekKeys) {
    const kept = programState.runWeekHistory?.find(
      (week) => week.weekKey === weekKey
    );
    if (!kept || kept.runDays.length === 0) return null;
    if (runsOffInWeek(programState, weekKey)) return null;
    const end = localDateString(addLocalDays(parseLocalDate(weekKey), 6));
    const ran = recentRuns.flatMap((run) =>
      run.date &&
      run.date >= weekKey &&
      run.date <= end &&
      isVolumeEligible(run)
        ? [run.date]
        : []
    );
    const marks = {
      ...kept.manualCompletions,
      ...programState.manualCompletions,
    };
    // A run marked done by hand, unless it names a saved run, which counts
    // itself.
    const byHand = kept.runDays.filter((day) => {
      const mark = day.id ? marks[day.id] : undefined;
      return mark && !mark.savedRunId && !ran.includes(day.date ?? "");
    });
    // Days run on, as the plan counts them: a warm-up saved on its own and
    // two runs in a day are one.
    const done = new Set(ran).size + byHand.length;
    // A week with no run at all is a week away, not how they run.
    if (done === 0) return null;
    // Runs skipped, or taken out of a crowded week, are ones the plan asked
    // for: how often they are is the point.
    weeks.push({ done, planned: kept.runDays.length });
  }

  const planned = getWeeklyRunTarget(profile);
  const fewest =
    raceDate && isHalfOrLonger(profile.raceGoal!.distance)
      ? FEWEST_DAYS_FOR_A_HALF
      : MIN_RACE_RUN_DAYS;
  const isAtFewest = !!raceDate && planned === fewest;
  const short = weeks.filter((week) =>
    isAtFewest
      ? week.planned <= fewest && week.done < week.planned
      : week.done <= week.planned * SHORT_WEEK_SHARE
  );
  if (short.length < SHORT_WEEKS_NEEDED) return null;
  const low = Math.min(...short.map((week) => week.done));
  const high = Math.max(...short.map((week) => week.done));
  const offered = isAtFewest ? null : Math.max(high, fewest);
  // A plan already on that many since: nothing to offer.
  if (offered !== null && offered >= planned) return null;
  return {
    low,
    high,
    planned,
    offered,
    dismissKey: `tropos-planned-days:${raceDate ?? `every-week-${planned}`}`,
  };
}

const WORDS = ["none", "one", "two", "three", "four", "five", "six", "seven"];
const word = (n: number) => WORDS[n] ?? String(n);

/** "twice", "two or three times", "one to three times". */
function timesAWeek(low: number, high: number): string {
  if (low === high)
    return low === 1 ? "once" : low === 2 ? "twice" : `${word(low)} times`;
  if (low === 1 && high === 2) return "once or twice";
  return high - low === 1
    ? `${word(low)} or ${word(high)} times`
    : `${word(low)} to ${word(high)} times`;
}

/** The offer's words, the same wherever it is made. */
export function plannedDaysCopy(offer: PlannedDaysOffer): {
  title: string;
  body: string;
  accept: string;
  /** Where taking it goes. */
  path: string;
} {
  if (offer.offered === null)
    return {
      title: `You’ve been running ${timesAWeek(offer.low, offer.high)} a week`,
      body: `Your race needs ${word(offer.planned)} runs a week to build up to. Moving it gives your running more time, or you can change it.`,
      accept: "Look at my race",
      path: "/settings/run-plan",
    };
  return {
    path: runDaysPath(offer.offered),
    title: `You’ve been running ${timesAWeek(offer.low, offer.high)} a week`,
    body: `Plan for ${word(offer.offered)}? Your plan has ${word(offer.planned)} runs a week.`,
    accept: `Plan for ${word(offer.offered)}`,
  };
}

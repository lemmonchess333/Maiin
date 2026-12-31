/**
 * B7: Keep fit keeps a regular runner fit. The plan climbed to its horizon
 * whoever it was for, so someone on 105 minutes a week was on 162 by week 11
 * (54% more) without asking to run more. For someone who says they run
 * regularly it now stops a fifth over the running they started from, and
 * once they have held that for a month, asks whether to build from there.
 * Someone building the habit, or coming back, climbs as before: their start
 * is not yet the running they want to keep.
 */
import {
  addLocalDays,
  localDateString,
  parseLocalDate,
} from "@/lib/dateHelpers";
import type { DistanceUnit } from "@/lib/distanceUnits";
import { eligibleRuns, isWeekDone, type DatedRun } from "./layoffDetection";
import {
  rollingGoalLine,
  rollingLongestRun,
  type RollingGoal,
} from "./rollingPlan";
import {
  DONE_RUNG_SHARE,
  isRunningBaseline,
  type RunningBaseline,
  type RunningClimbWeek,
} from "./runningBaseline";
import { recordedStart } from "./runningStartDraft";

/** A goal's line (`rollingGoalLine`) for the plan they are on. Someone who
 *  runs already may skip how much they run now at setup, and Keep fit is then
 *  on its own first weeks (`ROLLING_SPECS`), so it says what those hold. */
export function rollingPlanLine(
  goal: RollingGoal,
  runningBaseline: RunningBaseline | null | undefined,
  unit: DistanceUnit
): string {
  return goal === "keep_fit" && !isRunningBaseline(runningBaseline)
    ? `Easy weeks up to a long run of ${rollingLongestRun(goal, unit)}, with one faster run a week.`
    : rollingGoalLine(goal, unit);
}

/** How far over their start a regular runner's Keep fit goes: a fifth, or
 *  the plan's own step of ten minutes where a fifth is under it (40 minutes a
 *  week in runs of 20 can only grow to 50). Tropos heuristics: room for a
 *  long run and a faster session, and no more. */
export const KEEP_FIT_GROWTH = 1.2;
const SMALLEST_STEP_MINUTES = 10;
const grown = (minutes: number) =>
  Math.max(minutes * KEEP_FIT_GROWTH, minutes + SMALLEST_STEP_MINUTES);
/** The longest its long run goes: a fifth over theirs, and the ten minutes
 *  only where the week has one other run to grow instead. On three runs or
 *  more a 60-minute week keeps its third run and its 30-minute long run. */
const longestOf = (baseline: RunningBaseline, runDays: number) =>
  runDays <= 2
    ? grown(baseline.longestRunMinutes)
    : baseline.longestRunMinutes * KEEP_FIT_GROWTH;
/** The most of the top week its long run grows to: two fifths, or half on
 *  three runs a week or fewer. Built up month after month, a week of 140
 *  minutes on four runs had a long run of half of it. Tropos heuristics. */
const longShareOf = (runDays: number) => (runDays <= 3 ? 0.5 : 0.4);
/** What the plan's lighter week holds of the top one: it is under the weeks
 *  beside it once they have stopped climbing. A Tropos heuristic. */
export const KEEP_FIT_LIGHTER = 0.85;
/** How much of the top week counts as holding it: a run cut short, or one
 *  day missed on a short run, still does. A Tropos heuristic. */
const HOLDS_SHARE = 0.9;
/** A month: one cycle of the plan, three weeks and a lighter one. */
const HELD_WEEKS = 4;

/** The most minutes a week of this plan holds, or null where the plan's own
 *  horizon is its top. */
export function keepFitTopMinutes(
  goal: RollingGoal,
  baseline: RunningBaseline | null | undefined
): number | null {
  return goal === "keep_fit" &&
    isRunningBaseline(baseline) &&
    baseline.experience === "regular"
    ? grown(baseline.weeklyMinutes)
    : null;
}

/**
 * The rungs a regular runner's Keep fit climbs its long run between, in
 * minutes at their pace. `kept` is the first at or over the longest run they
 * gave (within the 5% a rung is an estimate by, `DONE_RUNG_SHARE`), so the
 * plan that starts from their running does not hold them under it: 75 minutes
 * at 5:50 /km was held at 12 km, 70 minutes. `top` is the last a fifth over
 * their longest reaches, while that leaves the week its other runs
 * (`longShareOf`): past that the week grows in its other runs. The first week still opens no longer than they gave
 * (C1). Indexes in `rungMinutes`; null with no rung in between.
 */
export function keepFitLongRungs(
  rungMinutes: readonly number[],
  baseline: RunningBaseline,
  runDays: number
): { kept: number; top: number } | null {
  const most = longestOf(baseline, runDays);
  const kept = rungMinutes.findIndex(
    (minutes) => minutes >= baseline.longestRunMinutes * DONE_RUNG_SHARE
  );
  if (kept < 0 || rungMinutes[kept] > most) return null;
  const longest = Math.min(
    most,
    grown(baseline.weeklyMinutes) * longShareOf(runDays)
  );
  let top = kept;
  while (top + 1 < rungMinutes.length && rungMinutes[top + 1] <= longest)
    top += 1;
  return { kept, top };
}

/**
 * A week's climb from the starting point (`runningClimb`) under the plan's
 * top: the long run no more than a fifth over their longest, nor under it,
 * and the other runs what that long run leaves of the top week. Their
 * climb is read up to the next five minutes: 69.9 minutes run on a plan of
 * 70 climbed to 79.9, which the plan's runs of whole tens make 70 again, so
 * a week run as planned never grew.
 */
export function heldToKeepFit(
  climb: RunningClimbWeek,
  baseline: RunningBaseline,
  topMinutes: number,
  runDays: number,
  /** The week's long run once held to a longest run, in minutes: a rung
   *  under it as a rule. 0 with none. */
  longMinutesUnder: (longestMinutes: number) => number
): RunningClimbWeek {
  const longestMinutes = Math.min(
    climb.longestMinutes,
    longestOf(baseline, runDays)
  );
  return {
    longestMinutes,
    otherMinutes: Math.min(
      Math.ceil(climb.otherMinutes / 5) * 5,
      Math.max(0, topMinutes - longMinutesUnder(longestMinutes))
    ),
  };
}

/** The first day of the seven that end `weeksBack` weeks before `today`. */
const sevenDaysFrom = (today: string, weeksBack: number) =>
  localDateString(addLocalDays(parseLocalDate(today), -7 * weeksBack - 6));

/**
 * The minutes a week a regular runner on Keep fit has held for the last four
 * weeks (seven days each, the last ending today), or null where they have
 * not reached the plan's top, have not run each of those weeks, or started
 * less than four weeks ago. The figure is the average of the three fullest
 * weeks: the fourth is the plan's lighter one.
 */
export function keepFitHeldMinutes(input: {
  goal: RollingGoal;
  runningBaseline: RunningBaseline | null | undefined;
  /** Every run of the last 28 days, at least. */
  runs: readonly DatedRun[] | null | undefined;
  runDays: number;
  /** Local "YYYY-MM-DD". */
  today: string;
}): number | null {
  const top = keepFitTopMinutes(input.goal, input.runningBaseline);
  if (top === null || !input.runs) return null;
  const weeks = Array.from({ length: HELD_WEEKS }, (_, i) =>
    sevenDaysFrom(input.today, i)
  );
  if (input.runningBaseline!.confirmedAt > weeks[HELD_WEEKS - 1]) return null;
  const runs = input.runs;
  if (!weeks.every((week) => isWeekDone(runs, week, input.runDays)))
    return null;
  const eligible = eligibleRuns(runs);
  const minutes = weeks
    .map((week) => {
      const end = localDateString(addLocalDays(parseLocalDate(week), 7));
      return eligible
        .filter((run) => run.date! >= week && run.date! < end)
        .reduce((sum, run) => sum + (run.duration ?? 0) / 60, 0);
    })
    .sort((a, b) => b - a)
    .slice(0, HELD_WEEKS - 1);
  const held = Math.round(
    minutes.reduce((sum, m) => sum + m, 0) / minutes.length
  );
  return held >= top * HOLDS_SHARE ? held : null;
}

/**
 * Build up: the starting point the plan climbs from next, the week they have
 * held and the longest run of it, so the plan opens where they are and goes
 * up to a fifth over that. Never under the start it replaces.
 */
export function keepFitFromHeld(
  profile: { runningBaseline?: RunningBaseline | null },
  heldMinutes: number,
  runs: readonly DatedRun[],
  today: string
): RunningBaseline | null {
  const start = profile.runningBaseline;
  if (!isRunningBaseline(start)) return null;
  const from = localDateString(addLocalDays(parseLocalDate(today), -30));
  const recent = eligibleRuns(runs).filter(
    (run) => run.date! > from && run.date! <= today
  );
  const longest = recent.reduce<DatedRun | null>(
    (best, run) => ((run.duration ?? 0) > (best?.duration ?? 0) ? run : best),
    null
  );
  const minutes = (longest?.duration ?? 0) / 60;
  if (minutes < start.longestRunMinutes)
    return {
      ...start,
      weeklyMinutes: Math.max(start.weeklyMinutes, heldMinutes),
      confirmedAt: today,
      source: "recorded",
    };
  return recordedStart(
    {
      weeklyMinutes: Math.max(start.weeklyMinutes, heldMinutes),
      longestMinutes: minutes,
      longestKm: (longest?.distance ?? 0) / 1000,
    },
    today,
    "regular"
  );
}

import {
  addLocalDays,
  localDateString,
  parseLocalDate,
} from "@/lib/dateHelpers";
import type { DistanceUnit } from "@/lib/distanceUnits";
import { longRunDistanceLabel } from "@/lib/runLabels";
import { isLongestRunKm } from "@/lib/sizingPace";
import { RECENT_RUN_DAYS } from "./layoffDetection";
import type { RaceDistance, RunPlan, ScheduledRunDay } from "./programTypes";
import { continuingRacePlan } from "./racePlanContinuation";
import type { RunningBaseline } from "./runningBaseline";
import { ROLLING_SPECS, type RollingGoal } from "./rollingPlan";
import { RACE_CONFIGS } from "./runPlanTiming";
import { longRunKmOf } from "./rollingWeek";
import { plannedMinutes } from "./sessionDose";
import type { UsualRunning } from "./usualRunning";

/* The run plan editor's starting points, beside the plan's own module
   rather than in it, so the scheduler's chunk doesn't carry them. */

/** A starting point to answer from, in the run plan editor: no running
 *  given yet. Left blank, it is no starting point. */
export function blankRunningStart(
  experience: RunningBaseline["experience"],
  today: string
): RunningBaseline {
  return {
    version: 1,
    experience,
    weeklyMinutes: 0,
    longestRunMinutes: 0,
    confirmedAt: today,
    source: "self_reported",
  };
}

/** The longest recorded run's distance, to a tenth of a
 *  kilometre (C1); left out where the recordings' longest distance and
 *  longest time don't go together. */
export function recordedLongestKm(
  km: number,
  minutes: number
): Pick<RunningBaseline, "longestRunKm"> {
  const longestRunKm = Math.round(km * 10) / 10;
  return isLongestRunKm(longestRunKm, minutes) ? { longestRunKm } : {};
}

/** A starting point as recorded runs give it: whole minutes, at least the
 *  ten the shortest timed run takes, in a week that holds its longest run. */
export function recordedStart(
  figures: { weeklyMinutes: number; longestMinutes: number; longestKm: number },
  confirmedAt: string,
  experience: RunningBaseline["experience"]
): RunningBaseline {
  const longest = Math.min(
    300,
    Math.max(10, Math.round(figures.longestMinutes))
  );
  return {
    version: 1,
    experience,
    weeklyMinutes: Math.min(
      1200,
      Math.max(longest, Math.round(figures.weeklyMinutes))
    ),
    longestRunMinutes: longest,
    ...recordedLongestKm(figures.longestKm, longest),
    confirmedAt,
    source: "recorded",
  };
}

/**
 * A starting point from the person's usual training week (`usualRunning`),
 * or null with no runs in it: their longest run, and the week that holds it,
 * which is that run and what they usually run besides, no more than the
 * biggest week they ran. Taken out of an average week instead, a 22 km run
 * left a runner on 230 minutes a week easy runs of 30 minutes, where theirs
 * were 40 and 50. Just after a race it is a share of that week
 * (`startShare`), and no less than the week just run: a marathon's last
 * recovery week is 160 minutes, and a plan that opened on less stepped back.
 */
export function baselineFromRecentRunning(
  usual: UsualRunning,
  confirmedAt: string,
  experience: RunningBaseline["experience"]
): RunningBaseline | null {
  if (usual.count <= 0 || !(usual.longestMinutes > 0)) return null;
  const { long, other } = usual.startShare;
  const longestMinutes = usual.longestMinutes * long;
  const others = Math.min(
    usual.otherMinutes,
    Math.max(0, usual.biggestWeekMinutes - usual.longestMinutes)
  );
  const share = longestMinutes + others * other;
  return recordedStart(
    {
      weeklyMinutes: long < 1 ? Math.max(share, usual.lastWeekMinutes) : share,
      longestMinutes,
      longestKm: usual.longestKm * long,
    },
    confirmedAt,
    experience
  );
}

/** The weeks a recorded starting point was read from, in a line, and why
 *  its long run is under theirs where `start` holds it there. */
export function usualRunningSource(
  usual: UsualRunning,
  start?: RunningBaseline | null
): string {
  const weeks =
    ["one week", "two weeks", "three weeks"][usual.weeks - 1] ?? "four weeks";
  const read = usual.skippedRace
    ? `From ${weeks} of training, leaving out the weeks around your race.`
    : usual.weeks >= 4
      ? "From the runs recorded here: the last four weeks, and your longest run in the last 30 days."
      : `From the runs recorded here, over ${weeks}.`;
  const held =
    start != null &&
    start.longestRunMinutes <
      Math.round(usual.longestMinutes * usual.startShare.long);
  return [
    read,
    ...(usual.startShare.long < 1
      ? ["Set lower for the weeks after a race."]
      : []),
    ...(held
      ? [
          "Shorter than your last block’s long runs, because this plan needs less.",
        ]
      : []),
  ].join(" ");
}

/** The training weeks on record before they stand in for a starting point
 *  the person gave: one week is too few to call usual. A Tropos heuristic. */
const USUAL_WEEKS_NEEDED = 2;

/** A starting point no longer than `km`, at the pace its longest run was
 *  run. One with no distance is left alone. */
function withLongestAtMost(
  start: RunningBaseline,
  km: number
): RunningBaseline {
  const { longestRunKm } = start;
  if (longestRunKm === undefined || longestRunKm <= km) return start;
  const minutes = Math.max(
    10,
    Math.round((start.longestRunMinutes * km) / longestRunKm)
  );
  return {
    ...start,
    longestRunMinutes: minutes,
    ...recordedLongestKm(km, minutes),
  };
}

/**
 * Where a new race plan starts for someone who already has a starting point
 * (C2): the running on record, which is where the plan they leave had got
 * to, held to the runs done. It started again from the numbers typed at
 * setup, so ten weeks into a marathon build, at a 22 km long run, a half
 * opened on 10 km, and a race moved 29 days lost what one moved 28 kept.
 *
 * The point they gave stands with fewer than two training weeks on record.
 * Within the four weeks it was given for, each figure is the larger of the
 * two: it is theirs, and recent, and the runs may not all be here.
 *
 * Back from a break of three weeks or more, with under two weeks run since,
 * it is the running before the break: the plan gives a share of its own week
 * and climbs back to it (`returnWeek.ts`). From the numbers given at setup, a
 * marathon runner who took three weeks off after the race opened the next
 * plan on a longer week than one who took two.
 *
 * The long run opens no longer than `peakKm`, the longest the new plan
 * builds to, or than the run they gave where that is longer:
 * a marathon runner's 24 km, held through a half's build, took its minutes
 * from the week's other runs. Null: nothing on record to start from.
 */
export function newBlockStart(input: {
  usual: UsualRunning;
  given: RunningBaseline;
  peakKm: number;
  today: string;
}): RunningBaseline | null {
  const { given, peakKm, today } = input;
  const usual =
    input.usual.weeks < USUAL_WEEKS_NEEDED && input.usual.beforeBreak
      ? input.usual.beforeBreak
      : input.usual;
  const recorded = baselineFromRecentRunning(usual, today, given.experience);
  if (!recorded || usual.weeks < USUAL_WEEKS_NEEDED) return null;
  const longestGiven = given.longestRunKm ?? 0;
  const givenKm =
    longestGiven > 0 || !recorded.longestRunKm
      ? longestGiven
      : (given.longestRunMinutes * recorded.longestRunKm) /
        recorded.longestRunMinutes;
  const start = withLongestAtMost(
    recorded,
    Math.round(Math.max(peakKm, givenKm) * 10) / 10
  );
  const givenLately =
    localDateString(
      addLocalDays(parseLocalDate(given.confirmedAt), RECENT_RUN_DAYS)
    ) > today;
  if (!givenLately) return start;
  if (
    start.weeklyMinutes <= given.weeklyMinutes &&
    start.longestRunMinutes <= given.longestRunMinutes
  )
    return null;
  const longer =
    start.longestRunMinutes > given.longestRunMinutes ? start : given;
  const { longestRunKm: _replaced, ...rest } = start;
  return {
    ...rest,
    weeklyMinutes: Math.max(start.weeklyMinutes, given.weeklyMinutes),
    longestRunMinutes: longer.longestRunMinutes,
    ...(longer.longestRunKm === undefined
      ? {}
      : { longestRunKm: longer.longestRunKm }),
  };
}

/**
 * What a race saved in the run plan editor starts from (C2): `newBlockStart`
 * for a race that starts a block of its own, or null to start from the point
 * they gave, as a race that carries on its block does (`continuingRacePlan`).
 */
export function newRaceStart(input: {
  usual: UsualRunning;
  given: RunningBaseline;
  runPlan: RunPlan | null | undefined;
  goal: { distance: RaceDistance; targetDate: string };
  today: string;
}): RunningBaseline | null {
  const { usual, given, goal, today } = input;
  return goal.targetDate === "" ||
    continuingRacePlan(input.runPlan, goal, today)
    ? null
    : newBlockStart({
        usual,
        given,
        peakKm: RACE_CONFIGS[goal.distance].peakLongKm,
        today,
      });
}

/** The longest run a newly chosen Keep fit opens on, km, whatever block it
 *  follows, unless the run they gave was longer: a marathon runner's 28 km
 *  is more than keeping fit asks for. A Tropos heuristic. */
const KEEP_FIT_OPENS_KM = 16;

/**
 * What an ongoing plan newly chosen in the run plan editor starts from (B7):
 * the running on record, as a new race does. From the numbers typed at setup,
 * someone who had built from 100 minutes a week to 210 was halved by a switch
 * to Keep fit, under a card that says it starts from the running they do now.
 */
export function newOngoingStart(input: {
  usual: UsualRunning;
  given: RunningBaseline;
  goal: RollingGoal;
  today: string;
}): RunningBaseline | null {
  const { goal, ...rest } = input;
  return newBlockStart({
    ...rest,
    peakKm:
      goal === "keep_fit"
        ? KEEP_FIT_OPENS_KM
        : ROLLING_SPECS[goal].horizon.longKm,
  });
}

/** The first whole week a plan holds, as the editor says it. */
export interface FirstWeek {
  minutes: number;
  /** Its long run, km; null for a run by time or a week with none. */
  longKm: number | null;
  /** Every run is half an hour or less. */
  shortRuns: boolean;
}

export function firstWeekOf(
  week: readonly ScheduledRunDay[] | undefined,
  easyPaceSPerKm: number | null | undefined
): FirstWeek | null {
  if (!week?.length) return null;
  const long = longRunKmOf([...week]);
  return {
    minutes: Math.round(plannedMinutes(week, easyPaceSPerKm)),
    longKm:
      long > 0 && !week.some((run) => run.trainingBasis?.reason === "timed")
        ? long
        : null,
    shortRuns: week.every((run) => plannedMinutes([run], easyPaceSPerKm) <= 30),
  };
}

/** Where a new plan starts, for someone who has just run a block: read from
 *  the first week the plan holds. It named the figures the plan is sized
 *  from, a 20.3 km long run over a week of 18. */
export function newBlockLine(week: FirstWeek, unit: DistanceUnit): string {
  const long = week.longKm
    ? `first long run ${longRunDistanceLabel(week.longKm, unit)}, `
    : "";
  return `Starts from your last block: ${long}about ${week.minutes} min in the first week.`;
}

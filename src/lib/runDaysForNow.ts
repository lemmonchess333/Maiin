import {
  recentRunning,
  type DatedRun,
} from "@/features/program/layoffDetection";
import { profileNewRunnerUntil } from "@/features/program/newRunner";
import type {
  ProgramState,
  ScheduledRunDay,
} from "@/features/program/programTypes";
import {
  fitWeekToRunningBaseline,
  isRunningBaseline,
  runningClimb,
  type RunningBaseline,
} from "@/features/program/runningBaseline";
import { weekMinutesOf } from "@/features/program/sessionDose";
import { starterRunSlots } from "@/features/program/starterPlan";
import type { UserProfile } from "./auth";
import { localWeekKey, parseLocalDate, weekPosition } from "./dateHelpers";
import { planningEasyPaceSPerKm } from "./runPaces";
import type { ScheduleDay } from "./scheduleUtils";
import { statedPaceSPerKm } from "./sizingPace";
import { RUN_TEMPLATES } from "./workoutTemplates";

const DAY_NAMES = [
  "Sunday",
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
];

/** The day that joins next, by how many runs the week fits. */
const NEXT_RUN: Record<number, string> = {
  2: "third",
  3: "fourth",
  4: "fifth",
  5: "sixth",
  6: "seventh",
};

/**
 * B2: how many of `runDays` a week's minutes fit for now, where a run is 20
 * minutes or more. The plan's own fit of a plain week (`long_14k` over the
 * rest at 30 minutes), so the count is the one the plan holds: a week the
 * starting point holds is counted the same whatever its sessions.
 */
export function runsTheWeekFits(input: {
  runningBaseline: RunningBaseline | null | undefined;
  runDays: number;
  /** Local "YYYY-MM-DD", a day of the week asked about. */
  today: string;
  easyPaceSPerKm?: number | null;
  /** The runs done, where they are read. */
  recentRuns?: readonly DatedRun[] | null;
}): number {
  const { runningBaseline: start, runDays } = input;
  if (!isRunningBaseline(start)) return runDays;
  const weekKey = localWeekKey(parseLocalDate(input.today));
  const pace = input.easyPaceSPerKm ?? statedPaceSPerKm(start);
  const week = Array.from({ length: runDays }, (_, i): ScheduledRunDay => ({
    dayIndex: i,
    templateId: i === 0 ? "long_14k" : "easy_30",
    type: i === 0 ? "long" : "easy",
  }));
  return fitWeekToRunningBaseline(
    week,
    start,
    runningClimb(start, weekKey, {
      easyPaceSPerKm: pace,
      atRacePace: !!input.easyPaceSPerKm,
      done: input.recentRuns?.length
        ? recentRunning(input.recentRuns, weekKey, runDays)
        : null,
    }),
    pace
  ).length;
}

/**
 * B2: the line that says a week runs fewer days than chosen, for the day
 * picker, null where every day fits. A new runner's weeks are run-walk
 * sessions on every day chosen.
 */
export function runDaysForNowLine(
  input: Parameters<typeof runsTheWeekFits>[0] & {
    newRunnerUntil?: string | null;
  }
): string | null {
  if (input.newRunnerUntil && input.today < input.newRunnerUntil) return null;
  const fits = runsTheWeekFits(input);
  return fits < input.runDays && NEXT_RUN[fits]
    ? `Your week fits ${fits} runs for now. A ${NEXT_RUN[fits]} joins as your runs get longer.`
    : null;
}

interface NewRunnerDays {
  weekSchedule: readonly ScheduleDay[];
  newRunnerUntil: string | null | undefined;
  /** Local "YYYY-MM-DD", today. */
  today: string;
}

/**
 * C3: the line under the day picker for someone new to running whose days
 * hold more runs than their plan takes: a first plan is up to three runs a
 * week, never on two days in a row (`starterRunSlots`), for as long as it
 * lasts. Null where every day picked has its run.
 */
export function newRunnerDaysLine(input: NewRunnerDays): string | null {
  const { weekSchedule, newRunnerUntil, today } = input;
  if (!newRunnerUntil || today >= newRunnerUntil) return null;
  const picked = weekSchedule
    .filter((d) => d.type === "run" || d.type === "both")
    .map((d) => d.day)
    .sort((a, b) => weekPosition(a) - weekPosition(b));
  const runs = starterRunSlots(weekSchedule).length;
  if (runs === 0 || runs >= picked.length) return null;
  if (runs > 1)
    return `Your first plan has ${runs} runs a week, with rest between.`;
  // One run is two days in a row: any third day has rest from one of them.
  const weekend = picked.every((day) => day === 0 || day === 6);
  const [first, second] =
    (picked[1] - picked[0] + 7) % 7 === 1 ? picked : [...picked].reverse();
  return `${DAY_NAMES[first]} and ${DAY_NAMES[second]} are back to back, so that’s one run a week for now. Pick ${weekend ? "a weekday" : "another day"} too.`;
}

/** C3: the same week as the plan runs it, for setup's draft week: a run day
 *  a new runner's plan leaves out is a rest day, or a lift alone. */
export function newRunnerWeek(input: NewRunnerDays): ScheduleDay[] {
  const { weekSchedule, newRunnerUntil, today } = input;
  if (!newRunnerUntil || today >= newRunnerUntil) return [...weekSchedule];
  const runs = new Set(starterRunSlots(weekSchedule));
  return weekSchedule.map((d) =>
    runs.has(d.day) || d.type === "rest" || d.type === "lift"
      ? d
      : { ...d, type: d.type === "both" ? "lift" : "rest" }
  );
}

/** How far under a runner's own week a plan may peak before it is said: a
 *  week is planned in runs of whole tiers. A Tropos heuristic. */
const HOLDS_THEIR_WEEK = 0.95;
const DAYS_IN_WORDS = ["", "", "Two", "Three", "Four", "Five", "Six"];

/**
 * B5: the line under setup's and the run plan editor's days control, for a
 * regular runner whose days can't hold the week they run now, however far
 * the plan builds: null where they can, on seven days, or where the person's
 * own time limits or lighter volume are what holds it.
 */
export function runDaysHoldLine(input: {
  runningBaseline: RunningBaseline | null | undefined;
  runDays: number;
  /** The plan's weeks before race week. */
  weeks: readonly (readonly ScheduledRunDay[])[];
  easyPaceSPerKm: number | null | undefined;
}): string | null {
  const { runningBaseline: start, runDays } = input;
  const days = DAYS_IN_WORDS[runDays];
  if (!isRunningBaseline(start) || start.experience !== "regular" || !days)
    return null;
  const most = Math.max(
    0,
    ...input.weeks.map((week) =>
      week.reduce((sum, run) => {
        const template = RUN_TEMPLATES.find((t) => t.id === run.templateId);
        return (
          sum + (template ? weekMinutesOf(template, input.easyPaceSPerKm) : 0)
        );
      }, 0)
    )
  );
  return most > 0 && most < start.weeklyMinutes * HOLDS_THEIR_WEEK
    ? `${days} days hold about ${Math.round(most / 5) * 5} min a week. Add a day to keep more of your ${start.weeklyMinutes}.`
    : null;
}

/** The same line for the plan's card on Train: only in a week whose runs
 *  are fewer than the days chosen, so a taper or race week, which keeps
 *  every day, has none. */
export function planRunDaysLine(input: {
  profile: UserProfile;
  programState: ProgramState | null;
  recentRuns?: readonly DatedRun[] | null;
  today: string;
}): string | null {
  const { profile, programState, today } = input;
  const runDays = profile.weeklyRunDaysTarget ?? 0;
  const weekKey = localWeekKey(parseLocalDate(today));
  const planned = (programState?.runDays ?? []).filter(
    (run) => run.weekKey === weekKey
  ).length;
  if (planned === 0 || planned >= runDays) return null;
  return runDaysForNowLine({
    runningBaseline: profile.runningBaseline,
    runDays,
    today,
    easyPaceSPerKm: planningEasyPaceSPerKm(profile.runFitness),
    recentRuns: input.recentRuns,
    newRunnerUntil: profileNewRunnerUntil(profile),
  });
}

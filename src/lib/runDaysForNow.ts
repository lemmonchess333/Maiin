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
import type { UserProfile } from "./auth";
import { localWeekKey, parseLocalDate } from "./dateHelpers";
import { planningEasyPaceSPerKm } from "./runPaces";
import { statedPaceSPerKm } from "./sizingPace";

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

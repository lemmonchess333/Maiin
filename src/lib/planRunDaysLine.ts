/**
 * B2: the line on the plan's card on Train for a week that runs fewer days
 * than chosen (`runDaysForNowLine`), counted from this week's runs and the
 * weeks the plan builds after it. None in a week a pause, a return, an easier
 * week or a crowded one has cut: that is said in its own words.
 */
import { weekIsOwn } from "@/features/program/keepFitQuestion";
import type { DatedRun, LayoffClass } from "@/features/program/layoffDetection";
import { profileNewRunnerUntil } from "@/features/program/newRunner";
import type { ProgramState } from "@/features/program/programTypes";
import { raceWeeksAhead } from "@/features/program/raceWeeksAhead";
import { rollingWeeksAhead } from "@/features/program/rollingWeeksAhead";
import type { UserProfile } from "./auth";
import { localWeekKey, parseLocalDate } from "./dateHelpers";
import { runDaysForNowLine } from "./runDaysForNow";

export function planRunDaysLine(input: {
  profile: UserProfile;
  programState: ProgramState | null;
  recentLayoff: LayoffClass;
  recentRuns?: readonly DatedRun[] | null;
  /** Local "YYYY-MM-DD". */
  today: string;
}): string | null {
  const { profile, programState, today } = input;
  const runDays = profile.weeklyRunDaysTarget ?? 0;
  const newRunnerUntil = profileNewRunnerUntil(profile);
  const weekKey = localWeekKey(parseLocalDate(today));
  const planned = (programState?.runDays ?? []).filter(
    (run) => run.weekKey === weekKey
  ).length;
  if (
    !programState ||
    planned === 0 ||
    planned >= runDays ||
    (newRunnerUntil && today < newRunnerUntil) ||
    !weekIsOwn(programState, today)
  )
    return null;
  const { runPlan } = programState;
  const ahead = (
    runPlan?.mode === "rolling"
      ? rollingWeeksAhead(input).weeks
      : raceWeeksAhead(input).filter((week) => !week.holds.race)
  ).map((week) => week.holds.runCount);
  // A plan made partway through this week holds no run on the days before.
  const madeOn =
    runPlan?.startedOn ?? profile.runningBaseline?.confirmedAt ?? "";
  return runDaysForNowLine({
    runsAWeek: madeOn > weekKey ? ahead : [planned, ...ahead],
    runDays,
    today,
  });
}

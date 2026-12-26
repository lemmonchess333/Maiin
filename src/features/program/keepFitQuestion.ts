/**
 * When Keep fit asks "Build from here?" (B7), and what Build up starts from.
 *
 * The runs say a month was held (`keepFitHeldMinutes`); this says whether it
 * is a day to ask on, and whether the answer changes anything. Not while
 * something hurts or they are ill, in a week back from a break, an easier
 * week or a crowded one: "Build from here?" stood over a paused plan, and
 * Build up raised its weeks. And not where the weeks ahead would hold no
 * more than they do now.
 */
import type { UserProfile } from "@/lib/auth";
import { addLocalDays, localWeekKey, parseLocalDate } from "@/lib/dateHelpers";
import { getWeeklyRunTarget } from "@/lib/scheduleUtils";
import { keepFitFromHeld, keepFitHeldMinutes } from "./keepFitHold";
import type { DatedRun, LayoffClass } from "./layoffDetection";
import type { ProgramState } from "./programTypes";
import { returnWeekOf } from "./returnWeek";
import type { RollingGoal } from "./rollingPlan";
import { rollingRunnerOf, rollingWeeksFrom } from "./rollingWeek";
import type { RunningBaseline } from "./runningBaseline";
import { plannedMinutes } from "./sessionDose";

/** How far ahead the two plans are weighed: three four-week cycles. */
const WEEKS_WEIGHED = 12;
/** How much more the fullest week has to hold for Build up to be a choice:
 *  half the plan's own ten-minute step. A Tropos heuristic. */
const WORTH_ASKING_MINUTES = 5;

/** Whether the plan's week is one to grow from: not one a pause, a return
 *  from a break, an easier week or a crowded one has cut. */
export function weekIsOwn(
  programState: ProgramState | null | undefined,
  today: string
): boolean {
  const weekKey = localWeekKey(parseLocalDate(today));
  const runPlan = programState?.runPlan;
  return (
    !!runPlan &&
    !runPlan.pause &&
    returnWeekOf(runPlan.comingBack, weekKey) === null &&
    programState.easeSnapshot?.weekKey !== weekKey &&
    programState.deloadSnapshot?.weekKey !== weekKey &&
    !(programState.runDays ?? []).some(
      (run) => run.weekKey === weekKey && run.skipReason === "crowded"
    )
  );
}

export interface KeepFitQuestion {
  /** The minutes a week they have held. */
  heldMinutes: number;
  /** The starting point Build up saves. */
  from: RunningBaseline;
}

export function keepFitQuestion(input: {
  goal: RollingGoal;
  profile: UserProfile;
  programState: ProgramState | null | undefined;
  /** Every run of the last 30 days, or null until they are read. */
  runs: readonly DatedRun[] | null | undefined;
  recentLayoff: LayoffClass;
  /** Local "YYYY-MM-DD". */
  today: string;
}): KeepFitQuestion | null {
  const { goal, profile, programState, runs, recentLayoff, today } = input;
  if (!runs || !programState?.runPlan || !weekIsOwn(programState, today))
    return null;
  const heldMinutes = keepFitHeldMinutes({
    goal,
    runningBaseline: profile.runningBaseline,
    runs,
    runDays: getWeeklyRunTarget(profile) || 3,
    today,
  });
  if (heldMinutes === null) return null;
  const from = keepFitFromHeld(profile, heldMinutes, runs, today);
  if (!from) return null;
  const planWeek = Math.max(
    0,
    Math.trunc(programState.runPlan.currentWeek ?? 0)
  );
  const fullest = (runner: UserProfile) =>
    Math.max(
      0,
      ...rollingWeeksFrom({
        profile: runner,
        goal,
        planWeek: planWeek + 1,
        weekStart: localWeekKey(addLocalDays(parseLocalDate(today), 7)),
        count: WEEKS_WEIGHED,
        recentLayoff,
        recentRuns: runs,
        recentRunsAsOf: today,
        comingBack: null,
        returnRuns: runs,
      }).map((week) =>
        plannedMinutes(week, rollingRunnerOf(runner).easyPaceSPerKm)
      )
    );
  return fullest({ ...profile, runningBaseline: from }) >=
    fullest(profile) + WORTH_ASKING_MINUTES
    ? { heldMinutes, from }
    : null;
}

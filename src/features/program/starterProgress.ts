import type { UserProfile } from "@/lib/auth";
import type { ProgramState } from "./programTypes";
import {
  clampStarterStage,
  STARTER_RUNS_FOR_A_DONE_WEEK,
  STARTER_STAGES,
  starterStageCredit,
  weekKeyAfter,
} from "./starterPlan";
import type { DatedRun } from "./layoffDetection";
import { withMarkedRuns } from "./ranAllOfIt";

/** The device's record that a goal's Done was answered: per goal, keyed
 *  by the day it began, so a later goal gets its own Done
 *  (`useDismissOnce` scopes it to the account). */
export function starterDoneKey(startedOn: string): string {
  return `tropos-starter-done-${startedOn}`;
}

/** The starter goal's name, as Train, Home and setup say it. */
export const STARTER_GOAL_NAME = "30 minutes without stopping";

/** What a starter's week is read from: the plan, and the runs marked done
 *  by hand in it and the weeks it kept. */
type StarterState = Pick<
  ProgramState,
  "runPlan" | "runDays" | "manualCompletions" | "runWeekHistory"
>;

/** Where a running starter goal stands this week, as Train shows it. */
export interface StarterProgress {
  stage: number;
  /** "Stage 3 of 9". */
  weekLabel: string;
  /** Remaining stages, never a promised completion date or duration. */
  toGoLabel: string;
  /** Distinct days at this stage with a run that counts for it
   *  (`countsForLadder`), an earlier repeated week's among them, and how
   *  many move it on. */
  runsThisStage: number;
  runsForTheStage: number;
  /** The last stage has its runs, but no "Yes" to "Did you run all of it?",
   *  which the goal waits for. */
  needsYes: boolean;
  /** The stage is last week's again: the rollover kept it, so it began
   *  in an earlier week (`stageStartedWeek`), or the runner asked to do it
   *  again (E2). */
  repeated: boolean;
  /** The runner asked to do this week again, so next week is this stage
   *  whatever its runs come to (E2). */
  repeating: boolean;
  /** The last stage's week is done: the goal is reached, though the
   *  rollover writes it as finished only once the week is over. */
  reached: boolean;
}

/**
 * A running starter's week: its stage, weeks to go, the runs that count for
 * it, whether it repeats last week's stage and whether it reaches the goal.
 * `runs` are the saved runs (`datedRuns`); the plan's own marks are read
 * beside them, as the rollover reads them. Null for a plan that is not the
 * starter's.
 */
export function starterProgress(
  programState: StarterState | null | undefined,
  starterGoal: UserProfile["starterGoal"],
  runs: readonly DatedRun[]
): StarterProgress | null {
  const plan = programState?.runPlan;
  if (plan?.mode !== "starter" || !plan.stageWeekKey) return null;
  const stage = clampStarterStage(plan.stage ?? 1);
  const weekKey = plan.stageWeekKey;
  const weeksToGo = STARTER_STAGES - stage + 1;
  // A week repeats when the rollover kept the stage: it records the week
  // the stage began only then (weekRollover's nextStarterWeek), and drops
  // it when the stage moves on. Distinct run days add up across weeks, so
  // last week alone being short no longer means the stage stayed.
  const goalLastWeek =
    !!starterGoal?.startedOn && starterGoal.startedOn < weekKey;
  const credit = starterStageCredit(
    stage,
    withMarkedRuns(runs, programState),
    weekKey,
    plan.stageStartedWeek ?? weekKey
  );
  return {
    stage,
    weekLabel: `Stage ${stage} of ${STARTER_STAGES}`,
    toGoLabel: weeksToGo <= 1 ? "the last stage" : `${weeksToGo} stages to go`,
    runsThisStage: credit.days.length,
    runsForTheStage: STARTER_RUNS_FOR_A_DONE_WEEK,
    needsYes: credit.needsYes,
    repeated:
      (goalLastWeek &&
        !!plan.stageStartedWeek &&
        plan.stageStartedWeek < weekKey) ||
      plan.repeatWeek === weekKeyAfter(weekKey, -1),
    repeating: plan.repeatWeek === weekKey,
    reached: stage >= STARTER_STAGES && credit.doneOn !== null,
  };
}

/**
 * Whether the starter goal has been reached and its Done is still to be
 * said: finished (the rollover has written it), or running with its last
 * week done. Nothing after a newer goal: a race goal set since takes over
 * Train and Home.
 */
export function starterGoalReached(
  profile: Pick<UserProfile, "runMode" | "starterGoal"> | null | undefined,
  programState: StarterState | null | undefined,
  runs: readonly DatedRun[]
): boolean {
  const goal = profile?.starterGoal;
  if (!goal) return false;
  if (goal.finishedOn) return profile?.runMode !== "race_prep";
  if (profile?.runMode !== "starter") return false;
  return !!starterProgress(programState, goal, runs)?.reached;
}

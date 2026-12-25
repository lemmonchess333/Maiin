/**
 * What someone new to running can say about their next session (E2): do this
 * week again, go back a session, and where to pick up after a break. The
 * stages are `starterPlan.ts`'s, for the starter goal and for the run-walk
 * weeks of a race plan or one with no date (`newRunner.ts`); this is what a
 * choice makes of them, for one `saveProgram`.
 *
 * Before this the only way to go slower was to leave runs out. "Take this
 * week easier?" never showed, since a week of easy runs reads as eased
 * already; last week's session was one of 124 in a list, and swapped in it
 * moved the ladder on; and three weeks away stepped the plan back in
 * silence, under a welcome that offered 20 minutes without a walk to
 * someone on 90 second runs.
 *
 * Pure, and light enough for Home to read: what rebuilds the week is
 * `ladderReturn.ts`. `useProgram` writes what these return.
 */
import { localWeekKey, parseLocalDate } from "@/lib/dateHelpers";
import type { UserProfile } from "@/lib/auth";
import {
  getScheduledRunStatus,
  isScheduledRunStartable,
} from "@/lib/scheduledRunStatus";
import { RUN_TEMPLATES, RUN_WALK_TEMPLATE_IDS } from "@/lib/workoutTemplates";
import { LAYOFF_DETRAINED_DAYS, type DatedRun } from "./layoffDetection";
import {
  isRunWalkProgress,
  newRunnerHoldsLongRun,
  planNewRunnerBuildFrom,
  planNewRunnerUntil,
  runWalkStage,
} from "./newRunner";
import { isStarterPlanRunning, rollingGoalOf } from "./programMaintenance";
import type { ProgramState, RunPlan, RunWalkProgress } from "./programTypes";
import { withMarkedRuns } from "./ranAllOfIt";
import { runWeekKeyOf } from "./reductionWeek";
import { waitsOnRecovery } from "./rollingAfterRecovery";
import { RETURN_RUN_TEMPLATE_ID } from "./runReturn";
import {
  clampStarterStage,
  LADDER_BACK_AGAIN_EMPTY_WEEKS,
  STARTER_STAGE_TEMPLATE_IDS,
  STARTER_STAGES,
  stageAfterBreak,
} from "./starterPlan";

const weekOf = (day: string) => localWeekKey(parseLocalDate(day));
const templateOf = (id: string | undefined) =>
  RUN_TEMPLATES.find((t) => t.id === id);

/** Where a plan stands on its ladder of stages. */
export interface LadderPlace {
  /** The ladder's sessions, first to last. */
  sessions: readonly string[];
  /** 1 to the last. */
  stage: number;
}

/** The plan's place on its ladder in the week starting `weekKey`: the
 *  starter goal's, the run and walk someone comes back from an injury by
 *  (D2), or a new runner's run-walk weeks. Null off them. */
export function ladderPlace(
  state: Pick<ProgramState, "runPlan"> | null | undefined,
  profile: UserProfile | null | undefined,
  weekKey: string
): LadderPlace | null {
  const plan = state?.runPlan;
  if (!plan || !profile) return null;
  if (plan.pause?.kind === "ladder" || isStarterPlanRunning(state, profile))
    return {
      sessions: STARTER_STAGE_TEMPLATE_IDS,
      stage: clampStarterStage(
        (plan.pause?.kind === "ladder" ? plan.pause.stage : plan.stage) ?? 1
      ),
    };
  const stage = runWalkStage(weekKey, planNewRunnerUntil(profile, plan));
  return stage === null ? null : { sessions: RUN_WALK_TEMPLATE_IDS, stage };
}

/** The session before the plan's own, to do instead of it: null on the first
 *  stage and off the ladder. The ladder's last session and the starter's
 *  first non-stop one are the same run, so each goes back past the other. */
export function sessionBefore(place: LadderPlace | null): string | null {
  if (!place) return null;
  const longest = (id: string) =>
    Math.max(0, ...(templateOf(id)?.config.runWalk?.runSecs ?? []));
  const own = longest(place.sessions[place.stage - 1]);
  return (
    place.sessions
      .slice(0, place.stage - 1)
      .filter((id) => longest(id) < own)
      .at(-1) ?? null
  );
}

/* ─── Do this week again ────────────────────────────────────────── */

/** The run-walk ladder a race plan or one with no date keeps. */
export const storedLadder = (
  plan: RunPlan | undefined
): RunWalkProgress | null => {
  const stored = plan?.blockInputs?.runWalk ?? plan?.runWalk;
  return isRunWalkProgress(stored) ? stored : null;
};

/** The plan with its run-walk ladder changed, wherever it keeps it. */
export function withLadder(plan: RunPlan, ladder: RunWalkProgress): RunPlan {
  return plan.blockInputs?.runWalk
    ? { ...plan, blockInputs: { ...plan.blockInputs, runWalk: ladder } }
    : { ...plan, runWalk: ladder };
}

/**
 * Whether this week can be done again: a stage of the ladder, or a week a
 * new runner's minutes are still building in (`newRunnerHoldsLongRun`). Not
 * the starter's last stage, which already repeats until the goal is reached,
 * nor while something hurts (D2), when the runs are not the plan's own.
 */
export function canRepeatWeek(
  state: ProgramState | null | undefined,
  profile: UserProfile | null | undefined,
  today: string
): boolean {
  const plan = state?.runPlan;
  const weekKey = weekOf(today);
  if (!plan || !profile || plan.pause || runWeekKeyOf(state) !== weekKey)
    return false;
  if (isStarterPlanRunning(state, profile))
    return clampStarterStage(plan.stage ?? 1) < STARTER_STAGES;
  if (!storedLadder(plan) || waitsOnRecovery(plan) || plan.phase === "recovery")
    return false;
  return newRunnerHoldsLongRun(
    weekKey,
    planNewRunnerUntil(profile, plan),
    planNewRunnerBuildFrom(plan)
  );
}

/** Whether the runner has asked to do this week again. */
export function weekRepeats(
  state: Pick<ProgramState, "runPlan"> | null | undefined,
  today: string
): boolean {
  const plan = state?.runPlan;
  const asked =
    plan?.mode === "starter" ? plan.repeatWeek : storedLadder(plan)?.repeatWeek;
  return asked === weekOf(today);
}

/** The plan with this week to be done again, or that taken back. The runs of
 *  this week stay as they are: the rollover holds the next one. Null where
 *  it can't be. */
export function withWeekRepeated(
  state: ProgramState,
  profile: UserProfile,
  today: string,
  repeat: boolean
): ProgramState | null {
  const plan = state.runPlan;
  if (!plan || (repeat && !canRepeatWeek(state, profile, today))) return null;
  const asked = repeat ? { repeatWeek: weekOf(today) } : {};
  if (plan.mode === "starter") {
    const { repeatWeek: _asked, ...rest } = plan;
    return { ...state, runPlan: { ...rest, ...asked } };
  }
  const ladder = storedLadder(plan);
  if (!ladder) return null;
  const { repeatWeek: _asked, ...rest } = ladder;
  return { ...state, runPlan: withLadder(plan, { ...rest, ...asked }) };
}

/** Whether a run this week, saved or marked done by hand, was stopped
 *  early. */
export function stoppedEarlyThisWeek(
  runs: readonly DatedRun[],
  state: Parameters<typeof withMarkedRuns>[1],
  today: string
): boolean {
  const weekKey = weekOf(today);
  return withMarkedRuns(runs, state).some(
    (run) =>
      run.ranAll === "short" &&
      !!run.date &&
      run.date <= today &&
      weekOf(run.date) === weekKey
  );
}

/* ─── After a break ─────────────────────────────────────────────── */

/** The two answers to it. */
export type ReturnStage = "back" | "left-off";

/** Where to pick up, asked after three weeks or more away. */
export interface ReturnQuestion {
  /** The stage the runner left off at, and its session. */
  leftOff: { stage: number; templateId: string };
  /** The one two stages back (`stageAfterBreak`), the default: the rollover
   *  has often stepped there by itself. */
  back: { stage: number; templateId: string };
}

/**
 * The question the welcome back asks someone on a ladder of stages, or null:
 * less than three weeks away, six weeks or more, after which the stage they
 * left at is too far to go back to, on the first stage, a race plan (its own sheet
 * rebuilds it), something hurting (D2), or answered already, when the stage
 * began this week.
 */
export function returnQuestion(
  state: ProgramState | null | undefined,
  profile: UserProfile | null | undefined,
  today: string,
  daysAway: number
): ReturnQuestion | null {
  const plan = state?.runPlan;
  const weekKey = weekOf(today);
  if (
    !plan ||
    !profile ||
    plan.pause ||
    daysAway < LAYOFF_DETRAINED_DAYS ||
    daysAway >= LADDER_BACK_AGAIN_EMPTY_WEEKS * 7 ||
    runWeekKeyOf(state) !== weekKey
  )
    return null;
  const starter = isStarterPlanRunning(state, profile);
  if (!starter && (!rollingGoalOf(state, profile) || waitsOnRecovery(plan)))
    return null;
  const place = ladderPlace(state, profile, weekKey);
  if (!place) return null;
  const ladder = starter ? plan : storedLadder(plan);
  if (!ladder) return null;
  if (!ladder.leftOff && (ladder.stageStartedWeek ?? weekKey) >= weekKey)
    return null;
  const leftOff = Math.min(
    ladder.leftOff ?? place.stage,
    place.sessions.length
  );
  // Stepped back already, the plan stands at it.
  const back = ladder.leftOff ? place.stage : stageAfterBreak(leftOff);
  if (back >= leftOff) return null;
  const at = (stage: number) => ({
    stage,
    templateId: place.sessions[stage - 1],
  });
  return { leftOff: at(leftOff), back: at(back) };
}

/** The run the welcome back starts. */
export interface ReturnRun {
  templateId: string;
  /** Today's planned run, which it is. */
  scheduledRunId?: string;
  /** It is the plan's own next session, not the short easy run. */
  planned: boolean;
}

/**
 * The run to come back with: the plan's own next session when it is an easy
 * one, a run-walk session among them, else the short easy run
 * (`RETURN_RUN_TEMPLATE_ID`). A long run, a hard one or strides is not a
 * first run back.
 */
export function returnRun(
  state: ProgramState | null | undefined,
  profile: UserProfile | null | undefined,
  today: string
): ReturnRun {
  const next = [...(state?.runDays ?? [])]
    .filter(
      (run) =>
        !!run.date &&
        run.date >= today &&
        isScheduledRunStartable(getScheduledRunStatus(run)) &&
        !(run.id && state?.manualCompletions?.[run.id])
    )
    .sort((a, b) => a.date!.localeCompare(b.date!))[0];
  const template = templateOf(next?.userOverride || next?.templateId);
  if (
    next &&
    template?.type === "easy" &&
    !template.config.strides &&
    !template.config.pickUps
  )
    return {
      templateId: template.id,
      planned: true,
      ...(next.date === today && next.id ? { scheduledRunId: next.id } : {}),
    };
  const place = next ? null : ladderPlace(state, profile, weekOf(today));
  return place
    ? { templateId: place.sessions[place.stage - 1], planned: true }
    : { templateId: RETURN_RUN_TEMPLATE_ID, planned: false };
}

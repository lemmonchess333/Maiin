/**
 * What saying "Something hurts", "I'm ill", "Better" or "Worse" writes to
 * the plan (D2): a programme in, the programme after it out, for one
 * `saveProgram` in `useProgram`. The words and the kinds are
 * `src/lib/runPause.ts`; the week is `pausedWeek` (`returnWeek.ts`).
 *
 * The person's running starting point and the block's inputs
 * (`RunPlan.blockInputs`) are never written here, so Better is back to the
 * same plan.
 */
import { getScheduledRunStatus } from "@/lib/scheduledRunStatus";
import {
  pausedFrom,
  runsAreOff,
  runsOffFrom,
  type RunPause,
  type RunPauseKind,
} from "@/lib/runPause";
import { getWeeklyRunTarget } from "@/lib/scheduleUtils";
import type { UserProfile } from "@/lib/auth";
import { isInRecoveryOn } from "@/lib/runPlanResolver";
import { localWeekKey, parseLocalDate } from "@/lib/dateHelpers";
import {
  runSessionDays,
  type DatedRun,
  type LayoffClass,
} from "./layoffDetection";
import { keptManualCompletions, layoutRunWeek } from "./layoutRunWeek";
import { backFromPause, keepPause, withoutPause } from "./pausedRunWeek";
import type { ProgramState, ScheduledRunDay } from "./programTypes";
import { runWeekKeyOf } from "./reductionWeek";
import { rebuiltFromToday } from "./weekRollover";

/** What the person said, as the sheet hands it to the writer. */
export type RunPauseChange =
  | { kind: "pause"; pause: RunPauseKind }
  | { kind: "better" }
  /** The week's question, or the bone question, answered with no change to
   *  the runs. */
  | { kind: "same"; bone?: boolean };

/** What the plan is read with on the day it is said. */
export interface PauseReading {
  /** Local "YYYY-MM-DD". */
  today: string;
  recentLayoff: LayoffClass;
  recentRuns: readonly DatedRun[] | null;
}

/** Whether today's run is done, for a run whose own status does not say: a
 *  run saved today is what the day held. */
const doneAlready =
  (state: ProgramState, { today, recentRuns }: PauseReading) =>
  (run: ScheduledRunDay): boolean =>
    getScheduledRunStatus(run) !== "planned" ||
    (!!run.id && !!state.manualCompletions?.[run.id]) ||
    (run.date === today &&
      !!recentRuns &&
      runSessionDays(recentRuns).includes(today));

/** The undo of an easier or a lighter week holds the runs as they stood
 *  before it, hard ones included. With a pause on, that is not a week to go
 *  back to: the easier week's undo goes, and the lighter week's keeps its
 *  lifts and gives no run back. */
function withoutRunUndo(state: ProgramState): ProgramState {
  const { easeSnapshot: _ease, ...rest } = state;
  return rest.deloadSnapshot
    ? { ...rest, deloadSnapshot: { ...rest.deloadSnapshot, runDays: [] } }
    : rest;
}

/** The week built again from today as the plan alone has it, whatever its
 *  kind: a race's recovery and a starter goal are laid as a change of
 *  layout lays them. A stage chosen on coming back is written the same way
 *  (`ladderChoice.ts`). */
export function rebuiltPlan(
  state: ProgramState,
  profile: UserProfile,
  { today, recentLayoff, recentRuns }: PauseReading
): ProgramState | null {
  const plan = state.runPlan;
  if (!plan) return null;
  const racing =
    profile.runMode === "race_prep" &&
    !!profile.raceGoal &&
    today <= profile.raceGoal.targetDate;
  if (!isInRecoveryOn(plan, today) && (racing || plan.mode === "rolling")) {
    const week = rebuiltFromToday(
      state,
      profile,
      today,
      recentLayoff,
      recentRuns
    );
    if (week) return week;
  }
  const week = layoutRunWeek({
    base: state,
    profile,
    weekSchedule: profile.weekSchedule ?? [],
    weeklyRunDays: getWeeklyRunTarget(profile) || 3,
    today,
    weekStart: localWeekKey(parseLocalDate(today)),
    recentLayoff,
    recentRuns,
  });
  const { manualCompletions, ...rest } = state;
  const kept = keptManualCompletions(manualCompletions, week.runDays);
  return { ...rest, ...week, ...(kept ? { manualCompletions: kept } : {}) };
}

/** Whether the plan's runs are in this week or the next, not one the
 *  rollover has still to leave: a change made on a week gone would build
 *  today's days over it. */
const inItsWeek = (state: ProgramState, today: string): boolean => {
  const week = runWeekKeyOf(state);
  return !week || week >= localWeekKey(parseLocalDate(today));
};

/**
 * The plan with what the person said on it, from today: the runs eased, or
 * off. Null with no plan to pause, or one still in a week gone by.
 */
export function pausedPlan(
  state: ProgramState,
  profile: UserProfile,
  kind: RunPauseKind,
  reading: PauseReading
): ProgramState | null {
  const plan = state.runPlan;
  if (!plan || !inItsWeek(state, reading.today)) return null;
  const { today } = reading;
  const before = plan.pause;
  const thisWeek = localWeekKey(parseLocalDate(today));
  const offFrom = before && runsOffFrom(before);
  // The runs were off until today, and start again eased: a return like any
  // other, which the pause is laid on.
  const back =
    before && runsAreOff(before) && !runsAreOff({ kind }) && reading.recentRuns
      ? backFromPause(before, today, reading.recentRuns, state)
      : null;
  const pause: RunPause = {
    kind,
    since: today,
    askedWeek: thisWeek,
    ...(before ? { from: pausedFrom(before) } : {}),
    ...(kind === "ladder"
      ? {
          stage: 1,
          stageStartedWeek: thisWeek,
          ...(back ? { before: back.before } : {}),
        }
      : {}),
    ...(offFrom ? { offFrom } : {}),
    // Off the ladder because it hurts again: someone is already looking
    // after it, so the way back is through them, not asked over.
    ...(kind === "stopped" && before?.kind === "ladder" ? { bone: true } : {}),
  };
  const open: ProgramState = {
    ...state,
    runPlan: { ...withoutPause(plan), ...(back ? { comingBack: back } : {}) },
  };
  // Runs that were off are built again before they are eased; eased ones
  // are eased from what the plan had.
  const base = before ? rebuiltPlan(open, profile, reading) : open;
  if (!base) return null;
  // A starter goal's own stages are the run and walk ladder: it starts them
  // again.
  if (kind === "ladder" && plan.mode === "starter") {
    const restarted = rebuiltPlan(
      {
        ...open,
        runPlan: {
          ...open.runPlan!,
          stage: 1,
          stageStartedWeek: thisWeek,
          // A new start: no week to do again, and no stage to go back to.
          repeatWeek: undefined,
          leftOff: undefined,
        },
      },
      profile,
      reading
    );
    return restarted && withoutRunUndo(restarted);
  }
  return withoutRunUndo(
    keepPause(base, pause, {
      from: today,
      weekSchedule: profile.weekSchedule ?? [],
      isDone: doneAlready(state, reading),
    })
  );
}

/**
 * The plan once it is better: back to its own week from today, by the weeks
 * the same days off give anyone (`comingBackFromPause`). Null with no pause
 * to end, one still in a week gone by, or the runs unread, which those weeks
 * are sized from.
 */
export function betterPlan(
  state: ProgramState,
  profile: UserProfile,
  reading: PauseReading
): ProgramState | null {
  const pause = state.runPlan?.pause;
  if (!pause || !inItsWeek(state, reading.today) || !reading.recentRuns)
    return null;
  const { today, recentRuns } = reading;
  return rebuiltPlan(
    {
      ...state,
      runPlan: {
        ...withoutPause(state.runPlan!),
        comingBack: backFromPause(pause, today, recentRuns, state),
      },
    },
    profile,
    reading
  );
}

/** The plan with the week's question answered "the same", or the bone
 *  question answered. Null with no pause. */
export function stillPaused(
  state: ProgramState,
  today: string,
  answer: Pick<RunPause, "bone"> = {}
): ProgramState | null {
  const plan = state.runPlan;
  if (!plan?.pause) return null;
  return {
    ...state,
    runPlan: {
      ...plan,
      pause: {
        ...plan.pause,
        ...answer,
        askedWeek: localWeekKey(parseLocalDate(today)),
      },
    },
  };
}

/** The programme after what the person said, or null where it can't be
 *  made. The fell-behind prompt goes with it: the runs missed were missed
 *  for this. */
export function changedPause(
  state: ProgramState,
  profile: UserProfile,
  change: RunPauseChange,
  reading: PauseReading
): ProgramState | null {
  const next =
    change.kind === "pause"
      ? pausedPlan(state, profile, change.pause, reading)
      : change.kind === "better"
        ? betterPlan(state, profile, reading)
        : stillPaused(
            state,
            reading.today,
            change.bone === undefined ? {} : { bone: change.bone }
          );
  if (!next) return null;
  const { pendingFellBehindPrompt: _prompt, ...rest } = next;
  return rest;
}

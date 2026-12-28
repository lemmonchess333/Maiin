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
import { differenceInCalendarDays } from "date-fns";
import { getScheduledRunStatus } from "@/lib/scheduledRunStatus";
import {
  liftsWait,
  PAUSE_SAVED,
  pausedFrom,
  runsAreOff,
  runsOffFrom,
  withOffRecorded,
  type RunPause,
  type RunPauseKind,
} from "@/lib/runPause";
import { getWeeklyRunTarget } from "@/lib/scheduleUtils";
import type { UserProfile } from "@/lib/auth";
import { isInRecoveryOn } from "@/lib/runPlanResolver";
import { localWeekKey, parseLocalDate } from "@/lib/dateHelpers";
import {
  runningHeldAt,
  runSessionDays,
  type DatedRun,
  type LayoffClass,
} from "./layoffDetection";
import { awaitsRollover, notCarried } from "./carriedRun";
import { keptManualCompletions, layoutRunWeek } from "./layoutRunWeek";
import { WELCOME_BACK_DAYS } from "./liftLayoff";
import {
  backFromPause,
  keepPause,
  ladderAfterOff,
  ladderStepped,
  withoutPause,
} from "./pausedRunWeek";
import { easeBackIn } from "./programEngine";
import { raceAwaitsItsEnding } from "./programMaintenance";
import type { ProgramState, ScheduledRunDay } from "./programTypes";
import { runWeekKeyOf } from "./reductionWeek";
import { easierStage } from "./returnWeek";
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

/** What an illness takes off the lifts once it is over: the share "Ease back
 *  in" takes after two weeks away (`liftLayoff.ts`), with a set fewer that
 *  week, and the weights climb back a step a session (`easeBackIn`). A
 *  Tropos heuristic. */
const LIFTS_EASED_SHARE = 0.1;

/** The programme once an illness that had the lifts waiting is over: they
 *  come back lighter. Not from two weeks on, when the welcome back asks
 *  (`WELCOME_BACK_DAYS`), nor where they are easing back already. */
function liftsBack(
  next: ProgramState,
  pause: RunPause | undefined,
  today: string
): ProgramState {
  if (
    !pause ||
    !liftsWait(pause) ||
    liftsWait(next.runPlan?.pause) ||
    pause.since >= today ||
    next.workouts.length === 0 ||
    (next.easingBack?.weeksLeft ?? 0) > 0 ||
    differenceInCalendarDays(
      parseLocalDate(today),
      parseLocalDate(pause.since)
    ) >= WELCOME_BACK_DAYS
  )
    return next;
  return easeBackIn(next, LIFTS_EASED_SHARE);
}

/** The week as it stood before the first thing said, for `RunPause.undo`. */
const weekBefore = (
  state: ProgramState,
  plan: NonNullable<ProgramState["runPlan"]>
): RunPause["undo"] => ({
  runDays: state.runDays ?? [],
  runPlan: plan,
  ...(state.easeSnapshot ? { easeSnapshot: state.easeSnapshot } : {}),
  ...(state.deloadSnapshot?.runDays
    ? { deloadRunDays: state.deloadSnapshot.runDays }
    : {}),
});

/**
 * The programme with something said by mistake taken back: the week as it
 * stood, where it is better the same day, before a run was missed. Null once
 * the day has gone, the week has been built again, or a run in it has been
 * done, moved or skipped since. A tap on "I'm ill" and one on "Better" the
 * same minute moved a run back to its old day and gave a runner who had run
 * the day before a first week back.
 */
export function takenBack(
  state: ProgramState,
  reading: PauseReading
): ProgramState | null {
  const pause = state.runPlan?.pause;
  const undo = pause?.undo;
  if (!pause || !undo || pause.since !== reading.today) return null;
  const isDone = doneAlready(state, reading);
  const statusOn = (run: ScheduledRunDay | undefined) =>
    run && getScheduledRunStatus(run);
  const before = new Map(undo.runDays.map((run) => [run.date, run]));
  // One run or marked done as the pause had it stays so: put back, the week
  // had its hard session on that day again, and the mark was on no run.
  const changed = (state.runDays ?? []).some((run) => {
    const own = before.get(run.date);
    return (
      statusOn(own) !== statusOn(run) ||
      (own?.id !== run.id && isDone(run)) ||
      (own?.templateId !== run.templateId && isDone(run))
    );
  });
  if (changed) return null;
  return {
    ...state,
    runDays: undo.runDays,
    runPlan: undo.runPlan,
    ...(undo.easeSnapshot ? { easeSnapshot: undo.easeSnapshot } : {}),
    ...(state.deloadSnapshot && undo.deloadRunDays
      ? {
          deloadSnapshot: {
            ...state.deloadSnapshot,
            runDays: undo.deloadRunDays,
          },
        }
      : {}),
  };
}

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
  const { today } = reading;
  const isRaceOver = raceAwaitsItsEnding(plan, profile, today);
  if (!plan || (!isRaceOver && !inItsWeek(state, today))) return null;
  const before = plan.pause ?? undefined;
  const thisWeek = localWeekKey(parseLocalDate(today));
  const offFrom = before && runsOffFrom(before);
  // The runs were off until today, and start again eased: a return like any
  // other, which the pause is laid on.
  const back =
    before && runsAreOff(before) && !runsAreOff({ kind }) && reading.recentRuns
      ? backFromPause(before, today, reading.recentRuns, state)
      : null;
  const most =
    before?.most ??
    (reading.recentRuns && runningHeldAt(reading.recentRuns, today, state));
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
    ...(kind === "stopped" && before?.kind === "ladder"
      ? { bone: true }
      : before?.bone !== undefined && !(kind === "ill" || kind === "cold")
        ? { bone: before.bone }
        : {}),
    ...(kind === "sore" && most ? { most } : {}),
  };
  // A race already run or missed: nothing is planned until its ending, so
  // there is no week to change.
  if (isRaceOver) return { ...state, runPlan: { ...plan, pause } };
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
  // Sunday's long run waiting for tomorrow (D4) goes back to its Sunday now:
  // the week it waited for takes none while the runs are eased or off, and
  // it was gone on Monday with Sunday's screen still promising it.
  const weekSchedule = profile.weekSchedule ?? [];
  const settled = {
    ...base,
    runDays: (base.runDays ?? []).map((run) =>
      awaitsRollover(run) ? notCarried(run, weekSchedule) : run
    ),
  };
  const paused = withoutRunUndo(
    keepPause(settled, pause, {
      from: today,
      weekSchedule,
      isDone: doneAlready(state, reading),
    })
  );
  // Said in place of another the same day, it goes back to the same week.
  const undo = before
    ? before.since === today
      ? before.undo
      : undefined
    : weekBefore(state, plan);
  return !undo || !paused.runPlan?.pause
    ? paused
    : {
        ...paused,
        runPlan: {
          ...paused.runPlan,
          pause: { ...paused.runPlan.pause, undo },
        },
      };
}

/**
 * The plan once it is better: back to its own week from today, by the weeks
 * the same days off give anyone (`comingBackFromPause`), and a new runner's
 * run-walk ladder a stage or two back (`ladderAfterOff`), or at the easier
 * stage it held through easy weeks for one more. Said the same day,
 * the week as it stood (`takenBack`). With the race behind, and nothing
 * planned until its ending, only the pause goes. Null with no pause to end,
 * one still in a week gone by, or the runs unread, which those weeks are
 * sized from.
 */
export function betterPlan(
  state: ProgramState,
  profile: UserProfile,
  reading: PauseReading
): ProgramState | null {
  const plan = state.runPlan;
  const pause = plan?.pause;
  if (!plan || !pause) return null;
  const { today, recentRuns } = reading;
  if (raceAwaitsItsEnding(plan, profile, today))
    return { ...state, runPlan: withoutPause(plan) };
  const asItStood = takenBack(state, reading);
  if (asItStood) return asItStood;
  if (!inItsWeek(state, today) || !recentRuns) return null;
  const comingBack = backFromPause(pause, today, recentRuns, state);
  const back = { ...withoutPause(plan), comingBack };
  return rebuiltPlan(
    {
      ...state,
      runPlan: runsAreOff(pause)
        ? ladderAfterOff(back, profile, comingBack, today)
        : pause.kind === "ladder"
          ? back
          : ladderStepped(back, profile, today, easierStage),
    },
    profile,
    reading
  );
}

/** A yes to the bone question from someone still running easily: the runs
 *  come off, and come back when whoever looks after it says so. */
const boneStop = (
  state: ProgramState,
  profile: UserProfile,
  reading: PauseReading
): ProgramState | null => {
  const stopped = pausedPlan(state, profile, "stopped", reading);
  return stopped && stillPaused(stopped, reading.today, { bone: true });
};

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
 *  made. The days the runs were off go on its record, and lifts that waited
 *  on an illness come back lighter. The fell-behind prompt goes with it: the
 *  runs missed were missed for this. */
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
        : change.bone && state.runPlan?.pause?.kind === "sore"
          ? boneStop(state, profile, reading)
          : stillPaused(
              state,
              reading.today,
              change.bone === undefined ? {} : { bone: change.bone }
            );
  if (!next) return null;
  const { pendingFellBehindPrompt: _prompt, ...rest } = next;
  if (change.kind === "same") return rest;
  const { runsOff } = withOffRecorded(state, reading.today);
  return liftsBack(
    { ...rest, ...(runsOff ? { runsOff } : {}) },
    state.runPlan?.pause,
    reading.today
  );
}

/** The runs from `today`, in one string, to tell a week that changed. */
const runsLeft = (
  runDays: readonly ScheduledRunDay[] | undefined,
  today: string
) =>
  (runDays ?? [])
    .filter((run) => (run.date ?? "") >= today)
    .map((run) => `${run.date} ${run.userOverride || run.templateId}`)
    .join(",");

/** What to say once a change has landed, from the programme before it and
 *  after. A new runner's week can be as easy as this already, and one taken
 *  back the same day is as it was. Read here, from the two the save held:
 *  the sheet compared the runs on screen, which the save had not reached,
 *  and said "back, starting with an easy one" over a week put back as it
 *  was. */
export function pauseSavedAs(
  change: RunPauseChange,
  before: ProgramState,
  after: ProgramState,
  today: string
): keyof typeof PAUSE_SAVED {
  if (change.kind === "same") return "same";
  const left = runsLeft(after.runDays, today);
  if (change.kind === "better") {
    const undo = before.runPlan?.pause?.undo;
    return undo && runsLeft(undo.runDays, today) === left
      ? "takenBack"
      : "better";
  }
  if (change.pause === "ladder") return "ladder";
  if (runsAreOff({ kind: change.pause })) return "off";
  return runsLeft(before.runDays, today) === left ? "unchanged" : "eased";
}

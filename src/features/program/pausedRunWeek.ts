/**
 * The one place a week of runs meets a pause (D2, `runPause.ts`). The plan
 * is built as it always is, and then the week is given what the person said
 * about it: every builder of a run week (the rollover, "Rebuild my plan", a
 * change of layout, a save of the plan, the load) hands its week through
 * here, so no way of building one brings the hard runs back while something
 * hurts.
 *
 * What a pause makes of a week is `pausedWeek` (`returnWeek.ts`).
 */
import {
  addLocalDays,
  localDateString,
  localWeekKey,
  parseLocalDate,
} from "@/lib/dateHelpers";
import { runsOffFrom, type RunPause } from "@/lib/runPause";
import type { ScheduleDay } from "@/lib/scheduleUtils";
import {
  EASED_LONG_GAP_DAYS,
  type ComingBack,
  type DatedRun,
} from "./layoffDetection";
import type { ProgramState, RunPlan, ScheduledRunDay } from "./programTypes";
import { pausedWeek } from "./returnWeek";
import { scheduleStarterWeek } from "./runScheduler";
import { nextStarterStage } from "./starterPlan";

type RunWeek = Pick<ProgramState, "runDays" | "runPlan">;

/** A run plan without its pause. */
export function withoutPause(runPlan: RunPlan): RunPlan {
  const { pause: _pause, ...plan } = runPlan;
  return plan;
}

/** The runs as the plan alone would build them from: the same state, with
 *  its pause off. */
export function unpaused<T extends Pick<ProgramState, "runPlan">>(state: T): T {
  return state.runPlan?.pause
    ? { ...state, runPlan: withoutPause(state.runPlan) }
    : state;
}

/**
 * A week the plan has built, with the pause on it. `previous` is the days
 * the week was built over: a run already eased for this pause and kept is
 * not eased a second time. A week with no plan (free running) has nothing
 * to pause, and the pause goes with the plan.
 */
export function keepPause<T extends RunWeek>(
  week: T,
  pause: RunPause | undefined,
  options: {
    /** The first day the pause changes. */
    from: string;
    weekSchedule: readonly ScheduleDay[];
    isDone?: (run: ScheduledRunDay) => boolean;
    previous?: readonly ScheduledRunDay[];
  }
): T {
  const { runPlan } = week;
  if (!pause || !runPlan) return week;
  const runDays = week.runDays ?? [];
  const weekKey =
    runDays.find((run) => run.weekKey && (run.date ?? "") >= options.from)
      ?.weekKey ??
    runDays.at(-1)?.weekKey ??
    runPlan.emptyRunWeekKey ??
    localWeekKey(parseLocalDate(options.from));
  const eased = new Set(
    (options.previous ?? []).map((run) => `${run.date} ${run.templateId}`)
  );
  const paused = pausedWeek(runDays, pause, {
    from: options.from,
    isDone: (run) =>
      options.isDone?.(run) === true ||
      eased.has(`${run.date} ${run.templateId}`),
    held: {
      km: runPlan.blockInputs?.heldLongKm,
      minutes: runPlan.blockInputs?.heldLongMinutes,
    },
    ladder:
      pause.kind === "ladder"
        ? scheduleStarterWeek({
            weekSchedule: [...options.weekSchedule],
            weekStart: weekKey,
            stage: pause.stage ?? 1,
            from: options.from,
          })
        : [],
  });
  const { emptyRunWeekKey: _stale, ...plan } = runPlan;
  return {
    ...week,
    runDays: paused.runDays,
    runPlan: {
      ...plan,
      // A race plan is moved on from its runs' week, so an empty one keeps
      // its key (`runWeekKeyOf`).
      ...(paused.runDays.length === 0 ? { emptyRunWeekKey: weekKey } : {}),
      pause: paused.pause,
    },
  };
}

/** The latest day run before `day`, or the day before `since`. */
function lastRunBefore(
  day: string,
  since: string,
  runs: readonly DatedRun[] | null
): string {
  const before = (runs ?? [])
    .flatMap((run) => (run.date && run.date < day ? [run.date] : []))
    .sort()
    .at(-1);
  return before ?? localDateString(addLocalDays(parseLocalDate(since), -1));
}

/** The return a plan is built for once a pause is over on `day`: the week
 *  back easy and the next with one hard session, whatever the gap (A2). Two
 *  weeks or more without a run is the step the same gap gets when nothing
 *  was said: the plan had no runs on it to miss, so the step is set here. */
export function backFromPause(
  pause: RunPause,
  day: string,
  runs: readonly DatedRun[] | null
): ComingBack {
  const offFrom = runsOffFrom(pause);
  const lastRun = lastRunBefore(day, pause.since, runs);
  const longGap = localDateString(
    addLocalDays(parseLocalDate(lastRun), EASED_LONG_GAP_DAYS)
  );
  return {
    lastRun,
    back: day,
    step: day >= longGap ? "reduced" : "eased",
    climb: pause.kind === "ladder" ? "week" : "long",
    ...(offFrom ? { offFrom } : {}),
  };
}

/** The pause as the week starting `weekLeft` is left: a ladder's stage
 *  moved by the runs done in it (`nextStarterStage`), and null once its
 *  last is done. */
export function pauseAfterWeek(
  pause: RunPause,
  weekLeft: string,
  runs: readonly DatedRun[] | null
): RunPause | null {
  if (pause.kind !== "ladder") return pause;
  const stage = pause.stage ?? 1;
  const started = pause.stageStartedWeek ?? weekLeft;
  const step = nextStarterStage(stage, weekLeft, runs, started);
  if (step.finished) return null;
  return step.stage === stage
    ? { ...pause, stage, stageStartedWeek: started }
    : {
        ...pause,
        stage: step.stage,
        stageStartedWeek: localWeekKey(
          addLocalDays(parseLocalDate(weekLeft), 7)
        ),
      };
}

/**
 * A paused plan as the weeks ahead are drawn from it: as if it were better
 * on the Monday after `today`. The weeks ahead of a pause aren't known, and
 * drawing them all paused would say it lasts to race day.
 */
export function asIfBetter<T extends RunWeek>(
  state: T,
  today: string,
  runs: readonly DatedRun[] | null
): T {
  const pause = state.runPlan?.pause;
  if (!pause || !state.runPlan) return state;
  const monday = localWeekKey(addLocalDays(parseLocalDate(today), 7));
  return {
    ...state,
    runPlan: {
      ...withoutPause(state.runPlan),
      comingBack: { ...backFromPause(pause, monday, runs), expected: true },
    },
  };
}

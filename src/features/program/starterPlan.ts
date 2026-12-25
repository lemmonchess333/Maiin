import {
  addLocalDays,
  localDateString,
  localWeekKey,
  parseLocalDate,
  weekPosition,
} from "@/lib/dateHelpers";
import type { ScheduleDay } from "@/lib/scheduleUtils";
import {
  RUN_WALK_TEMPLATE_IDS,
  STARTER_NONSTOP_TEMPLATE_IDS,
} from "@/lib/workoutTemplates";
import type { DatedRun } from "./layoffDetection";
import { countsForLadder, ranThatDay } from "./ranAllOfIt";

/**
 * The starter goal (Run9's reopening): a new runner's plan to 30 minutes
 * without stopping, with stages that can span multiple weeks. Run20's ladder gives the
 * first six, ending on 20 minutes non-stop; then a week each of 20, 25 and
 * 30 minutes non-stop. It ends where NHS Couch to 5K ends, and like it can
 * take longer than nine weeks: a stage moves on only once enough distinct
 * running days have been completed,
 * so the end has no date.
 *
 * What a week moving on does with the stage is here, as pure functions of
 * the stage and the runner's runs. Which of them count is decided in
 * `ranAllOfIt.ts`. Placing a week's runs is `scheduleStarterWeek` in
 * `runScheduler.ts`.
 */
export const STARTER_STAGE_TEMPLATE_IDS = [
  ...RUN_WALK_TEMPLATE_IDS,
  ...STARTER_NONSTOP_TEMPLATE_IDS,
] as const;

/** Nine stages, not a fixed nine-week deadline. */
export const STARTER_STAGES = STARTER_STAGE_TEMPLATE_IDS.length;

/**
 * Distinct running days in a week that make it done, the stage then moving on. Two of
 * three planned is enough; with two a week, both. Only a run that was run in full counts
 * (`countsForLadder`), one outside the plan too, and one credit per day, so duplicate
 * imports cannot advance the stage.
 */
export const STARTER_RUNS_FOR_A_DONE_WEEK = 2;

/** The most runs a starter week plans: two or three, three by default. */
export const STARTER_MOST_RUNS_A_WEEK = 3;

/** C3: how many of the run days chosen a new runner's first plan takes, and so
 *  the fewest setup asks them to pick: it stopped someone who chose five until
 *  they picked two days their plan would leave empty. */
export const newRunnerRunDays = (chosen: number): number =>
  Math.min(STARTER_MOST_RUNS_A_WEEK, chosen);

/**
 * Weeks in a row without a run after which the stage steps back. A
 * shorter gap holds it: the week repeats until it is done.
 */
export const STARTER_STEP_BACK_EMPTY_WEEKS = 3;

/**
 * How many stages a break that long steps back, unless the runner says
 * otherwise (E2, `ladderChoice.ts`): two, the smallest "few". It was one,
 * and nothing was said. A Tropos heuristic.
 */
export const LADDER_STAGES_BACK = 2;

/** The stage a break steps back to from `stage`. */
export const stageAfterBreak = (stage: number): number =>
  Math.max(1, stage - LADDER_STAGES_BACK);

/** A break goes on: another two stages back after six weeks, and the first
 *  stage after twelve. Someone half a year away came back to 8 minutes'
 *  running at a time, two stages from where they left. Tropos heuristics. */
export const LADDER_BACK_AGAIN_EMPTY_WEEKS = 6;
export const LADDER_RESTART_EMPTY_WEEKS = 12;

/** The stage to come back to at the end of the week that makes `empty` in a
 *  row without a run, or null for a week that moves nothing: each step is
 *  taken once, however long the break grows. */
function stageAfterEmptyWeeks(stage: number, empty: number): number | null {
  if (empty === LADDER_RESTART_EMPTY_WEEKS) return 1;
  return empty === STARTER_STEP_BACK_EMPTY_WEEKS ||
    empty === LADDER_BACK_AGAIN_EMPTY_WEEKS
    ? stageAfterBreak(stage)
    : null;
}

/** The stage to come back to after `days` with the runs taken off (D2): one
 *  back from a week, a Tropos heuristic, then the steps of a break. */
export function stageAfterDaysOff(stage: number, days: number): number {
  if (days < 7) return stage;
  if (days < STARTER_STEP_BACK_EMPTY_WEEKS * 7) return Math.max(1, stage - 1);
  if (days >= LADDER_RESTART_EMPTY_WEEKS * 7) return 1;
  const once = stageAfterBreak(stage);
  return days < LADDER_BACK_AGAIN_EMPTY_WEEKS * 7
    ? once
    : stageAfterBreak(once);
}

/** A stage held to the ladder, 1 to `STARTER_STAGES`. */
export function clampStarterStage(stage: number): number {
  if (!Number.isFinite(stage)) return 1;
  return Math.min(STARTER_STAGES, Math.max(1, Math.trunc(stage)));
}

/** The session every run in a stage's week takes. */
export function starterTemplateId(stage: number): string {
  return STARTER_STAGE_TEMPLATE_IDS[clampStarterStage(stage) - 1];
}

/** The week key `weeks` weeks after `weekKey` (before it when negative). */
export function weekKeyAfter(weekKey: string, weeks: number): string {
  return localWeekKey(addLocalDays(parseLocalDate(weekKey), weeks * 7));
}

/** How many of the run days fall in the week starting `weekKey`. */
export function runsInWeek(
  runDays: readonly string[],
  weekKey: string
): number {
  const end = localDateString(addLocalDays(parseLocalDate(weekKey), 7));
  return new Set(runDays.filter((day) => day >= weekKey && day < end)).size;
}

/**
 * The weeks in a row with no run, ending with the week starting `weekKey`:
 * 0 when that week has one. Counted no further than one past the longest
 * gap that moves the ladder, which is as far as anything asks.
 */
export function emptyWeeksEndingWith(
  runDays: readonly string[],
  weekKey: string
): number {
  let empty = 0;
  while (
    empty <= LADDER_RESTART_EMPTY_WEEKS &&
    runsInWeek(runDays, weekKeyAfter(weekKey, -empty)) === 0
  ) {
    empty++;
  }
  return empty;
}

/** The first day a run counts towards the stage of the week starting
 *  `weekKey`: the stage's first week, at most two weeks back. A reader of
 *  the runs a stage is weighed by reads from here. */
export function starterCreditStart(
  weekKey: string,
  stageStartedWeek = weekKey
): string {
  const recentStart = weekKeyAfter(weekKey, -2);
  return stageStartedWeek > recentStart ? stageStartedWeek : recentStart;
}

/** Distinct recent running days at this stage. A long absence must not
 * reuse old credits; the three-week window matches the existing step-back
 * policy, not a claim about a medically safe recovery interval. */
export function starterStageRunDays(
  runDays: readonly string[],
  weekKey: string,
  stageStartedWeek = weekKey
): string[] {
  const end = weekKeyAfter(weekKey, 1);
  const creditStart = starterCreditStart(weekKey, stageStartedWeek);
  return [
    ...new Set(runDays.filter((day) => day >= creditStart && day < end)),
  ].sort();
}

/** What a stage's runs so far come to (`starterStageCredit`). */
export interface StarterStageCredit {
  /** The distinct days with a run that counts, oldest first. */
  days: string[];
  /** The day the stage was done, null while it isn't. */
  doneOn: string | null;
  /** The last stage has its runs, but none the runner said they ran all
   *  of. */
  needsYes: boolean;
}

/**
 * The runs counted for `stage` by the end of the week starting `weekKey`
 * (`countsForLadder`, over `starterStageRunDays`'s window), and the day they
 * made it done. The last stage is the goal itself, so it takes one "Yes"
 * besides: a length alone can't say that 30 minutes held no walking.
 */
export function starterStageCredit(
  stage: number,
  runs: readonly DatedRun[],
  weekKey: string,
  stageStartedWeek = weekKey
): StarterStageCredit {
  const session = starterTemplateId(stage);
  const daysOf = (counted: readonly DatedRun[]) =>
    starterStageRunDays(
      counted.flatMap((run) => (run.date ? [run.date] : [])),
      weekKey,
      stageStartedWeek
    );
  const counted = runs.filter((run) => countsForLadder(run, session));
  const days = daysOf(counted);
  const enough = days[STARTER_RUNS_FOR_A_DONE_WEEK - 1] ?? null;
  if (enough === null || clampStarterStage(stage) < STARTER_STAGES)
    return { days, doneOn: enough, needsYes: false };
  const said = daysOf(counted.filter((run) => run.ranAll === "all"))[0];
  if (!said) return { days, doneOn: null, needsYes: true };
  return { days, doneOn: said > enough ? said : enough, needsYes: false };
}

/** Where the starter stands once the week left behind is weighed. */
export type StarterStep =
  | { finished: false; stage: number }
  | { finished: true; stage: number; on: string };

/**
 * The stage for the week after the one starting `weekLeft`, given the
 * runner's recent runs and marks (`withMarkedRuns`). Distinct days since this
 * stage began accumulate across weeks, so one available day does not block
 * progress. The last stage's done week finishes the goal, `on` the day it was
 * done. A week not done repeats the
 * stage, except that the week completing a gap of
 * `STARTER_STEP_BACK_EMPTY_WEEKS` with no run steps it back
 * (`stageAfterBreak`), and a longer one again (`stageAfterEmptyWeeks`), never
 * below the first. A run that did not count still fills its week. A stage that
 * began inside the gap, `stageStartedWeek`, is one the runner chose on coming
 * back (E2), and holds.
 *
 * `runs` null means the runs could not be read: the stage holds, rather
 * than be weighed against a week that looks empty and isn't.
 *
 * They are the most recent saved runs (`fetchRecentLayoff`'s window).
 * A week weighed is never older than the weeks since the plan last moved,
 * so the window holds it unless more runs were saved since than it reads.
 */
export function nextStarterStage(
  stage: number,
  weekLeft: string,
  runs: readonly DatedRun[] | null,
  stageStartedWeek?: string
): StarterStep {
  const current = clampStarterStage(stage);
  if (!runs) return { finished: false, stage: current };
  const { doneOn } = starterStageCredit(
    current,
    runs,
    weekLeft,
    stageStartedWeek
  );
  if (doneOn) {
    return current >= STARTER_STAGES
      ? { finished: true, stage: current, on: doneOn }
      : { finished: false, stage: current + 1 };
  }
  const runDays = runs.flatMap((run) =>
    run.date && ranThatDay(run) ? [run.date] : []
  );
  const back = stageAfterEmptyWeeks(
    current,
    emptyWeeksEndingWith(runDays, weekLeft)
  );
  if (
    back !== null &&
    (!stageStartedWeek ||
      stageStartedWeek <=
        weekKeyAfter(weekLeft, 1 - STARTER_STEP_BACK_EMPTY_WEEKS))
  ) {
    return { finished: false, stage: back };
  }
  return { finished: false, stage: current };
}

/**
 * The stage a break stepped the ladder back from, kept so the welcome back
 * can offer it ("Where I left off", E2), after the week starting `weekLeft`:
 * `stage` when that week stepped it back to `next`, else the one kept
 * (`leftOff`) until a run is done or the ladder moves. A stage that began as
 * the break did (`stageStartedWeek`) was never run: the one before it is
 * where they left off.
 */
export function leftOffAfterWeek(
  stage: number,
  next: number,
  leftOff: number | undefined,
  weekLeft: string,
  runs: readonly DatedRun[] | null,
  stageStartedWeek?: string
): number | undefined {
  if (next < stage)
    return (
      leftOff ??
      (stageStartedWeek &&
      stageStartedWeek >=
        weekKeyAfter(weekLeft, 1 - STARTER_STEP_BACK_EMPTY_WEEKS)
        ? Math.max(1, stage - 1)
        : stage)
    );
  if (next > stage) return undefined;
  const ran = (runs ?? []).flatMap((run) =>
    run.date && ranThatDay(run) ? [run.date] : []
  );
  return runsInWeek(ran, weekLeft) > 0 ? undefined : leftOff;
}

/**
 * The weekdays a starter week plans its runs on: the schedule's run days
 * (a run day, or a day of both), as a race plan's are, up to
 * `STARTER_MOST_RUNS_A_WEEK`. With more run days than that, the ones with
 * the most rest between them, the week taken round from Sunday to Monday;
 * then the most without a lift; then the earliest in the week. Adjacent
 * selections are reduced even when fewer than four days were selected.
 */
export function starterRunSlots(
  weekSchedule: readonly ScheduleDay[]
): number[] {
  const slots = weekSchedule
    .filter((d) => d.type === "run" || d.type === "both")
    .map((d) => d.day)
    .filter((day) => Number.isInteger(day) && day >= 0 && day <= 6)
    .filter((day, i, all) => all.indexOf(day) === i)
    .sort((a, b) => weekPosition(a) - weekPosition(b));
  const runOnly = new Set(
    weekSchedule.filter((d) => d.type === "run").map((d) => d.day)
  );
  const smallestGap = (pick: number[]): number => {
    const at = pick.map(weekPosition);
    return Math.min(
      ...at.map((p, i) => (i + 1 < at.length ? at[i + 1] - p : at[0] + 7 - p))
    );
  };
  const withoutLift = (pick: number[]) =>
    pick.filter((d) => runOnly.has(d)).length;
  // At most 128 subsets. Maximize available sessions WITHOUT creating an
  // adjacent pair, including Sunday/Monday. Availability is not permission
  // to add an unselected day or overwrite a lifting day.
  let best: number[] = [];
  for (let mask = 1; mask < 1 << slots.length; mask++) {
    const pick = slots.filter((_, i) => (mask & (1 << i)) !== 0);
    if (pick.length > STARTER_MOST_RUNS_A_WEEK || smallestGap(pick) < 2)
      continue;
    if (
      pick.length > best.length ||
      (pick.length === best.length &&
        (smallestGap(pick) > smallestGap(best) ||
          (smallestGap(pick) === smallestGap(best) &&
            withoutLift(pick) > withoutLift(best))))
    )
      best = pick;
  }
  return best;
}

/**
 * The day a new runner's first weeks end (`newRunnerUntil`), for a starter
 * at `stage` in the week starting `weekKey`. A race plan made from here
 * builds from where the starter reached rather than from the calendar:
 * Run20 counts run-walk weeks back from this day and then adds five minutes
 * a week, so the stage's week lines up with Run20's week of the same
 * running: the first six with the ladder's six, the seventh (20 minutes
 * again) with the ladder's last, the eighth with 25 minutes and the ninth
 * with 30. For a finished starter, `weekKey` is the week it finished, and
 * the weeks after it build on from 30 minutes.
 */
export function starterNewRunnerUntil(stage: number, weekKey: string): string {
  const at = clampStarterStage(stage);
  const ladder = RUN_WALK_TEMPLATE_IDS.length;
  // Weeks from this one to the day Run20's first weeks end: one for the
  // ladder's last week, none for the first week after it.
  const weeksToEnd = at <= ladder ? ladder + 1 - at : ladder + 2 - at;
  return weekKeyAfter(weekKey, weeksToEnd);
}

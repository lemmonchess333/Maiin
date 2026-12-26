import { RUN_TEMPLATES, isRunWalkTemplateId } from "@/lib/workoutTemplates";
import { isVolumeEligible } from "@/lib/runStatsEligibility";
import type { RanAll } from "@/types/run";
import type { DatedRun } from "./layoffDetection";
import type { ProgramState } from "./programTypes";

/**
 * "Did you run all of it?": what a run tells the run-walk ladder, whether
 * it is the starter goal's (`nextStarterStage`) or a new runner's first
 * weeks in a race or rolling plan (`advanceRunWalk`).
 *
 * Any saved run used to count, so nine weeks of walking "finished" 30
 * minutes without stopping, and a run marked done by hand counted for
 * nothing. The runner's own answer decides now, and only without one does
 * the length of the run stand in for it.
 */

/** The answers, as the finish screen, the run's notes and Mark as done
 *  offer them. */
export const RAN_ALL_OPTIONS: ReadonlyArray<{ value: RanAll; label: string }> =
  [
    { value: "all", label: "Yes" },
    { value: "some", label: "Walked some" },
    { value: "short", label: "Stopped early" },
  ];

export const RAN_ALL_QUESTION = "Did you run all of it?";

/** A stored answer, or null for none. */
export function asRanAll(value: unknown): RanAll | null {
  return value === "all" || value === "some" || value === "short"
    ? value
    : null;
}

/**
 * How much of the stage's session a run with no answer must last to count:
 * a Tropos heuristic. Every session on the ladder is still 80% long with
 * its cool-down walk left out, so ending after the last run counts and
 * stopping before it does not.
 */
export const UNANSWERED_RUN_SHARE = 0.8;

/** Whether the question is asked of a run: one of the ladder's own
 *  sessions, or any run while the starter goal is the plan, since that is
 *  what its stages are weighed by. */
export function asksRanAll(
  templateId: string | null | undefined,
  starterRunning: boolean
): boolean {
  return starterRunning || isRunWalkTemplateId(templateId);
}

/** Whether the runner ran that day, for the gap that steps the ladder back:
 *  a saved run that counts anywhere, or one marked done. */
export function ranThatDay(run: DatedRun): boolean {
  return run.markedDone === true || isVolumeEligible(run);
}

/**
 * Whether a run counts for the ladder stage whose session is `sessionId`.
 *
 * - "Walked some" and "Stopped early" never do.
 * - Nor does a run of an earlier session on the ladder, whatever its answer:
 *   swapping one in is a way to go again, not a way on (E2).
 * - "Yes" does for a session off the ladder. For any other run it says the
 *   run had no walks in it, not that it was long enough, so the run must
 *   also last most of the stage's session.
 * - No answer (skipped, or a run from Apple Health or the Watch alone): the
 *   run counts if it lasted most of the session. A mark with no answer says
 *   nothing about either, and does not.
 */
export function countsForLadder(run: DatedRun, sessionId: string): boolean {
  if (!ranThatDay(run)) return false;
  if (run.ranAll === "some" || run.ranAll === "short") return false;
  if (isRunWalkTemplateId(run.templateId) && isEarlierSession(run, sessionId))
    return false;
  if (run.ranAll === "all" && isRunWalkTemplateId(run.templateId)) return true;
  if (run.markedDone && run.ranAll !== "all") return false;
  const session = templateSeconds(sessionId);
  return session > 0 && (run.duration ?? 0) >= session * UNANSWERED_RUN_SHARE;
}

/** Whether a ladder run is from before the stage's session: its longest run
 *  is shorter. The ladder's last session and the starter's first non-stop
 *  one are both 20 minutes in one go, and count for each other. */
function isEarlierSession(run: DatedRun, sessionId: string): boolean {
  const longest = (id: string | undefined) =>
    Math.max(
      0,
      ...(RUN_TEMPLATES.find((t) => t.id === id)?.config.runWalk?.runSecs ?? [])
    );
  return longest(run.templateId) < longest(sessionId);
}

function templateSeconds(id: string | undefined): number {
  return (RUN_TEMPLATES.find((t) => t.id === id)?.estimatedDuration ?? 0) * 60;
}

/**
 * The saved runs with the plan's runs marked done by hand beside them, as
 * the ladder weighs both. A mark is dated by the day its run was planned
 * on, which holds when it is made later in the week, and reads the weeks
 * the rollover kept (`runWeekHistory`), as far back as a stage's credit
 * goes. A mark that counts another day's saved run is left out: that run
 * speaks for itself.
 *
 * A mark has no distance, so every reader of the runs that gates on
 * `isVolumeEligible` (the layoff, the longest run, the pace) passes it over.
 */
export function withMarkedRuns(
  runs: readonly DatedRun[],
  state:
    | Pick<ProgramState, "runDays" | "manualCompletions" | "runWeekHistory">
    | null
    | undefined
): DatedRun[] {
  const marked: DatedRun[] = [];
  const weeks = [
    ...(state?.runWeekHistory ?? []),
    {
      runDays: state?.runDays ?? [],
      manualCompletions: state?.manualCompletions,
    },
  ];
  for (const week of weeks) {
    for (const day of week.runDays) {
      const mark = day.id ? week.manualCompletions?.[day.id] : undefined;
      if (!mark || mark.savedRunId || !day.date) continue;
      const templateId = day.userOverride ?? day.templateId;
      marked.push({
        date: day.date,
        templateId,
        markedDone: true,
        // Said to be all of the session: its length is the session's.
        duration: mark.ranAll === "all" ? templateSeconds(templateId) : 0,
        distance: 0,
        ...(mark.ranAll ? { ranAll: mark.ranAll } : {}),
      });
    }
  }
  return marked.length > 0 ? [...runs, ...marked] : [...runs];
}

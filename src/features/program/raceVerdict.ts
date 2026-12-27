/**
 * Whether a race was run: the one rule for it. The week after it for the
 * lifts (`afterRace.ts`), the easy weeks a next race keeps after a marathon
 * (`recoveryRace.ts`) and the running a new plan starts from
 * (`usualRunning.ts`) all ask it here. Two rules said different things of one
 * race: a watch that died at 36 km of a marathon had the next plan start on
 * half the running, with intervals four days after the race.
 *
 * Its own file, because `afterRace.ts` reads `recoveryRace.ts`.
 */
import {
  addLocalDays,
  localDateString,
  parseLocalDate,
} from "@/lib/dateHelpers";
import { offOn } from "@/lib/runPause";
import {
  getScheduledRunStatus,
  isScheduledRunCompleted,
} from "@/lib/scheduledRunStatus";
import type { ProgramState, RunPlan, ScheduledRunDay } from "./programTypes";

/** A week's planned runs and the ones marked done by hand: the plan's own
 *  week, or one it kept as it ended. */
interface PlannedWeek {
  runDays?: readonly {
    id?: string;
    type?: string;
    date?: string;
    status?: string;
    completed?: boolean;
  }[];
  manualCompletions?: Readonly<Record<string, unknown>>;
}

/** What says which race a plan's week follows, and whether it was run. */
export type RacedPlan = Partial<
  Pick<
    ProgramState,
    | "raceWeek"
    | "raceRun"
    | "raceUnrun"
    | "recoveringFrom"
    | "liftWeekKey"
    | "runsOff"
  >
> &
  PlannedWeek & {
    runWeekHistory?: readonly PlannedWeek[];
    runPlan?: Omit<Partial<RunPlan>, "doneByHand"> | null;
  };

/** The saved runs, null or absent when they weren't read. */
export type SavedRuns = readonly { date?: string }[] | null | undefined;

/** The race's own row, on the plan's week or on the one that held it, and
 *  whether it was ticked by hand. */
function raceRow(state: RacedPlan, raceDay: string) {
  for (const week of [state, ...(state.runWeekHistory ?? [])]) {
    const row = week.runDays?.find(
      (run) => run.type === "race" && run.date === raceDay
    );
    if (row)
      return { row, ticked: !!row.id && !!week.manualCompletions?.[row.id] };
  }
  return null;
}

/** Whether the plan had the person's runs off, or on the run and walk steps
 *  (D2), on race day and since before it. Said on the day itself, it says
 *  nothing of a race that may be behind them: sore at the finish, or ill
 *  that evening. */
export function runsWereOff(state: RacedPlan, raceDay: string): boolean {
  const pause = state.runPlan?.pause;
  const isOff = (day: string) =>
    offOn(state, day).runs || (pause?.kind === "ladder" && pause.since <= day);
  return (
    isOff(raceDay) &&
    isOff(localDateString(addLocalDays(parseLocalDate(raceDay), -1)))
  );
}

/**
 * - "run": any run saved that day, however short, the race ticked by hand, or
 *   the recovery that logging it starts, whatever was said before it.
 * - "not-run": the person said so. The race's day was skipped, or their runs
 *   were off since before it (`runsWereOff`) and none was saved. Runs that
 *   couldn't be read are never taken for none, unless the server read them
 *   and marked the race.
 * - "no-show": nobody said anything, and the server found no run of it three
 *   days on (`race_no_show`).
 * - "unsaid": nothing said and nothing found yet.
 *
 * Someone who says nothing may have run it without the app, so the week after
 * is a light one for the last two as it is for "run" (`raceNotRun`), and a
 * new plan starts on less (`usualRunning`). The second week after a marathon
 * is not laid for a "no-show" (`raceStands`), and the easy weeks a next race
 * keeps are for "run" alone (`raceBehindPlan`): the race editor asks for the
 * race to be logged first.
 */
export function raceVerdict(
  state: RacedPlan,
  raceDay: string,
  runs?: SavedRuns
): "run" | "not-run" | "no-show" | "unsaid" {
  const { runPlan: plan, raceRun } = state;
  const said = raceRow(state, raceDay);
  if (
    // The server's own answer, from a run it matched to the race, or the
    // plan's since, from this rule.
    plan?.recoveryRace?.targetDate === raceDay ||
    state.recoveringFrom?.targetDate === raceDay ||
    (plan?.phase === "recovery" && plan.raceGoal?.targetDate === raceDay) ||
    // A run another phone read.
    (raceRun?.saved && raceRun.targetDate === raceDay) ||
    runs?.some((run) => run.date === raceDay) ||
    (said &&
      (said.ticked ||
        said.row.completed ||
        isScheduledRunCompleted(
          getScheduledRunStatus(said.row as ScheduledRunDay)
        ) ||
        (!!said.row.id && plan?.completedRaces?.includes(said.row.id))))
  )
    return "run";
  const isMarked =
    said?.row.status === "race_no_show" ||
    (raceRun?.noShow && raceRun.targetDate === raceDay);
  if (
    said?.row.status === "skipped" ||
    ((runs || isMarked) && runsWereOff(state, raceDay))
  )
    return "not-run";
  return isMarked ? "no-show" : "unsaid";
}

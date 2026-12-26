/**
 * What Reset programme keeps of the plan it replaces. A change of lift days
 * in the weekly layout goes the same way. The lifts are built again from week
 * 1; the runs stay where they are (`layoutRunWeek`), so what was said, done
 * and planned about them stays too. So do the light legs of race week and of
 * the weeks after a long race, with the weights they go back to.
 *
 * The save replaces the whole programme, so a field nobody names is deleted:
 * a race to be run easy went back to its goal time and splits with nothing
 * said. `resetKeeps.test.ts` lists every field of a programme and says which
 * it is, so a new one has to be decided there.
 */
import { localWeekKey, parseLocalDate } from "@/lib/dateHelpers";
import { keepingOffRecord } from "@/lib/runPause";
import type { ScheduleDay } from "@/lib/scheduleUtils";
import { legsStillBack } from "./afterRace";
import { lightLegsReach } from "./beforeRace";
import { tookOutCalfRaise } from "./calfRaise";
import { keepWeekLighter, raceRunKept, withClimbsKept } from "./planBuilder";
import type { ProgramState } from "./programTypes";
import { easeIsThisWeeks } from "./reductionWeek";
import { keptManualCompletions } from "./layoutRunWeek";

/** What a reset is read with: the day, the days the new plan lifts on, and
 *  the saved runs, which say whether a race was run (`raceNotRun`). */
interface ResetOn {
  today: string;
  schedule: readonly ScheduleDay[];
  recentRuns?: readonly { date?: string }[] | null;
}

/**
 * The first week of the lifts built again. In race week and the weeks after
 * a long race it has the same light legs a save of the lift plan keeps
 * (`keepWeekLighter`), and what the next weeks read them from. Started over
 * in the week after a marathon, the plan had its full sets two days after the
 * race, at half weights that were then its own for good. Any other week
 * starts as a plan does, but for the lifts still climbing back.
 */
function firstWeekOn(
  base: ProgramState,
  rebuilt: ProgramState,
  { today, schedule, recentRuns }: ResetOn
): Partial<ProgramState> {
  const thisWeek = localWeekKey(parseLocalDate(today));
  const isLight =
    (base.liftWeekKey ?? thisWeek) === thisWeek &&
    (base.raceWeek === "race" ||
      base.raceWeek === "after" ||
      legsStillBack(base) ||
      // The week before an early-week race: its last days are race week's.
      (base.raceWeek === "taper" && lightLegsReach(base.runPlan, thisWeek)));
  if (!isLight) return { workouts: withClimbsKept(base, rebuilt.workouts) };
  const input = {
    existingState: base,
    preserveHistory: true,
    currentDate: today,
    recentRuns,
  };
  return {
    workouts: keepWeekLighter(input, rebuilt.workouts, schedule),
    ...(base.currentPhase === "deload"
      ? { currentPhase: base.currentPhase }
      : {}),
    raceWeek: base.raceWeek,
    raceRun: raceRunKept(input),
  };
}

/** The programme built again with what it keeps of `base` on it. */
export function withKeptOnReset(
  base: ProgramState | null,
  rebuilt: ProgramState,
  on: ResetOn
): ProgramState {
  if (!base) return rebuilt;
  // A run marked done by hand on a day the week still has stays done.
  const manualCompletions = keptManualCompletions(
    base.manualCompletions,
    rebuilt.runDays ?? []
  );
  // "Run it easy" stands while its race does (`easyRace.ts`).
  const easyRaceOn =
    base.easyRaceOn === rebuilt.runPlan?.raceGoal?.targetDate
      ? base.easyRaceOn
      : undefined;
  // This week's easier runs are still in the week, so their Undo is.
  const easeSnapshot =
    base.easeSnapshot &&
    easeIsThisWeeks({ ...rebuilt, easeSnapshot: base.easeSnapshot })
      ? base.easeSnapshot
      : undefined;
  const kept: Partial<ProgramState> = {
    ...firstWeekOn(base, rebuilt, on),
    // Blk2: the rebuild is in the block's own terms, since `primaryGoal`
    // during a block is its focus.
    trainingBlock: base.trainingBlock,
    manualCompletions,
    easyRaceOn,
    easeSnapshot,
    // The run weeks as they ended: what the review counts, and what
    // Sunday's long run is offered from on Monday.
    runWeekHistory: base.runWeekHistory,
    // The run days gone by that the plan gave no run on, for the streak.
    restedRunDays: base.restedRunDays,
    // A question about last week's runs, not answered yet.
    pendingFellBehindPrompt: base.pendingFellBehindPrompt,
    // A race left as not run, whose run can still come in.
    raceUnrun: base.raceUnrun,
    // The marathon just run, where no plan is left to hold it: the next race
    // booked keeps its easy weeks.
    recoveringFrom: base.recoveringFrom,
    // The calf raise the person took out for good.
    calfRaiseOut: tookOutCalfRaise(base) ? true : undefined,
  };
  const next: ProgramState = { ...rebuilt };
  for (const [key, value] of Object.entries(kept))
    if (value !== undefined) Object.assign(next, { [key]: value });
  // And the days the plan held off for being ill or hurt.
  return keepingOffRecord(base, next, on.today);
}

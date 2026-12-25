/**
 * What Reset programme keeps of the plan it replaces. A change of lift days
 * in the weekly layout goes the same way. The lifts are built again from week
 * 1; the runs stay where they are (`layoutRunWeek`), so what was said, done
 * and planned about them stays too.
 *
 * The save replaces the whole programme, so a field nobody names is deleted:
 * a race to be run easy went back to its goal time and splits with nothing
 * said. `resetKeeps.test.ts` lists every field of a programme and says which
 * it is, so a new one has to be decided there.
 */
import { keepingOffRecord } from "@/lib/runPause";
import type { ProgramState } from "./programTypes";
import { easeIsThisWeeks } from "./reductionWeek";
import { keptManualCompletions } from "./layoutRunWeek";

/** The programme built again with what it keeps of `base` on it. */
export function withKeptOnReset(
  base: ProgramState | null,
  rebuilt: ProgramState,
  today: string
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
  };
  const next: ProgramState = { ...rebuilt };
  for (const [key, value] of Object.entries(kept))
    if (value !== undefined) Object.assign(next, { [key]: value });
  // And the days the plan held off for being ill or hurt.
  return keepingOffRecord(base, next, today);
}

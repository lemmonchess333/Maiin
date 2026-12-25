/**
 * Where to pick up after three weeks away, written to the plan (E2). The
 * question and its two answers are `ladderChoice.ts`'s; this rebuilds the
 * week, so it loads the scheduler, which Home does not.
 */
import { localWeekKey, parseLocalDate } from "@/lib/dateHelpers";
import type { UserProfile } from "@/lib/auth";
import { RUN_WALK_TEMPLATE_IDS } from "@/lib/workoutTemplates";
import { returnQuestion, withLadder, type ReturnStage } from "./ladderChoice";
import type { ProgramState, RunPlan } from "./programTypes";
import { rebuiltPlan, type PauseReading } from "./runPauseChange";
import { weekKeyAfter } from "./starterPlan";

/**
 * The plan at the stage chosen on coming back, its runs built from today.
 * The stage counts from this week, so the weeks away can't step it back
 * again. Null where the question no longer stands.
 */
export function withReturnStage(
  state: ProgramState,
  profile: UserProfile,
  choice: ReturnStage,
  daysAway: number,
  reading: PauseReading
): ProgramState | null {
  const question = returnQuestion(state, profile, reading.today, daysAway);
  const plan = state.runPlan;
  if (!question || !plan) return null;
  const { stage } = choice === "back" ? question.back : question.leftOff;
  const weekKey = localWeekKey(parseLocalDate(reading.today));
  const { leftOff: _left, repeatWeek: _asked, ...rest } = plan;
  const runPlan: RunPlan =
    plan.mode === "starter"
      ? { ...rest, stage, stageStartedWeek: weekKey }
      : withLadder(plan, {
          // The day the run-walk weeks end, with this week at the stage.
          until: weekKeyAfter(
            weekKey,
            RUN_WALK_TEMPLATE_IDS.length + 1 - stage
          ),
          stageStartedWeek: weekKey,
          weighedTo: weekKey,
        });
  return rebuiltPlan({ ...state, runPlan }, profile, reading);
}

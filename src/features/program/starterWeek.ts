import { localWeekKey, parseLocalDate } from "@/lib/dateHelpers";
import type { ScheduleDay } from "@/lib/scheduleUtils";
import type { RunPlan, ScheduledRunDay } from "./programTypes";
import { rebuiltWeekFromToday, type DoneRuns } from "./racePlanContinuation";
import { scheduleStarterWeek } from "./runScheduler";
import {
  clampStarterStage,
  starterRunSlots,
  weekKeyAfter,
} from "./starterPlan";

/** What a starter plan carries besides its stage (E2). */
export type StarterCarry = Pick<RunPlan, "repeatWeek" | "leftOff">;

/** A starter plan at `stage` for the week starting `weekKey`. */
export function starterRunPlan(
  stage: number,
  weekKey: string,
  stageStartedWeek?: string,
  carry: StarterCarry = {}
): RunPlan {
  return {
    mode: "starter",
    stage: clampStarterStage(stage),
    stageWeekKey: weekKey,
    ...(stageStartedWeek && stageStartedWeek < weekKey
      ? { stageStartedWeek }
      : {}),
    ...(carry.repeatWeek ? { repeatWeek: carry.repeatWeek } : {}),
    ...(carry.leftOff ? { leftOff: carry.leftOff } : {}),
  };
}

/**
 * A starter's week built from `today`, as a plan is that is made, changed
 * or caught up partway through a week: this week's days already gone stay
 * as `prior` has them, and none is planned before today
 * (`rebuiltWeekFromToday`). A week with none of its run days left, done or
 * to come, starts on next week's instead, as a race plan's does (Run19);
 * the stage is then next week's to weigh.
 */
export function starterWeekFrom(input: {
  weekSchedule: ScheduleDay[];
  stage: number;
  stageStartedWeek?: string;
  today: string;
  /** The week it is laid over, and what says which of its runs are done. */
  prior?: { runDays?: readonly ScheduledRunDay[] } & DoneRuns;
  carry?: StarterCarry;
}): { runDays: ScheduledRunDay[]; runPlan: RunPlan } {
  const weekKey = localWeekKey(parseLocalDate(input.today));
  const runDays = rebuiltWeekFromToday(
    input.prior ?? { recentRuns: null },
    scheduleStarterWeek({
      weekSchedule: input.weekSchedule,
      weekStart: weekKey,
      stage: input.stage,
    }),
    input.today,
    weekKey,
    // The days its stage runs on, which can be fewer than the layout's.
    {
      weekSchedule: starterRunSlots(input.weekSchedule).map((day) => ({
        day,
        type: "run",
      })),
    }
  );
  if (runDays.length > 0)
    return {
      runDays,
      runPlan: starterRunPlan(
        input.stage,
        weekKey,
        input.stageStartedWeek,
        input.carry
      ),
    };
  const next = weekKeyAfter(weekKey, 1);
  return {
    runDays: scheduleStarterWeek({
      weekSchedule: input.weekSchedule,
      weekStart: next,
      stage: input.stage,
    }),
    runPlan: starterRunPlan(
      input.stage,
      next,
      input.stageStartedWeek,
      input.carry
    ),
  };
}

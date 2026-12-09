/**
 * Eng3 call 3 (L1): a goal with no race date chosen while a race's recovery
 * runs does not end it. The recovery weeks finish as planned and the goal
 * starts the Monday after, at its own opening. A new race still supersedes
 * recovery (Run9 R3): only a plan with no race date waits.
 *
 * The plan is the goal's from the save (`mode: "rolling"`, the profile on
 * free running), and carries the recovery with it: `phase`,
 * `recoveryEndDate`, and the race its weeks are graded from
 * (`recoveryRace`), kept apart from `raceGoal`, which every reader takes for
 * a race goal of the plan's own. `recoveryRace` marks the goal as not begun
 * until its first week is built, which leaves it out.
 *
 * Before: a goal chosen two days after a marathon put the opening's fartlek,
 * trial and hills into the weeks the plan had kept easy (engine audit,
 * 30 November 2026, L1).
 */
import {
  addLocalDays,
  localDateString,
  localWeekKey,
  parseLocalDate,
} from "@/lib/dateHelpers";
import { isInRecoveryOn } from "@/lib/runPlanResolver";
import { formatWeekdayDayMonth } from "@/utils/formatters";
import type { RunPlan, ScheduledRunDay } from "./programTypes";
import { ROLLING_GOAL_NAMES, type RollingGoal } from "./rollingPlan";

type RecoveryFields = Pick<
  RunPlan,
  | "mode"
  | "phase"
  | "recoveryEndDate"
  | "recoveryRace"
  | "raceGoal"
  | "rollingWeekKey"
  | "completedRaces"
  | "emptyRunWeekKey"
>;

/** The Monday a goal waiting on a recovery starts: the first Monday on or
 *  after the day recovery ends (`recoveryEndDate`, its first day out). */
export function rollingStartAfterRecovery(recoveryEndDate: string): string {
  const monday = localWeekKey(parseLocalDate(recoveryEndDate));
  return monday === recoveryEndDate
    ? monday
    : localDateString(addLocalDays(parseLocalDate(monday), 7));
}

/** A goal with no race date chosen during a race's recovery, not begun:
 *  its first week is built at its opening (week 0), whatever its count. */
export function waitsOnRecovery(
  plan: Partial<RecoveryFields> | null | undefined
): boolean {
  return (
    plan?.mode === "rolling" &&
    (plan.phase === "recovery" || !!plan.recoveryRace)
  );
}

/** The week starting `weekStart` is still the recovery's, for a goal with
 *  no race date waiting on it: a week before the Monday it starts. */
export function recoveryHoldsWeek(
  plan: Partial<RecoveryFields> | null | undefined,
  weekStart: string
): boolean {
  return (
    !!plan &&
    plan.mode === "rolling" &&
    plan.phase === "recovery" &&
    typeof plan.recoveryEndDate === "string" &&
    weekStart < rollingStartAfterRecovery(plan.recoveryEndDate)
  );
}

/** The race a recovery week is graded from (`scheduleRecoveryWeekV2`'s
 *  `race`): a race plan's own, or the one a goal with no race date waits
 *  on. */
export function recoveryRaceOf(
  plan: Partial<RecoveryFields> | null | undefined
): { distance: string; targetDate: string } | null {
  return plan?.raceGoal ?? plan?.recoveryRace ?? null;
}

/**
 * The plan of a goal with no race date chosen during a recovery: the goal at
 * its opening, waiting, with the recovery it waits on. `weekKey` is the week
 * the plan's runs are in now (the rollover moves on from it).
 */
export function rollingPlanAfterRecovery(
  goal: RollingGoal,
  recovery: Partial<RecoveryFields>,
  weekKey: string
): RunPlan {
  const race = recoveryRaceOf(recovery);
  return {
    mode: "rolling",
    rollingGoal: goal,
    currentWeek: 0,
    rollingWeekKey: weekKey,
    ...(recovery.phase === "recovery" ? { phase: "recovery" as const } : {}),
    ...(recovery.recoveryEndDate
      ? { recoveryEndDate: recovery.recoveryEndDate }
      : {}),
    ...(race
      ? {
          recoveryRace: {
            distance: race.distance,
            targetDate: race.targetDate,
          },
        }
      : {}),
    ...(recovery.completedRaces
      ? { completedRaces: recovery.completedRaces }
      : {}),
    ...(recovery.emptyRunWeekKey
      ? { emptyRunWeekKey: recovery.emptyRunWeekKey }
      : {}),
  };
}

/** The week a recovery's runs are in: a plan with no race date's own key,
 *  else its runs' week, else the week left empty. */
export function recoveryWeekKeyOf(
  plan: Partial<RecoveryFields> | null | undefined,
  runDays: readonly ScheduledRunDay[] | null | undefined
): string | undefined {
  if (plan?.mode === "rolling" && plan.rollingWeekKey)
    return plan.rollingWeekKey;
  return runDays?.[0]?.weekKey ?? plan?.emptyRunWeekKey;
}

/**
 * Run plan's one line for a goal with no race date during a recovery it
 * waits on: "Build to 10K starts on Monday 5 October, after your
 * recovery." Null when the plan is in no such recovery on `todayKey`.
 */
export function rollingStartLine(
  goal: RollingGoal,
  plan: Partial<RecoveryFields> | null | undefined,
  todayKey: string
): string | null {
  if (!plan?.recoveryEndDate) return null;
  const waits =
    isInRecoveryOn(plan, todayKey) ||
    recoveryHoldsWeek(plan, localWeekKey(parseLocalDate(todayKey)));
  if (!waits) return null;
  const start = formatWeekdayDayMonth(
    parseLocalDate(rollingStartAfterRecovery(plan.recoveryEndDate))
  );
  return `${ROLLING_GOAL_NAMES[goal]} starts on ${start}, after your recovery.`;
}

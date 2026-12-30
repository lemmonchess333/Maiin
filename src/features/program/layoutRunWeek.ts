import type { UserProfile } from "@/lib/auth";
import { wholeWeeksBetween } from "@/lib/dateHelpers";
import { isInRecoveryOn } from "@/lib/runPlanResolver";
import type { ScheduleDay } from "@/lib/scheduleUtils";
import type { DatedRun, LayoffClass } from "./layoffDetection";
import { layAroundCarried } from "./carriedRun";
import { planNewRunnerBuildFrom, planNewRunnerUntil } from "./newRunner";
import {
  isRunPlanFromNewerBuild,
  raceAwaitsItsEnding,
  rollingGoalOf,
} from "./programMaintenance";
import type {
  ManualCompletion,
  ProgramState,
  RunPlan,
  ScheduledRunDay,
} from "./programTypes";
import { keepPause, unpaused } from "./pausedRunWeek";
import { rebuiltWeekFromToday } from "./racePlanContinuation";
import { regenerateRollingPlan, rollingRunnerOf } from "./rollingWeek";
import { recoveryRaceOf } from "./recoveryRace";
import { recoveryHoldsWeek, waitsOnRecovery } from "./rollingAfterRecovery";
import { scheduleRecoveryWeekV2, type RunTuning } from "./runScheduler";
import { starterWeekFrom } from "./starterWeek";
import { racePlanStartedOn } from "./racePlanContinuation";
import { regenerateRacePlan, withRecoveryWeekKey } from "./weekRollover";

/**
 * The run plan's week laid again on a changed weekly layout, the plan
 * staying where it is. The layout's own save (`refreshRunSchedule`) and a
 * change of lift days, which rebuilds the lifts (`regenerateProgram`), both
 * build the runs here, so the two can't drift apart again. They had: the
 * change of lift days built a race plan from nothing, a half at week 10 of
 * 16 starting again at week 1 with a 10 km long run, its block's inputs and
 * the races done gone, and in a race's recovery it dropped the recovery
 * and laid a block for the race already run (engine audit, 1 December
 * 2026, H9).
 *
 * In order:
 * - a race's recovery keeps its phase and lays a recovery week (RUN-H1);
 * - a race ahead keeps its week, its block's length, lead-in, inputs and
 *   shorter base, and the races done;
 * - a race passed and out of recovery waits for its ending, the plan and
 *   its days as they are (Run9 R3, `raceAwaitsItsEnding`);
 * - the starter goal keeps its stage;
 * - a plan with no race date keeps its goal, its week and its run-walk
 *   ladder (Run24 (3));
 * - a newer build's plan is kept as it is;
 * - anything else has no plan.
 * A day changed by hand keeps its session while that day still runs
 * (PR-F), the week's days before today stay as they were (Run19), and a run
 * already done stays on its day and is not asked for again
 * (`rebuiltWeekFromToday`).
 *
 * Reset programme builds the runs here too: it restarts the lifts only,
 * and the run plan stays where it is, as a starter goal and a plan with no
 * race date always have (Run24 (3); owner, 1 December 2026).
 */
export function layoutRunWeek(
  input: LayoutRunWeekInput
): Pick<ProgramState, "runPlan"> & { runDays: ScheduledRunDay[] } {
  // D2: a layout changed while something hurts, or ill, keeps the pause.
  const pause = input.base?.runPlan?.pause;
  // D4: Sunday's long run waits for no layout.
  if (!pause)
    return layAroundCarried(input.base?.runDays ?? [], input.today, (runDays) =>
      laidRunWeek({ ...input, base: input.base && { ...input.base, runDays } })
    );
  return keepPause(
    laidRunWeek({ ...input, base: input.base && unpaused(input.base) }),
    pause,
    {
      from: input.today,
      weekSchedule: input.weekSchedule,
      previous: input.base?.runDays,
    }
  );
}

interface LayoutRunWeekInput {
  base:
    | Pick<ProgramState, "runDays" | "runPlan" | "manualCompletions">
    | null
    | undefined;
  profile: UserProfile;
  weekSchedule: ScheduleDay[];
  weeklyRunDays: number;
  /** Local "YYYY-MM-DD". */
  today: string;
  /** This week's Monday. */
  weekStart: string;
  recentLayoff: LayoffClass;
  recentRuns: readonly DatedRun[] | null;
  /** Pgm6 knobs newer than `profile` (`RefreshRunScheduleOverrides`). */
  tuning?: RunTuning;
}

/** The week laid again as the plan alone has it. */
function laidRunWeek(input: LayoutRunWeekInput): {
  runDays: ScheduledRunDay[];
  runPlan: RunPlan | undefined;
} {
  const { base, profile, weekSchedule, today, weekStart } = input;
  const plan = base?.runPlan;

  // PR-F: the days changed by hand, by weekday. A day the new layout no
  // longer runs on loses its change.
  const changedByHand = new Map<number, string>();
  for (const day of base?.runDays ?? [])
    if (day.userOverride) changedByHand.set(day.dayIndex, day.userOverride);

  let runDays: ScheduledRunDay[];
  let runPlan: RunPlan | undefined;
  /** The plan's week again, or next week's where `plannedFrom` leaves this
   *  one no run day. */
  let lay:
    | ((plannedFrom?: string) => {
        runDays: ScheduledRunDay[];
        runPlan: RunPlan;
      })
    | undefined;
  const rollingGoal = rollingGoalOf(base, profile);
  // Eng3 call 3 (L1): so is a week a goal with no race date waits on its
  // recovery for, the days after it ends included.
  if (
    plan &&
    (isInRecoveryOn(plan, today) || recoveryHoldsWeek(plan, weekStart))
  ) {
    runDays = scheduleRecoveryWeekV2({
      weekSchedule,
      weekStart,
      newRunnerUntil: planNewRunnerUntil(profile, plan),
      newRunnerBuildFrom: planNewRunnerBuildFrom(plan),
      race: recoveryRaceOf(plan),
    });
    runPlan = withRecoveryWeekKey(plan, runDays, weekStart);
  } else if (
    profile.runMode === "race_prep" &&
    profile.raceGoal &&
    // R3: no plan for a race already run. Local date strings compare as
    // dates.
    today <= profile.raceGoal.targetDate
  ) {
    const { raceGoal } = profile;
    lay = (plannedFrom) =>
      regenerateRacePlan({
        record: base ?? null,
        recentLayoff: input.recentLayoff,
        recentRuns: input.recentRuns,
        profile,
        tuning: input.tuning,
        raceGoal,
        weekSchedule,
        weeklyRunDays: input.weeklyRunDays,
        currentDate: today,
        weekStart,
        plannedFrom,
        carry: {
          currentWeek: plan?.currentWeek,
          totalWeeks: plan?.totalWeeks,
          leadInWeek: plan?.leadInWeek,
          blockInputs: plan?.blockInputs,
          shortBase: plan?.shortBase,
          startedOn: racePlanStartedOn(plan, today),
          completedRaces: plan?.completedRaces,
        },
      });
    ({ runDays, runPlan } = lay());
  } else if (raceAwaitsItsEnding(plan, profile, today)) {
    runDays = base?.runDays ?? [];
    runPlan = plan;
  } else if (profile.runMode === "starter") {
    // A plan not yet the starter's begins at the first stage.
    const starter = plan?.mode === "starter" ? plan : undefined;
    ({ runDays, runPlan } = starterWeekFrom({
      weekSchedule,
      stage: starter?.stage ?? 1,
      stageStartedWeek: starter?.stageStartedWeek ?? starter?.stageWeekKey,
      today,
      prior: starter ? { ...base, recentRuns: input.recentRuns } : undefined,
      carry: starter,
    }));
  } else if (rollingGoal) {
    const from = plan?.rollingWeekKey ?? weekStart;
    lay = (plannedFrom) =>
      regenerateRollingPlan({
        record: base ?? null,
        runner: rollingRunnerOf(profile, input.tuning),
        goal: rollingGoal,
        runWalk: plan?.runWalk,
        qualityFrom: plan?.qualityFrom,
        // One that waited on a recovery starts at its opening.
        planWeek: waitsOnRecovery(plan)
          ? 0
          : (plan?.currentWeek ?? 0) +
            Math.max(0, wholeWeeksBetween(from, weekStart)),
        // One made at the weekend starts next week, and its count with it.
        fresh: from > weekStart,
        weekSchedule,
        weeklyRunDays: input.weeklyRunDays,
        currentDate: today,
        weekStart,
        plannedFrom,
        recentLayoff: input.recentLayoff,
        recentRuns: input.recentRuns,
      });
    ({ runDays, runPlan } = lay());
  } else if (isRunPlanFromNewerBuild(plan)) {
    // This build can't rebuild it, and must not clear it.
    runDays = base?.runDays ?? [];
    runPlan = plan;
  } else {
    // RUN-M: a plan of no kind this build makes is free running.
    runDays = [];
    runPlan = undefined;
  }

  const withChanges = (days: readonly ScheduledRunDay[]) =>
    days.map((day) => {
      const kept = changedByHand.get(day.dayIndex);
      return kept ? { ...day, userOverride: kept, templateId: kept } : day;
    });
  runDays = withChanges(runDays);
  // Run19: the layout changes the week from today. A starter's week was
  // built so (`starterWeekFrom`).
  if (runPlan && runPlan.mode !== "starter")
    runDays = rebuiltWeekFromToday(
      { ...base, recentRuns: input.recentRuns },
      runDays,
      today,
      weekStart,
      {
        weekSchedule,
        raceDate: runPlan.raceGoal?.targetDate,
        comingBack: runPlan.comingBack,
      }
    );
  // A layout with none of its run days left this week, in a plan with none
  // gone, starts on next week's runs, as its save does (`raceWeekFromToday`):
  // a plan made on a Saturday lost its whole first week.
  if (lay && runDays.length === 0) {
    const next = lay(today);
    return { runDays: withChanges(next.runDays), runPlan: next.runPlan };
  }
  return { runDays, runPlan };
}

/**
 * The completions marked by hand that a rebuilt week still has days for
 * (PR-J P19): the week's days before today keep their ids through a change
 * of layout (Run19), and their completions with them.
 */
export function keptManualCompletions(
  manualCompletions: Record<string, ManualCompletion> | undefined,
  runDays: readonly ScheduledRunDay[]
): Record<string, ManualCompletion> | undefined {
  if (!manualCompletions) return undefined;
  const ids = new Set(runDays.map((day) => day.id).filter(Boolean));
  const kept = Object.fromEntries(
    Object.entries(manualCompletions).filter(([id]) => ids.has(id))
  );
  return Object.keys(kept).length > 0 ? kept : undefined;
}

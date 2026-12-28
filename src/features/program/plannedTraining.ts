/**
 * The training a plan holds in an ordinary week, for the food target (G1):
 * how many runs, how far they come to, and the lifts beside them.
 *
 * An ordinary week, not the biggest and not the last ones: the middle
 * (median) of the plan's weeks by distance, leaving out the lighter weeks,
 * the ones kept easy or stepping back up after a marathon, the taper and race week. A race plan is read whole, from its first week
 * to its last, so the answer stays the same as the weeks go by and changes
 * only when the plan does. The weeks are the ones the plan's picture draws
 * (`planShape`), so there is no second reading of the plan.
 *
 * The walk costs about 50 ms for a race block, as the picture's does. A
 * screen loads this file after its first paint (`usePlannedTraining`);
 * setup, which has the engine loaded, calls it for the target it shows.
 */
import { localWeekKey, parseLocalDate } from "@/lib/dateHelpers";
import type { PlannedTraining } from "@/lib/trainingActivityLevel";
import { withoutPause } from "./pausedRunWeek";
import { planEasyPace, planShape, runKmAtPace } from "./planShape";
import { runModeWithPlan } from "./programMaintenance";
import { easingBackFrom, steppingUpFrom } from "./recoveryRace";
import type { PlanShapeInput } from "./planShapeLayout";
import type { RunPlan } from "./programTypes";
import { scheduleStarterWeek } from "./runScheduler";

/** The middle of the values, the lower one of an even count. */
function middle(values: readonly number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor((sorted.length - 1) / 2)] ?? 0;
}

/**
 * A race plan with a new runner's build where the plan had it: weeks away
 * move the day it counts from (`RunWalkProgress.buildFrom`, A3), which is the
 * last month's runs again. A plan with no race date is read from this week
 * on, and there the day it counts from is where the runner is.
 */
function buildAsPlanned(plan: RunPlan): RunPlan {
  const ladder = plan.blockInputs?.runWalk;
  if (!plan.blockInputs || !ladder?.buildFrom) return plan;
  const { buildFrom: _moved, ...runWalk } = ladder;
  return { ...plan, blockInputs: { ...plan.blockInputs, runWalk } };
}

/**
 * The plan's ordinary week, or null where there is none to read: no plan,
 * and a race plan past its race, whose recovery weeks say nothing about
 * the training to come.
 *
 * Free running with no plan has no planned distance and counts none.
 */
export function plannedTraining(
  input: Pick<PlanShapeInput, "profile" | "programState" | "today">
): PlannedTraining | null {
  const { profile, programState: state } = input;
  if (!state) return null;
  const lifts = {
    liftDays: profile.weeklyWorkoutsTarget ?? state.workouts.length,
    sessionMinutes: state.sessionMinutes ?? null,
  };
  // Free running counts no runs, whatever is left on the plan: the server ends
  // a race's recovery, and a race not run, by its goal and mode alone, and
  // the old race's run days stay behind (`raceReconciliation.js`).
  if (!state.runPlan || runModeWithPlan(profile, state) === "freeform")
    return { runs: 0, runKm: 0, ...lifts };
  if (state.runPlan.phase === "recovery") return null;
  // Race day and the days until the race is logged: its plan is behind it.
  // The food level was asked about on the evening of a marathon, and again
  // the other way once the next race was in (25 December 2026).
  const raceDay = state.runPlan.raceGoal?.targetDate;
  if (raceDay !== undefined && raceDay <= input.today) return null;

  // The plan as it is laid out, not as the last month's runs have shaped
  // it: a missed fortnight is not a smaller plan, and neither are runs eased
  // or taken off while something hurts or someone is ill (D2), nor the way
  // back from it, nor a first build waiting for its runs (A3). Food would
  // have asked to take the target down for a cold.
  const { comingBack: _back, ...plan } = withoutPause(state.runPlan);
  const laidOut = buildAsPlanned(plan);
  const shape = planShape({
    ...input,
    programState: { ...state, runPlan: laidOut },
    recentLayoff: "none",
    recentRuns: null,
  });
  if (shape && shape.kind !== "cycle") {
    const running = shape.weeks.filter(
      (week) =>
        week.runs > 0 &&
        !easingBackFrom(state.runPlan, week.weekKey) &&
        !steppingUpFrom(state.runPlan, week.weekKey)
    );
    const building = running.filter(
      (week) =>
        !week.runStepBack &&
        !week.raceWeek &&
        (week.phase === null || week.phase === "base" || week.phase === "build")
    );
    // A plan made in its last weeks is all taper: its own weeks, then.
    const weeks = building.length > 0 ? building : running;
    if (weeks.length > 0)
      return {
        runs: middle(weeks.map((week) => week.runs)),
        runKm: middle(weeks.map((week) => week.runKm)),
        ...lifts,
        ...(shape.kind === "race" && building.length === 0
          ? { lastWeeksOnly: true as const }
          : {}),
      };
  }
  if (profile.runMode === "race_prep") return null;

  // The 30-minute goal: every run of its week is the stage's session.
  const pace = planEasyPace(profile, state);
  const weekStart = localWeekKey(parseLocalDate(input.today));
  const runDays = state.runPlan.pause
    ? scheduleStarterWeek({
        weekSchedule: [...(profile.weekSchedule ?? [])],
        weekStart,
        stage: state.runPlan.stage ?? 1,
        from: weekStart,
      })
    : (state.runDays ?? []);
  return {
    runs: runDays.length,
    runKm: runDays.reduce(
      (sum, day) => sum + runKmAtPace(day.userOverride || day.templateId, pace),
      0
    ),
    ...lifts,
  };
}

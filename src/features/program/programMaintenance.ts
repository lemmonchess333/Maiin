import { easingBackFrom } from "./recoveryRace";
import type { UserProfile } from "@/lib/auth";
import {
  addLocalDays,
  localDateString,
  localWeekKey,
  parseLocalDate,
} from "@/lib/dateHelpers";
import { getWeeklyRunTarget } from "@/lib/scheduleUtils";
import { isInRecoveryOn } from "@/lib/runPlanResolver";
import type { ProgramState } from "./programTypes";
import { runWeekKeyOf } from "./reductionWeek";
import { areRaceRunDaysStale, raceIsInFuture } from "./raceRunDaysReconcile";
import { isRollingGoal, type RollingGoal } from "./rollingPlan";
import { isRetiredRunMode } from "./runModeResolution";

/**
 * The upkeep the programme engine does by itself, asked as questions of a
 * stored plan. The engine (`useProgram`) acts on the answers; Home's
 * snapshot (`homeProgramSnapshot`) asks the same questions to decide
 * whether to load the engine at all. Home used to ask its own copies, so a
 * change to when the engine acts could leave Home showing a plan the
 * engine would have rolled over.
 */

/**
 * Whether a race plan is past its race and not in recovery on `dateKey`,
 * with nothing left to plan. Ending race prep is the race lifecycle's
 * (PR-J): the server's daily sweep marks a no-show, exits recovery and
 * returns the person to free running, and recovery starts when the race is
 * logged, late or not. Each reads the stored plan, and all but the
 * recovery exit its race day, so the plan and its last run days stay as
 * they are until then, on their own dates (ADR-0002); dropping them left
 * the person in race prep for a race that was over.
 */
export function raceAwaitsItsEnding(
  runPlan: ProgramState["runPlan"],
  profile: Pick<UserProfile, "runMode" | "raceGoal">,
  dateKey: string
): boolean {
  return (
    profile.runMode === "race_prep" &&
    !!profile.raceGoal &&
    !!runPlan &&
    dateKey > profile.raceGoal.targetDate &&
    !isInRecoveryOn(runPlan, dateKey)
  );
}

/**
 * Whether a race plan goes on without its race: the race has been and gone
 * with the person on the run and walk ladder, or off their runs with a bone
 * injury someone is looking after. The race's own ending left them two weeks
 * with no run planned, then free running, and the ladder they were told to
 * follow gone half way through. The rollover makes it a plan with no race
 * date instead (`withoutItsRace`), and the server's sweep leaves it to that
 * (`outlivesTheRace`, `functions/lib/raceReconciliation.js`).
 */
export function goesOnWithoutRace(
  runPlan: ProgramState["runPlan"],
  profile: Pick<UserProfile, "runMode" | "raceGoal">,
  dateKey: string
): boolean {
  const pause = runPlan?.pause;
  return (
    !!pause &&
    (pause.kind === "ladder" ||
      (pause.kind === "stopped" && pause.bone === true)) &&
    raceAwaitsItsEnding(runPlan, profile, dateKey)
  );
}

/** The run plans this build makes (`race_prep`, `starter`, `rolling`). It
 *  also knows the retired `structured` one (`isRetiredRunMode`, App1 Q25),
 *  which it reads as free running. A plan of any other kind was written by a
 *  newer build, and this build leaves it exactly as it is: rolling,
 *  refreshing or rebuilding it here would clear it, since every one of those
 *  paths reads a plan it does not know as free running. */
const RUN_PLAN_MODES_THIS_BUILD_MAKES: readonly string[] = [
  "race_prep",
  "starter",
  "rolling",
];

export function isRunPlanFromNewerBuild(runPlan: unknown): boolean {
  const mode =
    runPlan && typeof runPlan === "object"
      ? (runPlan as { mode?: unknown }).mode
      : undefined;
  return (
    typeof mode === "string" &&
    !RUN_PLAN_MODES_THIS_BUILD_MAKES.includes(mode) &&
    !isRetiredRunMode(mode)
  );
}

/**
 * The goal of a plan with no race date (Run24 (3), deep dive D7), for a
 * profile on free running: no race goal and no starter goal, which take
 * its place when set. Null for any other plan, and for a goal this build
 * does not know.
 */
export function rollingGoalOf(
  state: Pick<ProgramState, "runPlan"> | null | undefined,
  profile: Pick<UserProfile, "runMode"> | null | undefined
): RollingGoal | null {
  const plan = state?.runPlan;
  if (plan?.mode !== "rolling" || !isRollingGoal(plan.rollingGoal)) return null;
  const mode = profile?.runMode ?? "freeform";
  return mode === "freeform" ? plan.rollingGoal : null;
}

/**
 * The run mode a surface draws: the profile's, or "rolling" when free
 * running holds a plan with no race date (`rollingGoalOf`). The profile
 * keeps "freeform" for such a plan (no race goal, no starter goal), so a
 * surface that asks only the profile reads a plan as no plan.
 */
export function runModeWithPlan(
  profile: Pick<UserProfile, "runMode"> | null | undefined,
  state: Pick<ProgramState, "runPlan"> | null | undefined
): NonNullable<UserProfile["runMode"]> | "rolling" {
  if (rollingGoalOf(state, profile)) return "rolling";
  return profile?.runMode ?? "freeform";
}

/** Whether the plan is the starter goal's, for a profile still on it. */
export function isStarterPlanRunning(
  state: Pick<ProgramState, "runPlan">,
  profile: Pick<UserProfile, "runMode">
): boolean {
  return profile.runMode === "starter" && state.runPlan?.mode === "starter";
}

/** The week a plan's runs are in. It lives with the snapshots' weeks,
 *  which the week engine reads too (`reductionWeek.ts`). */
export { runWeekKeyOf };

/**
 * The week the calendar rollover moves the plan on from. A race plan with
 * run days, a starter plan and a plan with no race date roll over from
 * their runs' week (runs are
 * pinned to dates, ADR-0002, and the lifts move with them); any other plan
 * from the lifts' own. So does a race plan with nothing left to plan after
 * its race (`raceAwaitsItsEnding` on the week after its runs'), whose run
 * days stay where they are. A run mode this build does not know (a newer
 * build's) is left to the lifts, so its plan is never rolled into free
 * running here.
 */
export function weekRolloverAnchor(
  state: Pick<ProgramState, "runDays" | "liftWeekKey" | "runPlan">,
  profile: Pick<UserProfile, "runMode" | "raceGoal">
): { side: "run" | "lift"; weekKey: string } | null {
  const runWeek = runWeekKeyOf(state);
  const weekAfter =
    runWeek && localDateString(addLocalDays(parseLocalDate(runWeek), 7));
  if (isStarterPlanRunning(state, profile) && runWeek)
    return { side: "run", weekKey: runWeek };
  // Run24 (3): a plan with no race date follows its runs, as a race's does.
  if (rollingGoalOf(state, profile) && runWeek)
    return { side: "run", weekKey: runWeek };
  if (
    profile.runMode === "race_prep" &&
    runWeek &&
    weekAfter &&
    (!raceAwaitsItsEnding(state.runPlan, profile, weekAfter) ||
      goesOnWithoutRace(state.runPlan, profile, weekAfter))
  )
    return { side: "run", weekKey: runWeek };
  return state.liftWeekKey
    ? { side: "lift", weekKey: state.liftWeekKey }
    : null;
}

/**
 * Whether loading the plan has to build this week's race runs: a race plan
 * with no run days yet, or this week's runs no longer matching the race
 * (its goal or the schedule changed elsewhere) while the race is ahead and
 * recovery is not running. Earlier weeks are the rollover's. A week that
 * holds no runs at all is built too: a plan saved after its week's last run
 * day, before such a plan started on next week's runs (Run19), was saved
 * with one, and the rollover, which moves a race plan on from its runs'
 * week (`weekRolloverAnchor`), has nothing to move on from there.
 */
/**
 * Whether loading the plan has to build a starter week: a profile on the
 * starter goal whose plan is not yet the starter's, as when the goal has
 * just begun. A starter plan's later weeks are the rollover's.
 */
export function starterWeekNeedsBuilding(
  state: Pick<ProgramState, "runPlan">,
  profile: Pick<UserProfile, "runMode">
): boolean {
  return profile.runMode === "starter" && state.runPlan?.mode !== "starter";
}

export function raceWeekNeedsBuilding(
  state: Pick<ProgramState, "runDays" | "runPlan">,
  profile: UserProfile,
  today: string
): boolean {
  if (profile.runMode !== "race_prep" || !profile.raceGoal) return false;
  if (!state.runDays) return true;
  // D2: a paused week holds the runs the pause left it, none included.
  if (state.runPlan?.pause) return false;
  const thisWeek = localWeekKey(parseLocalDate(today));
  const emptyWeek = state.runPlan?.emptyRunWeekKey;
  const raceAhead =
    raceIsInFuture(profile.raceGoal, today) &&
    !isInRecoveryOn(state.runPlan, today);
  // A recovery phase is the server's to end (`dailyRaceReconciliationSweep`),
  // however far past its end date, and a rebuild here would drop it.
  if (
    raceAhead &&
    state.runDays.length === 0 &&
    state.runPlan?.phase !== "recovery" &&
    // The week off after a marathon has none, and is built already: this
    // one, or the next where the race was booked with no run day left in
    // this one (a Sunday marathon, the same evening).
    !(
      !!emptyWeek &&
      emptyWeek >= thisWeek &&
      easingBackFrom(state.runPlan, emptyWeek)
    )
  )
    return true;
  return (
    raceAhead &&
    state.runDays[0]?.weekKey === thisWeek &&
    areRaceRunDaysStale({
      runDays: state.runDays,
      raceGoal: profile.raceGoal,
      weekSchedule: profile.weekSchedule ?? [],
      weeklyRunDays: getWeeklyRunTarget(profile) || 3,
      todayKey: today,
    })
  );
}

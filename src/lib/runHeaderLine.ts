/**
 * The Program page's Run-tab header line.
 *
 * Extracted from an inline IIFE in `Program.tsx` (2026-07-27) so it can be
 * tested without mounting the page — and so the store-reconciliation bug it
 * carried could be pinned rather than just fixed.
 *
 * THE BUG. It read `runMode` from the PROFILE and `raceGoal` from the
 * `programState.runPlan` MIRROR, in one expression. `profile.raceGoal` is
 * canonical; the mirror is written later by plan regeneration. Between those
 * two writes the mode says "race_prep" while the mirror is still empty, so
 * the header rendered:
 *
 *     "Race prep · Set your race goal"
 *
 * to a user who had just set their race goal — copy that instructs someone
 * to redo work they have already done. That mixed read is verbatim the R4
 * shape `runPlanResolver`'s own header describes ("gated the overlay on
 * `runPlan.raceGoal` while mode came from `profile.runMode`").
 *
 * The fix is to take the GOAL from the resolver. Only that half was wrong:
 * `profile.runMode` is itself canonical (it is materialized from the goal),
 * so it stays. Week/target numbers stay plan-scoped too — they describe the
 * built plan and are legitimately absent until it exists, which is why the
 * distance-only line, not the prompt, is the fallback when they are missing.
 */
import { raceDistanceLabel } from "@/lib/runProgrammeViewModel";
import { racePlanWeek, racePlanWeekLabel } from "@/lib/racePlanWeek";
import { addLocalDays, parseLocalDate } from "@/lib/dateHelpers";
import { formatShortWeekdayDayMonth } from "@/utils/formatters";
import type { RaceGoal } from "@/features/program/runModeResolution";
import type { UserProfile } from "@/lib/auth";
import { STARTER_GOAL_NAME } from "@/features/program/starterProgress";
import { STARTER_STAGES } from "@/features/program/starterPlan";
import { rollingStartAfterRecovery } from "@/features/program/rollingAfterRecovery";
import {
  ROLLING_GOAL_NAMES,
  type RollingGoal,
} from "@/features/program/rollingPlan";

export interface RunHeaderLineArgs {
  /**
   * The PROFILE's runMode, which is already canonical (it is the
   * materialized field) — this half was never the bug. A stored
   * "structured" (retired, App1 Q25) reaches here as free running.
   */
  runMode: NonNullable<UserProfile["runMode"]>;
  /** RECONCILED — from `resolveRunPlan`, never the runPlan mirror directly. */
  raceGoal: RaceGoal | null;
  /** Plan-scoped: 0-based week index within the built plan. */
  currentWeek?: number | null;
  /** Plan-scoped: total weeks in the built plan. */
  totalWeeks?: number | null;
  /** Plan-scoped: the post-race recovery, when one is running. */
  phase?: string | null;
  recoveryEndDate?: string | null;
  /** Local "YYYY-MM-DD": the week count depends on race day being past. */
  todayKey: string;
  /** Plan-scoped: the plan's lead-in week (`RunPlan.leadInWeek`). */
  leadInWeek?: string | null;
  /** Plan-scoped: a starter plan's stage (Run9's starter goal). */
  starterStage?: number | null;
  /** Plan-scoped: the goal of a plan with no race date (Run24 (3),
   *  `rollingGoalOf`), whose week is `currentWeek`. */
  rollingGoal?: RollingGoal | null;
}

export function runHeaderLine({
  runMode,
  raceGoal,
  currentWeek,
  totalWeeks,
  phase,
  recoveryEndDate,
  todayKey,
  leadInWeek,
  starterStage,
  rollingGoal,
}: RunHeaderLineArgs): string {
  // Run24 (3): a plan with no race date, on free running, by its goal and
  // its week. It has no last week, so no "of N".
  if (rollingGoal && runMode === "freeform") {
    // Eng3 call 3 (L1): chosen during a race's recovery, it waits for it,
    // and says when it starts, as a race plan's lead-in does.
    if (phase === "recovery" && recoveryEndDate) {
      const start = rollingStartAfterRecovery(recoveryEndDate);
      if (todayKey < start)
        return `${ROLLING_GOAL_NAMES[rollingGoal]} · Starts ${formatShortWeekdayDayMonth(
          parseLocalDate(start)
        )}`;
    }
    return `${ROLLING_GOAL_NAMES[rollingGoal]} · Week ${(currentWeek ?? 0) + 1}`;
  }
  if (runMode === "starter") {
    // In weeks of the nine, as the goal's card says; the end moves.
    return starterStage
      ? `${STARTER_GOAL_NAME} · Stage ${starterStage} of ${STARTER_STAGES}`
      : STARTER_GOAL_NAME;
  }
  if (runMode === "race_prep") {
    // Reachable only when the user genuinely has no goal — mode is race_prep
    // but nothing is set anywhere. With the reconciled goal this is a real
    // "go set one" prompt rather than a regeneration-window artefact.
    if (!raceGoal) return "Race prep · Set your race goal";
    const dist = raceDistanceLabel(raceGoal.distance);
    // Week counts come from the PLAN, so they are absent in exactly the
    // window the bug used to mangle. Falling back to the distance-only line
    // is the honest reading: the race is known, the plan is not built yet.
    // A plan made partway through a week counts its weeks from the Monday
    // after; until then the line says when its first week starts.
    if (leadInWeek)
      return `Race prep · ${dist} · Starts ${formatShortWeekdayDayMonth(
        addLocalDays(parseLocalDate(leadInWeek), 7)
      )}`;
    // Past race day the count is the recovery's, or none (`racePlanWeek`),
    // as on the run summary.
    const week = racePlanWeek({
      raceGoal,
      runPlan: { currentWeek, totalWeeks, phase, recoveryEndDate },
      todayKey,
    });
    return week
      ? `Race prep · ${dist} · ${racePlanWeekLabel(week, "short")}`
      : `Race prep · ${dist}`;
  }
  return "Just log runs · Start whenever";
}

/**
 * What a finished run did to its plan (owner, 29 November 2026, on the
 * moments' mockups): the planned run day it counted for, and whether it
 * finished its plan's week.
 *
 * A run counts for a planned day when the claim map gives it that day
 * (`claimMapFor`, the rule Home, Train and the week's counts read): the
 * session it was started as need not be the plan's. A free run on a
 * planned easy day is that day's run, so the finish names the session
 * ("Easy 30 done"), not only when the run matched its template.
 *
 * The week is finished, as a lift's is (`liftPlanFacts`), when this run
 * leaves every planned run of its week done or skipped and before it one
 * was still to do. Its numbers are the race plan's week (`racePlanWeek`):
 * a plan with no length to count against (a starter goal's stages, a plan
 * with no race date, a free runner) finishes no "week 3 of 10".
 *
 * Pure: the finish screen hands it the runs it read and the plan it holds.
 */
import type {
  ManualCompletion,
  ScheduledRunDay,
} from "@/features/program/programTypes";
import {
  addLocalDays,
  localDateString,
  localWeekKey,
  parseLocalDate,
} from "./dateHelpers";
import type { DatedRun } from "@/features/program/layoffDetection";
import { starterGoalReached } from "@/features/program/starterProgress";
import type { PlanWeekFacts } from "./postMoments";
import { racePlanWeek, type RacePlanWeekArgs } from "./racePlanWeek";
import { claimableRuns, claimMapFor, type SavedRunDoc } from "./runClaims";
import type { SavedRun } from "./savedRuns";
import type { ClaimState } from "./scheduledRunCompletion";
import {
  getScheduledRunStatus,
  isScheduledRunTerminal,
} from "./scheduledRunStatus";

/** The finished run, as the claim map reads it. */
export interface FinishedRunForPlan {
  /** Its document id, saved or to be. */
  id: string;
  /** Its local day (Lift3: the day it started). */
  day: string;
  /** Metres. */
  distance: number;
  /** Seconds a kilometre. */
  avgPace: number;
  /** The template it was started from, else the plan's. */
  templateId?: string;
  /** The session it was set up as (`RunConfig.activityType`). */
  activityType?: string;
  place?: string | null;
  /** The planned run day it was started as, which it fills on any day of
   *  that run's week (Eng2 call 2, C3). */
  scheduledRunId?: string | null;
  /** A run that counts nowhere (`isVolumeEligible`) fills no planned day. */
  counts: boolean;
  /** When the finish screen opened, in seconds: after every earlier run. */
  atSeconds: number;
}

export interface RunPlanFacts {
  /** The planned run day this run counted for; null for none. */
  day: ScheduledRunDay | null;
  /** The plan's week it finished, for the post's moments; null when it
   *  finished none, or the plan has no week to count. */
  plan: PlanWeekFacts | null;
  /** The planned run days still to do with this run in, by id; null while
   *  the runs are unknown. */
  left: ReadonlySet<string> | null;
}

const NONE: RunPlanFacts = { day: null, plan: null, left: null };

/** Done or skipped: a planned run left nothing to do. */
function resolved(day: ScheduledRunDay, claim: ClaimState | undefined) {
  return (
    !!claim?.claimedSavedRunId ||
    !!claim?.manualCompleted ||
    !!claim?.legacyCompleted ||
    isScheduledRunTerminal(getScheduledRunStatus(day))
  );
}

export function runPlanFacts({
  run,
  earlierRuns,
  programState,
  raceGoal,
  today = localDateString(),
}: {
  run: FinishedRunForPlan;
  /** The runner's saved runs, read whole; null while unknown, when
   *  nothing can be said. This run among them is left out. */
  earlierRuns: readonly SavedRun[] | null;
  programState:
    | {
        runDays?: ScheduledRunDay[];
        manualCompletions?: Record<string, ManualCompletion>;
        runPlan?: RacePlanWeekArgs["runPlan"];
      }
    | null
    | undefined;
  /** The reconciled race goal (`resolveRunPlan`), for the plan's week. */
  raceGoal: RacePlanWeekArgs["raceGoal"];
  today?: string;
}): RunPlanFacts {
  const runDays = programState?.runDays ?? [];
  if (!earlierRuns || !run.counts || runDays.length === 0) return NONE;
  const manual = programState?.manualCompletions ?? {};
  const before = claimableRuns(earlierRuns.filter((r) => r.id !== run.id));
  const self: SavedRunDoc = {
    id: run.id,
    date: run.day,
    distance: run.distance,
    avgPace: run.avgPace,
    templateId: run.templateId,
    activityType: run.activityType,
    place: run.place,
    createdAt: { seconds: run.atSeconds },
    scheduledRunId: run.scheduledRunId ?? null,
  };
  const after = claimMapFor(runDays, [...before, self], manual, today);
  const day =
    runDays.find(
      (d) => !!d.id && after.get(d.id)?.claimedSavedRunId === run.id
    ) ?? null;
  const left = new Set(
    runDays.flatMap((d) =>
      d.id && !resolved(d, after.get(d.id)) ? [d.id] : []
    )
  );
  if (!day?.date) return { day, plan: null, left };

  // The planned day's own week: a run the day after can fill Sunday's.
  const weekKey = localWeekKey(parseLocalDate(day.date));
  const weekEnd = localDateString(addLocalDays(parseLocalDate(weekKey), 7));
  const week = runDays.filter(
    (d) => !!d.date && d.date >= weekKey && d.date < weekEnd
  );
  const claimsBefore = claimMapFor(runDays, before, manual, today);
  const doneBefore = week.every((d) =>
    resolved(d, d.id ? claimsBefore.get(d.id) : undefined)
  );
  const doneAfter = week.every((d) =>
    resolved(d, d.id ? after.get(d.id) : undefined)
  );
  /* The plan counts its weeks from where it stands (`currentWeek`), as
     the finish's own "Week 3 of 12" row reads it, so a week can be named
     only while it is the run's own: a Monday run filling Sunday's planned
     run finished a week the plan may already have moved on from. */
  const count =
    weekKey === localWeekKey(parseLocalDate(run.day))
      ? racePlanWeek({
          raceGoal,
          runPlan: programState?.runPlan,
          todayKey: run.day,
        })
      : null;
  if (count?.kind !== "plan") return { day, plan: null, left };
  return {
    day,
    left,
    plan: {
      week: count.week,
      weeks: count.of,
      // The plan's end is the race itself (`planComplete` is its own).
      ends: false,
      weekDone: !doneBefore && doneAfter,
    },
  };
}

/**
 * Whether this run finished its plan (owner, 29 November 2026): the goal
 * race run (`isGoalRaceRun`, the server's rule for the race), or the run
 * that reached the starter goal, 30 minutes without stopping, whose last
 * stage it completed (`starterGoalReached`: reached with this run among the
 * runs, and not without it), so once the runner says they ran all of it. A goal finished before is not
 * finished again. Against the whole history only, as the post's moments
 * are claimed; nothing while it is unknown.
 */
export function runPlanFinished({
  goalRace,
  profile,
  programState,
  earlierRuns,
  run,
  counts,
}: {
  /** This run is the goal race. */
  goalRace: boolean;
  profile: Parameters<typeof starterGoalReached>[0];
  programState: Parameters<typeof starterGoalReached>[1];
  /** The runner's other saved runs; null while unknown. */
  earlierRuns: readonly DatedRun[] | null;
  run: DatedRun;
  /** A run that counts nowhere finishes nothing. */
  counts: boolean;
}): boolean {
  if (!counts) return false;
  if (goalRace) return true;
  if (!earlierRuns) return false;
  return (
    !starterGoalReached(profile, programState, earlierRuns) &&
    starterGoalReached(profile, programState, [...earlierRuns, run])
  );
}

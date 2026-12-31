/**
 * Read just enough of the run history to answer "how long have they been
 * away?" — the input `generateRacePlanV2` needs and had no way to get.
 *
 * WHY A BOUNDED ONE-SHOT READ RATHER THAN A HOOK. The two paths that must
 * resolve a layoff — the calendar auto-rollover and the fell-behind realign —
 * both live inside `useProgram`, which holds no runs subscription. Adding one
 * there would mean a second live listener over the collection the claims
 * (`useClaimMapForProgram`) already listen to, in an already-hot hook. A capped `getDocs` on the paths that actually need
 * the answer costs one read and adds no listener.
 *
 * WHY THE CAP IS SAFE. Only the most recent ELIGIBLE run matters, and
 * ineligible runs are rare (an invalid GPS trace, a sub-threshold entry). The
 * window has to clear that handful, not the whole history — so a small cap
 * over `completedAt desc` finds it. In the degenerate case where every one of
 * the newest runs is ineligible, this under-reports the layoff (reports
 * shorter than it is), which fails toward the CURRENT behaviour rather than
 * toward an unearned re-entry plan.
 */

import { fetchSavedRuns, type SavedRun } from "@/lib/savedRuns";
import { logger } from "@/lib/logger";
import {
  layoffFromRuns,
  RECENT_RUN_SCAN_LIMIT,
  type DatedRun,
  type LayoffClass,
} from "./layoffDetection";

/** How many recent runs to inspect (`layoffDetection.ts` holds the number).
 *  See "why the cap is safe" above. Home's return check reads the same
 *  window (`useTrainingReturn`), so the welcome back it shows and the
 *  re-entry plan a rebuild makes measure the same runs. */
export { RECENT_RUN_SCAN_LIMIT };

/**
 * Saved runs as layoff detection reads them: each dated by its Lift3 day,
 * with the fields `isVolumeEligible` judges and what was run, so a race
 * block's pace is read from the runner's own running (`runsAtOwnPace`), and
 * those that say which planned run each one filled (`doneRunIds`). The one
 * mapping, shared by this read and Home's run return.
 */
export function datedRuns(saved: readonly SavedRun[]): DatedRun[] {
  return saved.map((run) => ({
    id: run.id,
    date: run.day,
    distance: run.distance,
    duration: run.duration,
    isInvalid: run.isInvalid === true,
    savedAnyway: run.savedAnyway === true,
    ...(run.activityType ? { activityType: run.activityType } : {}),
    ...(run.templateId ? { templateId: run.templateId } : {}),
    ...(run.avgPace ? { avgPace: run.avgPace } : {}),
    ...(run.scheduledRunId ? { scheduledRunId: run.scheduledRunId } : {}),
    ...(run.workPacePinned ? { workPacePinned: true } : {}),
    ...(run.ranAll ? { ranAll: run.ranAll } : {}),
  }));
}

/**
 * What the plan reads of the recent runs: how long the runner has been away,
 * and the runs themselves, dated. A starter week is weighed by the ones
 * run in full (`nextStarterStage`), and a running starting point climbs from
 * what they say was done (`runningClimb`). `runs` is null when they could
 * not be read, so a starter's stage holds rather than read a week as empty,
 * and a start climbs by the calendar.
 */
export interface RecentRuns {
  layoff: LayoffClass;
  runs: DatedRun[] | null;
}

/**
 * The recent runs (`RECENT_RUN_SCAN_LIMIT` of them), read once, and the
 * runner's layoff class from them.
 *
 * Every failure settles as no layoff and no runs known, never as an error:
 * no uid, an empty collection, a read error. That is deliberate and it is
 * the SAFE direction — `"none"` is the behaviour the app had before Run15,
 * so a failed read leaves the user exactly where they were rather than
 * dropping them into a re-entry plan they did not earn. The opposite default
 * would let one offline read rewrite a trained runner's week down to easy
 * running.
 */
export async function fetchRecentRuns(
  uid: string | null | undefined,
  todayKey: string
): Promise<RecentRuns> {
  if (!uid) return { layoff: "none", runs: null };
  try {
    // Through the saved-run reader: ordered by `completedAt`, which every
    // saved run has (none has a `createdAt`, so ordering by that read none),
    // dated by the run's Lift3 day, and including runs saved on this phone.
    const saved = await fetchSavedRuns(uid, { latest: RECENT_RUN_SCAN_LIMIT });
    const runs = datedRuns(saved);
    return { layoff: layoffFromRuns(runs, todayKey), runs };
  } catch (err) {
    logger.warn("[layoff] recent-run read failed; treating as no layoff", err);
    return { layoff: "none", runs: null };
  }
}

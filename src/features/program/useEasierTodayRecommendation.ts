import { useCallback, useEffect, useMemo, useState } from "react";
import { useUid } from "@/lib/auth";
import { useRunningStats } from "@/hooks/useRunningStats";
import { useLocalDateKey } from "@/hooks/useLocalDateKey";
import {
  addLocalDays,
  localDateString,
  parseLocalDate,
} from "@/lib/dateHelpers";
import { isHardRun } from "@/lib/hybridGuidance";
import { readFeel, subscribeFeel } from "@/lib/readinessFeel";
import { runEvidenceDate } from "@/lib/runExecutionEvidence";
import { isVolumeEligible } from "@/lib/runStatsEligibility";
import type { Feel } from "@/lib/readiness";
import {
  easierTodayRecommendation,
  isLowerBodyDay,
  raceHasWeekLighter,
} from "./easierToday";
import type { ScheduledRunDay, WorkoutDay } from "./programTypes";
import { isDemandingScheduledRun, isLongScheduledRun } from "@/lib/runSpacing";
import {
  getScheduledRunStatus,
  isScheduledRunStartable,
} from "@/lib/scheduledRunStatus";
import {
  isRunDayComplete,
  type ClaimState,
} from "@/lib/scheduledRunCompletion";
import type { RaceLiftWeek } from "./weekPrescription";

/** A day, in milliseconds. */
const DAY_MS = 86_400_000;

/**
 * Whether a long or hard run (`isHardRun`) finished in the 24 hours before
 * a session started (Lift4 (14)), from the runs this page already reads.
 * The finish records the answer, and a leg miss after such a run counts
 * half (Lift4 (7)).
 */
export function useHardRunBefore(): (startedAt: number) => boolean {
  const { runs, evidenceReady } = useRunningStats(2);
  return useCallback(
    (startedAt: number) =>
      evidenceReady &&
      runs.some((run) => {
        const finished = run.completedAt.getTime();
        return (
          finished <= startedAt &&
          startedAt - finished <= DAY_MS &&
          isVolumeEligible(run) &&
          isHardRun(run)
        );
      }),
    [runs, evidenceReady]
  );
}

/** Advice for the actual cursor/chooser day; never writes a prescription.
 *  Recommends nothing in a week a race has light already
 *  (`raceHasWeekLighter`, which Home follows too), and nothing for a run's
 *  sake where the leg lifts are light for one already. */
export function useEasierTodayRecommendation(
  day: WorkoutDay | undefined,
  raceWeek?: RaceLiftWeek,
  runDays?: readonly ScheduledRunDay[],
  runClaims?: Map<string, ClaimState>,
  /** The day's leg lifts are light beside Sunday's long run. */
  hasLightLegs = false
) {
  const uid = useUid();
  const { runs, evidenceReady } = useRunningStats(2);
  const today = useLocalDateKey();
  const [feel, setFeel] = useState<Feel | null>(() =>
    uid ? readFeel(uid, today) : null
  );
  useEffect(() => {
    const sync = () => setFeel(uid ? readFeel(uid, today) : null);
    sync();
    return subscribeFeel(sync);
  }, [uid, today]);

  return useMemo(() => {
    if (!day) return null;
    if (raceHasWeekLighter(raceWeek)) {
      return { recommended: false, reason: null };
    }
    const yesterday = localDateString(addLocalDays(parseLocalDate(today), -1));
    const lowerBodyDay = isLowerBodyDay(day) && !hasLightLegs;
    const hardRunToday =
      evidenceReady &&
      runs.some(
        (run) =>
          isVolumeEligible(run) &&
          runEvidenceDate(run) === today &&
          isHardRun(run)
      );
    if (hardRunToday && lowerBodyDay) {
      return { recommended: true, reason: "you ran hard earlier today" };
    }
    const hardRunYesterday =
      evidenceReady &&
      runs.some(
        (run) =>
          isVolumeEligible(run) &&
          runEvidenceDate(run) === yesterday &&
          isHardRun(run)
      );
    const training = easierTodayRecommendation({
      hardRunYesterday,
      lowerBodyDay,
    });
    if (training.recommended) return training;
    if (feel === "rough") {
      return { recommended: true, reason: "you said you feel rough today" };
    }
    if (feel === "tired") {
      return { recommended: true, reason: "you said you’re tired today" };
    }
    // A plan can shape the choice of session, never the readiness score
    // or progression evidence. Until the claim map is ready, a planned
    // row could already have been done on another device.
    if (lowerBodyDay && runDays && runClaims) {
      const reason = upcomingRunReason(today, runDays, runClaims);
      if (reason) return { recommended: true, reason };
    }
    return training;
  }, [
    day,
    raceWeek,
    runs,
    evidenceReady,
    today,
    feel,
    runDays,
    runClaims,
    hasLightLegs,
  ]);
}

function upcomingRunReason(
  today: string,
  runDays: readonly ScheduledRunDay[],
  runClaims: Map<string, ClaimState>
): string | null {
  const tomorrow = localDateString(addLocalDays(parseLocalDate(today), 1));
  for (const date of [today, tomorrow]) {
    const upcoming = runDays.find(
      (run) =>
        run.date === date &&
        isScheduledRunStartable(getScheduledRunStatus(run)) &&
        (!run.id || !isRunDayComplete(run.id, runClaims)) &&
        (isDemandingScheduledRun(run) || isLongScheduledRun(run))
    );
    if (upcoming) {
      const kind = isLongScheduledRun(upcoming) ? "long" : "hard";
      const when = date === today ? "today" : "tomorrow";
      return `you have a ${kind} run planned ${when}`;
    }
  }
  return null;
}

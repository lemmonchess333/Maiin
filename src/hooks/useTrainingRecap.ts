/**
 * A month's or a year's recap, read once when it opens (never on Home's
 * account: the row that offers it reads nothing). A period's saved
 * workouts and runs through their one readers, and what came before as the
 * bests' baseline: the 200 workouts and the half year of runs before it.
 */
import { useCallback, useEffect, useState } from "react";
import { useUid } from "@/lib/auth";
import { localDateString, parseLocalDate } from "@/lib/dateHelpers";
import { fetchSavedRuns } from "@/lib/savedRuns";
import { fetchSavedWorkouts } from "@/lib/savedWorkouts";
import {
  buildTrainingRecap,
  type RecapPeriod,
  type TrainingRecap,
} from "@/lib/trainingRecap";
import { logger } from "@/lib/logger";

/** The bests' baseline: the weekly review's, about three months of heavy
 *  logging. */
const BASELINE_WORKOUTS = 200;
const BASELINE_RUN_DAYS = 183;

export function useTrainingRecap(period: RecapPeriod): {
  loading: boolean;
  failed: boolean;
  recap: TrainingRecap | null;
  retry: () => void;
} {
  const uid = useUid();
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState<{
    attempt: number;
    recap: TrainingRecap | null;
  }>({ attempt: -1, recap: null });
  const retry = useCallback(() => setAttempt((n) => n + 1), []);

  useEffect(() => {
    if (!uid) return;
    let cancelled = false;
    const from = parseLocalDate(period.start);
    from.setDate(from.getDate() - BASELINE_RUN_DAYS);
    (async () => {
      try {
        const [workouts, earlierWorkouts, runs] = await Promise.all([
          fetchSavedWorkouts(uid, { since: period.start, until: period.end }),
          fetchSavedWorkouts(uid, {
            latest: BASELINE_WORKOUTS,
            before: period.start,
          }),
          fetchSavedRuns(uid, {
            since: localDateString(from),
            until: period.end,
          }),
        ]);
        if (cancelled) return;
        setState({
          attempt,
          recap: buildTrainingRecap(period, {
            workouts,
            earlierWorkouts,
            runs: runs.filter((run) => run.day >= period.start),
            earlierRuns: runs.filter((run) => run.day < period.start),
          }),
        });
      } catch (err) {
        logger.error("[useTrainingRecap] read failed", err);
        if (!cancelled) setState({ attempt, recap: null });
      }
    })();
    return () => {
      cancelled = true;
    };
    // `key` is the period; the object is made again on each render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [uid, period.key, attempt]);

  const settled = state.attempt === attempt;
  return {
    loading: !settled,
    failed: settled && state.recap === null,
    recap: settled ? state.recap : null,
    retry,
  };
}

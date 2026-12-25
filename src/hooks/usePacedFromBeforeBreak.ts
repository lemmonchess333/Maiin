import { useMemo } from "react";
import type { UserProfile } from "@/lib/auth";
import { pacedFromBeforeBreak, RACE_BREAK_READ_DAYS } from "@/lib/fitnessAge";
import { runEvidenceDate } from "@/lib/runExecutionEvidence";
import { isVolumeEligible } from "@/lib/runStatsEligibility";
import { useLocalDateKey } from "./useLocalDateKey";
import { useRunningStats } from "./useRunningStats";

/** Whether the runner's fitness is from before a break the race is still
 *  close to (`fitnessAge.ts`). It reads half a year of runs, so only what
 *  shows a race time mounts it. False until they are read. */
export function usePacedFromBeforeBreak(
  fitness: UserProfile["runFitness"]
): boolean {
  const today = useLocalDateKey();
  const { runs, loading, failed } = useRunningStats(RACE_BREAK_READ_DAYS);
  return useMemo(
    () =>
      !loading &&
      !failed &&
      pacedFromBeforeBreak(
        runs.filter(isVolumeEligible).map(runEvidenceDate),
        today,
        fitness
      ),
    [runs, loading, failed, today, fitness]
  );
}

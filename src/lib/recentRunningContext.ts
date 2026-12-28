import type { RunSummaryItem } from "@/hooks/useRunningStats";
import type { RacedPlan } from "@/features/program/afterRace";
import type { RunPlan } from "@/features/program/programTypes";
import {
  usualRunning,
  type UsualRunning,
} from "@/features/program/usualRunning";
import { localDateString } from "./dateHelpers";
import { runEvidenceDate } from "./runExecutionEvidence";

/**
 * The person's usual training week and longest run, from the saved runs as
 * the app's lists hold them (`usualRunning`, which says what is read). This
 * is recorded workload, not a fitness score or a prescription of a safe
 * increase. `plan` is the run plan they are on, whose race's taper and
 * recovery are not a usual week, and `programme` says whether that race was
 * run where no run of it is saved.
 */
export function recentRunningContext(
  // What was run (`SavedRun.templateId`) says which of them was a plan's race.
  runs: readonly (RunSummaryItem & { templateId?: string })[],
  now: Date,
  plan?: RunPlan | null,
  programme?: RacedPlan | null
): UsualRunning {
  const seen = new Set<string>();
  const dated = runs.flatMap((run) => {
    if (
      seen.has(run.id) ||
      !Number.isFinite(run.distance) ||
      !Number.isFinite(run.duration) ||
      !Number.isFinite(run.completedAt.getTime()) ||
      run.completedAt > now
    )
      return [];
    seen.add(run.id);
    return [{ ...run, date: runEvidenceDate(run) }];
  });
  return usualRunning(dated, localDateString(now), plan, programme);
}

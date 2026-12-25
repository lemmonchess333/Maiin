import { useRunningStats } from "@/hooks/useRunningStats";
import { recentRunningContext } from "@/lib/recentRunningContext";
import type { RacedPlan } from "@/features/program/afterRace";
import type { RunPlan } from "@/features/program/programTypes";
import type { RunningBaseline } from "@/features/program/runningBaseline";
import {
  baselineFromRecentRunning,
  usualRunningSource,
} from "@/features/program/runningStartDraft";
import { USUAL_RUNNING_DAYS } from "@/features/program/usualRunning";
import { localDateString } from "@/lib/dateHelpers";
import Button from "@/components/ui/Button";

export default function RecentRunningContext({
  onUse,
  plan = null,
  programme = null,
  experience = "building",
}: {
  /** Take the starting point the recorded runs give. */
  onUse?: (start: RunningBaseline) => void;
  /** The run plan they are on: its race's taper and recovery are not a
   *  usual week. */
  plan?: RunPlan | null;
  /** The programme that plan is in: whether its race was run. */
  programme?: RacedPlan | null;
  experience?: RunningBaseline["experience"];
} = {}) {
  const { runs, loading, failed, refresh } =
    useRunningStats(USUAL_RUNNING_DAYS);
  const now = new Date();
  const context = recentRunningContext(runs, now, plan, programme);
  const start = baselineFromRecentRunning(
    context,
    localDateString(now),
    experience
  );
  return (
    /* The house disclosure's +/− (PurposeDisclosure). A flex summary loses
       the browser's own triangle, so with no marker of its own "Recent
       running" read as a heading with nothing under it. */
    <details className="group text-xs text-muted-foreground">
      <summary className="min-h-11 cursor-pointer flex items-center gap-2 rounded-lg text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary list-none before:content-['+'] group-open:before:content-['−']">
        Recent running
      </summary>
      <div className="space-y-2 leading-relaxed pb-2">
        {loading ? (
          <p>Loading your recent runs…</p>
        ) : failed ? (
          <>
            <p>
              Your recent running could not be loaded. It has not been treated
              as zero training.
            </p>
            <Button variant="outline" onClick={refresh}>
              Try again
            </Button>
          </>
        ) : start === null ? (
          <p>
            No eligible runs are recorded here in the last four weeks. That does
            not tell us how much you have run elsewhere.
          </p>
        ) : (
          <>
            <p>{usualRunningSource(context)}</p>
            <p>
              About{" "}
              <span className="font-mono tabular-nums">
                {start.weeklyMinutes}
              </span>{" "}
              min in a week with your longest run,{" "}
              <span className="font-mono tabular-nums">
                {start.longestRunMinutes}
              </span>{" "}
              min.
            </p>
            {onUse && (
              <Button variant="outline" onClick={() => onUse(start)}>
                Use these numbers in my draft
              </Button>
            )}
          </>
        )}
        <p>
          This includes eligible outdoor, treadmill and manually logged runs.
          Activity outside Tropos may be missing. Use it to review your
          available time and plan settings; it does not change your training
          automatically.
        </p>
      </div>
    </details>
  );
}

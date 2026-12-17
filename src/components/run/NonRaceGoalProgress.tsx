import { useEffect, useState } from "react";
import { useLocalDateKey } from "@/hooks/useLocalDateKey";
import { Link } from "react-router-dom";
import type { RunSummaryItem } from "@/hooks/useRunningStats";
import { useUidForStorageKey } from "@/lib/auth";
import { localWeekKey } from "@/lib/dateHelpers";
import { readString, writeString } from "@/lib/localStore";
import {
  isNonRaceGoal,
  nonRaceGoalProgress,
  type NonRaceGoal,
} from "@/lib/nonRaceGoal";
import { Held } from "@/components/LoadingSkeleton";
import { Card } from "@/components/ui/Card";

const REACHED = "Goal reached for this week.";
const COUNTING =
  "Your logged runs count, including treadmill and manual entries.";

export default function NonRaceGoalProgress({
  goal,
  runs,
  loading,
  failed,
}: {
  goal: NonRaceGoal | null | undefined;
  runs: RunSummaryItem[];
  loading: boolean;
  failed: boolean;
}) {
  if (!isNonRaceGoal(goal)) return null;
  return (
    <GoalProgress goal={goal} runs={runs} loading={loading} failed={failed} />
  );
}

/**
 * The card for an account with a weekly goal. While the runs are read it
 * draws the card it will be: the goal and its unit are the profile's,
 * known at once, and only the count waits, so the count and the line
 * under the bar are held unseen and the bar is empty. It was one line,
 * "Loading your runs…", and the card grew by the bar and the line under
 * it when the runs arrived, pushing everything below it down the Run tab.
 */
function GoalProgress({
  goal,
  runs,
  loading,
  failed,
}: {
  goal: NonRaceGoal;
  runs: RunSummaryItem[];
  loading: boolean;
  failed: boolean;
}) {
  useLocalDateKey();
  const uid = useUidForStorageKey();
  const now = new Date();
  const weekKey = localWeekKey(now);
  const progress = nonRaceGoalProgress(goal, runs, now);

  /* The line under the bar is shorter once the goal is reached, so the
     card remembers the week it was reached in, per account, and holds that
     line's place on the next visit of the same week. */
  const reachedKey = `${uid}:tropos.runTab.goalReached`;
  const [heldReached] = useState(() => readString(reachedKey) === weekKey);
  const reached = loading || failed ? null : progress.complete;
  useEffect(() => {
    if (reached !== null) writeString(reachedKey, reached ? weekKey : "");
  }, [reached, reachedKey, weekKey]);

  const clampedValue = loading
    ? 0
    : Math.min(progress.current, progress.target);
  const pct =
    progress.target > 0
      ? Math.min(100, Math.round((clampedValue / progress.target) * 100))
      : 0;

  return (
    <Card
      size="compact"
      tone="flat"
      className="space-y-2"
      aria-label="Weekly running goal"
      aria-busy={loading || undefined}
    >
      <div className="flex items-center justify-between gap-3">
        <p className="text-sm font-semibold">This week’s goal</p>
        <Link
          to="/settings/run-plan"
          className="link-standalone min-h-11 inline-flex items-center text-sm font-semibold text-running-strong"
        >
          Edit goal
        </Link>
      </div>
      {failed && !loading ? (
        <p className="text-sm text-muted-foreground">
          Progress is unavailable. Your saved goal is unchanged.
        </p>
      ) : (
        <>
          {loading && <p className="sr-only">Loading your runs…</p>}
          <p className="text-sm">
            <span className="font-mono tabular-nums">
              <Held on={loading}>{progress.current}</Held> / {progress.target}
            </span>{" "}
            {goal.kind === "runs" ? "runs" : "min"}
          </p>
          {/* The bar is this same element in both states, empty and
              unread while the runs are read. It sits in a line of the
              card's own text, so a placeholder in a box of its own was a
              different height from the bar it stood for. */}
          <div
            role="progressbar"
            aria-label="Weekly running goal progress"
            aria-hidden={loading || undefined}
            aria-valuemin={0}
            aria-valuemax={progress.target}
            aria-valuenow={clampedValue}
            className="w-full h-2 overflow-hidden rounded-full track-cut"
          >
            <div
              className="h-full rounded-full bg-running transition-[width] duration-300"
              style={{ width: `${pct}%` }}
            />
          </div>
          <p className="text-xs text-muted-foreground">
            <Held on={loading}>
              {(loading ? heldReached : progress.complete) ? REACHED : COUNTING}
            </Held>
          </p>
        </>
      )}
    </Card>
  );
}

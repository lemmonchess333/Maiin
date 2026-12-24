import { useEffect, useState } from "react";
import { formatDistanceToNowStrict } from "date-fns";
import { Card } from "@/components/ui/Card";
import SectionLabel from "@/components/ui/SectionLabel";
import StatFigure from "@/components/ui/StatFigure";
import type { FreeformCadence } from "@/lib/freeformCadence";
import {
  distanceUnitLabel,
  paceUnitLabel,
  type DistanceUnit,
} from "@/lib/distanceUnits";
import {
  distanceLabel,
  paceLabel,
  paceMinSec,
  storedKmLabel,
} from "@/lib/runLabels";
import {
  heldRecentRuns,
  recentRunsRecord,
  rememberRecentRuns,
  type RecentRun,
  type RecentRunsView,
} from "./freeRunRecentMemory";
import { Held, HeldBlock } from "@/components/LoadingSkeleton";
import { formatClock } from "@/utils/formatters";

/**
 * A free runner's recent runs, under the Run tab's Start card: a sentence
 * before the first run or after a few weeks off, else a card with the
 * cadence, this week's figures in a week that has a run, and the last run.
 *
 * While the runs are read it draws this same structure with the words
 * unseen, in the shape it had the last time this account opened the tab
 * on this phone (`freeRunRecentMemory.ts`). One piece of markup draws
 * both, so the placeholder cannot be a different size from what replaces
 * it. It was two short bars, 36 px for a card of 84, and the offer cards
 * and "Edit run plan" under it dropped as the runs arrived.
 */
export default function FreeRunRecent({
  loading,
  failed,
  cadence,
  week,
  lastRun,
  unit,
  uid,
  now,
  weekKey,
  newAccount,
}: {
  /** The runs are still being read. */
  loading: boolean;
  /** The read failed: what is drawn is not the account's runs, so it is
   *  not remembered. */
  failed?: boolean;
  cadence: FreeformCadence;
  /** This week's figures, or null in a week with no run yet. */
  week: RecentRunsView["week"];
  lastRun: RecentRun | null;
  unit: DistanceUnit;
  /** The account, for the remembered shape's key. */
  uid: string;
  now: Date;
  /** This week's key (`localWeekKey`). */
  weekKey: string;
  /** The account is known to have saved no session yet. */
  newAccount: boolean;
}) {
  // Read once, as the block first draws: the shape to hold until the runs
  // answer. A shape that changed under a visible placeholder would be a
  // jump of its own.
  const [held] = useState(() =>
    heldRecentRuns({ uid, now, weekKey, newAccount })
  );
  const record =
    loading || failed
      ? null
      : recentRunsRecord({ cadence, week, lastRun }, weekKey);
  useEffect(() => {
    if (record !== null) rememberRecentRuns(uid, record);
  }, [uid, record]);

  const shown: RecentRunsView = loading ? held : { cadence, week, lastRun };
  const busy = loading || undefined;

  if (shown.cadence.kind === "cold-start") {
    return (
      <p className="text-xs text-muted-foreground" aria-busy={busy}>
        <Held on={loading}>
          Track your first run to see weekly distance and pace trends here.
        </Held>
      </p>
    );
  }
  if (shown.cadence.kind === "lapsed") {
    return (
      <p className="text-xs text-muted-foreground" aria-busy={busy}>
        <Held on={loading}>
          Your last run was {shown.cadence.lastRunDaysAgo} day
          {shown.cadence.lastRunDaysAgo === 1 ? "" : "s"} ago. Pick it back up
          whenever you’re ready.
        </Held>
      </p>
    );
  }
  return (
    <Card tone="flat" className="space-y-3 rounded-xl" aria-busy={busy}>
      {/* R2-1 descriptive cadence headline (not a target). */}
      <p className="text-sm font-semibold text-foreground">
        <Held on={loading}>
          You’ve run {shown.cadence.count}× in the last {shown.cadence.weeks}{" "}
          weeks
        </Held>
      </p>
      {/* DS3: the week as three plain numbers, where one grey line
          carried all of them at 12px. */}
      {shown.week && (
        <div>
          <SectionLabel>
            <Held on={loading}>This week</Held>
          </SectionLabel>
          <HeldBlock on={loading}>
            <div className="mt-2 grid grid-cols-3 divide-x divide-border/60">
              {/* `storedKmLabel` takes KILOMETRES into the reader's
                  unit. A bare `km` once showed a miles reader the
                  metric figure beside a converted pace. */}
              <StatFigure
                value={storedKmLabel(shown.week.metres / 1000, unit, false, 1)}
                unit={distanceUnitLabel(unit)}
              />
              <StatFigure
                value={String(shown.week.runs)}
                unit={shown.week.runs === 1 ? "run" : "runs"}
              />
              <StatFigure
                value={
                  shown.week.avgPace > 0
                    ? paceMinSec(shown.week.avgPace, unit)
                    : "—"
                }
                unit={`${paceUnitLabel(unit)} avg`}
              />
            </div>
          </HeldBlock>
        </div>
      )}
      {/* Prose labels in the body font; only the numerals take
          tabular digits (`font-mono`). Each fact stays whole when
          the line wraps ("5.0 km", "1 day ago"). */}
      {shown.lastRun && (
        <p className="text-sm text-muted-foreground">
          <Held on={loading}>
            <span className="text-foreground">Last run</span>
            {" · "}
            <span className="whitespace-nowrap font-mono tabular-nums">
              {distanceLabel(shown.lastRun.distance, unit)}
            </span>
            {" · "}
            <span className="whitespace-nowrap font-mono tabular-nums">
              {formatClock(shown.lastRun.duration)}
            </span>
            {shown.lastRun.avgPace > 0 && (
              <>
                {" · "}
                <span className="whitespace-nowrap font-mono tabular-nums">
                  {paceLabel(shown.lastRun.avgPace, unit)}
                </span>
              </>
            )}
            {" · "}
            <span className="whitespace-nowrap">
              {formatDistanceToNowStrict(shown.lastRun.completedAt, {
                addSuffix: true,
              })}
            </span>
          </Held>
        </p>
      )}
    </Card>
  );
}

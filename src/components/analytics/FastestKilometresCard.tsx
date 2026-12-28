import { Link } from "react-router-dom";
import { ChevronRight } from "lucide-react";
import Card from "@/components/ui/Card";
import { SkeletonText } from "@/components/LoadingSkeleton";
import { NewRecordChip } from "./PRCard";
import type { BestEffortRow, Effort } from "@/lib/runInsights";
import { finishTimeLabel, paceMinSec } from "@/lib/runLabels";
import { paceUnitLabel, type DistanceUnit } from "@/lib/distanceUnits";
import { parseLocalDate } from "@/lib/dateHelpers";
import { formatDayMonth } from "@/utils/formatters";
import { haptic } from "@/lib/haptic";

const day = (key: string) => formatDayMonth(parseLocalDate(key));

const sameEffort = (a: Effort, b: Effort) =>
  a.runId === b.runId && a.seconds === b.seconds;

/** What holds the fastest ever's first line before it is known. Never
 *  shown; it only sets the placeholder's width, and the width decides
 *  whether the column fits beside the row or drops under it. So it is as
 *  wide as that line most often is: two digits and a three-letter month. */
const FASTEST_EVER_STAND_IN = "Best · 00 Aug";

/**
 * Fastest kilometres on the Running page (DS3): the quickest 1, 5 and
 * 10 km inside the range's runs, each beside the fastest ever.
 *
 * Each is a run's own time over the distance (`runEffortSeconds`): the
 * best effort it saved at the finish, searched in the full track, else,
 * for a run saved before those were kept, its fastest whole kilometres in
 * a row from its splits. So each is a real stretch of one run, and the
 * fastest ever here is the time the finish screen called the fastest yet
 * and Bests lists as Fastest 5K (App1 Q15: one record book). Until
 * November 2026 this card read the splits alone, and could name a 5 km a
 * few seconds slower than the one Bests and the finish screen named.
 *
 * Gold only on a best set this week, as everywhere else. A range best that
 * is also the fastest ever, set earlier, says so in words. The fastest ever
 * is headed "Best", the word Bests has for it: "Fastest ever · 21 Nov" was a
 * few pixels too wide for the room beside the time, so at the normal text
 * size it hung on a line of its own.
 *
 * The fastest ever needs every run, read after the range's own. While
 * that read is out (`allTimePending`) the card is drawn from the range's
 * runs: each distance with its fastest in the range, which is already
 * true, and a placeholder where the fastest ever goes. So the card is in
 * its place between its neighbours from the start, and the read moves
 * neither. Nothing is called a best until it is known.
 */
export default function FastestKilometresCard({
  rows,
  unit,
  subtitle,
  newSinceKey,
  allTimePending = false,
}: {
  rows: readonly BestEffortRow[];
  unit: DistanceUnit;
  /** The range: "Last 30 days". */
  subtitle: string;
  /** The first day a best counts as new. */
  newSinceKey: string;
  /** Every run is still being read: `rows` are the range's own, and each
   *  row's `allTime` is not the fastest ever yet. */
  allTimePending?: boolean;
}) {
  if (rows.length === 0) return null;
  return (
    <Card
      as="section"
      tone="flat"
      aria-label="Fastest kilometres"
      className="space-y-3"
    >
      <div>
        <h2 className="text-base font-bold text-foreground">
          Fastest kilometres
        </h2>
        <p className="text-sm text-muted-foreground">{subtitle}.</p>
      </div>
      <ul className="-mx-2">
        {rows.map(({ km, inRange, allTime }) => {
          const isBestEver =
            !allTimePending && inRange !== null && sameEffort(inRange, allTime);
          const isNew = isBestEver && allTime.date >= newSinceKey;
          const shown = inRange ?? allTime;
          return (
            <li key={km} className="@container">
              <Link
                to={`/run/${shown.runId}`}
                onClick={() => haptic("light")}
                className="flex min-h-[56px] items-center gap-3 rounded-xl px-2 py-2 active:bg-muted/40 motion-safe:transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
              >
                {/* The figures wrap inside this group, and the chevron
                    stays outside it, at the row's end: as the group's last
                    item it dropped onto a line of its own under "5 km". */}
                <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-3 gap-y-1">
                  <span className="min-w-[48px] shrink-0 text-sm font-bold text-running-strong">
                    {km} km
                  </span>
                  {/* The fastest-ever column drops under the time when the
                    two no longer fit (larger text), on the time's own left
                    edge, rather than squeezing this one. */}
                  <div className="min-w-[min(100%,7em)] flex-1">
                    {inRange ? (
                      <>
                        <p className="flex items-center gap-2">
                          <span className="text-base font-bold font-mono tabular-nums text-foreground">
                            {finishTimeLabel(inRange.seconds)}
                          </span>
                          {isNew && <NewRecordChip label="New best" />}
                        </p>
                        <p className="text-xs text-muted-foreground">
                          {day(inRange.date)} ·{" "}
                          <span className="font-mono tabular-nums">
                            {paceMinSec(inRange.seconds / km, unit)}
                          </span>{" "}
                          {paceUnitLabel(unit)}
                        </p>
                      </>
                    ) : (
                      <p className="text-sm text-muted-foreground">
                        None in this range
                      </p>
                    )}
                  </div>
                  <div className="ml-auto shrink-0 text-right @max-[17em]:ml-0 @max-[17em]:w-full @max-[17em]:pl-[60px] @max-[17em]:text-left @max-[13em]:pl-0">
                    {allTimePending ? (
                      /* The two lines an older fastest ever takes, the
                         taller of what can stand here, in their own
                         type. */
                      <>
                        <p
                          className="text-xs"
                          data-testid="fastest-ever-pending"
                        >
                          <SkeletonText>{FASTEST_EVER_STAND_IN}</SkeletonText>
                        </p>
                        <p className="text-sm font-semibold font-mono tabular-nums">
                          <SkeletonText>
                            {finishTimeLabel(shown.seconds)}
                          </SkeletonText>
                        </p>
                      </>
                    ) : isBestEver && !isNew ? (
                      <p className="text-xs text-muted-foreground">Your best</p>
                    ) : isNew ? null : (
                      <>
                        <p className="text-xs text-muted-foreground">
                          Best · {day(allTime.date)}
                        </p>
                        <p className="text-sm font-semibold font-mono tabular-nums text-foreground">
                          {finishTimeLabel(allTime.seconds)}
                        </p>
                      </>
                    )}
                  </div>
                </div>
                <ChevronRight
                  className="size-4 shrink-0 text-muted-foreground"
                  aria-hidden="true"
                />
              </Link>
            </li>
          );
        })}
      </ul>
    </Card>
  );
}

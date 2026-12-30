import { useId, useState } from "react";
import ShowAll from "@/components/ui/ShowAll";
import { Link } from "react-router-dom";
import { ChevronRight } from "lucide-react";
import Card from "@/components/ui/Card";
import Collapse from "@/components/ui/Collapse";
import ExerciseThumb from "@/components/program/ExerciseThumb";
import Sparkline from "./Sparkline";
import ChartReading from "./ChartReading";
import type { LiftsMoved } from "@/lib/progressStory";
import { liftsMovedLine } from "@/lib/progressStoryWords";
import { NewRecordChip } from "./PRCard";
import { LIFT_PROGRESS_SHOWN, type LiftProgressRow } from "@/lib/liftProgress";
import { parseLocalDate } from "@/lib/dateHelpers";
import { formatDayMonth, keepTogether } from "@/utils/formatters";
import { dataColour } from "@/lib/theme";
import { T1_SPARKLINE_MIN_POINTS } from "@/lib/dataConfidence";
import { formatLoad, type LiftUnit } from "@/lib/liftLoad";
import { useLiftUnit } from "@/hooks/useLiftUnit";
import { haptic } from "@/lib/haptic";

/* Each fact stays whole when the line wraps: "26 Aug", "17 sessions",
   "72.5 kg". */
const day = (key: string) => keepTogether(formatDayMonth(parseLocalDate(key)));
const setText = (set: { weight: number; reps: number }, unit: LiftUnit) =>
  `${keepTogether(formatLoad(set.weight, unit))} × ${set.reps}`;

/** Where the lift stands, in one line of plain words. */
function statusLine(row: LiftProgressRow, unit: LiftUnit): string {
  if (row.holding) {
    const n = row.holding.sessionsSince;
    // A comma, not a dot: the line wraps on a phone, and ended on the dot.
    return `No new best since ${day(row.holding.best.date)}, ${keepTogether(
      `${n} ${n === 1 ? "session" : "sessions"}`
    )}`;
  }
  // Short enough for one line beside the drawing. The climb is in the line
  // and the two numbers, so only the other two directions are said.
  const from = `${setText(row.first, unit)}, ${day(row.first.date)}`;
  if (row.direction === "up") return `From ${from}`;
  if (row.direction === "down") return `Down from ${from}`;
  return `Level with ${from}`;
}

/**
 * Each main lift's progress on the Lifting page (DS3): the latest top set,
 * where it came from in the range, and its line.
 *
 * A lifter opens Analytics to ask whether their lifts are going up. The
 * page answered with a month's tonnage, which a heavier leg day moves more
 * than any bench press ever will. This answers per lift, in sets they
 * lifted: "82.5 kg × 6, from 75 kg × 6, 28 Aug". A lift that has
 * stopped moving says so plainly, with how long and how many sessions,
 * because a stall is the most useful thing on the page and "Level" would
 * hide it. Gold marks a best set this week and nothing else.
 *
 * Each row opens the exercise's own history, where the full chart is.
 */
export default function LiftProgressCard({
  rows,
  moved,
  subtitle,
  hasSessions = false,
}: {
  rows: readonly LiftProgressRow[];
  /** How the lifts moved in the last four weeks, as Progress's headline
   *  counts them. */
  moved: LiftsMoved;
  /** The range: "Last 30 days". */
  subtitle: string;
  /** Sessions in the range, none of them a lift's second: the card says
   *  what it is waiting for rather than vanishing, since every new user
   *  starts here. */
  hasSessions?: boolean;
}) {
  const [showAll, setShowAll] = useState(false);
  const moreId = useId();
  const liftUnit = useLiftUnit();
  if (rows.length === 0 && !hasSessions) return null;
  const primaryRows = rows.slice(0, LIFT_PROGRESS_SHOWN);
  const extraRows = rows.slice(LIFT_PROGRESS_SHOWN);
  const hidden = extraRows.length;
  const readingText = rows.length > 0 ? liftsMovedLine(moved) : null;
  const reading = readingText ? { text: readingText, waiting: false } : null;

  const renderRow = (row: LiftProgressRow) => (
    <li key={row.exerciseId || row.name}>
      <Link
        to={`/history/exercise/${encodeURIComponent(row.name)}`}
        onClick={() => haptic("light")}
        className="flex min-h-[56px] items-center gap-3 rounded-xl px-2 py-2 active:bg-muted/40 motion-safe:transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
      >
        {/* The words and the figures wrap inside this group; the chevron is
            outside it, at the row's end. As the group's last item it
            dropped to a line of its own at larger text. */}
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-3 gap-y-1">
          <ExerciseThumb
            exerciseId={row.exerciseId || row.name}
            size="sm"
            className="@max-[16em]:hidden"
          />
          <div className="min-w-[min(100%,8em)] flex-1">
            {/* The name wraps and the chip moves under it: truncated
              beside a "New best" chip, "Romanian Deadlift" read
              "Romanian D…" on a phone. */}
            <p className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
              <span className="min-w-0 break-words text-sm font-semibold text-foreground">
                {row.name}
              </span>
              {row.newBest && <NewRecordChip label="New best" />}
            </p>
            <p
              className="mt-0.5 text-xs text-muted-foreground"
              data-testid="lift-status"
            >
              {statusLine(row, liftUnit)}
            </p>
          </div>
          <div className="ml-auto flex shrink-0 flex-col items-end gap-1">
            <span className="text-sm font-bold font-mono tabular-nums text-foreground">
              {setText(row.latest, liftUnit)}
            </span>
            {row.series.length >= T1_SPARKLINE_MIN_POINTS && (
              <Sparkline
                values={row.series}
                color={dataColour("lifting")}
                width={56}
                height={16}
                endDot
                entranceId={`lift-progress-${row.exerciseId || row.name}`}
              />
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

  return (
    <Card
      as="section"
      tone="flat"
      aria-label="Your lifts"
      className="space-y-3"
    >
      <div>
        <h2 className="text-base font-bold text-foreground">Your lifts</h2>
        <p className="text-sm text-muted-foreground">
          Each session’s top set · {subtitle}
        </p>
        {/* The count the page before this one opened with, and what it is a
            count of: "Your best sets went up on 9 of 14 lifts in the last
            4 weeks." */}
        <ChartReading line={reading} className="mt-1" />
      </div>
      {rows.length === 0 && (
        <p className="text-sm text-muted-foreground">
          Repeat a lift to see progress
        </p>
      )}
      {/* At larger text the picture gives way under 16em and the top set
          drops under the lift's line, rather than squeezing it to a word
          a line. Wide-first. */}
      <div className="@container -mx-2">
        <ul>{primaryRows.map(renderRow)}</ul>
        {hidden > 0 && (
          <Collapse open={showAll} id={moreId}>
            <ul>{extraRows.map(renderRow)}</ul>
          </Collapse>
        )}
      </div>
      {hidden > 0 && (
        <ShowAll
          open={showAll}
          controls={moreId}
          onToggle={() => {
            haptic("light");
            setShowAll((v) => !v);
          }}
          count={rows.length}
          noun="lifts"
        />
      )}
    </Card>
  );
}

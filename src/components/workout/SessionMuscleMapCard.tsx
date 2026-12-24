import { useId, useMemo, useState } from "react";
import { cn } from "@/lib/utils";
import { Card } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import SectionHeading from "@/components/ui/SectionHeading";
import Collapse from "@/components/ui/Collapse";
import InlineNumerals from "@/components/ui/InlineNumerals";
import { Skeleton } from "@/components/LoadingSkeleton";
import MuscleFigures from "@/components/muscles/MuscleFigures";
import MuscleMapLegend from "@/components/muscles/MuscleMapLegend";
import MuscleRangeBar from "@/components/muscles/MuscleRangeBar";
import { ANATOMY_BODY, ANATOMY_TIERS } from "@/lib/anatomyPaths";
import { JUDGEMENT_MUSCLE_LABEL } from "@/features/program/volumeModel";
import { regionStates, sessionLooks } from "@/lib/muscleMapRegions";
import {
  sessionMuscleSentence,
  sessionSetsText,
  setsText,
} from "@/lib/muscleReadings";
import type {
  SessionMuscleMapModel,
  SessionMuscleRow,
  SessionWeekRow,
  SessionWeekState,
} from "@/lib/sessionMuscleMap";

/** Rows shown before "Show all". Three is the session's main work; a push
 *  day lists eight, and eight rows put the exercises two screens down. */
const ROWS_SHOWN = 3;

export interface SessionMuscleMapCardProps {
  model: SessionMuscleMapModel;
  /** The session's week, once read (`sessionWeekState`). */
  week: SessionWeekState;
  title?: string;
  /** Hide the figures when a muscle figure already leads the screen. */
  showFigure?: boolean;
}

/**
 * "Muscles worked" on the finish screen and the saved workout (Hist7 call
 * 2). One sentence names the muscles that did the main work and those
 * that helped; the exercise drawings' man, front and back, wears the first
 * in dark purple and the second in light, with a key; then "This session, in your week": each muscle
 * the session worked, its sets today (main, helping) and this week so far
 * against its range, the first three and the rest behind "Show all".
 *
 * The week is "so far": while it is going a muscle under its floor has a
 * number to aim for, never a shortfall (`weekVerdict`). Before the week is read the
 * rows hold its place; when it cannot be read they say the session alone.
 */
export default function SessionMuscleMapCard({
  model,
  week,
  title = "Muscles worked",
  showFigure = true,
}: SessionMuscleMapCardProps) {
  const headingId = useId();
  const [expanded, setExpanded] = useState(false);

  const regions = useMemo(
    () => regionStates(sessionLooks(model.rows)),
    [model.rows]
  );
  const sentence = sessionMuscleSentence(model.rows);
  if (model.rows.length === 0 || !sentence) return null;

  const weekRows =
    week.status === "ready"
      ? new Map(week.rows.map((row) => [row.muscle, row]))
      : null;
  /* One scale for every row's bar, as Sets per muscle draws them. */
  const axisMax =
    week.status === "ready" && week.rows.length > 0
      ? Math.max(
          ...week.rows.map((r) => Math.max(r.landmark.high, r.weekSets))
        ) * 1.08
      : 1;
  const hasHelping = model.rows.some((r) => r.main === 0 && r.helping > 0);
  /* A button that would open one row is a row's height itself. */
  const cut = model.rows.length > ROWS_SHOWN + 1 ? ROWS_SHOWN : undefined;
  const shown = model.rows.slice(0, cut);
  const rest = cut ? model.rows.slice(cut) : [];

  const renderRow = (row: SessionMuscleRow) => (
    <SessionRow
      key={row.muscle}
      row={row}
      dot={row.main > 0 ? ANATOMY_TIERS.mid : ANATOMY_TIERS.low}
      week={week.status === "loading" ? "loading" : weekRows?.get(row.muscle)}
      weekEnded={week.status === "ready" && week.ended}
      axisMax={axisMax}
    />
  );

  return (
    <Card
      as="section"
      tone="flat"
      aria-labelledby={headingId}
      className="@container space-y-3"
      data-testid="session-muscle-map-card"
    >
      <div>
        <SectionHeading id={headingId} size="compact">
          {title}
        </SectionHeading>
        <p
          className="mt-1 text-sm text-pretty text-foreground"
          data-testid="session-muscle-sentence"
        >
          {sentence}
        </p>
      </div>

      {showFigure && (
        <div className="space-y-2">
          <MuscleFigures
            regions={regions}
            label="Muscles trained this session"
            testIdPrefix="session-muscle"
          />
          <MuscleMapLegend
            items={[
              {
                label: "Main work",
                style: { backgroundColor: ANATOMY_TIERS.mid },
              },
              ...(hasHelping
                ? [
                    {
                      label: "Helping",
                      style: { backgroundColor: ANATOMY_TIERS.low },
                    },
                  ]
                : []),
              {
                label: "Not worked",
                style: { backgroundColor: ANATOMY_BODY },
                edged: true,
              },
            ]}
          />
        </div>
      )}

      <div className="pt-1">
        <h3 className="text-xs font-semibold text-muted-foreground">
          {week.status === "unavailable"
            ? "This session"
            : "This session, in your week"}
        </h3>
        <div className={cn("mt-1", expanded && "row-divider [--row-end:0px]")}>
          <ul>{shown.map(renderRow)}</ul>
        </div>
        {rest.length > 0 && (
          <>
            <Collapse open={expanded}>
              <ul>{rest.map(renderRow)}</ul>
            </Collapse>
            <Button
              type="button"
              variant="ghost"
              aria-expanded={expanded}
              onClick={() => setExpanded((open) => !open)}
              className="-mx-2 mt-1 px-2 text-sm font-semibold text-foreground hover:bg-transparent hover:underline"
            >
              {expanded ? "Show fewer" : `Show all ${model.rows.length}`}
            </Button>
          </>
        )}
      </div>
    </Card>
  );
}

/** One muscle: its sets this session, then its week against its range. */
function SessionRow({
  row,
  dot,
  week,
  weekEnded,
  axisMax,
}: {
  row: SessionMuscleRow;
  dot: string;
  /** The muscle's week; "loading" while it is read; absent when unread. */
  week: SessionWeekRow | "loading" | undefined;
  weekEnded: boolean;
  axisMax: number;
}) {
  const label = JUDGEMENT_MUSCLE_LABEL[row.muscle];
  const today = sessionSetsText(row.main, row.helping);
  const range = week && week !== "loading" ? week : null;
  const when = weekEnded ? "that week" : "this week";
  const spoken = range
    ? `${label}: ${today} this session. ${setsText(range.weekSets)} ${when}, ${range.verdict.text}, of a range of ${setsText(range.landmark.low)} to ${setsText(range.landmark.high)}.`
    : `${label}: ${today} this session.`;
  return (
    <li className="row-divider [--row-end:0px] flex items-start justify-between gap-x-3 gap-y-1.5 py-2.5 @max-[18rem]:flex-col">
      <span className="sr-only">{spoken}</span>
      <div aria-hidden="true" className="min-w-0">
        <p className="flex items-center gap-2 text-sm font-semibold text-foreground">
          <span
            className="size-2.5 shrink-0 rounded-full"
            style={{ backgroundColor: dot }}
          />
          <span className="break-words">{label}</span>
        </p>
        <p className="mt-0.5 pl-4.5 text-xs text-muted-foreground">
          <InlineNumerals>{today}</InlineNumerals>
        </p>
      </div>
      {week === "loading" ? (
        <div
          aria-hidden="true"
          className="w-36 shrink-0 space-y-2 pt-0.5 @max-[18rem]:w-full"
        >
          <Skeleton className="ml-auto h-4 w-28 @max-[18rem]:ml-0" />
          <div className="h-2 rounded-full track-cut" />
        </div>
      ) : range ? (
        <div
          aria-hidden="true"
          className="w-40 shrink-0 space-y-2 text-right @max-[18rem]:w-full @max-[18rem]:text-left"
        >
          <p className="text-xs text-muted-foreground">
            <span className="text-sm font-bold font-mono tabular-nums text-foreground">
              {setsText(range.weekSets)}
            </span>{" "}
            {when},{" "}
            <span
              className={cn(
                "font-semibold",
                range.verdict.status === "low"
                  ? "text-muted-foreground"
                  : "text-lifting-strong"
              )}
            >
              <InlineNumerals>{range.verdict.text}</InlineNumerals>
            </span>
          </p>
          <MuscleRangeBar
            value={range.weekSets}
            landmark={range.landmark}
            axisMax={axisMax}
            under={range.verdict.status === "low"}
          />
        </div>
      ) : null}
    </li>
  );
}

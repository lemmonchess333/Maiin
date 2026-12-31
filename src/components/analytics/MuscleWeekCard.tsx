import { useId, useState, type ReactNode } from "react";
import ShowAll from "@/components/ui/ShowAll";
import { Card } from "@/components/ui/Card";
import SectionHeading from "@/components/ui/SectionHeading";
import Collapse from "@/components/ui/Collapse";
import InlineNumerals from "@/components/ui/InlineNumerals";
import MuscleFigures from "@/components/muscles/MuscleFigures";
import MuscleMapLegend, {
  type MuscleLegendItem,
} from "@/components/muscles/MuscleMapLegend";
import MuscleRangeBar from "@/components/muscles/MuscleRangeBar";
import MuscleRecoveryNote from "@/components/muscles/MuscleRecoveryNote";
import { ANATOMY_BODY, ANATOMY_TIERS } from "@/lib/anatomyPaths";
import {
  JUDGEMENT_MUSCLE_LABEL,
  type JudgementMuscle,
} from "@/features/program/volumeModel";
import type { MuscleWeekVolume } from "@/lib/performedVolume";
import type { GroupRecovery } from "@/lib/muscleRecovery";
import { antagonistBalanceReadings } from "@/lib/historyReadings";
import { muscleWeekRegions } from "@/lib/muscleMapRegions";
import {
  MUSCLE_WEEK_TITLE,
  belowRangeNote,
  muscleWeekSubtitle,
  muscleWeekView,
  rangeText,
  setsCount,
  setsText,
} from "@/lib/muscleReadings";

export interface MuscleWeekCardProps {
  /** Each muscle's sets a week over the whole weeks, judged
   *  (`performedWeeklyVolume`). */
  rows: readonly MuscleWeekVolume[];
  /** The muscles with no sets and no floor to reach, named under the rows
   *  (`musclesWithNoTarget`). */
  noTarget: readonly JudgementMuscle[];
  /** How many whole weeks the rows average; 0 before the first. */
  weeks: number;
  /** The weeks hold only the person's first full week. */
  firstWeek: boolean;
  /** Each muscle's sets so far, before the first full week. */
  soFar: readonly { muscle: JudgementMuscle; sets: number }[];
  /** The person's lifting focus, as Settings names it: "Build muscle". */
  focus: string;
  /** Each muscle's recovery as of today: the three dots, on its row. */
  recovery?: ReadonlyMap<JudgementMuscle, GroupRecovery>;
}

/**
 * Progress › Lifting's muscles (Hist7 call 3): Sets per muscle and the
 * muscle map, one card, so the page says the week once, in one count.
 *
 * The body is coloured by each muscle's sets against its own range, darker
 * the more it had: light purple below the range, the main purple on target,
 * the deepest above it, and a muscle with no sets the body's own colour.
 * The line says how many are on target and names the ones below;
 * each one below gets a row (its sets a week, its range, a bar, how far
 * short), and "Show all" opens the rest.
 *
 * The judgement is `performedVolume.ts`'s, unchanged: whole weeks
 * averaged, the part-done week left out. Before the first full week the
 * card shows the muscles trained so far; in the first full week it shows
 * the week's sets against the ranges and calls nothing below them.
 *
 * Below stays calm neutral chrome so everyday volume feedback never reads
 * as an alarm; on target and above keep the lifting purple.
 */
export default function MuscleWeekCard({
  rows,
  noTarget,
  weeks,
  firstWeek,
  soFar,
  focus,
  recovery,
}: MuscleWeekCardProps) {
  const headingId = useId();
  const [expanded, setExpanded] = useState(false);

  const view = muscleWeekView({ rows, weeks, firstWeek, soFar });
  const regions = muscleWeekRegions(view);

  if (view.state === "none") return null;

  const subtitle = muscleWeekSubtitle(weeks, focus);
  const header = (
    <div>
      <SectionHeading id={headingId} size="compact">
        {MUSCLE_WEEK_TITLE}
      </SectionHeading>
      <p className="text-sm text-muted-foreground">{subtitle}</p>
    </div>
  );

  /* A heading and a sentence sit on the page, not in a card (§14r): the
     account has no week to show yet. */
  if (view.state === "waiting") {
    return (
      <section aria-labelledby={headingId} className="space-y-1">
        {header}
      </section>
    );
  }

  const judged = view.state === "judged";
  const trainedLegend: MuscleLegendItem = {
    label: "Trained",
    style: { backgroundColor: ANATOMY_TIERS.mid },
  };
  const legend: MuscleLegendItem[] = judged
    ? [
        ...(view.rows.some((r) => r.status === "optimal")
          ? [
              {
                label: "On target",
                style: { backgroundColor: ANATOMY_TIERS.mid },
              },
            ]
          : []),
        ...(view.below.some((r) => r.setsPerWeek > 0)
          ? [
              {
                label: "Below",
                style: { backgroundColor: ANATOMY_TIERS.low },
              },
            ]
          : []),
        ...(view.rows.some((r) => r.status === "high")
          ? [
              {
                label: "Above",
                style: { backgroundColor: ANATOMY_TIERS.high },
                edged: true,
              },
            ]
          : []),
      ]
    : [trainedLegend];
  legend.push({
    label: "Not trained",
    style: { backgroundColor: ANATOMY_BODY },
    edged: true,
  });

  const barRows = view.state === "soFar" ? [] : view.rows;
  /* One scale for every row's bar. */
  const axisMax =
    barRows.length > 0
      ? Math.max(
          ...barRows.map((r) => Math.max(r.landmark.high, r.setsPerWeek))
        ) * 1.08
      : 1;
  const balanceNotes = judged ? antagonistBalanceReadings(view.rows) : [];
  const recoveryNote = (muscle: JudgementMuscle, sets: number) => {
    const rec = sets > 0 ? recovery?.get(muscle) : undefined;
    return rec ? (
      <MuscleRecoveryNote
        name={JUDGEMENT_MUSCLE_LABEL[muscle]}
        status={rec.status}
        readyInDays={rec.readyInDays}
      />
    ) : null;
  };
  const weekRow = (row: MuscleWeekVolume) => (
    <RangeRow
      key={row.muscle}
      row={row}
      weeks={weeks}
      judged={judged}
      axisMax={axisMax}
      recovery={recoveryNote(row.muscle, row.setsPerWeek)}
    />
  );

  return (
    <Card
      as="section"
      tone="flat"
      aria-labelledby={headingId}
      className="@container space-y-3"
      data-testid="muscle-week-card"
    >
      {header}
      <p
        className="text-sm text-pretty text-foreground"
        data-testid="muscle-week-line"
      >
        {view.line}
      </p>

      <div className="space-y-2">
        <MuscleFigures
          regions={regions}
          label={
            judged ? "Each muscle against its range" : "The muscles trained"
          }
          testIdPrefix="muscle-week"
        />
        <MuscleMapLegend items={legend} />
      </div>

      {view.state === "soFar" && (
        <div className="pt-1">
          <h3 className="text-xs font-semibold text-muted-foreground">
            So far
          </h3>
          <ul className="mt-1">
            {view.trained.map(({ muscle, sets }) => (
              <SetsRow key={muscle} muscle={muscle} sets={sets}>
                {recoveryNote(muscle, sets)}
              </SetsRow>
            ))}
          </ul>
        </div>
      )}

      {view.state === "settling" && (
        <div className="pt-1">
          <h3 className="text-xs font-semibold text-muted-foreground">
            {`All ${view.rows.length + noTarget.length} muscles`}
          </h3>
          <ul className="mt-1">{view.rows.map(weekRow)}</ul>
          <NoTargetRows muscles={noTarget} />
        </div>
      )}

      {judged && (
        <div className="pt-1">
          {view.below.length > 0 && (
            <>
              <h3 className="text-xs font-semibold text-muted-foreground">
                Below their range
              </h3>
              <ul className="mt-1">{view.below.map(weekRow)}</ul>
            </>
          )}
          <Collapse open={expanded}>
            {view.below.length > 0 && (
              <h3 className="mt-3 text-xs font-semibold text-muted-foreground">
                On target or above
              </h3>
            )}
            <ul className="mt-1">
              {/* The rest: the ones below are the rows above this. */}
              {view.rows
                .filter((row) => !view.below.includes(row))
                .map(weekRow)}
            </ul>
            <NoTargetRows muscles={noTarget} />
          </Collapse>
          <ShowAll
            open={expanded}
            onToggle={() => setExpanded((open) => !open)}
            count={view.rows.length + noTarget.length}
            noun="muscles"
          />
        </div>
      )}

      {balanceNotes.length > 0 && (
        <div className="space-y-1">
          {balanceNotes.map((note) => (
            <p key={note} className="text-xs text-muted-foreground">
              {note}
            </p>
          ))}
        </div>
      )}

      {barRows.length > 0 && (
        <p
          className="flex items-center gap-2 text-xs text-muted-foreground"
          aria-hidden="true"
        >
          <span className="h-2 w-5 rounded-full bg-lifting/30" />
          Target range for your focus
        </p>
      )}
    </Card>
  );
}

/** One muscle and its sets, with no range beside them. */
function SetsRow({
  muscle,
  sets,
  children,
}: {
  muscle: JudgementMuscle;
  sets: number;
  children?: ReactNode;
}) {
  return (
    <li className="row-divider [--row-end:0px] flex flex-wrap items-center justify-between gap-x-3 gap-y-1 py-2.5">
      <span className="flex min-w-0 flex-col">
        <span className="break-words text-sm font-semibold text-foreground">
          {JUDGEMENT_MUSCLE_LABEL[muscle]}
        </span>
        <span className="text-xs text-muted-foreground first-letter:uppercase">
          {children}
        </span>
      </span>
      <span className="text-sm text-muted-foreground">
        <InlineNumerals>{setsCount(sets)}</InlineNumerals>
      </span>
    </li>
  );
}

/** The muscles nothing was judged of, last in the list: short days leave
 *  abs no room, and a weekly review of "13 of 14 muscle groups" sends
 *  someone here to find which one it was. */
function NoTargetRows({ muscles }: { muscles: readonly JudgementMuscle[] }) {
  if (muscles.length === 0) return null;
  return (
    <>
      <h3 className="mt-3 text-xs font-semibold text-muted-foreground">
        No weekly target
      </h3>
      <ul className="mt-1">
        {muscles.map((muscle) => (
          <SetsRow key={muscle} muscle={muscle} sets={0} />
        ))}
      </ul>
    </>
  );
}

/** A muscle's sets as the row speaks them, against its range. */
function spokenRow(
  label: string,
  row: MuscleWeekVolume,
  { weeks, judged }: { weeks: number; judged: boolean }
): string {
  const sets = setsText(row.setsPerWeek);
  const { low, high } = row.landmark;
  if (!judged) {
    return `${label}: ${sets} sets last week, target range ${low} to ${high}.`;
  }
  const per = weeks === 1 ? "last week" : "a week";
  if (row.status === "low") {
    return `${label}: ${sets} sets ${per}, below its range of ${low} to ${high}. ${belowRangeNote(row.setsPerWeek, row.landmark, weeks)}.`;
  }
  return row.status === "high"
    ? `${label}: ${sets} sets ${per}, above its range of ${low} to ${high}.`
    : `${label}: ${sets} sets ${per}, on target for its range of ${low} to ${high}.`;
}

/** What the row says under the muscle's name. */
function rowNote(
  row: MuscleWeekVolume,
  { weeks, judged }: { weeks: number; judged: boolean }
): string | null {
  if (!judged) return null;
  if (row.status === "low")
    return belowRangeNote(row.setsPerWeek, row.landmark, weeks);
  return row.status === "high" ? "Above its range" : "On target";
}

/** One muscle: its name and note, then its sets against its range. */
function RangeRow({
  row,
  weeks,
  judged,
  axisMax,
  recovery,
}: {
  row: MuscleWeekVolume;
  weeks: number;
  judged: boolean;
  axisMax: number;
  recovery: ReactNode;
}) {
  const label = JUDGEMENT_MUSCLE_LABEL[row.muscle];
  const note = rowNote(row, { weeks, judged });
  const under = judged && row.status === "low";
  return (
    <li className="row-divider [--row-end:0px] flex items-start justify-between gap-x-3 gap-y-1.5 py-2.5 @max-[18rem]:flex-col">
      <span className="sr-only">
        {spokenRow(label, row, { weeks, judged })}
      </span>
      <div className="min-w-0">
        <p
          aria-hidden="true"
          className="break-words text-sm font-semibold text-foreground"
        >
          {label}
        </p>
        {(note || recovery) && (
          <p className="mt-0.5 flex flex-col text-xs text-muted-foreground">
            {note && (
              <span
                aria-hidden="true"
                className={under ? undefined : "text-lifting-strong"}
              >
                <InlineNumerals>{note}</InlineNumerals>
              </span>
            )}
            <span className="first-letter:uppercase">{recovery}</span>
          </p>
        )}
      </div>
      <div
        aria-hidden="true"
        className="w-40 shrink-0 space-y-2 text-right @max-[18rem]:w-full @max-[18rem]:text-left"
      >
        <p className="text-xs text-muted-foreground">
          <span className="text-sm font-bold font-mono tabular-nums text-foreground">
            {setsText(row.setsPerWeek)}
          </span>{" "}
          of{" "}
          <span className="font-mono tabular-nums">
            {rangeText(row.landmark)}
          </span>
        </p>
        <MuscleRangeBar
          value={row.setsPerWeek}
          landmark={row.landmark}
          axisMax={axisMax}
          under={under}
        />
      </div>
    </li>
  );
}

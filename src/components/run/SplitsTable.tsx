import { Suspense, useId, useState } from "react";
import { MapPin } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import SectionHeading from "@/components/ui/SectionHeading";
import SectionLabel from "@/components/ui/SectionLabel";
import { haptic } from "@/lib/haptic";
import { lazyRetry } from "@/lib/lazyRetry";
import type { Split } from "@/lib/gps";
import type { RunLapSplit } from "@/lib/runLaps";
import { paceMinSec } from "@/lib/runLabels";
import {
  elevationIn,
  elevationUnitLabel,
  paceUnitLabel,
  type DistanceUnit,
} from "@/lib/distanceUnits";
import { cn } from "@/lib/utils";
import { routePaceColor } from "./routePace";
import PaceBar from "./PaceBar";
import { paceBarShare } from "./paceBarShare";

const LapSplitsTable = lazyRetry(() => import("./LapSplitsTable"));

interface SplitsTableProps {
  /** The rows, as `splitsForDisplay` returns them. */
  splits: readonly Split[];
  /**
   * The unit the rows are CUT on, which is not always the reader's: a run
   * with no trace (treadmill, manual, an old record) only has the
   * kilometre rows it saved, and a miles reader gets those, headed "Km",
   * rather than kilometres relabelled as miles.
   */
  lapUnit: DistanceUnit;
  /** The reader's unit, for the paces and the climbs. A pace is a rate,
   *  so it converts whatever length the lap was. */
  unit: DistanceUnit;
  /** Optional per-interval or manual lap splits captured during the run. */
  lapSplits?: readonly RunLapSplit[];
  /** Positive GPS evidence is required to compare repeated efforts. */
  reliableEfforts?: boolean;
  /** The run's average pace, seconds per km. Given, each bar takes its
   *  lap's shade of the route's coral (`routePaceColor`, the map's own
   *  steps): deeper for a lap faster than the run's average, lighter for
   *  one slower. Without it the bars are the plain coral. */
  averagePaceSeconds?: number;
  /** Optional controlled selected split ordinal (1-indexed km/mile). */
  selectedSplit?: number | null;
  /** Called whenever the runner selects or clears a distance split row. */
  onSelectSplit?: (km: number | null) => void;
  /** Optional action to scroll the map into view for the selected split. */
  onShowOnMap?: () => void;
}

/** A split's pace in seconds per km, or null for a lap with no usable
 *  time, which gets no bar and no say in which lap was fastest. */
function paceOf(split: Split): number | null {
  const pace = split.paceSeconds;
  return Number.isFinite(pace) && pace > 0 ? pace : null;
}

const metres = (value: unknown): number =>
  typeof value === "number" && Number.isFinite(value) ? value : 0;

/** The lap's height change, climb less descent, in the reader's unit:
 *  "+6", "−4" (a real minus sign), or "0". */
function signedClimb(split: Split, unit: DistanceUnit): string {
  const net = Math.round(
    elevationIn(metres(split.elevationGain) - metres(split.elevationLoss), unit)
  );
  if (net === 0) return "0";
  return net > 0 ? `+${net}` : `−${Math.abs(net)}`;
}

/**
 * A run's splits as one table (DS3, Strava's activity page as the bar):
 * the lap, its pace with its unit, its height change when the run has
 * any, and a coral bar out from a line at the run's average: right for a
 * lap faster than it, left for one slower, on one scale for every run
 * (`PaceBar`), so an even run still looks even. Given the run's average
 * pace, each bar is shaded as the route over it is.
 *
 * When a run also recorded per-interval or manual laps (`lapSplits`), a
 * lazy sibling mounts the compact switcher between distance splits and
 * interval/lap splits without adding bundle weight to distance-only runs.
 */
export default function SplitsTable({
  splits,
  lapUnit,
  unit,
  lapSplits,
  reliableEfforts,
  averagePaceSeconds,
  selectedSplit,
  onSelectSplit,
  onShowOnMap,
}: SplitsTableProps) {
  const headingId = useId();
  const [localSelectedKm, setLocalSelectedKm] = useState<number | null>(null);
  const selectedKm =
    selectedSplit !== undefined ? selectedSplit : localSelectedKm;
  const hasDistanceSplits = splits.length > 0;
  const laps = lapSplits ?? [];
  const hasLapSplits = laps.length > 0;
  if (!hasDistanceSplits && !hasLapSplits) return null;

  const timed = splits.filter((split) => paceOf(split) !== null);
  const compared = timed.length >= 2;
  const fastest = compared
    ? timed.reduce((best, split) =>
        (paceOf(split) as number) < (paceOf(best) as number) ? split : best
      )
    : null;
  const fastestPace = fastest ? paceOf(fastest) : null;
  /* A climb column only when the run has a climb to show. A run with no
     altitude readings saves 0 up and 0 down for every lap, and a column
     of zeros would claim a flat run nobody measured. */
  const hasClimb = splits.some(
    (split) =>
      metres(split.elevationGain) > 0 || metres(split.elevationLoss) > 0
  );
  const lapNoun = lapUnit === "mi" ? "mile" : "km";
  const shaded =
    typeof averagePaceSeconds === "number" &&
    Number.isFinite(averagePaceSeconds) &&
    averagePaceSeconds > 0;
  const paceUnit = paceUnitLabel(unit);

  const avgPace = shaded
    ? (averagePaceSeconds as number)
    : compared
      ? timed.reduce((sum, s) => sum + (paceOf(s) as number), 0) / timed.length
      : null;

  const inspectedSplit =
    compared && selectedKm !== null
      ? (splits.find((s) => s.km === selectedKm && paceOf(s) !== null) ?? null)
      : null;
  const inspectedPace = inspectedSplit ? paceOf(inspectedSplit) : null;
  // Convert delta into the reader's pace unit (per mile vs per km).
  const unitFactor = unit === "mi" ? 1.609344 : 1;
  const inspectedDeltaS =
    inspectedPace !== null && avgPace !== null
      ? Math.round((inspectedPace - avgPace) * unitFactor)
      : null;

  const fastestDistanceLine =
    fastest && fastestPace !== null ? (
      <p className="mt-1 text-sm text-muted-foreground">
        Fastest: {lapNoun}{" "}
        <span className="font-mono tabular-nums">{fastest.km}</span> ·{" "}
        <span className="font-mono tabular-nums">
          {paceMinSec(fastestPace, unit)}
        </span>{" "}
        {paceUnit}
      </p>
    ) : null;

  const pacingInsight = (() => {
    if (timed.length < 2) return null;
    const mid = Math.floor(timed.length / 2);
    const firstHalf = timed.slice(0, mid);
    const secondHalf = timed.slice(timed.length - mid);
    const avg = (group: readonly Split[]) =>
      group.reduce((sum, s) => sum + (paceOf(s) as number), 0) / group.length;
    const firstPace = avg(firstHalf);
    const secondPace = avg(secondHalf);
    const diffSec = secondPace - firstPace;
    // Within 3 s/km reads as even pacing; faster second half is a negative split.
    const verdict =
      diffSec <= -3
        ? "Negative split"
        : diffSec >= 3
          ? "Positive split"
          : "Even split";
    return { firstPace, secondPace, verdict };
  })();

  const pacingInsightLine = pacingInsight ? (
    <p className="mt-1 text-xs text-muted-foreground">
      {pacingInsight.verdict} · first half{" "}
      <span className="font-mono tabular-nums text-foreground">
        {paceMinSec(Math.round(pacingInsight.firstPace), unit)}
      </span>{" "}
      · second half{" "}
      <span className="font-mono tabular-nums text-foreground">
        {paceMinSec(Math.round(pacingInsight.secondPace), unit)}
      </span>{" "}
      {paceUnit}
    </p>
  ) : null;

  const distanceHeaderLines =
    fastestDistanceLine || pacingInsightLine ? (
      <>
        {fastestDistanceLine}
        {pacingInsightLine}
      </>
    ) : null;

  const toggleSplit = (km: number) => {
    haptic("select");
    const next = selectedKm === km ? null : km;
    if (selectedSplit === undefined) setLocalSelectedKm(next);
    onSelectSplit?.(next);
  };

  const distanceTable = (
    <>
      <table
        aria-labelledby={headingId}
        className="w-full table-fixed border-collapse"
      >
        <thead>
          <tr className="border-b border-border">
            <th scope="col" className="w-10 pb-2 text-left font-normal">
              <SectionLabel as="span">
                {lapUnit === "mi" ? "Mi" : "Km"}
              </SectionLabel>
            </th>
            <th scope="col" className="pb-2 font-normal">
              <div className="flex items-end gap-3">
                {/* What the line down the bars is, over the line. The bars
                    are drawn for the eye alone, and so is their key. */}
                <span aria-hidden="true" className="min-w-0 flex-1 text-center">
                  {compared && avgPace !== null && (
                    <SectionLabel as="span">
                      Average {paceMinSec(avgPace, unit)}
                    </SectionLabel>
                  )}
                </span>
                <span className="w-[4.75rem] shrink-0 text-right">
                  <SectionLabel as="span">Pace</SectionLabel>
                </span>
              </div>
            </th>
            {hasClimb && (
              <th scope="col" className="w-16 pb-2 text-right font-normal">
                <SectionLabel as="span">
                  <span aria-hidden="true">Elev</span>
                  <span className="sr-only">Elevation change</span>
                </SectionLabel>
              </th>
            )}
          </tr>
        </thead>
        <tbody>
          {splits.map((split, rowIndex) => {
            const pace = paceOf(split);
            const isFastest = split === fastest;
            const selectable = compared && pace !== null;
            const isSelected = selectable && selectedKm === split.km;
            return (
              <tr
                key={split.km}
                data-fastest={isFastest || undefined}
                data-selected={isSelected || undefined}
                tabIndex={selectable ? 0 : undefined}
                onClick={selectable ? () => toggleSplit(split.km) : undefined}
                onKeyDown={
                  selectable
                    ? (e) => {
                        if (e.key === "Enter" || e.key === " ") {
                          e.preventDefault();
                          toggleSplit(split.km);
                        }
                      }
                    : undefined
                }
                className={cn(
                  selectable &&
                    "cursor-pointer transition-colors hover:bg-muted/35 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary",
                  isSelected && "bg-muted/55"
                )}
              >
                <th
                  scope="row"
                  className={cn(
                    "py-2.5 text-left text-sm font-mono tabular-nums",
                    /* Explicit on every row: a <th> is bold by default,
                       and the weight is what marks the fastest lap. */
                    isFastest
                      ? "font-bold text-foreground"
                      : "font-normal text-muted-foreground"
                  )}
                >
                  {split.km}
                  {isFastest && <span className="sr-only">, fastest</span>}
                </th>
                {/* No padding here: the average's line runs through the rows
                    unbroken. */}
                <td className="h-px p-0">
                  <div className="flex h-full items-center gap-3">
                    {compared && (
                      <PaceBar
                        testId="split-bar"
                        share={
                          pace !== null && avgPace !== null
                            ? paceBarShare(pace, avgPace)
                            : null
                        }
                        color={
                          shaded && pace !== null
                            ? routePaceColor(
                                pace / (averagePaceSeconds as number)
                              )
                            : undefined
                        }
                        delayMs={Math.min(rowIndex, 10) * 28}
                      />
                    )}
                    <p className="ml-auto w-[4.75rem] shrink-0 py-2.5 text-right text-sm text-foreground">
                      <span
                        className={cn(
                          "font-mono tabular-nums",
                          isFastest ? "font-bold" : "font-normal"
                        )}
                      >
                        {paceMinSec(pace ?? 0, unit)}
                      </span>
                      {pace !== null && (
                        <>
                          {" "}
                          <span className="text-xs text-muted-foreground">
                            {paceUnit}
                          </span>
                        </>
                      )}
                    </p>
                  </div>
                </td>
                {hasClimb && (
                  <td className="py-2.5 text-right text-sm text-muted-foreground">
                    <span className="font-mono tabular-nums">
                      {signedClimb(split, unit)}
                    </span>{" "}
                    <span className="text-xs">{elevationUnitLabel(unit)}</span>
                  </td>
                )}
              </tr>
            );
          })}
        </tbody>
      </table>
      {inspectedSplit && inspectedPace !== null && inspectedDeltaS !== null && (
        <div
          key={inspectedSplit.km}
          role="status"
          aria-live="polite"
          data-testid="split-delta-readout"
          className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-muted/60 px-3 py-2 text-xs text-muted-foreground motion-safe:transition-[opacity,transform] motion-safe:duration-150 motion-safe:ease-out motion-safe:starting:opacity-0 motion-safe:starting:[transform:translateY(4px)]"
        >
          <span>
            {lapNoun}{" "}
            <span className="font-mono tabular-nums font-semibold text-foreground">
              {inspectedSplit.km}
            </span>{" "}
            ·{" "}
            <span className="font-mono tabular-nums font-semibold text-foreground">
              {paceMinSec(inspectedPace, unit)}
            </span>{" "}
            {paceUnit}
          </span>
          <div className="flex items-center gap-2">
            <span
              className={cn(
                "font-mono tabular-nums font-semibold",
                inspectedDeltaS < 0
                  ? "text-running-strong"
                  : "text-muted-foreground"
              )}
            >
              {inspectedDeltaS === 0
                ? "On average"
                : inspectedDeltaS < 0
                  ? `−${Math.abs(inspectedDeltaS)} s vs avg`
                  : `+${inspectedDeltaS} s vs avg`}
            </span>
            {onShowOnMap && (
              <Button
                variant="ghost"
                size="md"
                leftIcon={<MapPin className="size-3.5" aria-hidden="true" />}
                onClick={onShowOnMap}
                className="-my-2 -mr-1 min-h-11 px-2 text-xs text-foreground"
              >
                Show on map
              </Button>
            )}
          </div>
        </div>
      )}
    </>
  );

  const distanceOnlyView = (
    <>
      <div>
        <SectionHeading id={headingId} size="compact">
          Splits
        </SectionHeading>
        {distanceHeaderLines}
      </div>
      {distanceTable}
    </>
  );

  return (
    <Card
      as="section"
      tone="flat"
      aria-labelledby={headingId}
      className="space-y-3"
    >
      {hasLapSplits ? (
        <Suspense fallback={hasDistanceSplits ? distanceOnlyView : null}>
          <LapSplitsTable
            headingId={headingId}
            laps={laps}
            reliableEfforts={reliableEfforts}
            lapUnit={lapUnit}
            unit={unit}
            hasDistanceSplits={hasDistanceSplits}
            fastestDistanceLine={distanceHeaderLines}
            distanceTable={distanceTable}
            averagePaceSeconds={shaded ? (averagePaceSeconds as number) : null}
          />
        </Suspense>
      ) : (
        distanceOnlyView
      )}
    </Card>
  );
}

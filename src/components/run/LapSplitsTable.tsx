import { useState, type ReactNode } from "react";
import SectionHeading from "@/components/ui/SectionHeading";
import SectionLabel from "@/components/ui/SectionLabel";
import SegmentedControl from "@/components/ui/SegmentedControl";
import type { RunLapSplit } from "@/lib/runLaps";
import { nearDistanceLabel, paceMinSec } from "@/lib/runLabels";
import { paceUnitLabel, type DistanceUnit } from "@/lib/distanceUnits";
import { formatClock } from "@/utils/formatters";
import { cn } from "@/lib/utils";
import PaceBar from "./PaceBar";
import EffortReview from "./EffortReview";
import { PACE_BAR_REACH_S, paceBarShare } from "./paceBarShare";

interface LapSplitsTableProps {
  headingId: string;
  laps: readonly RunLapSplit[];
  reliableEfforts?: boolean;
  lapUnit: DistanceUnit;
  unit: DistanceUnit;
  hasDistanceSplits: boolean;
  fastestDistanceLine: ReactNode;
  distanceTable: ReactNode;
  /** The run's average pace, seconds per km: the line the bars leave. */
  averagePaceSeconds: number | null;
}

export default function LapSplitsTable({
  headingId,
  laps,
  reliableEfforts,
  lapUnit,
  unit,
  hasDistanceSplits,
  fastestDistanceLine,
  distanceTable,
  averagePaceSeconds,
}: LapSplitsTableProps) {
  const [view, setView] = useState<"distance" | "laps">(
    hasDistanceSplits ? "distance" : "laps"
  );
  const activeView: "distance" | "laps" = hasDistanceSplits ? view : "laps";
  const hasStructuredLaps = laps.some((lap) => lap.kind !== "manual");
  const paceUnit = paceUnitLabel(unit);

  const timedLaps = laps.filter(
    (lap) =>
      typeof lap.paceSecondsPerKm === "number" &&
      Number.isFinite(lap.paceSecondsPerKm) &&
      lap.paceSecondsPerKm > 0
  );
  const work = laps.filter((lap) => lap.kind === "work");
  const hasGap = work.some(
    (lap) => lap.measurementGap || lap.paceSecondsPerKm === null
  );
  const ranked =
    work.length > 0 && reliableEfforts !== undefined ? work : timedLaps;
  const lapsCompared =
    ranked.length >= 2 &&
    !hasGap &&
    (work.length === 0 ||
      reliableEfforts === undefined ||
      (reliableEfforts &&
        work.every((lap) => lap.durationSeconds === work[0].durationSeconds)));
  const fastestLap = lapsCompared
    ? ranked.reduce((best, lap) =>
        (lap.paceSecondsPerKm as number) < (best.paceSecondsPerKm as number)
          ? lap
          : best
      )
    : null;
  const fastestLapPace = fastestLap?.paceSecondsPerKm ?? null;
  const average =
    averagePaceSeconds ??
    (lapsCompared
      ? timedLaps.reduce((sum, lap) => sum + (lap.paceSecondsPerKm ?? 0), 0) /
        timedLaps.length
      : null);
  /* Reps and the jogs between them are minutes apart, so the scale opens
     to hold the widest of them: every rep would sit at the edge of the
     kilometre table's half minute. */
  const reach =
    average === null
      ? PACE_BAR_REACH_S
      : Math.max(
          PACE_BAR_REACH_S,
          ...timedLaps.map((lap) =>
            Math.abs((lap.paceSecondsPerKm ?? average) - average)
          )
        );

  return (
    <>
      {work.length >= 2 && (
        <EffortReview
          laps={laps}
          unit={unit}
          reliable={reliableEfforts === true}
        />
      )}
      <div className="space-y-2">
        <div>
          <SectionHeading id={headingId} size="compact">
            Splits
          </SectionHeading>
          {activeView === "distance" && fastestDistanceLine}
          {activeView === "laps" && fastestLap && fastestLapPace !== null && (
            <p className="mt-1 text-sm text-muted-foreground">
              Fastest: {fastestLap.label} ·{" "}
              <span className="font-mono tabular-nums">
                {paceMinSec(fastestLapPace, unit)}
              </span>{" "}
              {paceUnit}
            </p>
          )}
        </div>

        {hasDistanceSplits && (
          <SegmentedControl
            size="sm"
            ariaLabel="Split view"
            value={activeView}
            onChange={setView}
            options={[
              { value: "distance", label: lapUnit === "mi" ? "Miles" : "Km" },
              {
                value: "laps",
                label: hasStructuredLaps ? "Intervals" : "Laps",
              },
            ]}
          />
        )}
      </div>

      {activeView === "distance" ? (
        distanceTable
      ) : (
        <table
          aria-labelledby={headingId}
          className="w-full table-fixed border-collapse"
        >
          <thead>
            <tr className="border-b border-border">
              <th scope="col" className="w-2/5 pb-2 text-left font-normal">
                <SectionLabel as="span">
                  {hasStructuredLaps ? "Interval" : "Lap"}
                </SectionLabel>
              </th>
              <th scope="col" className="w-16 pb-2 text-right font-normal">
                <SectionLabel as="span">Time</SectionLabel>
              </th>
              <th scope="col" className="pb-2 text-right font-normal">
                <SectionLabel as="span">Pace</SectionLabel>
              </th>
            </tr>
          </thead>
          <tbody>
            {laps.map((lap) => {
              const pace = lap.paceSecondsPerKm;
              const isFastest = lap === fastestLap;
              return (
                <tr key={lap.index} data-fastest={isFastest || undefined}>
                  <th
                    scope="row"
                    className={cn(
                      "py-1.5 pr-2 text-left text-sm",
                      isFastest
                        ? "font-bold text-foreground"
                        : "font-normal text-foreground"
                    )}
                  >
                    <span className="block truncate">{lap.label}</span>
                    {!lap.measurementGap && lap.distanceMeters > 0 && (
                      <span className="block text-xs font-normal font-mono tabular-nums text-muted-foreground">
                        {nearDistanceLabel(lap.distanceMeters, unit)}
                      </span>
                    )}
                    {isFastest && <span className="sr-only">, fastest</span>}
                  </th>
                  <td className="py-1.5 text-right text-sm font-mono tabular-nums text-muted-foreground">
                    {formatClock(lap.durationSeconds)}
                  </td>
                  <td className="h-px p-0">
                    <div className="flex h-full items-center gap-2 pl-2">
                      {lapsCompared && (
                        <PaceBar
                          testId="lap-split-bar"
                          share={
                            pace !== null && average !== null
                              ? paceBarShare(pace, average, reach)
                              : null
                          }
                        />
                      )}
                      <p className="ml-auto w-[4.75rem] shrink-0 py-1.5 text-right text-sm text-foreground">
                        <span
                          className={cn(
                            "font-mono tabular-nums",
                            isFastest ? "font-bold" : "font-normal"
                          )}
                        >
                          {pace !== null
                            ? paceMinSec(pace, unit)
                            : lap.kind === "work"
                              ? "—"
                              : "Rest"}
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
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
    </>
  );
}

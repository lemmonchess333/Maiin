/**
 * RaceDayPlanCard (roadmap A7) — race execution: A/B/C goals + the
 * negative-split table. Renders ONLY during taper + race week (the
 * `raceDayPlanVisible` phase gate) inside the race-goal overlay, below
 * the cockpit — training cards own the earlier weeks.
 *
 * All logic lives in the pure view model (`src/lib/raceDayPlan.ts`):
 * pacing source (goal vs fitness, long-shot-consistent with the training
 * gate), tier labelling, split conservation. This component only lays it
 * out. Static card — no interactive elements beyond the page's own flow.
 *
 * Palette: coral (running) accents on a standard card surface, numerals
 * in font-mono + tabular-nums (design-system invariants).
 */
import { Timer } from "lucide-react";
import SectionLabel from "@/components/ui/SectionLabel";
import { paceMinSec } from "@/lib/runLabels";
import { useDistanceUnit } from "@/hooks/useDistanceUnit";
import { paceUnitLabel } from "@/lib/distanceUnits";
import {
  buildRaceDayPlan,
  raceDayPlanVisible,
  raceTimeLabel,
  type RaceDistance,
} from "@/lib/raceDayPlan";
import { sessionFuelingLine } from "@/lib/fueling";
import type { UserProfile } from "@/lib/auth";
import { usePacedFromBeforeBreak } from "@/hooks/usePacedFromBeforeBreak";

interface RaceDayPlanProps {
  distance: RaceDistance;
  targetTimeS?: number | null;
  runFitness?: UserProfile["runFitness"];
  recentWeeklyKm?: number | null;
  /** The runner is just back from a break, so the running the times are read
   *  from is from before it. */
  beforeBreak?: boolean;
}

/** The phase gate. The card under it reads half a year of runs for a break
 *  (F3), so it mounts only when it shows. */
export default function RaceDayPlanCard({
  currentWeek,
  totalWeeks,
  ...plan
}: RaceDayPlanProps & {
  currentWeek: number | null;
  totalWeeks: number | null;
}) {
  return raceDayPlanVisible(currentWeek, totalWeeks, plan.distance) ? (
    <RaceDayPlan {...plan} />
  ) : null;
}

function RaceDayPlan({
  distance,
  targetTimeS,
  runFitness,
  recentWeeklyKm,
  beforeBreak = false,
}: RaceDayPlanProps) {
  const unit = useDistanceUnit();
  const afterBreak = usePacedFromBeforeBreak(runFitness);
  const vm = buildRaceDayPlan({
    distance,
    targetTimeS,
    runFitness,
    recentWeeklyKm,
    beforeBreak,
    afterBreak,
  });
  if (!vm) return null;

  return (
    <section
      aria-label="Race-day pacing plan"
      className="rounded-2xl bg-card p-4 space-y-4 surface-flat"
    >
      <div className="space-y-1">
        <SectionLabel
          as="span"
          className="inline-flex items-center gap-1.5 font-bold text-running-strong"
        >
          <Timer className="size-3.5" aria-hidden="true" />
          Race-day plan
        </SectionLabel>
        <p className="text-sm text-muted-foreground">
          <span className="font-mono tabular-nums font-semibold text-foreground">
            {raceTimeLabel(vm.planTimeS)}
          </span>
          {" · "}
          <span className="font-mono tabular-nums">
            {paceMinSec(vm.avgPaceS, unit)} {paceUnitLabel(unit)}
          </span>{" "}
          average
        </p>
      </div>

      {/* A / B / C goal tiers. */}
      <div className="space-y-2">
        {vm.goals.map((g) => (
          <div key={g.tier} className="flex items-center gap-3">
            <span
              className="size-6 rounded-md flex items-center justify-center shrink-0 bg-running/10 text-running-strong text-xs font-bold"
              aria-hidden="true"
            >
              {g.tier}
            </span>
            {/* Where a time comes from is the point of the row, so it wraps
                under the time at a large text size and is never cut. */}
            <span className="flex min-w-0 flex-1 flex-wrap items-baseline gap-x-3">
              <span className="text-sm font-semibold font-mono tabular-nums text-foreground min-w-[72px]">
                {g.label}
              </span>
              <span className="text-xs text-muted-foreground">{g.detail}</span>
            </span>
          </div>
        ))}
      </div>

      {/* The split table. */}
      <div className="rounded-xl bg-muted/60 p-3 space-y-2">
        <SectionLabel>Splits</SectionLabel>
        <div className="space-y-1">
          {vm.splits.map((row) => (
            <div
              key={row.label}
              className="flex items-baseline justify-between gap-2 text-sm"
            >
              <span
                className={
                  row.label === "Finish"
                    ? "font-semibold text-foreground"
                    : "text-muted-foreground"
                }
              >
                {row.label}
              </span>
              <span className="flex-1 border-b border-dashed border-border/60 mx-1 translate-y-[-3px]" />
              <span className="text-xs text-muted-foreground font-mono tabular-nums">
                {paceMinSec(row.segmentPaceS, unit)} {paceUnitLabel(unit)}
              </span>
              <span className="font-semibold font-mono tabular-nums text-foreground min-w-[64px] text-right">
                {raceTimeLabel(row.cumulativeS)}
              </span>
            </div>
          ))}
        </div>
      </div>

      <p className="text-xs text-muted-foreground leading-relaxed">{vm.note}</p>

      {/* A8: consensus in-race fueling guidance, scaled to the plan time.
          Silent for short races (the helper nulls under ~75 min). */}
      {sessionFuelingLine(vm.planTimeS / 60) && (
        <p className="text-xs text-muted-foreground leading-relaxed">
          {sessionFuelingLine(vm.planTimeS / 60)}
        </p>
      )}
    </section>
  );
}

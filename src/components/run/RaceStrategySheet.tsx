import { useEffect, useMemo, useRef, useState } from "react";
import { Droplets, Minus, Plus, Timer } from "lucide-react";
import { BottomSheet } from "@/components/ui/BottomSheet";
import { Button } from "@/components/ui/Button";
import IconButton from "@/components/ui/IconButton";
import SectionLabel from "@/components/ui/SectionLabel";
import { SegmentedControl } from "@/components/ui/SegmentedControl";
import { haptic } from "@/lib/haptic";
import { cn } from "@/lib/utils";
import { useDistanceUnit } from "@/hooks/useDistanceUnit";
import { useUidForStorageKey } from "@/lib/auth";
import { readJson, writeJson } from "@/lib/localStore";
import { paceUnitLabel } from "@/lib/distanceUnits";
import { paceMinSec } from "@/lib/runLabels";
import type { RaceDistance } from "@/lib/raceDayPlan";
import {
  RACE_DISTANCE_PRESETS,
  STRATEGY_META,
  buildRaceStrategy,
  raceTimeLabel,
  type PacingStrategy,
} from "@/lib/raceStrategy";

/** The race the sheet plans for, when it is opened from a race plan. */
export interface RaceStrategyRace {
  distance: RaceDistance;
  /** The race's name ("Bournemouth Half Marathon"); null for a goal run
   *  on your own or a race not named. */
  name: string | null;
  /** The race's day, "YYYY-MM-DD": what the choices are kept against. */
  dateKey: string;
}

export interface RaceStrategySheetProps {
  open: boolean;
  onClose: () => void;
  initialDistance?: RaceDistance;
  initialTargetTimeS?: number | null;
  /** Opened from a race plan: the sheet plans that race alone, with no
   *  other distances to choose, and keeps the time and pacing chosen for
   *  it on the phone. Left out (Progress's predictions), the distance is
   *  the person's to pick. */
  race?: RaceStrategyRace | null;
}

const STRATEGY_OPTIONS: { value: PacingStrategy; label: string }[] = [
  { value: "negative", label: STRATEGY_META.negative.label },
  { value: "even", label: STRATEGY_META.even.label },
];

const DISTANCE_IN_SENTENCE: Record<RaceDistance, string> = {
  "5k": "5K",
  "10k": "10K",
  half: "half marathon",
  marathon: "marathon",
};

/** What the sheet keeps for one race, on this phone. */
interface KeptPacing {
  targetTimeS: number;
  strategy: PacingStrategy;
}

function keptPacingKey(uid: string, race: RaceStrategyRace): string {
  return `tropos.racePacing.${uid}.${race.distance}.${race.dateKey}`;
}

/** The choices kept for this race, or null: a stored strategy no longer
 *  offered (the old "conservative") reads as none. */
function readKeptPacing(
  uid: string,
  race: RaceStrategyRace | null | undefined
): KeptPacing | null {
  if (!race) return null;
  const kept = readJson<Partial<KeptPacing> | null>(
    keptPacingKey(uid, race),
    null
  );
  if (
    !kept ||
    typeof kept.targetTimeS !== "number" ||
    !Number.isFinite(kept.targetTimeS) ||
    kept.targetTimeS <= 0 ||
    (kept.strategy !== "negative" && kept.strategy !== "even")
  )
    return null;
  return { targetTimeS: kept.targetTimeS, strategy: kept.strategy };
}

function resolveInitialTarget(
  dist: RaceDistance,
  initialTargetTimeS: number | null | undefined
): number {
  const preset =
    RACE_DISTANCE_PRESETS.find((p) => p.id === dist) ??
    RACE_DISTANCE_PRESETS[2];
  if (initialTargetTimeS && initialTargetTimeS > 0) {
    return Math.max(
      preset.minTimeS,
      Math.min(preset.maxTimeS, Math.round(initialTargetTimeS))
    );
  }
  return preset.defaultTimeS;
}

export default function RaceStrategySheet({
  open,
  onClose,
  initialDistance = "half",
  initialTargetTimeS = null,
  race = null,
}: RaceStrategySheetProps) {
  const unit = useDistanceUnit();
  const uid = useUidForStorageKey();
  const startDistance = race?.distance ?? initialDistance;
  const [distance, setDistance] = useState<RaceDistance>(startDistance);
  const [targetTimeS, setTargetTimeS] = useState<number>(() =>
    resolveInitialTarget(
      startDistance,
      readKeptPacing(uid, race)?.targetTimeS ?? initialTargetTimeS
    )
  );
  const [strategy, setStrategy] = useState<PacingStrategy>(
    () => readKeptPacing(uid, race)?.strategy ?? "negative"
  );
  const wasOpenRef = useRef(open);

  useEffect(() => {
    if (open && !wasOpenRef.current) {
      const kept = readKeptPacing(uid, race);
      setDistance(startDistance);
      setTargetTimeS(
        resolveInitialTarget(
          startDistance,
          kept?.targetTimeS ?? initialTargetTimeS
        )
      );
      setStrategy(kept?.strategy ?? "negative");
    }
    wasOpenRef.current = open;
  }, [open, startDistance, initialTargetTimeS, uid, race]);

  // A race's time and pacing stay chosen for it: the sheet is set up weeks
  // before race day, so closing it must not start it again.
  const raceKey = race ? keptPacingKey(uid, race) : null;
  useEffect(() => {
    if (!raceKey) return;
    writeJson(raceKey, { targetTimeS, strategy } satisfies KeptPacing);
  }, [raceKey, targetTimeS, strategy]);

  const activePreset =
    RACE_DISTANCE_PRESETS.find((p) => p.id === distance) ??
    RACE_DISTANCE_PRESETS[2];

  // 30s steps on 5K/10K and 60s steps on Half/Marathon so every whole-minute
  // milestone (including sub-2:00:00 Half and sub-3:00/4:00 Marathon) is reachable.
  const stepSeconds = distance === "5k" || distance === "10k" ? 30 : 60;

  const plan = useMemo(
    () =>
      buildRaceStrategy({
        distance,
        targetTimeS,
        strategy,
        unit,
      }),
    [distance, targetTimeS, strategy, unit]
  );

  const handleSelectDistance = (nextDist: RaceDistance) => {
    haptic("light");
    setDistance(nextDist);
    const preset = RACE_DISTANCE_PRESETS.find((p) => p.id === nextDist);
    if (preset) setTargetTimeS(preset.defaultTimeS);
  };

  const nudgeTime = (deltaS: number) => {
    haptic("light");
    setTargetTimeS((prev) =>
      Math.max(
        activePreset.minTimeS,
        Math.min(activePreset.maxTimeS, prev + deltaS)
      )
    );
  };

  return (
    <BottomSheet
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
      title="Race pacing & fuelling"
      description={
        race
          ? race.name?.trim() || `Your ${DISTANCE_IN_SENTENCE[race.distance]}`
          : "Plan your pace and when to eat on race day."
      }
      maxHeight="max-h-[90dvh]"
    >
      <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4 space-y-5">
        {/* Distance selector: only when no race is set. Opened from a race
            plan, the race is the distance, and a 5K beside a half
            marathon's plan only asked "which of these is mine?" */}
        {!race && (
          <section aria-label="Race distance" className="space-y-2">
            <SectionLabel>Distance</SectionLabel>
            <div className="grid grid-cols-4 gap-2">
              {RACE_DISTANCE_PRESETS.map((preset) => {
                const active = distance === preset.id;
                return (
                  <Button
                    key={preset.id}
                    variant="outline"
                    size="sm"
                    aria-pressed={active}
                    onClick={() => handleSelectDistance(preset.id)}
                    className={cn(
                      "min-h-11 rounded-xl text-xs",
                      active
                        ? "border-transparent bg-segment-selected font-semibold text-segment-selected-foreground"
                        : "text-muted-foreground"
                    )}
                  >
                    {preset.label}
                  </Button>
                );
              })}
            </div>
          </section>
        )}

        {/* Target finish time stepper */}
        <section aria-label="Target finish time" className="space-y-2">
          <SectionLabel>Target finish time</SectionLabel>
          <div className="flex items-center justify-between gap-3 rounded-2xl bg-muted/60 px-3 py-3">
            <IconButton
              variant="secondary"
              aria-label="Decrease target finish time"
              icon={<Minus className="size-4" aria-hidden="true" />}
              disabled={plan.targetTimeS <= activePreset.minTimeS}
              onClick={() => nudgeTime(-stepSeconds)}
            />
            <div className="text-center">
              <p className="text-2xl font-bold font-figure tabular-nums text-foreground">
                {raceTimeLabel(plan.targetTimeS)}
              </p>
              <p className="text-xs font-mono tabular-nums text-muted-foreground">
                {paceMinSec(plan.avgPaceSPerKm, unit)} {paceUnitLabel(unit)} avg
              </p>
            </div>
            <IconButton
              variant="secondary"
              aria-label="Increase target finish time"
              icon={<Plus className="size-4" aria-hidden="true" />}
              disabled={plan.targetTimeS >= activePreset.maxTimeS}
              onClick={() => nudgeTime(stepSeconds)}
            />
          </div>
        </section>

        {/* Pacing strategy */}
        <section aria-label="Pacing strategy" className="space-y-2">
          <SectionLabel>Pacing</SectionLabel>
          <SegmentedControl
            ariaLabel="Pacing strategy"
            value={strategy}
            onChange={setStrategy}
            options={STRATEGY_OPTIONS}
          />
          <p className="text-xs text-muted-foreground">
            {STRATEGY_META[strategy].summary}
          </p>
        </section>

        {/* Halfway split summary */}
        <div className="grid grid-cols-2 gap-2">
          <div className="rounded-xl bg-muted/50 p-3 space-y-1">
            <SectionLabel>First half</SectionLabel>
            <p className="text-lg font-bold font-figure tabular-nums text-foreground">
              {raceTimeLabel(plan.firstHalfS)}
            </p>
          </div>
          <div className="rounded-xl bg-muted/50 p-3 space-y-1">
            <SectionLabel>Second half</SectionLabel>
            <p className="text-lg font-bold font-figure tabular-nums text-foreground">
              {raceTimeLabel(plan.secondHalfS)}
            </p>
          </div>
        </div>

        {/* Checkpoint splits table */}
        <section
          aria-label="Checkpoint splits"
          className="rounded-xl bg-muted/50 p-3 space-y-2"
        >
          <div className="flex items-center gap-1.5">
            <Timer className="size-3.5 text-running" aria-hidden="true" />
            <SectionLabel>Splits</SectionLabel>
          </div>
          <div className="space-y-1">
            {plan.splits.map((row) => (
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
        </section>

        {/* Fueling & hydration plan (for races clearing the fueling threshold) */}
        {plan.fueling ? (
          <section
            aria-label="In-race fuelling schedule"
            className="rounded-xl bg-running/10 p-3 space-y-3"
          >
            <div className="flex items-center justify-between gap-2">
              <SectionLabel className="inline-flex items-center gap-1.5 text-running-strong">
                <Droplets className="size-3.5" aria-hidden="true" />
                Fuelling checklist
              </SectionLabel>
              <span className="text-xs font-mono tabular-nums font-semibold text-foreground">
                Pack {plan.fueling.gelsToPack}{" "}
                {plan.fueling.gelsToPack === 1 ? "gel" : "gels"} ·{" "}
                {plan.fueling.carbsPerHourLabel}
              </span>
            </div>

            <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
              <span>
                Fluid:{" "}
                <strong className="font-mono tabular-nums text-foreground">
                  {plan.fueling.fluidPerHourMl}
                </strong>
              </span>
              <span>
                Sodium:{" "}
                <strong className="font-mono tabular-nums text-foreground">
                  {plan.fueling.sodiumPerHourMg}
                </strong>
              </span>
            </div>

            <ul className="space-y-2 text-xs">
              {plan.fueling.checkpoints.map((cp) => (
                <li
                  key={cp.index}
                  className="flex items-baseline justify-between gap-2 text-foreground"
                >
                  <span className="font-mono tabular-nums font-semibold">
                    {raceTimeLabel(cp.elapsedS)} ({cp.approxDistanceLabel})
                  </span>
                  <span className="text-muted-foreground text-right">
                    {cp.action}
                  </span>
                </li>
              ))}
            </ul>

            <p className="text-xs text-muted-foreground leading-relaxed">
              {plan.fueling.guidance}
            </p>
          </section>
        ) : (
          <p className="text-xs text-muted-foreground leading-relaxed">
            Under 75 minutes you won’t need to eat on the way. Drink at the
            water stations when you’re thirsty.
          </p>
        )}
      </div>
    </BottomSheet>
  );
}

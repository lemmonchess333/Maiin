import { FIRST_HARD_BACK_LINE } from "@/lib/returnRunWhy";
import { useState, type ReactNode } from "react";
import { runSessionAbout, runSessionName } from "@/lib/runSessionAbout";
import type { RacePaceWork } from "@/lib/racePace";
import type { EasyRunAdvice } from "@/lib/runPaces";
import RunAbout from "./RunAbout";
import RunPurpose from "./RunPurpose";
import RunLaunchShell, { type LaunchPlace } from "./RunLaunchShell";
import HeatPanel, {
  type HeatPanelAdjust,
  type HeatPanelSwap,
} from "./HeatPanel";
/**
 * RunLaunchCard — the planned-run launch cockpit.
 *
 * When Run.tsx resolves a confident, named planned run (a real RUN_TEMPLATE —
 * `metadata.actualTemplateId !== null`), the waiting phase shows THIS inside
 * RunLaunchShell (live MapLibre backdrop outdoors, calm indoor cockpit on
 * treadmill, location-off fallback when GPS is denied). The Start button is a
 * real on-screen gesture so `useAudioCues.prime()` unlocks speech on iOS;
 * "Customise" drops to the full RunSetupModal for the rare case that needs it.
 */
import { Play } from "lucide-react";
import RunTemplateIcon from "./RunTemplateIcon";
import Button from "@/components/ui/Button";
import ShoeSelector from "./ShoeSelector";
import { paceMinSec } from "@/lib/runLabels";
import { haptic } from "@/lib/haptic";
import { formatDuration } from "@/utils/formatters";
import { useDistanceUnit } from "@/hooks/useDistanceUnit";
import {
  distanceIn,
  distanceUnitLabel,
  paceUnitLabel,
} from "@/lib/distanceUnits";
import type { RunTemplate } from "@/lib/workoutTemplates";
import type { GPSPoint } from "@/lib/gps";
import type { RunConfig } from "./runConfigDefaults";
import type { ProgramContextStrip } from "./RunSetupModal";

interface RunLaunchCardProps {
  workout: RunTemplate;
  /** The run's work at the goal race pace, which its name and lines say
   *  (Run21 (2)). */
  racePace?: RacePaceWork | null;
  /** C1: the first long run of a person whose pace isn't known yet, by time
   *  (`isTimedLongRun`). */
  timedForNow?: boolean;
  /** What easy running asks of this runner (`easyRunAdvice`). */
  easyAdvice?: EasyRunAdvice;
  /** Resolved prefill — carries the pace/distance/interval target to display. */
  prefill: Partial<RunConfig>;
  /** Programme context (phase / week) — null for structured-today non-race. */
  strip: ProgramContextStrip | null;
  /** The planned slot is already terminal → this is a bonus run. */
  isExtra: boolean;
  selectedShoeId: string | null;
  onSelectShoe: (shoeId: string) => void;
  onStart: () => void;
  onCustomize: () => void;
  onBack: () => void;
  onHelp?: () => void;
  purpose?: string | null;
  /** The GPS signal, warmed while this screen is open, in the floating chrome. */
  gpsSignal?: ReactNode;
  /** Controlled Outdoor / Treadmill toggle state (falls back to local state). */
  place?: LaunchPlace;
  onPlaceChange?: (place: LaunchPlace) => void;
  /** Latest warm GPS fix used to centre the outdoor map before Start. */
  warmPoint?: GPSPoint | null;
  gpsPermission?: PermissionState | null;
  /** Optional ghost polyline when following a route. */
  targetRoute?: GPSPoint[] | null;
  /** A hot or extreme day (heatAdjustment.ts): the heat line, today's
   *  coolest hour still ahead, the offer to adjust this run for heat and
   *  any swap. Null on any other day. */
  heat?: {
    level: "hot" | "extreme";
    line: string;
    coolest?: string | null;
    adjust?: HeatPanelAdjust | null;
    swap?: HeatPanelSwap | null;
  } | null;
  /** The work pace as a range, in place of the one pace, once the run is
   *  adjusted for heat. */
  paceRange?: string | null;
  /** Readiness step-down offer on a hard run (e.g. leg day yesterday, low
   *  readiness feel, or Apple Health sleep/HR signal): offers a calm one-tap
   *  swap to an easy run while keeping Start as the primary button. */
  readiness?: {
    word: string;
    line: string | null;
    swapLabel: string;
    swapSummary: string;
    onSwap: () => void;
  } | null;
  /** Run32 step 2 pre-start ghost offer ("Race your best"), shown outdoors. */
  ghostOffer?: ReactNode;
}

/** Compact interval summary, e.g. "5 × 1K" or "6 × 3 min". */
function intervalSummary(intervals: RunConfig["intervals"]): string | null {
  if (!intervals) return null;
  const { reps, workDistance, workDuration } = intervals;
  if (workDistance) {
    const unit =
      workDistance >= 1000 ? `${workDistance / 1000}K` : `${workDistance} m`;
    return `${reps} × ${unit}`;
  }
  if (workDuration)
    return `${reps} × ${formatDuration(workDuration, { seconds: true })}`;
  return `${reps} ${reps === 1 ? "rep" : "reps"}`;
}

export default function RunLaunchCard({
  workout,
  racePace = null,
  timedForNow = false,
  easyAdvice,
  prefill,
  strip,
  isExtra,
  selectedShoeId,
  onSelectShoe,
  onStart,
  onCustomize,
  onBack,
  onHelp,
  purpose,
  gpsSignal,
  place,
  onPlaceChange,
  warmPoint = null,
  gpsPermission = null,
  targetRoute = null,
  heat = null,
  paceRange = null,
  readiness = null,
  ghostOffer = null,
}: RunLaunchCardProps) {
  const unit = useDistanceUnit();
  const [localPlace, setLocalPlace] = useState<LaunchPlace>("outdoor");
  const effectivePlace = place ?? localPlace;
  const handlePlaceChange = onPlaceChange ?? setLocalPlace;

  const name = runSessionName(workout, racePace, unit);
  const about = runSessionAbout(workout, {
    racePace,
    timedForNow,
    easyAdvice,
  });

  const target = prefill.target;
  // Primary metric shown next to the name: distance or a timed target.
  const distanceKm =
    target?.type === "distance" && target.value
      ? target.value / 1000
      : (workout.config.targetDistanceKm ?? null);
  const timeMin =
    target?.type === "time" && target.value
      ? Math.round(target.value / 60)
      : null;
  const paceLabel = paceRange
    ? paceRange
    : target?.type === "pace" && target.value
      ? `${paceMinSec(target.value, unit)} ${paceUnitLabel(unit)}`
      : null;
  const intervals = intervalSummary(prefill.intervals);
  /* Run21 (2): a long run's race-pace finish, which its name and lines
     only name, with its size and pace before the run starts. Labelled as
     the run's own segment is, in the reader's unit. */
  const compactDistance = (km: number) =>
    `${distanceIn(km * 1000, unit)
      .toFixed(1)
      .replace(/\.0$/, "")} ${distanceUnitLabel(unit)}`;
  const blocks = workout.config.racePaceBlocks;
  const racePaceLine =
    racePace?.kind === "blocks" && blocks
      ? /* Run24 (5): the long run's blocks at race pace. */
        `${blocks.reps} \u00d7 ${compactDistance(blocks.blockKm)} at ${paceMinSec(
          Math.round(racePace.goalPaceS),
          unit
        )} ${paceUnitLabel(unit)}`
      : null;

  const eyebrow = isExtra
    ? "Extra run"
    : strip?.weekLabel
      ? `Race prep · ${strip.weekLabel}`
      : "Today · Run day";

  return (
    <RunLaunchShell
      place={effectivePlace}
      onPlaceChange={handlePlaceChange}
      warmPoint={warmPoint}
      gpsPermission={gpsPermission}
      targetRoute={targetRoute}
      gpsSignal={gpsSignal}
      onBack={onBack}
      onHelp={onHelp}
    >
      <div className="space-y-3">
        <div className="rounded-2xl border border-border/50 bg-card p-4 surface-flat dark:border-transparent">
          <div className="flex items-center gap-2">
            <RunTemplateIcon
              icon={workout.icon}
              className="size-4 shrink-0 text-running"
            />
            <p className="text-xs font-semibold text-running-strong">
              {eyebrow}
            </p>
          </div>

          <div className="mt-2 flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
            <h1 className="text-h1 font-extrabold leading-tight tracking-tight text-foreground text-balance">
              {name}
            </h1>
            {distanceKm != null && (
              <span className="shrink-0 font-mono text-xl font-bold tabular-nums text-running">
                {compactDistance(distanceKm)}
              </span>
            )}
            {distanceKm == null && timeMin != null && (
              <span className="shrink-0 font-mono text-xl font-bold tabular-nums text-running">
                {timeMin} min
              </span>
            )}
          </div>

          {(paceLabel || intervals || racePaceLine) && (
            <p className="text-sm font-mono tabular-nums text-muted-foreground mt-3">
              {[intervals, paceLabel, racePaceLine]
                .filter(Boolean)
                .join("  ·  ")}
            </p>
          )}
          <p className="text-sm text-muted-foreground mt-2">
            {/* Run21 (2): the session's one feel line, its effort word first.
                With no pace to prescribe (Run20 (1)) it is how a quality
                session is held; a second effort line beside it said the same
                thing twice. */}
            {prefill.byFeel && `${FIRST_HARD_BACK_LINE} `}
            {about.feel}
            {workout.config.strides &&
              ` ${workout.estimatedDuration} min in all, strides included.`}
            {workout.config.pickUps &&
              ` ${workout.estimatedDuration} min in all, pick-ups included.`}
          </p>
          <RunPurpose>
            <RunAbout about={about} why={purpose} />
          </RunPurpose>
        </div>

        {/* A hot or extreme day outdoors: the heat line, the offer to adjust this
            run for heat (and to clear it), and a swap, which starts at once.
            The plan keeps the session either way. */}
        {heat && effectivePlace === "outdoor" && (
          <HeatPanel
            level={heat.level}
            line={heat.line}
            coolest={heat.coolest}
            adjust={heat.adjust}
            swap={heat.swap}
          />
        )}

        {readiness && (
          <div
            role="note"
            aria-label="Readiness"
            className="rounded-2xl border border-border/50 bg-card p-4 space-y-2 surface-flat dark:border-transparent"
          >
            <div className="space-y-1">
              <p className="text-sm font-semibold text-foreground">
                {readiness.word}
                {readiness.line ? ` · ${readiness.line}` : ""}
              </p>
              <p className="text-xs text-muted-foreground">
                {readiness.swapSummary}
              </p>
            </div>
            <Button
              variant="outline"
              fullWidth
              onClick={() => {
                haptic("light");
                readiness.onSwap();
              }}
            >
              {readiness.swapLabel}
            </Button>
          </div>
        )}

        {effectivePlace === "outdoor" && ghostOffer}

        <ShoeSelector
          selectedShoeId={selectedShoeId}
          onSelect={onSelectShoe}
          activityType={workout.type}
        />

        <div className="space-y-2 pt-1">
          <Button
            variant="sport"
            size="lg"
            fullWidth
            leftIcon={<Play className="size-5" fill="currentColor" />}
            onClick={() => {
              haptic("light");
              onStart();
            }}
            className="text-lg"
            data-guide-anchor="first-run"
          >
            {effectivePlace === "treadmill"
              ? `Start ${name} on treadmill`
              : `Start ${name}`}
          </Button>
          <Button
            variant="ghost"
            fullWidth
            onClick={() => {
              haptic("light");
              onCustomize();
            }}
          >
            Customise
          </Button>
        </div>
      </div>
    </RunLaunchShell>
  );
}

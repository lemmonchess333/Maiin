import { useState, useEffect, useMemo, type ReactNode } from "react";
import SectionLabel from "@/components/ui/SectionLabel";
import SectionHeading from "@/components/ui/SectionHeading";
import { SegmentedControl } from "@/components/ui/SegmentedControl";
import { cn } from "@/lib/utils";
import RangeInput from "@/components/ui/RangeInput";
import IntervalBuilderPanel from "./IntervalBuilderPanel";
import {
  ArrowLeft,
  ChevronDown,
  ChevronRight,
  Check,
  Footprints,
  PersonStanding,
  Zap,
  RefreshCw,
  Route,
  Flag,
  Dumbbell,
  Sun,
  CloudSun,
  Cloud,
  CloudFog,
  CloudDrizzle,
  CloudRain,
  CloudSnow,
  CloudLightning,
} from "lucide-react";
import { m } from "framer-motion";
import { DURATION_BASE, EASE_OUT } from "@/lib/motion";
import { useMotionSafe } from "@/hooks/useMotionSafe";
import { BottomSheet } from "@/components/ui/BottomSheet";
import { Button } from "@/components/ui/Button";
import { Collapse } from "@/components/ui/Collapse";
import { Toggle } from "@/components/ui/Toggle";
import { fetchSavedRuns } from "@/lib/savedRuns";
import { useAuth } from "@/lib/auth";
import { prescriptivePaceTableFromFitness } from "@/lib/runPaces";
import {
  getCurrentWeather,
  getWeatherIcon,
  getRunningTip,
  WEATHER_CREDIT,
  type WeatherData,
} from "@/lib/weather";
import { paceMinSec, distanceValue, runTitle } from "@/lib/runLabels";
import { useDistanceUnit } from "@/hooks/useDistanceUnit";
import { deviceTemperatureUnit, temperatureLabel } from "@/lib/temperature";
import {
  KM_PER_MILE,
  paceUnitLabel,
  distanceUnitLabel,
  distancePresetsM,
  distanceToMetres,
  DISTANCE_TARGET_MIN_M,
  DISTANCE_TARGET_MAX_M,
} from "@/lib/distanceUnits";
import { parseLocalDate } from "@/lib/dateHelpers";
import {
  heatLine,
  heatSwapLine,
  HEAT_LONG_SWAP,
  HEAT_LONG_SWAP_LINE,
  HEAT_SWAP_SWITCH,
  type HeatAdjustment,
} from "@/lib/heatAdjustment";
import HeatPanel from "./HeatPanel";
import ShoeSelector from "./ShoeSelector";
import CoachedRunRow from "./CoachedRunRow";
import SessionStructureView from "./SessionStructureView";
import { segmentsFromIntervals } from "@/lib/runSegments";
import type { ActivityType, RunPlace } from "@/types/run";
import { isTreadmillRun, requiresManualDistance } from "@/lib/runGuards";
import { isVolumeEligible } from "@/lib/runStatsEligibility";
import { getTargetValidationError } from "@/lib/runTargetValidation";
import { formatDayMonthYear, formatClock } from "@/utils/formatters";
import { haptic } from "@/lib/haptic";
import { coachedRunOf, type CoachedRun } from "@/lib/coachedRun";
import type { CoachVoice } from "@/lib/coachVoice";

/* Preset chip (duration / pace / distance quick-pick groups). Unified on
   `bg-segment-selected` (DESIGN_GUIDE §14w: one selected state everywhere)
   with 44px minimum touch height and dark-mode chip-edge. */
function presetChipClass(selected: boolean): string {
  return cn(
    "min-h-11 px-2.5 rounded-xl text-xs border text-center transition-[transform,background-color,color,border-color] active:scale-[0.97] chip-edge focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary",
    selected
      ? "bg-segment-selected font-semibold text-foreground border-transparent"
      : "bg-muted font-medium text-muted-foreground border-border/50 dark:border-transparent"
  );
}
import {
  DEFAULT_CONFIG,
  ACTIVITY_TYPES,
  chooserPaceFor as chooserPaceForPure,
  configForChosenType,
  configForCoachedRun,
  withoutCoachedRun,
  heatLongSwapConfig,
  heatSwapConfig,
  type RunConfig,
} from "./runConfigDefaults";

/* `ActivityType` now lives in `@/types/run` so non-component modules
   (e.g. `runGuards.ts`) can import it without pulling this component
   into their dep graph. The re-export below preserves backward
   compatibility for any code that imports `ActivityType` from here. */
export type { ActivityType };

/* RunConfig moved to ./runConfigDefaults (run fast-launch arc) so the launch
   card + tile picker share it. Re-exported here for the existing importers
   (Run.tsx, RunSummary.tsx, runResumeStorage.ts). */
export type { RunConfig };

const ICON_MAP: Record<
  string,
  React.ComponentType<{
    size?: number;
    className?: string;
    style?: React.CSSProperties;
  }>
> = {
  Footprints,
  PersonStanding,
  Zap,
  RefreshCw,
  Route,
  Flag,
};

// getWeatherIcon() returns an icon-NAME ("cloud-drizzle"), not display text.
// Map it to the matching lucide component so the weather strip shows an icon
// instead of printing the raw id (the "cloud-drizzle" heading bug).
const WEATHER_ICON: Record<
  string,
  React.ComponentType<{ className?: string }>
> = {
  sun: Sun,
  "cloud-sun": CloudSun,
  cloud: Cloud,
  "cloud-fog": CloudFog,
  "cloud-drizzle": CloudDrizzle,
  "cloud-rain": CloudRain,
  "cloud-snow": CloudSnow,
  "cloud-lightning": CloudLightning,
};

/* RunConfig, DEFAULT_CONFIG, ActivityTypeOption and ACTIVITY_TYPES moved to
   ./runConfigDefaults (run fast-launch arc) so RunLaunchCard + RunTilePicker
   share one config-from-type source of truth. Imported at the top. */

import type { ProgramContextStrip } from "@/lib/runContextStrip";
// Re-exported so the run surface keeps one import site for the strip shape.
export type { ProgramContextStrip };

interface RunSetupModalProps {
  onStart: (config: RunConfig) => void;
  /** Back, with the guided run as it was left, so what opened the setup can
   *  show it. */
  onCancel: (coached: CoachedRun | null) => void;
  /** A guided run picked before the setup was opened. */
  coached?: CoachedRun | null;
  savedPreferences?: Partial<RunConfig>;
  /** Read-only context-strip data. Null when no strip should render. */
  programContext?: ProgramContextStrip | null;
  /** The route actions: plan one, follow one, or the route being
   *  followed. They sit under the title and scroll with the page, so the
   *  screen opens on its own Back and heading. */
  routeSection?: ReactNode;
  /** The planned session's name, as its launch card and Home give it
   *  ("Easy 30"), when the setup opened on a planned run. */
  sessionName?: string;
  /** A hot or extreme day's offer for the planned run (heatAdjustment.ts,
   *  worked out by the run page): adjust it for heat, or swap it. Null on
   *  any other day and for a run with no plan. */
  heat?: RunSetupHeat | null;
  /** Syncs a shoe change back to Run.tsx's launchShoeId so going Back to
   *  RunTilePicker keeps the chosen pair. */
  onShoeChange?: (shoeId: string) => void;
  /** Who calls the run, or null before the person was asked. The phone's own
   *  voice has a speed to set; a recorded coach has one. */
  coachVoice?: CoachVoice | null;
}

/** What a hot day offers the planned run the setup opened on. */
export interface RunSetupHeat {
  level: "hot" | "extreme";
  /** The heat line (`heatLine`). */
  line: string;
  /** Today's coolest hour still ahead (`coolestHourLine`), or none. */
  coolest?: string | null;
  /** The adjustment offered, or null where the run has nothing to adjust. */
  adjustment: HeatAdjustment | null;
  /** The planned run built from the eased paces: what accepting sets. */
  prefill: Partial<RunConfig> | null;
  /** What the adjustment sets, in one line (`heatAdjustedLine`). */
  adjustedLine: string;
  /** A tempo or interval session's minutes, offered as an easy run. */
  swapMinutes: number | null;
  /** A structured long run, offered as all easy running. */
  longSwap: boolean;
}

/** The fields of a run config the plan's prefill sets, the session:
 *  its type, target, intervals and steps. */
function sessionFields(
  source: Partial<RunConfig> | null | undefined
): Pick<RunConfig, "activityType" | "target" | "intervals" | "segments"> {
  return {
    activityType: source?.activityType ?? DEFAULT_CONFIG.activityType,
    target: source?.target ?? DEFAULT_CONFIG.target,
    intervals: source?.intervals,
    segments: source?.segments,
  };
}

/**
 * Read-only programme context strip. Same coral tint as the
 * selected-run card icon (rgba(212,99,122,0.10)) so the strip feels
 * like it lives in the same family. No interactive controls — the
 * user reads, the chooser below is where they act.
 */
function ProgramContextStripView({ ctx }: { ctx: ProgramContextStrip }) {
  let line1: string;
  let line2: string | null = null;
  switch (ctx.kind) {
    case "race_prep_today":
      line1 = `Race prep · ${ctx.weekLabel} · ${ctx.distanceLabel}`;
      line2 = ctx.targetDate
        ? `Target ${formatDayMonthYear(parseLocalDate(ctx.targetDate))}`
        : null;
      break;
    case "rolling_today":
      line1 = `This week’s plan${ctx.todayLabel ? ` · ${ctx.todayLabel}` : ""}`;
      break;
    case "rest_day":
      line1 = "Rest day in your plan.";
      break;
    case "completed_day":
      line1 =
        "Today’s planned run completed. Starting another run will be recorded as extra.";
      break;
    case "race_prep_elapsed":
      line1 = "Race prep ended";
      line2 = "Update your plan in Settings.";
      break;
  }
  return (
    <div
      role="status"
      aria-live="polite"
      className="rounded-2xl border border-border/50 bg-card px-4 py-3 surface-flat dark:border-transparent"
    >
      <p className="text-sm font-semibold text-foreground">{line1}</p>
      {line2 && <p className="text-xs text-muted-foreground mt-0.5">{line2}</p>}
    </div>
  );
}

export default function RunSetupModal({
  onStart,
  onCancel,
  coached = null,
  savedPreferences,
  programContext,
  routeSection,
  sessionName,
  heat = null,
  onShoeChange,
  coachVoice = null,
}: RunSetupModalProps) {
  const { user, profile } = useAuth();
  const unit = useDistanceUnit();
  /* Temperatures follow the device's region, not the distance unit
     (temperature.ts). */
  const temperatureUnit = deviceTemperatureUnit();
  const motionSafe = useMotionSafe();
  // Adaptive Paces: the user's pace table (null when no benchmark). Used to
  // personalize the prescription when picking a run type in the ad-hoc
  // launcher (the programme path personalizes via templateToPrefill).
  const paceTable = useMemo(
    () => prescriptivePaceTableFromFitness(profile?.runFitness ?? null),
    [profile?.runFitness]
  );
  const [config, setConfig] = useState<RunConfig>(() => {
    const opened = { ...DEFAULT_CONFIG, ...savedPreferences };
    return coached ? configForCoachedRun(opened, coached) : opened;
  });
  /* A hot day's swap was taken: the offer has had its answer. */
  const [heatSwapped, setHeatSwapped] = useState(false);
  const heatAccepted = config.heatAdjustment !== undefined;
  /* The run is still the planned session, as planned or adjusted for heat,
     so the hot day's offer still applies to it. */
  const stillPlannedSession =
    !heatSwapped &&
    !config.coachedRun &&
    config.activityType === savedPreferences?.activityType;
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [showChooser, setShowChooser] = useState(false);
  const [showCustomise, setShowCustomise] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const [weather, setWeather] = useState<WeatherData | null>(null);
  const [weatherLoading, setWeatherLoading] = useState(true);
  /* Last-run snapshot for the empty-state context card. Single
     latest doc, volume-eligibility filtered (so a saved-anyway
     misclick doesn't masquerade as the user's last real run).
     Null while loading or when no eligible run exists; the card
     renders nothing in either case rather than showing
     "Last run: never" — neutral over filler. */
  const [lastRun, setLastRun] = useState<{
    distanceM: number;
    durationS: number;
    activityType: string;
    place?: RunPlace;
  } | null>(null);
  const [customPaceDraft, setCustomPaceDraft] = useState<string>(() =>
    paceMinSec(
      (savedPreferences?.target?.type === "pace"
        ? savedPreferences.target.value
        : undefined) || 330,
      unit
    )
  );
  const [distanceDraft, setDistanceDraft] = useState<string | null>(null);
  const updateConfig = (partial: Partial<RunConfig>) =>
    setConfig((prev) => ({ ...prev, ...partial }));
  /* Pgm8: the treadmill is where the run is done, set by its own switch
     below the run type. It never touches `activityType`, so a planned run
     done on the treadmill is still the planned run. */
  const onTreadmill = isTreadmillRun(config);
  /* A goal is for non-interval runs, and not on the treadmill, which has no
     live distance to hold one against, nor for a guided run, whose length
     is its goal. */
  const takesGoal =
    config.activityType !== "intervals" && !onTreadmill && !config.coachedRun;
  /* Run24 (4): an interval-type session the plan gave its own shape and no
     repeats, the time trial, runs as planned: its structure shows, and no
     default repeats are stamped on it. */
  const fixedSession =
    config.activityType === "intervals" &&
    !config.intervals &&
    (config.segments?.length ?? 0) > 0;
  const intervalConfig = config.intervals ?? {
    reps: 5,
    workDistance: 1000,
    restDuration: 90,
  };

  /* Adaptive Paces — thin wrappers over the pure helpers in
     ./runConfigDefaults so the modal, launch card, and tile picker all derive
     config-from-type identically. A type picked in the chooser is set up by
     `configForChosenType`, which seeds intervals from the current config
     (falling back to the default) exactly as before. */
  const chooserPaceFor = (type: ActivityType): string | null =>
    chooserPaceForPure(type, paceTable, unit);

  /* Pre-flight target validation. Catches the case where the user
     types a sub-threshold distance / duration / pace and taps Start
     before the input loses focus (which would have triggered the
     existing onBlur clamp). Disables the Start CTA + surfaces an
     inline error so the user understands why. */
  const targetError = getTargetValidationError(config);

  // Fetch weather on mount
  useEffect(() => {
    getCurrentWeather().then((w) => {
      setWeather(w);
      setWeatherLoading(false);
    });
  }, []);

  /* Fetch the most recent volume-eligible run on mount. Cheap —
     pulls 5 docs (oldest-first scans) and walks them for the
     first eligible one in client memory rather than a Firestore
     compound query that would need an index. Failure is silent;
     the card just doesn't render. */
  useEffect(() => {
    if (!user) return;
    let cancelled = false;
    (async () => {
      try {
        const runs = await fetchSavedRuns(user.uid, { latest: 5 });
        if (cancelled) return;
        for (const run of runs) {
          if (!isVolumeEligible(run)) continue;
          setLastRun({
            distanceM: run.distance,
            durationS: run.duration,
            activityType: run.activityType,
            place: run.place,
          });
          return;
        }
      } catch {
        // Silent — empty state stays neutral.
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [user]);

  return (
    <div className="flex-1 flex flex-col min-h-0">
      {/* Back lives in a non-scrolling header row so it stays visible
          regardless of how far the content scrolls. Previously sat
          inside the scroll container and disappeared when users
          scrolled past it (seen on the empty/short-content layout
          where the sticky CTA pulls upward). */}
      <header
        className={cn(
          "shrink-0 px-5 pt-4 pb-2 border-b transition-colors",
          scrolled ? "border-border/50 bg-background/95" : "border-transparent"
        )}
      >
        <Button
          variant="ghost"
          leftIcon={<ArrowLeft className="size-4" />}
          onClick={() => onCancel(coachedRunOf(config.coachedRun))}
          className="-ml-3 -my-1.5 font-normal text-muted-foreground hover:text-foreground"
        >
          Back
        </Button>
      </header>
      <div
        onScroll={(e) => {
          const next = e.currentTarget.scrollTop > 4;
          if (next !== scrolled) setScrolled(next);
        }}
        className="flex-1 overflow-y-auto px-5 pt-2 pb-40 space-y-4 min-h-0"
        style={{ overscrollBehavior: "none" }}
      >
        {/* Page header. Subhead removed — the selected-run card
            below disclosed the run type and a chevron Change
            affordance, making "Pick a type or just go" redundant
            and visually casual. Defensive bump from pb-36 → pb-40
            so the sticky-CTA gradient overlay can't fade into
            content on short viewports. */}
        <div>
          <h2 className="text-h2 font-extrabold leading-tight tracking-tight">
            Ready to run?
          </h2>
        </div>

        {/* Programme context strip — Phase B1. Renders only when the
            user is on a plan AND today resolves to one of the five
            documented states (race prep's or a rolling plan's today,
            rest day, completed day, elapsed race-prep). Freeform users
            get no strip — the surface stays clean. */}
        {programContext && <ProgramContextStripView ctx={programContext} />}

        {!onTreadmill && routeSection}

        {/* Selected-run card. Replaces the underlined "Change type"
            link with a tappable native-feeling control showing the
            chosen run type, its description, and the measurement
            source chip. Tapping opens the chooser drawer below. */}
        {(() => {
          const selected =
            ACTIVITY_TYPES.find((a) => a.type === config.activityType) ??
            ACTIVITY_TYPES[1]; // Easy fallback
          const SelectedIcon = ICON_MAP[selected.icon];
          return (
            <button
              type="button"
              onClick={() => setShowChooser(true)}
              className="w-full p-4 rounded-2xl bg-card border border-border flex items-center gap-3 active:scale-[0.98] transition-transform text-left surface-flat dark:border-transparent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
              aria-label={`Selected run type: ${selected.name}. Tap to change.`}
            >
              {SelectedIcon && (
                <SelectedIcon
                  className="size-5 shrink-0 text-running"
                  aria-hidden="true"
                />
              )}
              <div className="flex-1 min-w-0">
                <p className="text-base font-bold text-foreground">
                  {selected.name}
                </p>
                {/* Description and mode are facts, so one metadata line
                    (" · "-joined) rather than a chip — the description
                    truncates first and the mode stays whole on narrow
                    viewports. On the treadmill the mode is the treadmill,
                    whatever the type (Pgm8). */}
                <div className="flex items-center gap-1 mt-1 text-xs text-muted-foreground">
                  <span className="truncate min-w-0">
                    {selected.cardDescription}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span className="shrink-0">
                    {onTreadmill ? "Treadmill" : selected.cardChip}
                  </span>
                </div>
              </div>
              <ChevronRight
                className="size-4 text-muted-foreground shrink-0"
                aria-hidden="true"
              />
            </button>
          );
        })()}

        {/* Grouped run setup: treadmill place switch + shoe row in one card
            instead of two separate full-width boxes. */}
        <div className="divide-y divide-border/50 overflow-hidden rounded-2xl border border-border/50 bg-card surface-flat dark:border-transparent">
          {/* Where the run is done (Pgm8). The treadmill is a place, not a
              run type: the type above stays the session (a planned run's
              own), and this switch says it is run on a treadmill, with no
              GPS and the distance typed in at the end (TreadmillMode). */}
          <div className="flex items-center justify-between gap-3 px-4 py-3">
            <div className="min-w-0">
              <p className="text-sm text-foreground">On a treadmill</p>
              <p className="text-xs text-muted-foreground mt-0.5">
                No GPS. Enter the distance from the treadmill at the end.
              </p>
            </div>
            <Toggle
              checked={onTreadmill}
              label="On a treadmill"
              onChange={() =>
                updateConfig({ place: onTreadmill ? undefined : "treadmill" })
              }
            />
          </div>

          {/* The coach talking the whole run through. Off gives the run
              back as it was opened: the plan's session, or a plain one. */}
          <CoachedRunRow
            value={config.coachedRun}
            voice={coachVoice}
            onChange={(run) =>
              setConfig((prev) =>
                run
                  ? configForCoachedRun(prev, run)
                  : {
                      ...withoutCoachedRun(prev),
                      ...sessionFields(savedPreferences),
                      audioCues:
                        savedPreferences?.audioCues ?? DEFAULT_CONFIG.audioCues,
                    }
              )
            }
          />

          <ShoeSelector
            variant="row"
            selectedShoeId={config.shoeId ?? null}
            activityType={config.activityType}
            onSelect={(id) => {
              updateConfig({ shoeId: id });
              onShoeChange?.(id);
            }}
          />
        </div>

        {/* Context strip — Last run + Weather grouped in one tokenised muted
            surface (light- and dark-mode safe) instead of two separate cards. */}
        {(lastRun || (!weatherLoading && weather)) && (
          <div className="divide-y divide-border/40 rounded-2xl border border-border/50 bg-muted/40">
            {lastRun &&
              (() => {
                const labelMap: Record<string, string> = {
                  freerun: "Free run",
                  easy: "Easy run",
                  tempo: "Tempo",
                  intervals: "Intervals",
                  long: "Long run",
                  longrun: "Long run",
                  race: "Race",
                  manual: "Manual run",
                  guided: "Guided",
                };
                const km = distanceValue(lastRun.distanceM, unit, 2);
                const time = formatClock(Math.floor(lastRun.durationS));
                // A treadmill run says so, old or new (Pgm8): "Treadmill",
                // or its type with the treadmill, "Easy run · Treadmill".
                const type = isTreadmillRun(lastRun)
                  ? runTitle(lastRun)
                  : labelMap[lastRun.activityType] || "Run";
                return (
                  <div className="px-4 py-2.5">
                    <SectionLabel>Last run</SectionLabel>
                    <p className="text-sm font-mono tabular-nums text-foreground mt-0.5">
                      {km} {distanceUnitLabel(unit)} · {time} ·{" "}
                      <span className="font-sans text-muted-foreground">
                        {type}
                      </span>
                    </p>
                  </div>
                );
              })()}

            {!weatherLoading && weather && (
              <m.div
                initial={motionSafe({ opacity: 0, y: -4 })}
                animate={{ opacity: 1, y: 0 }}
                className="flex items-start gap-3 px-4 py-2.5"
              >
                {(() => {
                  const WIcon =
                    WEATHER_ICON[getWeatherIcon(weather.weatherCode)] ?? Cloud;
                  return (
                    <WIcon className="mt-0.5 size-5 shrink-0 text-muted-foreground" />
                  );
                })()}
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-medium text-foreground">
                    {/* °C, or °F where the device's region reads it
                        (temperature.ts, Run26 (5)), as the heat panel's
                        coolest hour is. */}
                    {temperatureLabel(weather.temperature, temperatureUnit)}
                    {weather.feelsLike !== weather.temperature && (
                      <span className="text-xs text-muted-foreground ml-1">
                        (feels{" "}
                        {temperatureLabel(weather.feelsLike, temperatureUnit)})
                      </span>
                    )}
                    <span className="text-xs text-muted-foreground ml-1.5">
                      · {weather.description}
                    </span>
                  </p>
                  {(() => {
                    // Null when conditions warrant no advice — the card then
                    // shows its headline and (if it fires) the heat line, with
                    // no filler line restating the temperature between them.
                    const tip = getRunningTip(weather, config.activityType);
                    if (!tip) return null;
                    return (
                      <m.p
                        key={config.activityType}
                        initial={motionSafe({ opacity: 0 })}
                        animate={{ opacity: 1 }}
                        transition={{ duration: DURATION_BASE, ease: EASE_OUT }}
                        className="text-xs text-muted-foreground"
                      >
                        {tip}
                      </m.p>
                    );
                  })()}
                  {/* On a hot day the heat line (heatAdjustment.ts); the tip above
                      leaves heat to it. A planned run's offer, which says it
                      too, sits under the strip in its place. */}
                  {(() => {
                    const line = heat ? null : heatLine(weather);
                    if (!line) return null;
                    return (
                      <p className="text-xs text-muted-foreground mt-0.5">
                        {line}
                      </p>
                    );
                  })()}
                  {/* MET Norway's licence (CC BY 4.0) asks for this wherever
                      its weather is shown. */}
                  <p className="text-xs text-muted-foreground mt-0.5">
                    {WEATHER_CREDIT}
                  </p>
                </div>
              </m.div>
            )}
          </div>
        )}

        {/* A hot day's offer for the planned run, while the run is still
            that session: adjust it for heat (the eased session, this run
            only, cleared back to the plan's), or swap it. The taps change
            the run being set up; Start starts it. The plan keeps the
            session. */}
        {heat && (
          <HeatPanel
            level={heat.level}
            line={heat.line}
            coolest={heat.coolest}
            adjust={
              stillPlannedSession && heat.adjustment && heat.prefill
                ? {
                    accepted: heatAccepted,
                    adjustedLine: heat.adjustedLine,
                    onAccept: () =>
                      setConfig((prev) => ({
                        ...prev,
                        ...sessionFields(heat.prefill),
                        heatAdjustment: heat.adjustment ?? undefined,
                      })),
                    onClear: () =>
                      setConfig((prev) => {
                        const { heatAdjustment: _cleared, ...rest } = prev;
                        return { ...rest, ...sessionFields(savedPreferences) };
                      }),
                  }
                : null
            }
            swap={
              !stillPlannedSession
                ? null
                : heat.swapMinutes !== null
                  ? {
                      line: heatSwapLine(heat.swapMinutes),
                      label: HEAT_SWAP_SWITCH,
                      onSwap: () => {
                        const minutes = heat.swapMinutes!;
                        setHeatSwapped(true);
                        setConfig((prev) => {
                          const { heatAdjustment: _dropped, ...rest } = prev;
                          return heatSwapConfig(rest, minutes);
                        });
                      },
                    }
                  : heat.longSwap
                    ? {
                        line: HEAT_LONG_SWAP_LINE,
                        label: HEAT_LONG_SWAP,
                        onSwap: () => {
                          setHeatSwapped(true);
                          setConfig((prev) => {
                            const { heatAdjustment: _dropped, ...rest } = prev;
                            return heatLongSwapConfig({
                              ...rest,
                              ...sessionFields(savedPreferences),
                            });
                          });
                        },
                      }
                    : null
            }
          />
        )}

        {/* STRUCT-SESS-01: prefilled structure for non-interval sessions
            (tempo warmup/blocks/cooldown, easy + strides). The interval
            branch below owns its own preview. */}
        {(config.activityType !== "intervals" || fixedSession) &&
          (config.segments?.length ?? 0) > 0 && (
            <SessionStructureView segments={config.segments!} />
          )}

        {/* Interval config — only shown for intervals */}
        <Collapse
          open={config.activityType === "intervals" && !fixedSession}
          className="space-y-2"
        >
          {/* The planned session's own steps while its repeats are
              as planned (Run24 (5): a hill or fartlek session's words,
              a time trial's one effort); built from the repeats once
              they are customised. */}
          <SessionStructureView
            segments={
              config.segments?.length &&
              JSON.stringify(config.intervals) ===
                JSON.stringify(savedPreferences?.intervals)
                ? config.segments
                : segmentsFromIntervals(intervalConfig, unit)
            }
          />
          <button
            type="button"
            onClick={() => setShowCustomise((v) => !v)}
            aria-expanded={showCustomise}
            aria-controls="interval-customise-panel"
            className="w-full min-h-11 flex items-center justify-between px-4 py-2.5 rounded-xl border border-border bg-card text-sm font-medium active:scale-[0.98] transition-transform surface-flat dark:border-transparent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
          >
            <span>Customise</span>
            <ChevronDown
              size={16}
              aria-hidden="true"
              className={cn(
                "text-muted-foreground transition-transform duration-200",
                showCustomise && "rotate-180"
              )}
            />
          </button>
          <Collapse open={showCustomise} id="interval-customise-panel">
            <IntervalBuilderPanel
              uid={user?.uid}
              value={intervalConfig}
              unit={unit}
              paceTable={paceTable}
              onChange={(next) =>
                updateConfig({ intervals: next, segments: undefined })
              }
            />
          </Collapse>
        </Collapse>

        {takesGoal && (
          <div className="space-y-2">
            {/* Visible-label rename only ("Target (optional)" → "Goal").
                The internal `target.type` config field is unchanged
                (RunConfig, localStorage, Firestore, analytics events
                all keep `target` as the key) so existing data and
                callers stay working. */}
            <SectionHeading size="compact">Goal</SectionHeading>
            {/* Goal type — shared SegmentedControl (tone=running). Was a
                  hand-rolled pill row that hardcoded the coral hex and used
                  rgba(0,0,0,…) inactive styling (not dark-mode-safe); now the
                  radiogroup primitive with tokens + keyboard nav. */}
            <SegmentedControl
              ariaLabel="Run goal"
              value={config.target.type}
              onChange={(type) =>
                updateConfig({
                  target: {
                    type,
                    value:
                      type === "distance"
                        ? 5000
                        : type === "time"
                          ? 1800
                          : type === "pace"
                            ? 330
                            : undefined,
                  },
                })
              }
              options={[
                { value: "none", label: "None" },
                { value: "distance", label: "Distance" },
                { value: "time", label: "Time" },
                { value: "pace", label: "Pace" },
              ]}
            />
          </div>
        )}

        {/* Goal value inputs */}
        {takesGoal &&
          // No goal has no value to set.
          config.target.type !== "none" && (
            <div className="p-4 rounded-2xl border border-border space-y-3 bg-card surface-flat dark:border-transparent">
              {config.target.type === "distance" &&
                (() => {
                  /* Preset chips — selecting a preset populates the
                 same `target.value` field the input writes to;
                 Custom keeps the existing input visible. The
                 active state ("Custom") is computed by checking
                 whether the current value matches any preset.
                 Validation from runTargetValidation.ts still
                 applies — clicking a preset writes a valid value;
                 typing 0.005 in Custom still blocks Start. */
                  const presets = distancePresetsM(unit);
                  const currentValueM = config.target.value ?? 0;
                  const isCustom = !presets.includes(currentValueM);
                  return (
                    <div>
                      <p className="text-xs text-muted-foreground mb-2">
                        Distance
                      </p>
                      <div className="grid grid-cols-3 gap-2 mb-3">
                        {presets.map((m) => {
                          const active = currentValueM === m;
                          return (
                            <button
                              type="button"
                              key={m}
                              aria-pressed={active}
                              onClick={() => {
                                setDistanceDraft(null);
                                updateConfig({
                                  target: { type: "distance", value: m },
                                });
                              }}
                              className={presetChipClass(active)}
                            >
                              {distanceValue(m, unit).replace(/\.0$/, "")}{" "}
                              {distanceUnitLabel(unit)}
                            </button>
                          );
                        })}
                        <button
                          type="button"
                          aria-pressed={isCustom}
                          onClick={() => {
                            setDistanceDraft(null);
                            if (!isCustom)
                              updateConfig({
                                target: { type: "distance", value: 7500 },
                              });
                          }}
                          className={cn(
                            presetChipClass(isCustom),
                            presets.length === 4 && "col-span-2"
                          )}
                        >
                          Custom
                        </button>
                      </div>
                      {isCustom && (
                        <>
                          <label
                            htmlFor="target-distance"
                            className="text-xs text-muted-foreground"
                          >
                            Distance ({distanceUnitLabel(unit)})
                          </label>
                          <input
                            id="target-distance"
                            type="text"
                            inputMode="decimal"
                            /* The BOUNDS are absolute metres, shown
                               converted — an imperial reader must not get a
                               160 km ceiling because "100" is round in
                               their box. */
                            value={
                              distanceDraft !== null
                                ? distanceDraft
                                : config.target.value && config.target.value > 0
                                  ? distanceValue(config.target.value, unit)
                                  : ""
                            }
                            onFocus={() =>
                              setDistanceDraft(
                                config.target.value && config.target.value > 0
                                  ? distanceValue(config.target.value, unit)
                                  : ""
                              )
                            }
                            onChange={(e) => {
                              const raw = e.target.value;
                              setDistanceDraft(raw);
                              const trimmed = raw.trim();
                              if (trimmed === "") {
                                updateConfig({
                                  target: {
                                    type: "distance",
                                    value: undefined,
                                  },
                                });
                                return;
                              }
                              const parsed = Number(trimmed.replace(",", "."));
                              if (Number.isFinite(parsed)) {
                                updateConfig({
                                  target: {
                                    type: "distance",
                                    value: distanceToMetres(parsed, unit),
                                  },
                                });
                              }
                            }}
                            onBlur={(e) => {
                              const raw = e.target.value.trim();
                              setDistanceDraft(null);
                              const parsed = Number(raw.replace(",", "."));
                              const typed = distanceToMetres(parsed, unit);
                              if (
                                !raw ||
                                !Number.isFinite(typed) ||
                                typed <= 0
                              ) {
                                updateConfig({
                                  target: {
                                    type: "distance",
                                    value: 5000,
                                  },
                                });
                                return;
                              }
                              const clamped = Math.max(
                                DISTANCE_TARGET_MIN_M,
                                Math.min(DISTANCE_TARGET_MAX_M, typed)
                              );
                              if (clamped !== typed) {
                                updateConfig({
                                  target: {
                                    type: "distance",
                                    value: clamped,
                                  },
                                });
                              }
                            }}
                            className="ds-input mt-1 text-sm text-center font-mono tabular-nums"
                          />
                        </>
                      )}
                    </div>
                  );
                })()}
              {config.target.type === "time" &&
                (() => {
                  const timePresetsS = [600, 1200, 1800, 2700, 3600];
                  const currentValueS = config.target.value ?? 0;
                  const isCustom = !timePresetsS.includes(currentValueS);
                  return (
                    <div>
                      <p className="text-xs text-muted-foreground mb-2">
                        Duration
                      </p>
                      <div className="grid grid-cols-3 gap-2 mb-3">
                        {timePresetsS.map((s) => {
                          const active = currentValueS === s;
                          return (
                            <button
                              type="button"
                              key={s}
                              aria-pressed={active}
                              onClick={() =>
                                updateConfig({
                                  target: { type: "time", value: s },
                                })
                              }
                              className={presetChipClass(active)}
                            >
                              {s / 60} min
                            </button>
                          );
                        })}
                        <button
                          type="button"
                          aria-pressed={isCustom}
                          onClick={() => {
                            if (!isCustom)
                              updateConfig({
                                target: { type: "time", value: 1500 },
                              });
                          }}
                          className={presetChipClass(isCustom)}
                        >
                          Custom
                        </button>
                      </div>
                      {isCustom && (
                        <>
                          <label
                            htmlFor="target-time"
                            className="text-xs text-muted-foreground"
                          >
                            Duration (minutes)
                          </label>
                          <input
                            id="target-time"
                            type="number"
                            step="5"
                            min="1"
                            max="300"
                            /* Truthful display: an empty field shows EMPTY.
                               The old `value ? … : 30` fallback rendered a
                               phantom "30" while the config actually held 0
                               (clearing the field stored Number("")*60 = 0),
                               so "Duration must be at least 1 minute" showed
                               under a field reading 30 and Start was blocked
                               — the falsy-zero display-mismatch class. */
                            value={
                              config.target.value && config.target.value > 0
                                ? Math.round(config.target.value / 60)
                                : ""
                            }
                            onChange={(e) => {
                              const raw = e.target.value.trim();
                              updateConfig({
                                target: {
                                  type: "time",
                                  // Empty mid-typing = UNSET (undefined), not
                                  // 0 — validation stays quiet until there is
                                  // a real value to judge.
                                  value:
                                    raw === "" ? undefined : Number(raw) * 60,
                                },
                              });
                            }}
                            onBlur={(e) => {
                              const mins = Number(e.target.value);
                              if (!Number.isFinite(mins) || mins <= 0) {
                                // Left empty/invalid → settle on the 30-min
                                // default rather than an error state.
                                updateConfig({
                                  target: { type: "time", value: 1800 },
                                });
                                return;
                              }
                              const clamped = Math.max(1, Math.min(300, mins));
                              if (clamped !== mins) {
                                updateConfig({
                                  target: { type: "time", value: clamped * 60 },
                                });
                              }
                            }}
                            className="ds-input mt-1 text-sm text-center font-mono tabular-nums"
                          />
                        </>
                      )}
                    </div>
                  );
                })()}
              {config.target.type === "pace" &&
                (() => {
                  const pacePresetsS =
                    unit === "mi"
                      ? [
                          Number((480 / KM_PER_MILE).toFixed(2)), // 8:00 /mi
                          Number((510 / KM_PER_MILE).toFixed(2)), // 8:30 /mi
                          Number((540 / KM_PER_MILE).toFixed(2)), // 9:00 /mi
                        ]
                      : [300, 330, 360]; // 5:00, 5:30, 6:00 /km
                  const currentValueS = config.target.value ?? 0;
                  const isCustom = !pacePresetsS.some(
                    (s) => Math.abs(currentValueS - s) < 0.5
                  );
                  return (
                    <div>
                      <p className="text-xs text-muted-foreground mb-2">Pace</p>
                      <div className="grid grid-cols-2 gap-2 mb-3">
                        {pacePresetsS.map((s) => {
                          const active = Math.abs(currentValueS - s) < 0.5;
                          return (
                            <button
                              type="button"
                              key={s}
                              aria-pressed={active}
                              onClick={() =>
                                updateConfig({
                                  target: { type: "pace", value: s },
                                })
                              }
                              className={presetChipClass(active)}
                            >
                              {paceMinSec(s, unit)} {paceUnitLabel(unit)}
                            </button>
                          );
                        })}
                        <button
                          type="button"
                          aria-pressed={isCustom}
                          onClick={() => {
                            if (!isCustom) {
                              const fallbackPaceS =
                                unit === "mi"
                                  ? Number((495 / KM_PER_MILE).toFixed(2))
                                  : 315;
                              setCustomPaceDraft(
                                paceMinSec(fallbackPaceS, unit)
                              );
                              updateConfig({
                                target: { type: "pace", value: fallbackPaceS },
                              });
                            }
                          }}
                          className={presetChipClass(isCustom)}
                        >
                          Custom
                        </button>
                      </div>
                      {isCustom && (
                        <>
                          <label
                            htmlFor="target-pace"
                            className="text-xs text-muted-foreground"
                          >
                            Pace ({paceUnitLabel(unit)})
                          </label>
                          <input
                            id="target-pace"
                            type="text"
                            placeholder={paceMinSec(330, unit)}
                            value={customPaceDraft}
                            onChange={(e) => {
                              const raw = e.target.value;
                              setCustomPaceDraft(raw);
                              const match = /^(\d{1,2}):(\d{2})$/.exec(
                                raw.trim()
                              );
                              if (match) {
                                const m = Number(match[1]);
                                const s = Number(match[2]);
                                if (s < 60 && m * 60 + s > 0) {
                                  const displaySec = m * 60 + s;
                                  const secPerKm =
                                    unit === "mi"
                                      ? Math.round(displaySec / KM_PER_MILE)
                                      : displaySec;
                                  updateConfig({
                                    target: { type: "pace", value: secPerKm },
                                  });
                                }
                              }
                            }}
                            onBlur={() => {
                              setCustomPaceDraft(
                                paceMinSec(currentValueS || 330, unit)
                              );
                            }}
                            className="ds-input mt-1 text-sm text-center font-mono tabular-nums"
                          />
                        </>
                      )}
                    </div>
                  );
                })()}
              {/* Inline target validation. Surfaces the
                getTargetValidationError verdict so users see why
                the Start button is disabled before tapping it.
                Coral tint matches the running-flow accent without
                being alarm-red. */}
              {targetError && (
                <p className="text-xs mt-1 text-running-strong" role="alert">
                  {targetError}
                </p>
              )}
            </div>
          )}

        {/* Run controls — collapsed by default. Internal state names
            (autoPause / audioCues / paceAlerts) unchanged; only the
            visible header copy + the Audio cues label change to
            "Voice cues" — RunConfig fields, localStorage, analytics
            stay stable. The summary line below the header reflects
            the current toggle state when collapsed so users don't
            have to expand to see the configuration. */}
        {(() => {
          const isManualDistance = requiresManualDistance(config);
          /* Pace alerts are only relevant when the user has set a
             pace goal — that's the signal the alert reads against.
             Without a pace target the toggle was a visible no-op
             that misleadingly read "Pace alerts on" when there
             were no alerts to fire. Gate both the summary entry
             and the toggle (below) on outdoor + audioCues + pace
             goal. State (config.paceAlerts) is preserved when
             hidden so toggling Goal back to Pace restores the
             user's choice. */
          const paceAlertsRelevant =
            !isManualDistance &&
            config.audioCues &&
            config.target.type === "pace";
          const summaryParts: string[] = [];
          if (!isManualDistance) {
            /* Auto-pause is GPS-derived; surface it only when the
               run will use GPS. */
            summaryParts.push(`Auto-pause ${config.autoPause ? "on" : "off"}`);
          }
          summaryParts.push(`Voice cues ${config.audioCues ? "on" : "off"}`);
          if (paceAlertsRelevant) {
            summaryParts.push(
              `Pace alerts ${config.paceAlerts ? "on" : "off"}`
            );
          }
          const summary = summaryParts.join(" · ");
          return (
            <button
              type="button"
              onClick={() => setShowAdvanced((v) => !v)}
              aria-expanded={showAdvanced}
              aria-controls="run-controls-panel"
              className="flex min-h-11 items-start justify-between w-full py-2.5 text-left gap-3 rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
            >
              <div className="flex-1 min-w-0">
                <span className="text-sm text-muted-foreground">
                  Run controls
                </span>
                {!showAdvanced && (
                  /* Bumped from /70 to full muted-foreground —
                     /70 read as disabled rather than informational
                     against the page background. */
                  <p className="text-xs text-muted-foreground mt-0.5 truncate">
                    {summary}
                  </p>
                )}
              </div>
              <ChevronDown
                aria-hidden="true"
                className={cn(
                  "size-4 text-muted-foreground shrink-0 mt-1 transition-transform duration-200",
                  showAdvanced && "rotate-180"
                )}
              />
            </button>
          );
        })()}

        <Collapse open={showAdvanced} id="run-controls-panel">
          {/* Single iOS-grouped card with hairline dividers instead of
              four separate stacked boxes. Auto-pause hides for
              manual-distance modes; state is preserved. */}
          <div className="divide-y divide-border/50 overflow-hidden rounded-2xl border border-border/50 bg-card surface-flat dark:border-transparent">
            {[
              {
                label: "Auto-pause",
                key: "autoPause" as const,
                hidden: requiresManualDistance(config),
              },
              {
                label: "Voice cues",
                key: "audioCues" as const,
                hidden: false,
              },
            ]
              .filter((s) => !s.hidden)
              .map((setting) => (
                <div
                  key={setting.key}
                  className="flex items-center justify-between px-4 py-3"
                >
                  <span className="text-sm">{setting.label}</span>
                  <Toggle
                    checked={config[setting.key]}
                    label={setting.label}
                    onChange={() =>
                      setConfig((prev) => ({
                        // Without its voice there is no guided run.
                        ...(setting.key === "audioCues" && prev.audioCues
                          ? withoutCoachedRun(prev)
                          : prev),
                        [setting.key]: !prev[setting.key],
                      }))
                    }
                  />
                </div>
              ))}
            {config.audioCues && (
              <>
                {/* Pace alerts hidden when irrelevant (outdoor + audioCues +
                    pace goal). State is preserved when hidden. */}
                {!requiresManualDistance(config) &&
                  config.target.type === "pace" && (
                    <div className="flex items-center justify-between px-4 py-3">
                      <span className="text-sm">Pace alerts</span>
                      <Toggle
                        checked={config.paceAlerts}
                        label="Pace alerts"
                        onChange={() =>
                          updateConfig({ paceAlerts: !config.paceAlerts })
                        }
                      />
                    </div>
                  )}
                {coachVoice === "phone" && (
                  <div className="px-4 py-3">
                    <div className="flex items-center justify-between mb-2">
                      <span className="text-sm">Voice speed</span>
                      <span className="text-xs text-muted-foreground font-mono tabular-nums">
                        {config.voiceRate.toFixed(1)}×
                      </span>
                    </div>
                    <RangeInput
                      aria-label="Voice speed"
                      min={0.6}
                      max={1.4}
                      step="0.1"
                      value={config.voiceRate}
                      onChange={(e) =>
                        updateConfig({ voiceRate: Number(e.target.value) })
                      }
                    />
                  </div>
                )}
              </>
            )}
          </div>
        </Collapse>
      </div>

      {/* Sticky CTA. Underlined "Change type" link removed — the
          selected-run card at the top now owns that affordance.
          Start text is contextual per run type ("Start free run",
          "Start tempo run") so the button mirrors the user's
          selection; on the treadmill it says where the run starts
          ("Start on the treadmill"), whatever its type (Pgm8). */}
      {/* Pinned to the viewport bottom with `fixed` (was `sticky bottom-0`).
          As a sibling of the scroll area the sticky element had no scrolling
          ancestor, so it degraded to `relative` and floated UP over the
          "Ready to run?" title on short-content layouts (race-prep Easy Run
          etc.). `fixed` pins it to the screen bottom regardless of how the
          flex-height chain resolves on iOS. The scroll area's pb-40 reserves
          space so the last options never hide behind it. */}
      <div
        className="fixed bottom-0 left-0 right-0 z-20 pl-[calc(var(--safe-left)+1.25rem)] pr-[calc(var(--safe-right)+1.25rem)] pt-3 pb-[calc(1.25rem+var(--safe-bottom))]"
        style={{
          bottom: "var(--keyboard-inset, 0px)",
          background:
            "linear-gradient(to top, var(--color-background) 80%, transparent)",
        }}
      >
        {(() => {
          const selected =
            ACTIVITY_TYPES.find((a) => a.type === config.activityType) ??
            ACTIVITY_TYPES[1];
          const Icon = onTreadmill ? Dumbbell : Footprints;
          /* The planned session keeps the name its card gave it ("Start
             Easy 30") until the run stops being it: another type, target
             or set of intervals starts as its type ("Start tempo run"). */
          /* Adjusted for heat it is still the session, with the eased
             targets the adjustment set. */
          const planned =
            heatAccepted && heat?.prefill ? heat.prefill : savedPreferences;
          const isPlannedSession =
            sessionName !== undefined &&
            !heatSwapped &&
            config.activityType === planned?.activityType &&
            JSON.stringify(config.target) === JSON.stringify(planned?.target) &&
            JSON.stringify(config.intervals) ===
              JSON.stringify(planned?.intervals);
          return (
            <Button
              variant="sport"
              size="lg"
              fullWidth
              leftIcon={<Icon className="size-5" aria-hidden="true" />}
              className="text-base"
              onClick={() => {
                if (!targetError) {
                  if (config.activityType === "intervals" && !fixedSession) {
                    const intervalsChanged =
                      JSON.stringify(intervalConfig) !==
                      JSON.stringify(savedPreferences?.intervals);
                    onStart({
                      ...config,
                      intervals: intervalConfig,
                      ...(intervalsChanged ? { segments: undefined } : {}),
                    });
                  } else {
                    onStart(config);
                  }
                }
              }}
              disabled={!!targetError}
            >
              {onTreadmill
                ? "Start on the treadmill"
                : `Start ${isPlannedSession ? sessionName : selected.name.toLowerCase()}`}
            </Button>
          );
        })()}
      </div>

      {/* Run-type chooser drawer. Replaces the in-CTA inline picker.
          Grouped Outdoor / Other rows; each shows icon + name +
          description + measurement chip + selected check. On the
          treadmill the first group is the treadmill's, and its rows
          drop the GPS chip: every type is run there with the
          distance typed in (Pgm8).
          'manual' is deliberately excluded — that activityType is
          set programmatically by the GPS-fallback "Track without
          GPS" path, never picked by the user. */}
      {/* Sprint 3 follow-up sweep: vaul boilerplate replaced with
          BottomSheet primitive. Title rendered inside children
          because the header uses a bespoke border-b border-border/40
          and pb-3 spacing that the primitive's standard
          border-border/30 header doesn't match. hideHeader keeps the
          drag handle / sr-only Drawer.Title for aria-labelledby. */}
      <BottomSheet
        open={showChooser}
        onOpenChange={setShowChooser}
        title="Choose run type"
        description="Pick how you want to record this run."
        hideHeader
      >
        {/* Header is shrink-0 with a faint bottom border so the
                visual transition between fixed header and scrolling
                content is explicit. The pb-3 below the title plus
                the scroll container's pt-3 keeps the first row's
                section header ("Outdoor") clear of the title — the
                pre-fix screenshot showed Free Run clipping under
                the title on small viewports. */}
        <div className="px-5 pt-3 pb-3 shrink-0 border-b border-border/40">
          <div
            className="mx-auto w-10 h-1 rounded-full sheet-handle mb-3"
            aria-hidden="true"
          />
          <h2 className="text-lg font-bold text-foreground">Choose run type</h2>
        </div>
        <div className="flex-1 overflow-y-auto px-3 pt-3 pb-6 space-y-4">
          {(["outdoor", "other"] as const).map((group) => {
            const items = ACTIVITY_TYPES.filter((a) => a.group === group);
            // "Other" held the guided run alone until Trim1 call 8.
            if (items.length === 0) return null;
            return (
              <div key={group} className="space-y-2">
                <SectionLabel className="px-2">
                  {group === "outdoor"
                    ? onTreadmill
                      ? "Treadmill"
                      : "Outdoor"
                    : "Other"}
                </SectionLabel>
                {items.map((at) => {
                  const IC = ICON_MAP[at.icon];
                  const isActive = config.activityType === at.type;
                  return (
                    <button
                      type="button"
                      key={at.type}
                      aria-pressed={isActive}
                      onClick={() => {
                        haptic("light");
                        // H12: another type leaves the plan's steps behind.
                        setConfig((prev) =>
                          configForChosenType(
                            prev,
                            at.type,
                            paceTable,
                            heatAccepted && heat?.prefill
                              ? heat.prefill
                              : savedPreferences
                          )
                        );
                        setShowChooser(false);
                      }}
                      className={cn(
                        "w-full flex items-center gap-3 rounded-xl border bg-card p-3 text-left surface-flat motion-safe:transition-[transform,border-color] motion-safe:active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary",
                        isActive
                          ? "border-primary ring-1 ring-primary"
                          : "border-border/50 dark:border-transparent"
                      )}
                    >
                      {IC && (
                        <IC
                          className={`size-5 shrink-0 ${isActive ? "text-running" : "text-muted-foreground"}`}
                          aria-hidden="true"
                        />
                      )}
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2">
                          <p className="text-sm font-bold text-foreground">
                            {at.name}
                          </p>
                          {!(onTreadmill && at.group === "outdoor") && (
                            <span className="text-xs text-muted-foreground shrink-0">
                              {at.chooserChip}
                            </span>
                          )}
                        </div>
                        <p className="text-xs text-muted-foreground mt-0.5">
                          {at.chooserDescription}
                        </p>
                        {(() => {
                          const pace = chooserPaceFor(at.type);
                          return pace ? (
                            <p className="text-xs font-mono tabular-nums text-running-strong mt-0.5">
                              {pace}
                            </p>
                          ) : null;
                        })()}
                      </div>
                      {isActive && (
                        <Check
                          className="size-4 shrink-0 text-running"
                          aria-label="Selected"
                        />
                      )}
                    </button>
                  );
                })}
              </div>
            );
          })}
        </div>
      </BottomSheet>
    </div>
  );
}

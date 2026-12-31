/**
 * runConfigDefaults — the single source of truth for "a run config, and
 * how to build one from a type/template".
 *
 * Extracted from RunSetupModal (2026-07, run fast-launch arc) so three
 * surfaces share ONE config-from-type derivation instead of re-deriving it:
 *   - RunSetupModal   (the full form — imports these, re-exports RunConfig)
 *   - RunLaunchCard   (planned one-tap launch)
 *   - RunTilePicker   (freeform one-tap tiles)
 *
 * Everything here is PURE (no React, no hooks, no Firestore) so the
 * builders are unit-testable in isolation. The "tested copy is the running
 * copy" rule: RunSetupModal's Start and the two fast surfaces all produce a
 * config through the SAME functions, so they can't drift.
 */

import type { ActivityType, RunPlace } from "@/types/run";
import type { GuidedRunWorkout } from "@/lib/guidedRun";
import type { CoachedRun } from "@/lib/coachedRun";
import type { SessionSegment } from "@/lib/runSegments";
import {
  freeformPlanMetadata,
  type RunPlanMetadata,
} from "@/lib/runPlanMetadata";
import { resolveSessionPaces, type PaceTable } from "@/lib/runPaces";
import { segmentsFromEasy } from "@/lib/runSegments";
import type { HeatAdjustment, RunStartWeather } from "@/lib/heatAdjustment";
import { sessionPaceDisplay } from "@/lib/runLabels";
import type { DistanceUnit } from "@/lib/distanceUnits";
import { isVolumeEligible } from "@/lib/runStatsEligibility";
import { isTreadmillRun } from "@/lib/runGuards";

/** The four one-tap direct-launch types, in tile display order. Everything
 *  else (intervals / race / route, and any run on the treadmill)
 *  needs config and lives behind "More options" → the full modal. Owned
 *  here (not in RunTilePicker) so the repeat-last resolver below and the
 *  tile grid can't drift on what counts as directly launchable. */
export const DIRECT_LAUNCH_TYPES: ActivityType[] = [
  "easy",
  "tempo",
  "long",
  "freerun",
];

/**
 * RUN-04 (RunFast1 deferred follow-up, un-deferred 2026-07-10): the repeat
 * chip's decision rule. Returns the type to offer as "Repeat <type>" when the
 * TWO most recent volume-eligible runs share the same DIRECT-launch type —
 * a recurring habit signal, not a one-off. Anything else (mixed types, fewer
 * than two eligible runs, or a structured type like intervals/race
 * that needs the modal) returns null and the picker renders exactly as
 * before. So does a run on the treadmill: a tile starts an outdoor run, and
 * a treadmill habit repeated by one would set off with the GPS (Pgm8 keeps
 * a treadmill run's own type, an easy run's "easy"). Pure — callers pass
 * runs newest-first.
 */
export function resolveRepeatType(
  runs: Array<{
    activityType?: string;
    place?: RunPlace | string | null;
    distance?: number;
    duration?: number;
    isInvalid?: boolean;
    savedAnyway?: boolean;
  }>
): ActivityType | null {
  const eligible = runs.filter((r) => isVolumeEligible(r));
  if (eligible.length < 2) return null;
  if (isTreadmillRun(eligible[0]) || isTreadmillRun(eligible[1])) return null;
  const type = eligible[0].activityType;
  if (!type || eligible[1].activityType !== type) return null;
  return (DIRECT_LAUNCH_TYPES as string[]).includes(type)
    ? (type as ActivityType)
    : null;
}

export interface RunConfig {
  /** The session: the plan's type for a planned run, or the one picked. */
  activityType: ActivityType;
  /**
   * Where the run is done, when not outdoors on the GPS: "treadmill", set
   * by the setup's "On a treadmill" switch (Pgm8). Absent outdoors. It
   * never changes `activityType`, so a planned run on the treadmill is
   * still the planned run; it runs as TreadmillMode, with no GPS and the
   * distance typed in at the end.
   */
  place?: RunPlace;
  autoPause: boolean;
  audioCues: boolean;
  audioCueFrequency: "every_km" | "every_500m" | "every_5min" | "off";
  paceAlerts: boolean;
  voiceRate: number;
  displayStats: (
    "pace" | "distance" | "time" | "calories" | "elevation" | "avgPace"
  )[];
  /**
   * Activity target. `value`'s unit depends on `type` — single
   * canonical contract used by every layer that touches a target:
   *
   *   - "distance": metres            (e.g. 10000 = 10km)
   *   - "time":     seconds           (e.g. 1800  = 30min)
   *   - "pace":     seconds/kilometre (e.g. 270   = 4:30/km)
   *   - "none":     value omitted
   *
   * Bridge layers (e.g. templateToPrefill in `src/lib/runPlanMetadata.ts`)
   * MUST convert their inputs to metres / seconds / s-per-km BEFORE
   * assigning to target.value. Audio-cue consumers in `src/pages/Run.tsx`
   * read target.value as the unit above with no further conversion.
   */
  target: {
    type: "none" | "distance" | "time" | "pace";
    value?: number;
  };
  intervals?: {
    reps: number;
    workDistance?: number;
    workDuration?: number;
    workPace?: number;
    restDuration: number;
    warmupDuration?: number;
    cooldownDuration?: number;
  };
  guidedWorkout?: GuidedRunWorkout;
  /** The guided run talking over this one (`coachedRun.ts`), by its id. It
   *  is a voice, not a type: the run is recorded and saved as its
   *  `activityType`. */
  coachedRun?: string;
  /** STRUCT-SESS-01: canonical session structure (runSegments.ts) — set by
   *  the plan prefill for intervals/tempo/strides sessions; drives the
   *  pre-run structure preview. The in-run players adopt it in the
   *  follow-up slice. */
  segments?: SessionSegment[];
  shoeId?: string;
  /**
   * The weather at the start was hot (`isHotDay`, heatAdjustment.ts), so
   * the summary never judges the run slow (`plannedRunVerdict`). Absent on
   * any other day, and when the weather could not be read.
   */
  hotDay?: boolean;
  /** F3: the first hard session back from three weeks off (`firstHardBack`),
   *  set with no pace: the run shows no band, and its pace is not judged. */
  byFeel?: boolean;
  /**
   * Eng3 call 4: the air temperature and dew point the run started in
   * (`runStartWeather`), so a time trial run on a hot day sets first paces
   * with the heat model's slowdown taken off. Absent when the weather could
   * not be read, and on runs saved before it was kept.
   */
  startWeather?: RunStartWeather;
  /**
   * The runner adjusted this run for heat before starting it (offered,
   * never applied by itself): its paces were set from the eased table, the
   * run screen eases its bands and easy limit the same way, and a
   * heart-rate ceiling, when it has one, governs while beats arrive. This
   * run's alone: the plan and the stored paces are untouched.
   */
  heatAdjustment?: HeatAdjustment;
  /**
   * Plan-adherence metadata block, Phase B1. Snapshot of the programme
   * context active at Start; persisted to the run doc. Always present
   * (freeform runs get the freeform default shape). See
   * `src/lib/runPlanMetadata.ts` for field semantics.
   */
  planMetadata: RunPlanMetadata;
}

export const DEFAULT_CONFIG: RunConfig = {
  activityType: "easy",
  autoPause: true,
  audioCues: true,
  audioCueFrequency: "every_km",
  paceAlerts: true,
  voiceRate: 0.9,
  displayStats: ["pace", "distance", "time", "calories"],
  target: { type: "none" },
  // Freeform default — Run.tsx overrides this via savedPreferences when
  // programme prefill applies. See computePlanMetadata.
  planMetadata: freeformPlanMetadata("freeform"),
};

/** Fallback interval shape when no config-level intervals exist yet.
 *  Mirrors the pre-extraction `intervalConfig` default in RunSetupModal. */
export const DEFAULT_INTERVAL_CONFIG: NonNullable<RunConfig["intervals"]> = {
  reps: 5,
  workDistance: 1000,
  restDuration: 90,
};

/* Run-type registry. `name` is the long-form label used by the selected-run
   card, the chooser, and the Start CTA. `cardChip` / `chooserChip` carry the
   measurement source outdoors (on the treadmill the setup shows its own);
   `group` drives the chooser's Outdoor / Other split.
   `'manual'` is deliberately absent — that activityType is set
   programmatically by the GPS-fallback "Track without GPS" path. `'guided'`
   is absent too: its three fixed workouts left the setup in Trim1 call 8,
   and the type stays in `ActivityType` for runs already saved. So is the
   treadmill: it is where a run is done, the setup's "On a treadmill"
   switch, not a type (Pgm8). */
export type ActivityTypeOption = {
  type: ActivityType;
  label: string;
  name: string;
  icon: string;
  cardDescription: string;
  cardChip: string;
  chooserDescription: string;
  chooserChip: string;
  group: "outdoor" | "other";
};

export const ACTIVITY_TYPES: ActivityTypeOption[] = [
  {
    type: "freerun",
    label: "Free",
    name: "Free run",
    icon: "person-standing",
    cardDescription: "Run at your own pace",
    cardChip: "Outdoor GPS",
    chooserDescription: "Run at your own pace",
    chooserChip: "GPS",
    group: "outdoor",
  },
  {
    type: "easy",
    label: "Easy",
    name: "Easy run",
    icon: "person-standing",
    cardDescription: "Conversational pace",
    cardChip: "Outdoor GPS",
    chooserDescription: "Conversational pace",
    chooserChip: "GPS",
    group: "outdoor",
  },
  {
    type: "tempo",
    label: "Tempo",
    name: "Tempo run",
    icon: "zap",
    cardDescription: "Sustained effort",
    cardChip: "Outdoor GPS",
    chooserDescription: "Sustained effort",
    chooserChip: "GPS",
    group: "outdoor",
  },
  {
    type: "intervals",
    label: "Intervals",
    name: "Intervals",
    icon: "refresh-cw",
    cardDescription: "Repeats + rest",
    cardChip: "Outdoor GPS",
    chooserDescription: "Repeats + rest",
    chooserChip: "GPS",
    group: "outdoor",
  },
  {
    type: "long",
    label: "Long",
    name: "Long run",
    icon: "route",
    cardDescription: "Distance-focused",
    cardChip: "Outdoor GPS",
    chooserDescription: "Distance-focused",
    chooserChip: "GPS",
    group: "outdoor",
  },
  {
    type: "race",
    label: "Race",
    name: "Race",
    icon: "flag",
    cardDescription: "Race effort",
    cardChip: "Outdoor GPS",
    chooserDescription: "Race effort",
    chooserChip: "GPS",
    group: "outdoor",
  },
];

/**
 * Adaptive Paces — a config patch to personalize a chosen run type from the
 * user's pace table. Tempo → a threshold target pace; Intervals → an interval
 * work pace seeded into the interval config. Other types keep default
 * behaviour. Returns just the activityType when there's no benchmark.
 *
 * Pure version of RunSetupModal's former closure (which read
 * `config.intervals ?? intervalConfig`); `baseIntervals` is that value,
 * defaulting to DEFAULT_INTERVAL_CONFIG.
 */
export function pacePatchForType(
  type: ActivityType,
  paceTable: PaceTable | null,
  baseIntervals: NonNullable<RunConfig["intervals"]> = DEFAULT_INTERVAL_CONFIG
): Partial<RunConfig> {
  if (!paceTable) return { activityType: type };
  if (type === "tempo") {
    const { targetPace } = resolveSessionPaces("tempo", paceTable);
    return targetPace
      ? { activityType: type, target: { type: "pace", value: targetPace } }
      : { activityType: type };
  }
  if (type === "intervals") {
    const { workPace } = resolveSessionPaces("intervals", paceTable);
    return workPace
      ? { activityType: type, intervals: { ...baseIntervals, workPace } }
      : { activityType: type };
  }
  return { activityType: type };
}

/**
 * The run being set up once a type is picked in the run chooser. The plan's
 * session is the run only while the run is its type: picked as another
 * type, the run drops the session's steps, which the run screen plays and
 * saves as the run's work (`workPortion`), and takes the type's own set-up
 * (`pacePatchForType`); picking the session's type again gives the session
 * back (`session`, the plan's prefill). Kept under another type, a
 * time-trial day switched to Easy played and saved the 5 km trial step,
 * which was read as an all-out 5K (engine audit, 1 December 2026, H12).
 * The type the run already has is set up again as before. A guided run
 * belongs to the type it was picked with, and goes with it.
 */
export function configForChosenType(
  config: RunConfig,
  type: ActivityType,
  paceTable: PaceTable | null,
  session: Partial<RunConfig> | null | undefined
): RunConfig {
  const patch = () =>
    pacePatchForType(
      type,
      paceTable,
      config.intervals ?? DEFAULT_INTERVAL_CONFIG
    );
  if (type === config.activityType) return { ...config, ...patch() };
  if (session && type === session.activityType)
    return {
      ...withoutCoachedRun(config),
      activityType: type,
      target: session.target ?? DEFAULT_CONFIG.target,
      intervals: session.intervals,
      segments: session.segments,
    };
  const { segments: _steps, ...rest } = withoutCoachedRun(config);
  return { ...rest, ...patch() };
}

/**
 * The run being set up once a guided run is picked: its type and its length,
 * and none of a session's own shape, as with a type picked in the chooser.
 * Voice cues come on, since it is nothing without them.
 */
export function configForCoachedRun(
  config: RunConfig,
  run: CoachedRun
): RunConfig {
  const {
    intervals: _intervals,
    segments: _segments,
    guidedWorkout: _guided,
    heatAdjustment: _heat,
    ...rest
  } = config;
  return {
    ...rest,
    activityType: run.type,
    target: { type: "time", value: run.minutes * 60 },
    audioCues: true,
    coachedRun: run.id,
  };
}

/** The same run with nobody talking over it. */
export function withoutCoachedRun(config: RunConfig): RunConfig {
  const { coachedRun: _coached, ...rest } = config;
  return rest;
}

/**
 * Adaptive Paces — the personalized pace BAND string for a chooser/tile row
 * (Runna's "range up front"). Null for types with no personal pace
 * (freerun / race / guided) or when there's no benchmark.
 */
export function chooserPaceFor(
  type: ActivityType,
  paceTable: PaceTable | null,
  unit: DistanceUnit
): string | null {
  if (!paceTable) return null;
  if (
    type !== "easy" &&
    type !== "tempo" &&
    type !== "intervals" &&
    type !== "long"
  ) {
    return null;
  }
  return sessionPaceDisplay(resolveSessionPaces(type, paceTable), unit);
}

/**
 * Build the RunConfig for a planned one-tap launch (RunLaunchCard).
 * Mirrors RunSetupModal's savedPreferences composition VERBATIM so a launch
 * produces a config identical to opening the modal and tapping Start with
 * nothing changed. `handleStart` finalises planMetadata downstream.
 */
export function buildLaunchConfig(
  planDecision: { prefill: Partial<RunConfig>; metadata: RunPlanMetadata },
  audioCuesEnabled: boolean,
  shoeId?: string | null
): RunConfig {
  return {
    ...DEFAULT_CONFIG,
    autoPause: true,
    audioCues: audioCuesEnabled,
    ...planDecision.prefill,
    planMetadata: planDecision.metadata,
    ...(shoeId ? { shoeId } : {}),
  };
}

/**
 * Build the RunConfig for a freeform one-tap tile (RunTilePicker). Same
 * composition, but the type-specific patch comes from pacePatchForType
 * instead of a programme prefill. `planMetadata` is whatever Run.tsx
 * resolved (freeform / rest_day / completed_day shape).
 */
export function buildTileConfig(
  type: ActivityType,
  paceTable: PaceTable | null,
  planMetadata: RunPlanMetadata,
  audioCuesEnabled: boolean,
  shoeId?: string | null
): RunConfig {
  return {
    ...DEFAULT_CONFIG,
    autoPause: true,
    audioCues: audioCuesEnabled,
    ...pacePatchForType(type, paceTable),
    planMetadata,
    ...(shoeId ? { shoeId } : {}),
  };
}

/**
 * A long run's swap on a hot day: the same long run with its race-pace
 * finish or blocks taken off, all of it easy running, as a plain long run
 * of that distance is set up (its distance target, no steps).
 */
export function heatLongSwapConfig(config: RunConfig): RunConfig {
  const { segments: _segments, ...rest } = config;
  return rest;
}

/**
 * A plan prefill with no pace in it, for a run adjusted to effort only on
 * an extreme day: no pace target, no work pace, and steps that pin none.
 * Distance, time and the steps themselves stay.
 */
export function withoutPaceTargets(
  prefill: Partial<RunConfig>
): Partial<RunConfig> {
  const out: Partial<RunConfig> = { ...prefill };
  if (out.target?.type === "pace") out.target = { type: "none" };
  if (out.intervals) {
    const { workPace: _workPace, ...intervals } = out.intervals;
    out.intervals = intervals;
  }
  if (out.segments) {
    out.segments = out.segments.map((segment) => {
      const {
        paceTarget: _paceTarget,
        pacePinned: _pacePinned,
        ...rest
      } = segment;
      return rest;
    });
  }
  return out;
}

/**
 * A hot day's swap (heatAdjustment.ts): the run being set up as
 * an easy run of `minutes`, as a planned easy run of that length is set up
 * (a timed target and its one easy step). Everything about where and how
 * it is recorded stays (shoe, place, voice cues, the plan's snapshot, which
 * `handleStart` finalises against the easy type), and the session's own
 * shape goes: its intervals, its steps, a guided workout.
 */
export function heatSwapConfig(config: RunConfig, minutes: number): RunConfig {
  const whole = Math.max(1, Math.round(minutes));
  const {
    intervals: _intervals,
    segments: _segments,
    guidedWorkout: _guided,
    byFeel: _byFeel,
    ...rest
  } = withoutCoachedRun(config);
  return {
    ...rest,
    activityType: "easy",
    target: { type: "time", value: whole * 60 },
    segments: segmentsFromEasy(whole),
  };
}

import {
  climbFromDone,
  doneRungOf,
  fitWeekToRunningBaseline,
  readyForOneFaster,
  isRunningBaseline,
  runningClimb,
  easyRunWithin,
  timedLongRun,
  withinLongestRun,
  type RunningBaseline,
} from "@/features/program/runningBaseline";
import { statedPaceSPerKm } from "@/lib/sizingPace";
/* ─────────────────────────────────────────────
   Run Day Scheduler
   Auto-distributes run types across the week,
   or generates a periodized race-prep plan.
   ───────────────────────────────────────────── */

import {
  addLocalDays,
  dateForDayOfWeek,
  generateScheduledRunId,
  localDateString,
  localWeekKey,
  parseLocalDate,
  startOfLocalWeek,
  weekPosition,
  wholeWeeksBetween,
} from "@/lib/dateHelpers";
import type { ScheduleDay } from "@/lib/scheduleUtils";
import {
  BACK_TO_BACK_MINUTES,
  backToBackId,
  BASE_LIGHT_TEMPLATE_IDS,
  DESCENT_BASE_LIGHT_TEMPLATE_IDS,
  isLongRunTemplate,
  racePaceLongTemplateId,
  RUN_TEMPLATES,
  TIME_ON_FEET_LONG_MINUTES,
  timeOnFeetLongId,
} from "@/lib/workoutTemplates";
import { buildTempoAtRacePace } from "@/lib/racePace";
import {
  breaksInRuns,
  trialWaits,
  comingBackOn,
  hasSavedRuns,
  LONGEST_RECENT_RUN_DAYS,
  recentPace,
  recentRunning,
  type ComingBack,
  type DatedRun,
  type LayoffClass,
} from "./layoffDetection";
import type {
  RaceBlockInputs,
  RaceDistance,
  RunPlan,
  ScheduledRunDay,
} from "./programTypes";
import { HARD_RUN_TYPES } from "./programTypes";
import {
  fillToOwnWeek,
  midweekLongFirst,
  ownWeekMinutes,
  type OwnWeekMinutes,
} from "./ownWeekFill";
import {
  heldToKeepFit,
  KEEP_FIT_LIGHTER,
  keepFitLongRungs,
  keepFitTopMinutes,
} from "./keepFitHold";
import { onReturn, returnWeekOf, type RunSizing } from "./returnWeek";
import {
  easyWeeksIn,
  isEasyWeekAfter,
  easyUntil,
  isStepUpWeek,
  type RaceBehind,
} from "./recoveryRace";
import {
  keptBeginnerQualityWeek,
  newRunnerHoldsLongRun,
  newRunnerLongRuns,
  newRunnerLongRungCap,
  newRunnerTemplate,
  withBuildStart,
  runWalkProgressFor,
} from "./newRunner";
import { starterRunSlots, starterTemplateId } from "./starterPlan";
import {
  backToBackDayOf,
  chooseQualityRunSlots,
  clearOf,
  easyDaysInFillOrder,
  pickLongRunSlot,
} from "./runPlacement";
import {
  fitRunToTimeLimit,
  plannedRunMinutes,
  type RunTimeLimits,
} from "./runTimeLimits";
import {
  holdsTimeTrials,
  trialWithin,
  ranFasterSessionLately,
  readyForShortRunway,
  sessionDoseFor,
  weekMinutesOf,
  type RunningLoad,
  type SessionDose,
} from "./sessionDose";
import { buildingRunner } from "./buildingFaster";
import { racedUntil } from "./usualRunning";
import {
  raceBaseRolling,
  ROLLING_GOAL_DISTANCE,
  ROLLING_SPECS,
  ROLLING_WEEKS_PER_EASY_TIER,
  type RollingGoal,
  type RollingQuality,
  type RollingSpec,
} from "./rollingPlan";

// Re-export so existing imports of these types from runScheduler keep
// working. The single source of truth lives in programTypes (P0-A spec v7).
export type { RunPlan, ScheduledRunDay };

/* ─────────────────────────────────────────────
   Race Prep Plan Generator
   ───────────────────────────────────────────── */

import {
  climbEffortFactor,
  getPhaseForWeek,
  getRaceFloorWeeks,
  isDescentHeavy,
  isRampStepBack,
  isRollingStepBack,
  isRunStepBackWeek,
  isTrailRace,
  isUltraDistance,
  lastRampWeekOf,
  RACE_CONFIGS,
  raceBlockStart,
  raceCalendarWeeks,
  sizesLongRunsInTime,
  startsPartway,
  TAPER_WEEKS_BY_DISTANCE,
  trainingWeeksOf,
  racePaceLongWeeks,
} from "./runPlanTiming";
export {
  clampPlanWeek,
  classifyRaceTiming,
  getPhaseForWeek,
  getRaceFloorWeeks,
  getRaceMinWeeks,
  getRacePhaseLabel,
  isCurrentWeekInRaceWindDown,
  isCurrentWeekInTaper,
  raceTrainingWeeks,
  TAPER_WEEKS_BY_DISTANCE,
} from "./runPlanTiming";
export type { RaceTiming } from "./runPlanTiming";

/* ═══════════════════════════════════════════════════════════════
   P0-3 · v2 SCHEDULER API · spec v7
   ═══════════════════════════════════════════════════════════════

   The V2 functions below take `weekSchedule` directly (instead of
   deriving lift days from a count + cap) and emit ScheduledRunDay
   in v2 shape (id / date / weekKey / status native — no
   post-processing bridge in planBuilder).

   Key changes from V1:
   - Accept the weekSchedule the caller already has (single source
     of truth — same array Home/Programme render against).
   - Run-eligible slots = days with type "run" or "both". No more
     `7 - liftDayCount` cap that previously prevented hybrid users
     from having scheduled runs on lift days.
   - Stress-aware long-run placement: prefer non-Both slots so the
     hardest run isn't accidentally paired with a lift day. If only
     Both slots are available, accept the pairing (UI can flag it).
   - Native v2 ScheduledRunDay output: id / date / weekKey / status
     populated at construction time, not bolted on after.
   - Compressed-plan rules in race-prep mode: cap hard runs / softer
     long-run progression / skip intervals when below race-distance
     minimum weeks. Honest "compressed" labelling.

   V1 functions stay for back-compat with useProgram.ts callers.
   Migration to V2 happens in P0-5 (onboarding) + Configure Plan. */

/** Build a runDay in v2 shape directly. */
function buildRunDayV2(args: {
  dayIndex: number;
  templateId: string;
  type: string;
  weekStart: Date;
}): ScheduledRunDay {
  const weekKey = localWeekKey(args.weekStart);
  // A `dayIndex` is a getDay() weekday (0 = Sunday), NOT an offset from
  // the week's first day; the two only coincide under a Sunday anchor.
  // Adding it straight onto `weekStart` put a Wednesday run on Thursday
  // the moment the week began on Monday, and a Sunday run six days late.
  // `dateForDayOfWeek` applies the anchor offset, and derives from the
  // normalised key rather than the raw `weekStart`, so a caller handing
  // in a mid-week date still lands every run on its own weekday.
  const date = dateForDayOfWeek(weekKey, args.dayIndex);
  return {
    id: generateScheduledRunId(
      { dayIndex: args.dayIndex, templateId: args.templateId },
      weekKey
    ),
    weekKey,
    date,
    dayIndex: args.dayIndex,
    templateId: args.templateId,
    type: args.type,
    completed: false,
    status: "planned",
  };
}

/* ─────────────────────────────────────────────
   Pgm6 · Run-plan tuning knobs (locked 2026-07-04)
   ───────────────────────────────────────────── */

/** Long-run size preset — the "volume" knob. Deliberately NOT weekly
 *  frequency (that's already the user's weekSchedule; duplicating it
 *  here would create a second source of truth). */
export type RunVolumePreset = "lighter" | "standard" | "bigger";

/** Quality-work preset — the "difficulty" knob. Controls how much
 *  tempo/interval work a week carries, never the pace targets (paces
 *  stay VDOT-derived in runPaces). B8: each is a step in faster sessions a
 *  week from Standard, whose block holds two for a regular runner on five
 *  days or more and one for anyone else. Gentler holds one where Standard
 *  holds two and one every other week where it holds one, on the ladders'
 *  first rung, with no all-out time trial and two days between it and the
 *  long run where the days allow. Harder holds two where Standard holds
 *  one, on four days or more, and where Standard holds two, each is a rung
 *  larger. The steps are Tropos heuristics; `tuningEffect.ts` says which of
 *  them change a person's own plan. */
export type RunDifficultyPreset = "gentler" | "standard" | "harder";

export interface RunTuning {
  volume: RunVolumePreset;
  difficulty: RunDifficultyPreset;
}

/** `standard`/`standard` is pinned by tests to be byte-identical to
 *  the pre-Pgm6 scheduler output — absent knobs change nothing. */
export const DEFAULT_RUN_TUNING: RunTuning = {
  volume: "standard",
  difficulty: "standard",
};

/** Resolve the profile's persisted knobs (missing/foreign → standard —
 *  lazy default, no migration). Single place every regen site derives
 *  tuning from, so the read can't drift across the eight call sites. */
export function runTuningFromProfile(profile: {
  runVolume?: string;
  runDifficulty?: string;
}): RunTuning {
  const volume: RunVolumePreset =
    profile.runVolume === "lighter" || profile.runVolume === "bigger"
      ? profile.runVolume
      : "standard";
  const difficulty: RunDifficultyPreset =
    profile.runDifficulty === "gentler" || profile.runDifficulty === "harder"
      ? profile.runDifficulty
      : "standard";
  return { volume, difficulty };
}

/**
 * The long-run tiers available to the scheduler, ascending.
 *
 * Kept as a local ladder rather than derived from RUN_TEMPLATES so the
 * scheduler's choice is explicit and ordered; `minutes` mirrors each
 * template's `estimatedDuration` and both are pinned against the registry by
 * `longRunProgression.test.ts`.
 *
 * The bottom of the ladder matters as much as the top. A ladder starting at
 * 10 km made every 5K and 10K plan flat — their whole base→peak span
 * (4→8 km and 6→12 km) sat at or below the first rung, so a 10K trainee got
 * the identical week 27 times. Measured, not inferred.
 */
export const LONG_RUN_TIERS: ReadonlyArray<{
  id: string;
  km: number;
  minutes: number;
}> = [
  { id: "long_6k", km: 6, minutes: 35 },
  { id: "long_8k", km: 8, minutes: 45 },
  { id: "long_10k", km: 10, minutes: 55 },
  { id: "long_12k", km: 12, minutes: 65 },
  // Run24 (6), deep dive D2: a rung every 2 km, so one rung a week
  // (Run23) is a step of 2 km. `long_15k` and `long_25k` stay in the
  // registry for the plans that hold them; the ladder no longer climbs
  // through them.
  { id: "long_14k", km: 14, minutes: 75 },
  { id: "long_16k", km: 16, minutes: 85 },
  { id: "long_18k", km: 18, minutes: 100 },
  { id: "long_20k", km: 20, minutes: 110 },
  { id: "long_22k", km: 22, minutes: 120 },
  { id: "long_24k", km: 24, minutes: 135 },
  { id: "long_26k", km: 26, minutes: 145 },
  { id: "long_28k", km: 28, minutes: 160 },
  { id: "long_30k", km: 30, minutes: 170 },
  // Run24 (1): the marathon's longest, under its own ceiling.
  { id: "long_32k", km: 32, minutes: 180 },
];

/**
 * Daniels caps a long run at 30% of weekly mileage below 64 km a week, and
 * from 64 km a week at the lesser of 25% or 150 minutes. This is the time
 * half of that rule, applied at every volume: the half a scheduler can
 * enforce without knowing the athlete's weekly mileage, and what stops the
 * marathon ramp handing a 4-day-a-week runner a 170-minute session. Below
 * 64 km a week the 150 minutes is Tropos's extension of the rule, not
 * Daniels'.
 *
 * `long_30k` therefore stays in the registry — a user can pick it in the day
 * sheet — but the scheduler never prescribes it. That exclusion is asserted,
 * so raising this cap is a decision someone has to make deliberately.
 *
 * The share half of Daniels' rule is NOT enforced here, and it is worth being
 * honest about why. (The previous version of this note said "~48% of a 4-run
 * week" — measured, that was the FIVE-day figure; four days peaked at 55%.)
 * The medium-long run (RUN-EV-11, see MEDIUM_LONG_PEAK_MINUTES) now raises
 * the midweek denominator, which brings a marathon 4-day peak to ~50% and
 * 5-day to ~44% — better, still over the textbook 25-30%. The remaining gap
 * is a property of running three-to-four times a week, not of this ladder —
 * closing it fully needs more run days, which is the user's `weekSchedule`
 * to give, not the scheduler's to invent. Hansons makes exactly this
 * argument for its own ~26 km cap.
 *
 * RUN-EV-06 (owner decision 2026-08-09): this ceiling, the 6 km lowest
 * long-run tier, and the re-entry 5K behavior are RETAINED as **Tropos
 * heuristics** — sensible defaults the product chose, not source-derived
 * safety rules and not safety guarantees. The Daniels citation above
 * covers the 150-minute half only; the ladder rungs and floors are ours.
 * Any surface explaining these to users must present them as the plan's
 * defaults, never as a medical or safety claim.
 */
export const LONG_RUN_MAX_MINUTES = 150;

/**
 * Run24 (1), deep dive D1: the marathon's long run may take up to three
 * hours, to the ladder's 32 km, so a 5-hour marathoner was not held to
 * 15 km and a first-timer to 20. 5K to half keep `LONG_RUN_MAX_MINUTES`.
 * A Tropos heuristic, in RUN-EV-06's register like the 150.
 */
export const MARATHON_LONG_RUN_MAX_MINUTES = 180;

/**
 * The long run's ceiling for a plan (Run24 (1)): the minutes it may take,
 * measured at a pace, and a rung it never drops below. Absent fields read
 * as the 150 minutes at the caller's confirmed easy pace, with no floor.
 */
export interface LongRunCeiling {
  /** The pace the minutes are measured at; absent, the caller's easy pace. */
  paceSPerKm?: number | null;
  maxMinutes: number;
  /** The longest long run the runner has already run, km: a rung at or
   *  under it stays schedulable whatever the minutes say, so a benchmark
   *  accepted mid-block never lowers the plan below it. */
  floorKm?: number;
}

/**
 * One rung of a long-run ladder: its id, its size (km on the distance
 * ladder, minutes on the time ladder) and its nominal minutes.
 */
interface LongTier {
  id: string;
  size: number;
  minutes: number;
}

/**
 * A long-run ladder (Run26 (2)): the distance ladder (`LONG_RUN_TIERS`), or
 * the time on feet an ultra's or a trail race's long runs are sized in
 * (`TIME_ON_FEET_LONG_MINUTES`). The ramp, Run23's climb, the ceiling and
 * Run22's taper shares work the same on either, in its own size: a time
 * rung takes its minutes at any pace.
 */
interface LongLadder {
  tiers: readonly LongTier[];
  inTime: boolean;
}

const KM_LADDER: LongLadder = {
  tiers: LONG_RUN_TIERS.map((t) => ({
    id: t.id,
    size: t.km,
    minutes: t.minutes,
  })),
  inTime: false,
};

/** A3: a new runner's ladder at the pace their plan is sized at
 *  (`newRunnerLongRuns`), for a race of `distance` or a plan's own. */
const newRunnerLadder = (
  paceSPerKm: number | null,
  distance: string | null
): LongLadder => ({
  tiers: newRunnerLongRuns(LONG_RUN_TIERS, paceSPerKm, distance).map(
    ({ id, km, minutes }) => ({ id, size: km, minutes })
  ),
  inTime: false,
});

/** A row with another run in its place, of that run's own type: an easy rung
 *  of a new runner's ladder is an easy run. */
const withRun = (
  row: ScheduledRunDay,
  templateId: string
): ScheduledRunDay => ({
  ...row,
  templateId,
  type: templateTypeOf(templateId) ?? row.type,
});

const TIME_LADDER: LongLadder = {
  tiers: TIME_ON_FEET_LONG_MINUTES.map((minutes) => ({
    id: timeOnFeetLongId(minutes),
    size: minutes,
    minutes,
  })),
  inTime: true,
};

/**
 * Run26 (2): the longest an ultra's long run may take, by distance, the
 * time on feet the ramp is clamped to, as the marathon's 180 minutes are
 * (Run24 (1)). Three and a half hours for a 50K, four and a half for a 50
 * miler and five for a 100K: under the 50 miler's and the 100K's own long
 * runs in Powell (Relentless Forward Progress, 2011, ch. 2), as the peaks
 * are (`RACE_CONFIGS`). Tropos heuristics in RUN-EV-06's register.
 */
const ULTRA_LONG_RUN_MAX_MINUTES: Record<"50k" | "50mi" | "100k", number> = {
  "50k": 210,
  "50mi": 270,
  "100k": 300,
};

/**
 * Run26 (2): the pace a plan in time sizes its distances at when it knows
 * none of the runner's: the kilometre ladder's own, its 32 km in 180
 * minutes (`LONG_RUN_TIERS`).
 */
const NOMINAL_LONG_PACE_S_PER_KM = (180 * 60) / 32;

/**
 * Run26 (2): an ultra's back-to-back runs. Powell (Relentless Forward
 * Progress, 2011, ch. 2) runs "two or even three" in a season, three to six
 * weeks before the race, and warns that running much of the week on tired
 * legs invites injury; Pam Smith (UltraRunning, 2018) says to use them
 * sparingly, with recovery planned. So a plan holds them in its last build
 * weeks before the taper, never a step-back week: two for a 50K, three for
 * the longer two. The second run is 60% of the long run's time, at least
 * an hour. The counts and the share are Tropos heuristics; no trial tests
 * back-to-back runs.
 */
const BACK_TO_BACK_WEEKS: Record<"50k" | "50mi" | "100k", number> = {
  "50k": 2,
  "50mi": 3,
  "100k": 3,
};
const BACK_TO_BACK_SHARE = 0.6;

/** The back-to-back run of at most `minutes`, the shortest at the least. */
/**
 * Run26 (2)'s back-to-back run beside the long run the week holds. The
 * ramp sizes it at `BACK_TO_BACK_SHARE` of the long run it plans, and a fit
 * after it (a starting point's climb, the runs done, a time limit) can hold
 * the long run shorter and leave the Saturday run at the ramp's size: 90
 * minutes beside a 90-minute long run, the week up by more than half
 * (engine audit, 30 November 2026). It comes down with the long run, never
 * under its hour (`BACK_TO_BACK_MINUTES`), and never grows. A run done,
 * moved or chosen by the person stays as it is.
 */
function backToBackBesideLongRun(
  week: ScheduledRunDay[],
  minutesOf: (row: ScheduledRunDay) => number
): ScheduledRunDay[] {
  const isBackToBack = (row: ScheduledRunDay) =>
    isBackToBackRun(row.templateId);
  const long = week.find((row) => row.type === "long" && !isBackToBack(row));
  if (!long) return week;
  const cap = backToBackIdFor(BACK_TO_BACK_SHARE * minutesOf(long));
  const capMinutes = minutesOf({ ...long, templateId: cap });
  return week.map((row) =>
    isBackToBack(row) &&
    !row.completed &&
    !row.userOverride &&
    (!row.status || row.status === "planned") &&
    capMinutes < minutesOf(row)
      ? { ...row, templateId: cap }
      : row
  );
}

function backToBackIdFor(minutes: number): string {
  let chosen = BACK_TO_BACK_MINUTES[0];
  for (const m of BACK_TO_BACK_MINUTES) if (m <= minutes) chosen = m;
  return backToBackId(chosen);
}

/** Run26 (2): whether a run is an ultra's back-to-back run. */
function isBackToBackRun(templateId: string): boolean {
  return !!RUN_TEMPLATES.find((t) => t.id === templateId)?.config.backToBack;
}

/**
 * Easy runs are a ladder too, ramped on the same progress as the long run.
 *
 * Before this they were a fixed `easy_30` for every week of every plan, so
 * the ENTIRE weekly progression was carried by one session. Measured on a
 * 27-week marathon plan: weekly volume went 145 → 260 min while three of the
 * four runs never changed, putting 65% of peak volume in a single day. No
 * methodology programmes that; they raise weekly volume and keep the long run
 * a bounded fraction of it.
 */
const EASY_RUN_TIERS: ReadonlyArray<{ id: string; minutes: number }> = [
  { id: "easy_30", minutes: 30 },
  { id: "easy_40", minutes: 40 },
  { id: "easy_50", minutes: 50 },
  // Medium-long rungs (RUN-EV-11) — reachable only via the designated
  // medium-long slot below; ordinary easy runs still peak at 50.
  { id: "easy_60", minutes: 60 },
  { id: "easy_75", minutes: 75 },
  { id: "easy_90", minutes: 90 },
];
const EASY_BASE_MINUTES = 30;
/** Run24 (4): how often a build holds a time trial, inside the lock's 4 to
 *  6 weeks. A Tropos heuristic. */
const TRIAL_EVERY_WEEKS = 5;
/** Run24 (5), deep dive D5: the run days on which a regular runner's build
 *  holds a second quality session by default. */
const SECOND_QUALITY_RUN_DAYS = 5;
/** B8: the minutes a run of the runner's own week averages before Harder
 *  gives them larger sessions. A Tropos heuristic. */
const LARGER_SESSION_RUN_MINUTES = 40;
/** Run24 (2), deep dive D3: how far above a runner's own week the plan
 *  builds them, the middle of the lock's 20 to 30%. A Tropos heuristic. */
const OWN_PEAK_SHARE = 1.25;
/** Run24 (2): the longest ordinary easy run on five or more run days, and on
 *  fewer (`EASY_PEAK_MINUTES`). 70 minutes is the lock's; the ladder's rung
 *  under it is an hour. */
const OWN_EASY_CAP_MINUTES = 70;
const OWN_EASY_CAP_RUN_DAYS = 5;

/**
 * Run24 (2), deep dive D3: a runner's own week, where it is above the
 * plan's base. The block starts from it: the long run at the rung at or
 * under their longest run, the weekday runs at what the rest of their week
 * holds a run, and both climb to `OWN_PEAK_SHARE` of it, the long run inside
 * its ceiling, an easy run to `OWN_EASY_CAP_MINUTES` on five or more run
 * days. Without it the plan started everyone at its base and the starting
 * point could only shorten a run, so a runner on 60 km a week was given 34
 * to 40 km in week 1 and their usual week as the peak.
 */
export interface OwnWeek {
  /** The long run's first rung, km, or minutes in a plan sized in time on
   *  feet (Run26 (2), `LongLadder`). */
  longKm: number;
  /** A weekday easy run's minutes, at most the cap for the run days. */
  easyMinutes: number;
  /** What the easy runs climb to. */
  easyPeakMinutes: number;
}

/** What block inputs (`RaceBlockInputs`) were worked out from: the
 *  starting point's figures and the day it was confirmed, null with none. */
export function raceBlockStartingPoint(
  baseline: RunningBaseline | null | undefined
): string | null {
  return isRunningBaseline(baseline)
    ? `${baseline.weeklyMinutes}/${baseline.longestRunMinutes}/${baseline.confirmedAt}${baseline.longestRunKm === undefined ? "" : `/${baseline.longestRunKm}`}`
    : null;
}

/** Block inputs as stored, checked field by field: anything else reads as
 *  none kept. */
function isRaceBlockInputs(value: unknown): value is RaceBlockInputs {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const v = value as RaceBlockInputs;
  return (
    (v.startingPoint === null || typeof v.startingPoint === "string") &&
    (v.runsPaceSPerKm === null ||
      (typeof v.runsPaceSPerKm === "number" &&
        Number.isFinite(v.runsPaceSPerKm) &&
        v.runsPaceSPerKm > 0)) &&
    typeof v.heldLongKm === "number" &&
    Number.isFinite(v.heldLongKm) &&
    v.heldLongKm >= 0 &&
    (v.heldLongMinutes === undefined ||
      (typeof v.heldLongMinutes === "number" &&
        Number.isFinite(v.heldLongMinutes) &&
        v.heldLongMinutes >= 0)) &&
    (v.qualityFrom === undefined ||
      (typeof v.qualityFrom === "string" &&
        /^\d{4}-\d{2}-\d{2}$/.test(v.qualityFrom))) &&
    (v.readyShort === undefined || v.readyShort === true)
  );
}
/** Run24 (6): how far a base or build week's planned minutes may rise over
 *  the last week that was not a step-back. A Tropos heuristic. */
const WEEK_RISE_CAP = 1.15;
const EASY_VARIANT_SUFFIXES = ["_strides", "_pickups"] as const;
/** An easy run's tier and the variant it is (`_strides`, `_pickups`), if
 *  any. */
function easyVariantOf(id: string): { plain: string; suffix: string } {
  const suffix = EASY_VARIANT_SUFFIXES.find((end) => id.endsWith(end)) ?? "";
  return { plain: id.slice(0, id.length - suffix.length), suffix };
}

/** The easy tier a tier under `id`, its strides or pick-ups kept; null at
 *  the base 30, for a variant with no tier under it, or for a run that is
 *  not one of the ladder's easy runs. */
function easyTierBelow(id: string): string | null {
  // Run26 (2): a back-to-back run gives way a rung of its own at a time,
  // and at its shortest, an hour, has nothing under it.
  const backToBack = BACK_TO_BACK_MINUTES.findIndex(
    (m) => backToBackId(m) === id
  );
  if (backToBack >= 0)
    return backToBack > 0
      ? backToBackId(BACK_TO_BACK_MINUTES[backToBack - 1])
      : null;
  const { plain, suffix } = easyVariantOf(id);
  const at = EASY_RUN_TIERS.findIndex((tier) => tier.id === plain);
  if (at <= 0) return null;
  const below = EASY_RUN_TIERS[at - 1].id;
  if (suffix === "_strides") return stridesVariantOf(below);
  if (suffix === "_pickups") {
    const held = pickUpsVariantOf(below);
    return held === below ? null : held;
  }
  return below;
}
/** The easy runs a taper or race week falls back to (deep dive D13). */
const TAPER_FLOOR_IDS: ReadonlySet<string> = new Set([
  "easy_30",
  "easy_30_strides",
]);
const EASY_PEAK_MINUTES = 50;

/**
 * RUN-EV-11 (2026-08-09) — the medium-long run: ONE easy slot per base/build
 * week ramps to a DISTANCE-AWARE peak instead of the flat 50-minute easy
 * ceiling.
 *
 * Why: measured across every distance × schedule, the flat easy axis made
 * Daniels' share rule (long run ≤ ~25-30% of weekly volume) structurally
 * unsatisfiable for half/marathon — a marathon plan's 140-minute peak long
 * run was 53-65% of a 3-4-day week in EVERY week, because the rest of the
 * week could not grow past 50-minute runs. Every source that caps the long
 * run pairs the cap with real weekly volume underneath it: Pfitzinger's
 * midweek medium-long run (the signature of Advanced Marathoning) is the
 * named mechanism, and Hansons' 16-mile cap only makes sense beside its
 * six-day midweek volume. Enforcing a share CAP instead would shorten the
 * long run — the one response none of those sources would pick.
 *
 * The peaks are deliberately modest against the sources (Pfitzinger's MLR
 * is 12-16 mi ≈ 85-115 min): this is still a recreational, lift-hybrid
 * plan. 5K needs no separate session — its peak equals the easy ceiling,
 * so the medium-long slot degenerates to a plain easy run there. Like the
 * ceiling above, these are TROPOS HEURISTICS (RUN-EV-06 register), not
 * source-derived safety rules.
 */
/** Deep dive D16: the medium-long of a week with two quality sessions and
 *  no day clear of them, held under the hour that makes it demanding
 *  (Run20). */
const CROWDED_MEDIUM_LONG_MINUTES = 50;

const MEDIUM_LONG_PEAK_MINUTES: Record<RaceDistance, number> = {
  "5k": 50,
  "10k": 60,
  half: 75,
  marathon: 90,
  // Run26 (2): an ultra's midweek run is the marathon's; its weekend
  // carries the rest (`BACK_TO_BACK_WEEKS`).
  "50k": 90,
  "50mi": 90,
  "100k": 90,
};

/**
 * Quality sessions progress by VOLUME, and their peak is event-specific.
 *
 * The last flat axis in the plan. Measured before this: `tempo_20` and `5x1k`
 * alternated unchanged for 15 consecutive build weeks on every distance, so a
 * marathoner and a 5K runner did the identical quality session for the whole
 * block and neither one's got harder.
 *
 * What ramps is volume, never pace. Interval and threshold paces are defined
 * by physiology — `runPaces.ts` derives them from VDOT — so a block develops
 * how MUCH of that pace you can hold, not how fast the pace is. Daniels,
 * Pfitzinger and Hansons all progress quality this way.
 *
 * Event specificity lives in the THRESHOLD ceiling: a 5K racer has no use for
 * a 40-minute tempo (their whole race is ~20 minutes), a marathoner does.
 * That axis carries the distinction on its own, so the interval ladder tops
 * out at 6 reps for everyone — Pfitzinger prescribes 5-6×1000m VO2max work in
 * marathon blocks too.
 *
 * A first pass keyed the interval peak to distance as well (marathon 5, 5K
 * 6). Measuring it showed marathon intervals then sat at 4 reps for the ENTIRE
 * block, because a base of 4 and a peak of 5 only crosses the 5-rep rung on
 * the final ramp week — which lands on a tempo. That is the flat-axis defect
 * this function exists to remove, reintroduced for one distance, so the
 * specificity moved entirely to the tempo ceiling where it is unambiguous.
 *
 * Deliberately NOT implemented: Daniels' caps expressed as a percentage of
 * weekly mileage (T ≤ 10%, I ≤ 8%). Applying them here would mean converting
 * quality MINUTES into a share of weekly MINUTES, and tempo/interval pace is
 * faster than easy pace, so the conversion needs a pace exchange rate the
 * scheduler does not have. Inventing one would be exactly the "invented
 * precision that downstream handoffs then treat as data" the v8 evaluation
 * refuses. Keying the ceiling to the race distance gets the same protection
 * — a 5K plan never sees a 40-minute tempo — without the fabricated constant.
 */
const TEMPO_TIERS: ReadonlyArray<{ id: string; workMinutes: number }> = [
  { id: "tempo_20", workMinutes: 20 },
  { id: "tempo_30", workMinutes: 30 },
  { id: "tempo_40", workMinutes: 40 },
];
const INTERVAL_TIERS: ReadonlyArray<{ id: string; reps: number }> = [
  { id: "4x1k", reps: 4 },
  { id: "5x1k", reps: 5 },
  { id: "6x1k", reps: 6 },
];
const QUALITY_BASE = { tempoWorkMinutes: 20, intervalReps: 4 };
/**
 * Fraction of the ramp after which quality volume is at peak and HELD.
 *
 * 0.7 rather than a rounder 0.8 for a measured reason: quality alternates by
 * week parity AND every 4th week is a cutback, so the weeks eligible to sit
 * at peak are roughly a quarter of the tail. At 0.8 the marathon reached its
 * top interval session exactly ONCE.
 *
 * The long run peaks on exactly one week, which is fine — it is a single
 * landmark session. Quality is not: you want several exposures at the peak
 * session before racing, and one is a test rather than a stimulus.
 *
 * It is also what makes the top rung reachable at all. Quality alternates
 * tempo/intervals by week parity, so a ramp that only touches peak on its
 * final week reaches it for whichever flavour that week happens to be, and
 * the other flavour's top tier is never emitted. Measured: `6x1k` was dead on
 * every distance until this existed.
 */
const QUALITY_PEAK_AT = 0.7;
const QUALITY_PEAK_BY_DISTANCE: Record<
  RaceDistance,
  { tempoWorkMinutes: number; intervalReps: number }
> = {
  "5k": { tempoWorkMinutes: 20, intervalReps: 6 },
  "10k": { tempoWorkMinutes: 30, intervalReps: 6 },
  half: { tempoWorkMinutes: 40, intervalReps: 6 },
  marathon: { tempoWorkMinutes: 40, intervalReps: 6 },
  "50k": { tempoWorkMinutes: 40, intervalReps: 6 },
  "50mi": { tempoWorkMinutes: 40, intervalReps: 6 },
  "100k": { tempoWorkMinutes: 40, intervalReps: 6 },
};

/**
 * Run24 (5), deep dive D5: the session library's ladders a build's quality
 * day draws on, one session for each of its flavour's rungs (`TEMPO_TIERS`,
 * `INTERVAL_TIERS`), so a family changes what the session is and never how
 * far up the block has got. A family of two sessions spends a rung on the
 * one nearer that rung's work: cruise intervals' 30 minutes are the 30
 * minute tempo's, and 3 × 2 km at 10K pace follows 4 × 1 km and 5 × 1 km.
 */
const LIBRARY_LADDERS = {
  tempo: ["tempo_20", "tempo_30", "tempo_40"],
  cruise: ["cruise_3x8", "cruise_3x10", "cruise_3x10"],
  progression: ["progression_40", "progression_50", "progression_60"],
  km: ["4x1k", "5x1k", "6x1k"],
  timed: ["6x2min", "5x3min", "4x4min"],
  repetition: ["8x200", "10x200", "12x200"],
  pace5k: ["5k_pace_4x800", "5k_pace_5x800", "5k_pace_6x800"],
  pace10k: ["10k_pace_3x2k", "10k_pace_3x2k", "10k_pace_4x2k"],
  hills: ["hills_6x60s", "hills_8x60s", "hills_10x60s"],
  // Run26 (2): a trail plan's, by effort.
  climbs: ["climbs_3x5min", "climbs_4x5min", "climbs_4x6min"],
  downhill: ["downhill_5x60s", "downhill_6x90s", "downhill_6x2min"],
} as const;
type LibraryFamily = keyof typeof LIBRARY_LADDERS;
/** The library as one runner is given it (`sessionDoseFor`). */
type LibraryLadders = Readonly<Record<LibraryFamily, readonly string[]>>;
/** The library sized at one easy pace (B1), the last asked kept: a plan is
 *  built many times over at one pace. */
let lastDose: {
  pace: number | null;
  dose: SessionDose<LibraryLadders>;
} | null = null;
function libraryDoseFor(
  easyPaceSPerKm: number | null | undefined
): SessionDose<LibraryLadders> {
  const pace = easyPaceSPerKm ?? null;
  if (!lastDose || lastDose.pace !== pace)
    lastDose = { pace, dose: sessionDoseFor(LIBRARY_LADDERS, pace) };
  return lastDose.dose;
}

/**
 * Run24 (5): which families a build's quality sessions take in turn, by
 * race distance. A 5K and a 10K hold repeats at their race's pace and short
 * repeats at repetition pace beside 1 km repeats; a half and a marathon
 * hold repeats by time and up hills. Every distance from the 10K up holds
 * cruise intervals and a progression run beside its tempo, the 5K a
 * progression run, under its 20-minute threshold ceiling. A half's or a
 * marathon's tempo runs at race pace in the weeks that run race pace
 * (`buildTempoAtRacePace`, Run24 (9)), at the marathon band when no goal
 * time is typed; cruise intervals (B3) and a progression run's finish are
 * always threshold. The order and the turns are a Tropos heuristic.
 */
const BUILD_FAMILIES: Record<
  RaceDistance,
  { tempo: readonly LibraryFamily[]; intervals: readonly LibraryFamily[] }
> = {
  "5k": {
    tempo: ["tempo", "progression"],
    intervals: ["km", "pace5k", "repetition", "timed"],
  },
  "10k": {
    tempo: ["tempo", "cruise", "progression"],
    intervals: ["km", "pace10k", "timed", "repetition"],
  },
  half: {
    tempo: ["tempo", "cruise", "progression"],
    intervals: ["km", "timed", "hills"],
  },
  marathon: {
    tempo: ["tempo", "cruise", "progression"],
    intervals: ["timed", "km", "hills"],
  },
  /* Run26 (2): an ultra's quality is threshold work and repeats by time
     and up hills, no 1 km repeats: for a 100 km race training volume
     predicted the time better than training pace (Tanda and Knechtle 2015,
     Open Access J Sports Med 6:129), so each opens on its gentlest: a
     progression run and hill repeats. The order is a Tropos heuristic. */
  "50k": {
    tempo: ["progression", "tempo", "cruise"],
    intervals: ["hills", "timed"],
  },
  "50mi": {
    tempo: ["progression", "tempo", "cruise"],
    intervals: ["hills", "timed"],
  },
  "100k": {
    tempo: ["progression", "tempo", "cruise"],
    intervals: ["hills", "timed"],
  },
};

/**
 * Run26 (2): a trail plan's families, by effort, whatever its distance: its
 * tempo is longer climbs run comfortably hard and its intervals hill
 * repeats, with downhill repeats in turn for a race whose descents are a
 * large part of it (`isDescentHeavy`). Powell (Relentless Forward Progress,
 * 2011, ch. 2) has a runner train on the surface and the hills their race
 * is run on; a pace means little on a slope, so none of these has one.
 */
function trailFamilies(descentHeavy: boolean): {
  tempo: readonly LibraryFamily[];
  intervals: readonly LibraryFamily[];
} {
  return {
    tempo: ["climbs"],
    intervals: descentHeavy ? ["hills", "downhill"] : ["hills"],
  };
}

/** Run24 (5): the taper's sharpener for each distance, in place of 8 x 400 m
 *  for every race: short repeats at 5K or 10K pace, two blocks at a half's
 *  or a marathon's race pace where the plan has one. */
const TAPER_SHARPENER: Record<RaceDistance, string> = {
  "5k": "sharpener_5k",
  "10k": "sharpener_10k",
  half: "sharpener_half",
  marathon: "sharpener_marathon",
  // Run26 (2): a road ultra's, three short blocks; a trail race's is short
  // hills (`TRAIL_SHARPENER`).
  "50k": "sharpener_ultra",
  "50mi": "sharpener_ultra",
  "100k": "sharpener_ultra",
};

/** Run26 (2): a trail race's taper sharpener, by effort. */
const TRAIL_SHARPENER = "sharpener_trail";

/** Run24 (5): the base's light quality in turn (`BASE_LIGHT_TEMPLATE_IDS`). */
const BASE_LIGHT_SESSIONS = BASE_LIGHT_TEMPLATE_IDS;

/** A template's own type, by its id. */
function templateTypeOf(id: string): string | undefined {
  return RUN_TEMPLATES.find((t) => t.id === id)?.type;
}

/** Run24 (5): the library session on a flavour ladder's rung, as the runner
 *  is given it (`ladders`). */
function librarySessionId(
  ladderId: string,
  family: LibraryFamily,
  ladders: LibraryLadders
): string {
  const rung = (
    TEMPO_TIERS.some((t) => t.id === ladderId) ? TEMPO_TIERS : INTERVAL_TIERS
  ).findIndex((t) => t.id === ladderId);
  return ladders[family][Math.max(0, rung)];
}

/**
 * Run24 (5): the families the tempo and intervals of a plan with no race
 * block take in turn (a rolling run, the structured week), a race block's
 * for the distance (`BUILD_FAMILIES`). Under a 20-minute threshold ceiling
 * there are no cruise intervals, as a 5K's block holds none (3 × 8 minutes
 * is 24 at threshold), and where the plan holds short reps in a turn of
 * their own the intervals leave theirs to it, so 200s do not come round
 * twice. A Tropos heuristic.
 */
function freeFamilies(input: {
  distance: RaceDistance;
  /** The plan's longest tempo, work minutes. */
  tempoWorkMinutes: number;
  /** Whether the plan holds short reps in a turn of their own. */
  ownReps: boolean;
}): { tempo: readonly LibraryFamily[]; intervals: readonly LibraryFamily[] } {
  const block = BUILD_FAMILIES[input.distance];
  return {
    tempo: block.tempo.filter(
      (family) =>
        family !== "cruise" ||
        input.tempoWorkMinutes >= TEMPO_TIERS[1].workMinutes
    ),
    intervals: block.intervals.filter(
      (family) => family !== "repetition" || !input.ownReps
    ),
  };
}

/** How much a cutback week takes off the ramped distance. Which weeks are
 *  cutbacks is `isRampStepBack`'s: every 4th, never the peak. */
const CUTBACK_FRACTION = 0.75;

/**
 * Run22 — the taper in steps (decisions.md R8). A taper week three weeks
 * before race week keeps a long run at 75% of the build's longest and easy
 * runs at 75% of the last build week's; two weeks before, 60% and 60%. The
 * week before race week keeps the taper's easy 30s, and race week is the
 * race's. A Tropos heuristic in the RUN-EV-06 register, not a source rule:
 * the running handoff's non-adoption of a source-derived or universal taper
 * percentage stands. The direction is the evidence's (Bosquet 2007, a
 * progressive cut of 41–60%, intensity and frequency kept; Pfitzinger and
 * Daniels, a reduced long run two to three weeks out); the numbers are
 * Tropos's. It replaced one cut held to race week with no long run, which
 * made a marathon the first long run in a month.
 */
const TAPER_STEP_SHARE_BY_WEEKS_OUT: Readonly<Record<number, number>> = {
  3: 0.75,
  2: 0.6,
};

/** Run22 — a taper week's share of the build, or null for a taper week
 *  that keeps the easy 30s: the week before race week (so every one-week
 *  taper), and every week of a block whose taper starts in its first week
 *  without a running starting point to take its shares of (`fromStart`;
 *  deep dive D8). That block, a plan made at or under the taper floor, has
 *  no build to take a share of. `weekIndex` is the block's, race week the
 *  last. */
function taperStepShare(input: {
  weekIndex: number;
  totalWeeks: number;
  taperWeeks: number;
  /** The block has no build and takes its taper from the person's running
   *  starting point (`taperStart`). */
  fromStart?: boolean;
}): number | null {
  const firstTaperWeek = input.totalWeeks - 1 - input.taperWeeks;
  if (firstTaperWeek < 1 && !input.fromStart) return null;
  return (
    TAPER_STEP_SHARE_BY_WEEKS_OUT[input.totalWeeks - 1 - input.weekIndex] ??
    null
  );
}

/**
 * Pgm6 volume knob, expressed as a scale on the distance's OWN peak.
 *
 * The pre-existing knob was absolute — `lighter` clamped every distance to
 * the 10K tier and `bigger` unlocked the 15K tier from a 10km peak — which
 * reproduced the same defect this module exists to fix, one level down: a
 * marathon and a half on `lighter` got byte-identical long runs. Scaling the
 * distance's own peak keeps the knob's meaning (a lighter or bigger version
 * of THIS race's plan) while preserving the race-relative shape.
 *
 * `bigger` is additionally clamped to the top tier: 25% over a marathon's
 * 32km peak would prescribe 40km long runs, past every mainstream ceiling
 * (Pfitzinger tops out ~32-35km, Hansons ~26km). The knob tunes the plan; it
 * does not get to invent a training load no methodology endorses.
 */
const LIGHTER_PEAK_FACTOR = 0.75;
const BIGGER_PEAK_FACTOR = 1.25;

function effectivePeakKm(
  peakLongKm: number,
  volume: RunVolumePreset,
  ladder: LongLadder = KM_LADDER
): number {
  if (volume === "lighter") return peakLongKm * LIGHTER_PEAK_FACTOR;
  if (volume === "bigger") {
    // Run17: the clamp is the larger of the top tier and the distance's own
    // peak — a 32 km marathon intent already sits past the 30 km top tier
    // (the ladder snaps it), and clamping `bigger` to 30 put it BELOW
    // `standard`. `bigger` can now never sit below `standard`; the emitted
    // tier is still capped by the schedulable ladder.
    const ceiling = Math.max(
      ladder.tiers[ladder.tiers.length - 1].size,
      peakLongKm
    );
    return Math.min(peakLongKm * BIGGER_PEAK_FACTOR, ceiling);
  }
  return peakLongKm;
}

/**
 * Where a week sits in the pre-taper ramp: `progress` in [0,1] and whether
 * it is a cutback. Returns null when the plan has no room to ramp at all
 * (the whole thing is taper + race), which every caller reads as "hold at
 * base".
 *
 * Shared so the long run and the easy runs move TOGETHER — a cutback week
 * that only steps the long run back isn't a cutback, it's a redistribution.
 */
function rampShape(input: {
  weekIndex: number;
  totalWeeks: number;
  taperWeeks: number;
}): { progress: number; isCutback: boolean } | null {
  const lastRampWeek = lastRampWeekOf(input.totalWeeks, input.taperWeeks);
  if (lastRampWeek === 0) return null;
  const clamped = Math.min(Math.max(0, input.weekIndex), lastRampWeek);
  return {
    progress: clamped / lastRampWeek,
    isCutback: isRampStepBack(input.weekIndex, lastRampWeek, input.totalWeeks),
  };
}

/**
 * Target long-run distance for a given week of a race plan.
 *
 * ── Why this exists ──────────────────────────────────────────────────────
 *
 * It replaces a picker that returned one of two fixed templates for the
 * WHOLE plan. The consequences were not subtle: a 27-week marathon plan
 * prescribed `long_15k` every single week and then a 42.2 km race — a 2.8x
 * jump from the longest training run. `peakLongKm: 32` was declared in
 * RACE_CONFIGS and never reached, because it only ever fed a `>= 15`
 * comparison, so marathon and half generated identical long runs.
 *
 * ── What the literature actually supports ────────────────────────────────
 *
 * That the long run must PROGRESS toward the race demand is not seriously
 * disputed by any mainstream methodology — Daniels, Pfitzinger & Douglas,
 * Hansons and Noakes disagree about the ceiling, not about the ramp. Their
 * marathon ceilings bracket this implementation: Hansons is deliberately the
 * most conservative at ~26 km (justified by high weekly volume and cumulative
 * fatigue), Pfitzinger goes to 32-35 km. A 30 km peak sits inside that range.
 *
 * The SHAPE here is convention rather than trial-proven, and it is worth
 * being honest about which is which:
 *   - ramp toward the race demand — universal, uncontested;
 *   - periodic cutback weeks — universal practice, thin direct evidence;
 *   - the "10% per week" rule — deliberately NOT used. It is folk wisdom, and
 *     the one RCT to test it directly (Buist et al., 2008) found a 10%-graded
 *     programme did not reduce injury rate versus a standard one. Capping the
 *     ramp by tier and inserting cutbacks is what the actual programmes do.
 *
 * ── Shape ────────────────────────────────────────────────────────────────
 *
 * Linear ramp from the distance's `baseLongKm` to the volume-adjusted peak
 * across the pre-taper weeks, with the peak landing on the LAST pre-taper
 * week, a cutback every 4th week, and taper/race weeks handled by the caller.
 */
export function longRunKmForWeek(input: {
  weekIndex: number;
  totalWeeks: number;
  baseLongKm: number;
  peakLongKm: number;
  taperWeeks: number;
  volume: RunVolumePreset;
  /** Run17 — the runner's confirmed easy pace, or null for the nominal
   *  table. Decides the ceiling the ramp is clamped to. */
  easyPaceSPerKm?: number | null;
  /** Run24 (1): the plan's ceiling, when it is not the 150 minutes. */
  ceiling?: LongRunCeiling | null;
  /** Run26 (2): the ladder the sizes are on, kilometres when absent. */
  ladder?: LongLadder;
}): number {
  const { weekIndex, totalWeeks, baseLongKm, taperWeeks, volume } = input;
  const ladder = input.ladder ?? KM_LADDER;
  // No headroom in the PLAN — checked before the knob, so "bigger" cannot
  // manufacture headroom the caller deliberately withheld. This is what makes
  // the below-floor caller's safety precedence structural rather than a
  // coercion: it passes peak === base, and neither knob can act on that.
  if (input.peakLongKm <= baseLongKm) return baseLongKm;
  // ...and none left after the knob: "lighter" is allowed to flatten it.
  // Run17: the peak the ramp climbs to is the peak the ceiling lets this
  // runner schedule. Before this the curve climbed to `peakLongKm` (32 for
  // the marathon) while every tier past the ceiling snapped to the same
  // `long_25k` — six identical weeks at the top of an 18-week block. Now the
  // ramp ends where the plan can actually go, and `bigger` can never sit
  // below `standard` (both clamp to the same ceiling).
  // The curve may aim up to PEAK_HOLD_FRACTION past the ceiling — never past
  // the distance's own intended peak — so the LAST few ramp weeks land on
  // the ceiling tier rather than only the final one: with a 20 → 25 km tier
  // step, a curve that ends exactly at 25 reaches the 25 km tier once. Two
  // or three peak long runs is the convention every methodology shares; six
  // identical weeks was the 32 km overshoot. Capping at the intended peak
  // keeps `lighter` below `standard` (a 24 km intent stays a 20 km tier).
  // A Tropos heuristic in the RUN-EV-06 register, not a source rule.
  const peak = Math.min(
    effectivePeakKm(input.peakLongKm, volume, ladder),
    maxSchedulableLongKm(input.easyPaceSPerKm, input.ceiling, ladder) *
      (1 + PEAK_HOLD_FRACTION)
  );
  if (peak <= baseLongKm) return baseLongKm;

  // Pre-taper window: the final race week and the taper weeks before it are
  // the caller's business.
  const shape = rampShape({ weekIndex, totalWeeks, taperWeeks });
  if (!shape) return baseLongKm;

  const ramped = baseLongKm + (peak - baseLongKm) * shape.progress;
  // Cutback every 4th week — but never on the final ramp week, which is the
  // peak the whole block builds toward.
  return shape.isCutback
    ? Math.max(baseLongKm, ramped * CUTBACK_FRACTION)
    : ramped;
}

/**
 * Target easy-run duration for a given week, in minutes.
 *
 * Same ramp and the same cutbacks as the long run, so weekly volume rises as
 * a whole rather than being concentrated in one session. Race and
 * below-floor weeks don't call this — they stay at the base 30, which is the
 * volume cut those weeks are for — and a taper week calls it only for the
 * last build week, whose runs, as that week holds them, it takes a share of
 * (Run22).
 */
export function easyRunMinutesForWeek(input: {
  weekIndex: number;
  totalWeeks: number;
  taperWeeks: number;
  volume: RunVolumePreset;
  /** Run24 (2): the runner's own easy runs, where they are above the
   *  plan's (`OwnWeek`). */
  own?: OwnWeek | null;
}): number {
  const shape = rampShape(input);
  const base = Math.max(EASY_BASE_MINUTES, input.own?.easyMinutes ?? 0);
  if (!shape) return base;
  const planPeak =
    input.volume === "lighter"
      ? EASY_BASE_MINUTES +
        (EASY_PEAK_MINUTES - EASY_BASE_MINUTES) * LIGHTER_PEAK_FACTOR
      : EASY_PEAK_MINUTES;
  const peak = Math.max(
    planPeak,
    input.own
      ? input.volume === "lighter"
        ? input.own.easyMinutes
        : input.own.easyPeakMinutes
      : 0
  );
  const ramped = base + (peak - base) * shape.progress;
  return shape.isCutback ? Math.max(base, ramped * CUTBACK_FRACTION) : ramped;
}

/**
 * The week's medium-long duration (RUN-EV-11). Same ramp shape, cutback
 * handling and `lighter` scaling as the plain easy ramp — only the peak is
 * distance-aware. Returns the plain easy duration when the distance's peak
 * IS the easy ceiling (5K), so callers can assign it unconditionally.
 */
export function mediumLongMinutesForWeek(input: {
  weekIndex: number;
  totalWeeks: number;
  taperWeeks: number;
  volume: RunVolumePreset;
  distance: RaceDistance;
  /** Run24 (2): the runner's own easy runs (`OwnWeek`). */
  own?: OwnWeek | null;
}): number {
  const shape = rampShape(input);
  const base = Math.max(EASY_BASE_MINUTES, input.own?.easyMinutes ?? 0);
  if (!shape) return base;
  const fullPeak = MEDIUM_LONG_PEAK_MINUTES[input.distance];
  const peak = Math.max(
    base,
    input.volume === "lighter"
      ? EASY_BASE_MINUTES + (fullPeak - EASY_BASE_MINUTES) * LIGHTER_PEAK_FACTOR
      : fullPeak
  );
  const ramped = base + (peak - base) * shape.progress;
  return shape.isCutback ? Math.max(base, ramped * CUTBACK_FRACTION) : ramped;
}

/**
 * Run17 — how long a long-run tier takes THIS runner. With a confirmed
 * benchmark (the caller resolves it through `prescriptivePaceTableFromFitness`,
 * RUN-EV-08's gate) the tier's km at the runner's easy pace; without one the
 * template's nominal minutes, which assume roughly 5:36/km. The 150-minute
 * ceiling was only ever applied to the nominal figure, so a 6:00/km runner's
 * `long_25k` (150 min) sat exactly on it and a 7:00/km runner's (175 min) was
 * past it, while a 5:00/km runner was held to 25 km when 30 fit.
 */
function tierMinutesForRunner(
  tier: { km: number; minutes: number },
  easyPaceSPerKm: number | null | undefined
): number {
  return easyPaceSPerKm && easyPaceSPerKm > 0
    ? (tier.km * easyPaceSPerKm) / 60
    : tier.minutes;
}

function schedulableLongTiers(
  easyPaceSPerKm?: number | null,
  ceiling?: LongRunCeiling | null,
  ladder: LongLadder = KM_LADDER
): readonly LongTier[] {
  // Run26 (2): a rung of time on feet takes its minutes at any pace.
  const pace = ladder.inTime ? null : (ceiling?.paceSPerKm ?? easyPaceSPerKm);
  const maxMinutes = ceiling?.maxMinutes ?? LONG_RUN_MAX_MINUTES;
  const floorKm = ceiling?.floorKm ?? 0;
  const eligible = ladder.tiers.filter(
    (t) =>
      tierMinutesForRunner({ km: t.size, minutes: t.minutes }, pace) <=
        maxMinutes || t.size <= floorKm
  );
  // The shortest tier is always schedulable — the floor, not the ceiling.
  return eligible.length > 0 ? eligible : [ladder.tiers[0]];
}

/** The longest long-run distance the ceiling lets THIS runner schedule —
 *  the peak every ramp is clamped to (Run17), so the curve ends where the
 *  plan can actually go instead of flat-lining at the ceiling tier. */
export function maxSchedulableLongKm(
  easyPaceSPerKm?: number | null,
  ceiling?: LongRunCeiling | null,
  ladder: LongLadder = KM_LADDER
): number {
  const tiers = schedulableLongTiers(easyPaceSPerKm, ceiling, ladder);
  return tiers[tiers.length - 1].size;
}

/** Run17 — how far past the schedulable ceiling the intended long-run
 *  curve is allowed to aim, so the ceiling TIER is reached for the last
 *  ~10% of the ramp (two to three peak long runs on the nominal ladder)
 *  instead of once. The emitted tier can never exceed the ceiling:
 *  `longTierForKm` only picks from the schedulable ladder. */
export const PEAK_HOLD_FRACTION = 0.1;

/** Snap a target distance to the nearest tier at or below it, with the
 *  shortest tier as the floor. Never prescribes MORE than asked for, and
 *  never a session over the `LONG_RUN_MAX_MINUTES` time ceiling — measured
 *  at the runner's own easy pace when one is confirmed (Run17). */
export function longTierForKm(
  km: number,
  easyPaceSPerKm?: number | null,
  ceiling?: LongRunCeiling | null,
  ladder: LongLadder = KM_LADDER
): string {
  const eligible = schedulableLongTiers(easyPaceSPerKm, ceiling, ladder);
  let chosen = eligible[0];
  for (const tier of eligible) {
    if (tier.size <= km) chosen = tier;
  }
  return chosen.id;
}

/**
 * WAVE1-STRIDES: the strides variant of a plain easy tier. Daniels
 * prescribes strides (4-6 x ~20s relaxed-fast, full recovery) 2-3x/week on
 * easy days in every plan; Tropos schedules ONE strides day per base/build
 * week — deliberately conservative, and a Tropos scheduling heuristic
 * (RUN-EV-06 register), not a source-derived dose. Strides replace a few
 * minutes of easy jogging rather than extending the session, so the
 * variant's duration equals its base tier and the week's volume math is
 * unchanged. Non-plain ids (medium-long rungs, anything else) pass through
 * untouched.
 */
export function stridesVariantOf(easyId: string): string {
  switch (easyId) {
    case "easy_30":
      return "easy_30_strides";
    case "easy_40":
      return "easy_40_strides";
    case "easy_50":
      return "easy_50_strides";
    default:
      return easyId;
  }
}

/**
 * Run24 (8), deep dive D6: the pick-ups variant of a plain easy run, its
 * minutes the same, as `stridesVariantOf`'s are. Ids with none pass
 * through untouched.
 */
export function pickUpsVariantOf(easyId: string): string {
  switch (easyId) {
    case "easy_30":
      return "easy_30_pickups";
    case "easy_40":
      return "easy_40_pickups";
    case "easy_50":
      return "easy_50_pickups";
    default:
      return easyId;
  }
}

/** An easy tier's minutes, by its id (the base 30 for anything else). */
function tierMinutesOfEasy(id: string): number {
  return (
    EASY_RUN_TIERS.find((tier) => tier.id === id)?.minutes ??
    BACK_TO_BACK_MINUTES.find((m) => backToBackId(m) === id) ??
    EASY_BASE_MINUTES
  );
}

/** Snap a target duration to the nearest easy tier at or below it. */
export function easyTierForMinutes(minutes: number): string {
  let chosen = EASY_RUN_TIERS[0];
  for (const tier of EASY_RUN_TIERS) {
    if (tier.minutes <= minutes) chosen = tier;
  }
  return chosen.id;
}

/**
 * Resolve the quality session for a week: which flavour, at what volume.
 *
 * Ramps on the same `rampShape` as everything else, so a cutback week eases
 * the quality session too rather than leaving it as the one thing that never
 * backs off. `gentler` holds quality at the base rung — the knob already
 * drops interval sessions entirely and halves the frequency, and letting the
 * surviving sessions also grow would work against that.
 */
export function qualityTemplateId(input: {
  flavour: "tempo" | "intervals";
  weekIndex: number;
  totalWeeks: number;
  taperWeeks: number;
  distance: RaceDistance;
  difficulty: RunDifficultyPreset;
  /** The highest rung of this ladder the plan's earlier sessions reached,
   *  -1 before the first (`ladderBefore`). The session climbs at most
   *  one rung past it (Run20), so the first is the first rung however far
   *  into the block it falls. Omitted, the block's position alone decides. */
  highestBefore?: number;
  /** B8: Harder for a runner whose Standard week holds two already: the rung
   *  over the one this gives, up to the distance's own top, never in a
   *  step-back week. */
  rungLarger?: boolean;
}): string {
  const tiers = input.flavour === "tempo" ? TEMPO_TIERS : INTERVAL_TIERS;
  const sizeOf = (t: (typeof tiers)[number]) =>
    "workMinutes" in t ? t.workMinutes : t.reps;
  const base =
    input.flavour === "tempo"
      ? QUALITY_BASE.tempoWorkMinutes
      : QUALITY_BASE.intervalReps;
  const peakCfg = QUALITY_PEAK_BY_DISTANCE[input.distance];
  const peak =
    input.flavour === "tempo" ? peakCfg.tempoWorkMinutes : peakCfg.intervalReps;

  const shape = rampShape(input);
  let target = base;
  if (shape && peak > base && input.difficulty !== "gentler") {
    const progress = Math.min(1, shape.progress / QUALITY_PEAK_AT);
    const ramped = base + (peak - base) * progress;
    target = shape.isCutback
      ? Math.max(base, ramped * CUTBACK_FRACTION)
      : ramped;
  }

  const rungAt = (size: number) => {
    let at = 0;
    tiers.forEach((tier, i) => {
      if (sizeOf(tier) <= size) at = i;
    });
    return at;
  };
  let rung = rungAt(target);
  if (input.highestBefore != null) {
    rung = Math.min(rung, input.highestBefore + 1);
  }
  if (input.rungLarger && shape && !shape.isCutback)
    rung = Math.max(rung, Math.min(rung + 1, rungAt(peak)));
  return tiers[rung].id;
}

/** Which quality sessions a build week holds, by flavour, under a plan's
 *  rules: the generator's build branch reads it, and so does the walk that
 *  finds how far up each ladder the plan's earlier weeks climbed. */
function qualityFlavoursForWeek(input: {
  weekIndex: number;
  phase: "base" | "build" | "taper" | "race";
  hardCapApplies: boolean;
  skipQuality: boolean;
  gentler: boolean;
  secondQuality: boolean;
}): Array<"tempo" | "intervals"> {
  if (input.phase !== "build" || input.skipQuality) return [];
  if (input.hardCapApplies && input.weekIndex % 2 !== 0) return [];
  const first: "tempo" | "intervals" = input.gentler
    ? "tempo"
    : input.weekIndex % 2 === 0
      ? "tempo"
      : "intervals";
  if (!input.secondQuality) return [first];
  return [first, first === "tempo" ? "intervals" : "tempo"];
}

/** Resolve the long-run template for a week of a race plan. Race weeks drop
 *  to an easy run. A taper week keeps a long run in steps (Run22): its share
 *  of the build's longest long run, in the plan's own sizes, at most that
 *  share. A taper week with no share (`taperStepShare`), or a build that
 *  held no long run to take one of, drops to an easy run, as every taper
 *  week once did. */
function pickLongTemplateId(input: {
  weekIndex: number;
  totalWeeks: number;
  phase: "base" | "build" | "taper" | "race";
  baseLongKm: number;
  peakLongKm: number;
  taperWeeks: number;
  volume: RunVolumePreset;
  easyPaceSPerKm?: number | null;
  /** Run24 (1): the plan's ceiling, when it is not the 150 minutes. */
  ceiling?: LongRunCeiling | null;
  /** The build's longest long run in km, as the plan's weeks before the
   *  taper hold it (Run22 (1)), 0 when they hold none. Asked only by a
   *  taper week with a share. */
  buildLongestKm: () => number;
  /** The plan's climb so far (Run23, `rampLongTierId`). */
  climb: LongRunClimb;
  /** No build: the taper takes its shares of the starting point
   *  (`taperStepShare`). */
  fromStart?: boolean;
  /** Run26 (2): the ladder the sizes are on, kilometres when absent. */
  ladder?: LongLadder;
  /** The rung a new runner's window holds week `weekIndex`'s long run at
   *  (`newRunnerLongRungCap`), null outside it. */
  heldRung?: (weekIndex: number) => number | null;
}): string {
  if (input.phase === "race") return "easy_30";
  if (input.phase === "taper") {
    const share = taperStepShare(input);
    if (share === null) return "easy_30";
    const longestKm = input.buildLongestKm();
    return longestKm > 0
      ? longTierForKm(
          longestKm * share,
          input.easyPaceSPerKm,
          input.ceiling,
          input.ladder
        )
      : "easy_30";
  }
  return rampLongTierId(input, input.climb);
}

/**
 * Run23 — the ramp's long run for a base or build week, one rung at a time:
 * never more than one tier above the longest the ramp gave any week before
 * it. The ramp climbs a straight line and each week takes the tier at or
 * below it, so a short block, whose line climbs several km a week, could
 * pass a tier by: 8 to 12 km in a five-to-seven-week 10K, 20 to 30 km in a
 * nine-week marathon, half again the longest run of the month. The single
 * run far longer than the month's longest is the injury signal the evidence
 * supports best (Frandsen 2025; decisions.md R7). A short block now peaks a
 * rung lower, and the taper takes its share of that peak. Not a percentage
 * cap: the step stays a rung of the plan's own ladder.
 *
 * Each week's rung depends on every week before it, so a plan keeps the
 * climb as it goes (`climb`, one per `generateRacePlanV2` call, keyed by the
 * ramp's inputs): the weeks cost one step each, not a walk from week 0.
 *
 * Run24 (6): a step-back week sits at least a rung under the longest so far.
 * Its 75% of the ramp's line is under the climb when the climb keeps up;
 * in a short block, where the line runs ahead, on the 2 km ladder it could
 * land on the rung the climb had reached and the week stepped back from
 * nothing.
 */
function rampLongTierId(
  input: {
    weekIndex: number;
    totalWeeks: number;
    baseLongKm: number;
    peakLongKm: number;
    taperWeeks: number;
    volume: RunVolumePreset;
    easyPaceSPerKm?: number | null;
    ceiling?: LongRunCeiling | null;
    ladder?: LongLadder;
    heldRung?: (weekIndex: number) => number | null;
  },
  climb: LongRunClimb
): string {
  const ladder = input.ladder ?? KM_LADDER;
  const key = [
    ladder.inTime ? "time" : "km",
    input.totalWeeks,
    input.baseLongKm,
    input.peakLongKm,
    input.taperWeeks,
    input.volume,
    input.easyPaceSPerKm ?? "",
    input.ceiling
      ? `${input.ceiling.paceSPerKm ?? ""}/${input.ceiling.maxMinutes}/${input.ceiling.floorKm ?? 0}`
      : "",
  ].join("|");
  let held = climb.get(key);
  if (!held) climb.set(key, (held = { rungs: [], highest: -1 }));
  const week = Math.max(0, input.weekIndex);
  while (held.rungs.length <= week) {
    const k = held.rungs.length;
    const wanted = ladder.tiers.findIndex(
      (t) =>
        t.id ===
        longTierForKm(
          longRunKmForWeek({ ...input, weekIndex: k }),
          input.easyPaceSPerKm,
          input.ceiling,
          ladder
        )
    );
    const stepsBack =
      rampShape({
        weekIndex: k,
        totalWeeks: input.totalWeeks,
        taperWeeks: input.taperWeeks,
      })?.isCutback ?? false;
    const climbed =
      k === 0
        ? wanted
        : Math.min(
            wanted,
            stepsBack ? Math.max(0, held.highest - 1) : held.highest + 1
          );
    // A new runner's window holds the climb at what their running has
    // built to, -1 while no rung fits it, so the week after the window
    // climbs a rung from there (`newRunnerLongRungCap`).
    const rung = input.heldRung?.(k) ?? climbed;
    held.rungs.push(rung);
    held.highest = Math.max(held.highest, rung);
  }
  // A week the window holds under the ladder's first rung runs the
  // window's own run (`newRunnerTemplate`); the ladder's foot stands in.
  return ladder.tiers[Math.max(0, held.rungs[week])].id;
}

/**
 * The day a week's longest run falls on, for the 30 days its climb reads
 * the runner's longest recent run from (Eng1 call 15,
 * `LONGEST_RECENT_RUN_DAYS`): the long run's (or a back-to-back's), else
 * the week's last run's, else its Monday.
 */
function longRunDayOf(
  week: readonly ScheduledRunDay[],
  weekKey: string
): string {
  const dated = week.filter((row) => !!row.date);
  const long = dated.find(
    (row) =>
      row.type === "long" ||
      RUN_TEMPLATES.find((t) => t.id === row.templateId)?.config.backToBack
  );
  return (
    long?.date ??
    dated
      .map((row) => row.date!)
      .sort()
      .at(-1) ??
    weekKey
  );
}

/** Run23's climb for one plan: each ramp's rungs, week by week. */
type LongRunClimb = Map<string, { rungs: number[]; highest: number }>;

/**
 * The weeks after a race, by its distance (training deep dive, D10): days
 * from the race (race day is 0) before the first run, until short runs
 * give way to 30-minute ones, and until those give way to 40-minute ones;
 * the recovery ends `recoveryWeeksForDistance` weeks after the race, so a
 * 5K's and a 10K's never reach 40 minutes. A marathon is a week off, a week of two or three 20-minute runs, a week at
 * about half the build's running and a week at about three quarters, where
 * PR-E put an easy 30 on every run day from the day after.
 */
const RECOVERY_STEPS: Record<
  RaceDistance,
  { firstRun: number; thirty: number; forty: number }
> = {
  "5k": { firstRun: 2, thirty: 4, forty: Number.POSITIVE_INFINITY },
  "10k": { firstRun: 3, thirty: 7, forty: Number.POSITIVE_INFINITY },
  half: { firstRun: 5, thirty: 11, forty: 18 },
  marathon: { firstRun: 8, thirty: 14, forty: 21 },
  /* Run26 (2): a 50K takes the marathon's steps. A 50 miler and a 100K
     wait nine days for the first run and sixteen for the 30s: after a
     166 km mountain race most of the legs' strength came back within nine
     days and all of it by sixteen (Millet et al. 2011, PLoS ONE 6:e17059).
     Tropos heuristics; the races here are shorter than that one. */
  "50k": { firstRun: 8, thirty: 14, forty: 21 },
  "50mi": { firstRun: 9, thirty: 16, forty: 23 },
  "100k": { firstRun: 9, thirty: 16, forty: 23 },
};

/** At most this many short runs a week while they are short, none on
 *  consecutive days. */
const RECOVERY_SHORT_RUNS = 3;

/**
 * PR-E: Recovery-phase week generator. Each scheduled run/both slot gets
 * an easy run, no long run, no tempo, no intervals, graded from the race
 * when the plan knows it (`RECOVERY_STEPS`, D10): no run in the days right
 * after it, then a few short runs, then 30 and 40 minutes on every run day.
 * A day on or before the race, or a plan with no race date or distance,
 * keeps PR-E's easy 30.
 *
 * Used by `refreshRunSchedule` when `runPlan.phase === "recovery"`.
 * Auto-entered by `completeRunDay` (PR-D) when the race-day
 * runDay transitions to completed_*; exits via the post-race
 * card's "Skip recovery early" affordance (PR-C) or by the
 * one-week grace beyond `recoveryEndDate` (load-effect logic in
 * useProgram).
 */
export function scheduleRecoveryWeekV2(input: {
  weekSchedule: ScheduleDay[];
  weekStart: string;
  /** Run20 (5): as the race plan takes it (`RacePlanV2Input`). */
  newRunnerUntil?: string | null;
  /** A3: and the day their build counts from (`planNewRunnerBuildFrom`). */
  newRunnerBuildFrom?: string | null;
  /** The race the recovery follows (`runPlan.raceGoal`). */
  race?: { distance: string; targetDate: string } | null;
}): ScheduledRunDay[] {
  const runEligibleSlots = input.weekSchedule
    .filter((d) => d.type === "run" || d.type === "both")
    .map((d) => d.day);
  if (runEligibleSlots.length === 0) return [];

  const weekStart = startOfLocalWeek(parseLocalDate(input.weekStart));
  const weekKey = localDateString(weekStart);
  // A new runner's recovery week is that week's run-walk, or the runs the
  // running has built to, as the race plan's weeks are.
  const forRunner = (templateId: string) =>
    newRunnerTemplate(
      templateId,
      weekKey,
      input.newRunnerUntil,
      null,
      input.newRunnerBuildFrom
    )?.id ?? templateId;
  const steps =
    input.race && input.race.distance in RECOVERY_STEPS
      ? RECOVERY_STEPS[input.race.distance as keyof typeof RECOVERY_STEPS]
      : null;
  const raceDay = input.race ? parseLocalDate(input.race.targetDate) : null;
  const daysFromRace = (dayIndex: number) =>
    raceDay === null || Number.isNaN(raceDay.getTime())
      ? null
      : Math.round(
          (parseLocalDate(
            dateForDayOfWeek(localWeekKey(weekStart), dayIndex)
          ).getTime() -
            raceDay.getTime()) /
            86_400_000
        );

  const slots = [...runEligibleSlots].sort(
    (a, b) => weekPosition(a) - weekPosition(b)
  );
  let shortRuns = 0;
  let lastShort: number | null = null;
  const planned: Array<{ dayIndex: number; templateId: string }> = [];
  for (const dayIndex of slots) {
    const days = daysFromRace(dayIndex);
    if (steps === null || days === null || days <= 0) {
      planned.push({ dayIndex, templateId: forRunner("easy_30") });
      continue;
    }
    if (days < steps.firstRun) continue;
    if (days < steps.thirty) {
      const position = weekPosition(dayIndex);
      if (shortRuns >= RECOVERY_SHORT_RUNS) continue;
      if (lastShort !== null && position - lastShort < 2) continue;
      shortRuns += 1;
      lastShort = position;
      planned.push({ dayIndex, templateId: forRunner("easy_20") });
      continue;
    }
    planned.push({
      dayIndex,
      templateId: forRunner(days < steps.forty ? "easy_30" : "easy_40"),
    });
  }
  return planned.map(({ dayIndex, templateId }) =>
    buildRunDayV2({ dayIndex, templateId, type: "easy", weekStart })
  );
}

/**
 * A starter week (Run9's reopening, `starterPlan.ts`): the stage's session
 * on each of the week's starter run days (`starterRunSlots`), in week
 * order. `from` is the first day the week may plan a run, for a week made
 * part gone; the days before it are left out. The schedule decides how many
 * runs there are, as a race plan's does, up to three: with fewer than two
 * run days the week can still be done, with a run outside the plan.
 */
export function scheduleStarterWeek(input: {
  weekSchedule: ScheduleDay[];
  weekStart: string;
  stage: number;
  from?: string;
}): ScheduledRunDay[] {
  const weekStart = startOfLocalWeek(parseLocalDate(input.weekStart));
  const templateId = starterTemplateId(input.stage);
  const type = RUN_TEMPLATES.find((t) => t.id === templateId)?.type ?? "easy";
  return starterRunSlots(input.weekSchedule)
    .map((dayIndex) => buildRunDayV2({ dayIndex, templateId, type, weekStart }))
    .filter((day) => !input.from || !day.date || day.date >= input.from);
}

export interface RacePlanV2Input {
  /** The marathon or ultra run before this race (`raceBehindPlan`), whose
   *  next two weeks stay the recovery's own easy runs, and are not weeks to
   *  build in, and whose week after them steps back up (`recoveryRace.ts`). */
  raceBehind?: RaceBehind | null;
  runningBaseline?: RunningBaseline | null;
  runTimeLimits?: RunTimeLimits | null;
  weekSchedule: ScheduleDay[];
  raceGoal: {
    distance: RaceDistance;
    targetDate: string;
    /** Run26 (2): the race's total climb, metres: a race whose climb is
     *  meaningful for its distance makes a trail plan (`isTrailRace`). */
    climbM?: number | null;
  };
  /** Total runs target per week. Used in v1 as the slot cap; in v2
   *  the weekSchedule is authoritative — this only seeds the structure
   *  for the race-prep generator's internal planning. */
  weeklyRunDays: number;
  /** Local "YYYY-MM-DD". Kept on the input for call-site symmetry with the
   *  other builders; the race plan is laid out from `weekStart`'s week and
   *  no longer reads this (`totalWeeks` was sized from here before, which
   *  undercounted — see the `raceWeekOffset` note in `generateRacePlanV2`). */
  currentDate: string;
  /** Local "YYYY-MM-DD" first day (Monday — `WEEK_STARTS_ON`) of week 0.
   *  Normalised on entry, so any date inside the week is accepted. */
  weekStart: string;
  /**
   * How long the runner has actually been away (Run15).
   *
   * REQUIRED, deliberately — not optional-with-a-default. Every other input
   * here describes the race or a static preference, so before this the
   * generator could not tell ten weeks of training from zero and handed a
   * returning runner mid-block volume (measured: a 25 km long run in week one
   * back after ten weeks off). Making it required means a new call site is a
   * COMPILE error rather than a silent regression to the mid-block plan —
   * which is the failure mode `RunTuning`'s own doc warns about, enforced by
   * tsc instead of by discipline. Sites with no run data pass "none"
   * explicitly, so the assumption is recorded where it is made.
   */
  recentLayoff: LayoffClass;
  /** Pgm6 knobs. Optional and defaulting to `standard`/`standard`
   *  (byte-identical to pre-Pgm6 output) so legacy callers and
   *  profiles without the fields change nothing — but EVERY live
   *  regen path must thread the profile's tuning or the weekly
   *  refresh will silently regress a tuned plan back to standard
   *  (the tested-copy-vs-running-copy drift class). Derive via
   *  `runTuningFromProfile(profile)`. */
  tuning?: RunTuning;
  /**
   * The block's ORIGINAL length in weeks, carried from when the plan was
   * created (`programState.runPlan.totalWeeks`).
   *
   * ── Why this exists ────────────────────────────────────────────────────
   *
   * Without it the generator has no way to know how far through a block the
   * runner is, because it derives everything from `currentDate` → race date,
   * i.e. weeks REMAINING. Every caller then persists `weeks[0]`
   * (`useProgram.ts`, `planBuilder.ts`, `raceRunDaysReconcile.ts` — grep
   * `.weeks[`, there are no others), and the plan is regenerated on each
   * weekly rollover with a shorter horizon. So the runner sat at "week 0 of
   * a fresh block" forever.
   *
   * That was not a subtle degradation. Measured on a 26-week marathon plan by
   * simulating the real rollover — regenerate weekly, take `weeks[0]`:
   *
   *     26w out … 5w out   155 min   easy_30 ×3 + long_12k   (22 identical weeks)
   *      4w out … 2w out   120 min   easy_30 ×4
   *
   * No tempo, no intervals, no long run past 12 km, then a marathon. The
   * ramp the generator produces — long_12k→long_25k, tempo_20→tempo_40,
   * 4x1k→6x1k, peaking at 281 min — lived entirely in `weeks[1..n]`, which
   * nothing read. `getPhaseForWeek(0, T, d)` is structurally always "base":
   * `preTaperWeeks = max(1, …) >= 1`, so `0 < preTaperWeeks * 0.4` holds for
   * every plan longer than `taperWeeks + 1`.
   *
   * ── What it changes ────────────────────────────────────────────────────
   *
   * Given the block length, the position is `blockWeeks - weeksRemaining` —
   * derived from the RACE DATE rather than from a counter, so a runner who
   * ignores the app for a month resyncs instead of drifting. `compressed`
   * and `belowFloor` also become properties of the BLOCK rather than of the
   * days left, which is what they were always meant to mean: a 26-week plan
   * four weeks from race day is in its taper, not "compressed".
   *
   * Omitted (or shorter than the weeks remaining, which can only mean a
   * stale or corrupt carry) → falls back to the old behaviour exactly:
   * position 0 of a block as long as the time left. That keeps every
   * existing caller and test byte-identical, which is why this is additive.
   */
  planTotalWeeks?: number;
  /**
   * Run24 (2), deep dive D3: the carried plan's own choice of a shorter
   * base (`RunPlan.shortBase`), read when `planTotalWeeks` carries the
   * block. A fresh block decides it here: a regular runner whose own week
   * is above the plan's base (`OwnWeek`). Absent on a carried block: the
   * plan's base is `BASE_SHARE`, so a plan made without the choice keeps
   * its phases.
   */
  shortBase?: boolean | null;
  /**
   * Run17 — the runner's CONFIRMED easy pace in seconds per km, resolved by
   * the caller through `planningEasyPaceSPerKm(profile.runFitness)` (which
   * applies RUN-EV-08's prescription gate). Decides which long-run tiers the
   * 150-minute ceiling allows for THIS runner and therefore the peak the
   * ramp climbs to. Null/omitted → the nominal template minutes, which is
   * byte-identical to the pre-Run17 output. Every live regen path must thread
   * it (the tuning pattern) or a benchmarked runner's plan silently reverts
   * to the nominal ceiling on the weekly refresh.
   */
  easyPaceSPerKm?: number | null;
  /**
   * Run20 (5): the day a new runner's first weeks end (`newRunnerUntil`). A
   * week that starts before it gets no tempo or intervals, in build or
   * taper, and every run in it but the race is the week's run-walk session
   * (`runWalkTemplateIdForWeek`). Null/omitted → no new runner's weeks,
   * byte-identical to before. Every live path threads it, from the profile
   * (`profileNewRunnerUntil`) or, at setup, from the answer just given.
   */
  newRunnerUntil?: string | null;
  /**
   * Run24 (8): the runner came through the starter goal
   * (`cameThroughStarter`), so the block holds no tempo or 1 km reps until
   * they have run 40 minutes in one go, as a block begun inside a new
   * runner's first weeks does. Only the quality: their first weeks are
   * over.
   */
  cameThroughStarter?: boolean;
  /**
   * The plan's lead-in week (`RunPlan.leadInWeek`), the Monday of the week a
   * plan made partway through it starts in. A plan made Thursday to Sunday
   * (`startsPartway`) starts its first week on the Monday after, and the
   * days left before it are a lead-in: easy runs only, no long run and no
   * tempo or intervals, and not one of the race's weeks. A fresh plan
   * (no `planTotalWeeks`) works this out from `currentDate`; a plan carried
   * on keeps the lead-in it was made with through this, while that week
   * lasts.
   */
  leadInWeek?: string | null;
  /**
   * The person's recent saved runs (`fetchRecentRunning`, the read the
   * layoff comes from), for a running starting point to climb from what was
   * done in this week's plan and to size its rungs at their own pace when
   * there is no confirmed one (`runningClimb`). Null or absent: not known,
   * and the climb goes by the calendar, as for the weeks ahead.
   */
  recentRuns?: readonly DatedRun[] | null;
  /**
   * The day `recentRuns` were read. The weeks after its week haven't been
   * run yet, so they climb as if followed, at the runs' pace (the weeks
   * ahead the outline shows). Absent: `currentDate`.
   */
  recentRunsAsOf?: string;
  /** The return from a break the runs and the missed plan show
   *  (`comingBackOn`), which its weeks climb back from (`onReturn`). Null:
   *  none. Absent: the one the runs show by themselves, ten days or
   *  more with no plan to have missed runs of (`isReturnFrom`). */
  comingBack?: ComingBack | null;
  /** The runs a return from a break is read from, the ones marked done by
   *  hand beside the saved (`runsForReturn`). Absent: `recentRuns`. */
  returnRuns?: readonly DatedRun[] | null;
  /**
   * The block's inputs as its plan keeps them (`RunPlan.blockInputs`):
   * the pace its distances are sized at without a confirmed benchmark, the
   * longest long run it has held and a beginner's first quality week. Read
   * from these rather than from `recentRuns`, so a week is rebuilt the same
   * whichever runs were read. Read with `planTotalWeeks` alone: a fresh
   * block works them out (`RacePlanV2Output.blockInputs`), and a carried
   * one from before they were kept reads them from `recentRuns` as each
   * rebuild did.
   */
  blockInputs?: RaceBlockInputs | null;
}

export interface RacePlanV2Output {
  /** The plan's weeks from the one `weekStart` names, or from its first
   *  week when that one is the lead-in: race week is the last. */
  totalWeeks: number;
  /** The lead-in week's Monday when `weeks[0]` is a lead-in, else null
   *  (`RacePlanV2Input.leadInWeek`). */
  leadInWeek: string | null;
  /** True when totalWeeks < race-config minWeeks. UI flags this as
   *  "compressed" so user knows the plan was shortened from the
   *  ideal. */
  compressed: boolean;
  /** Run9 phase-3 (Slice B): true when totalWeeks fell below the taper-safe
   *  floor (= taperWeeks + 1). The week content is then the "finish-safely"
   *  shape — all easy, no quality, the long run capped at baseLongKm.
   *  `belowFloor` implies `compressed`. */
  belowFloor: boolean;
  /** Run24 (2): whether the block's base is its shorter share, as the plan
   *  carried it or, for a fresh block, as decided here. The record keeps it
   *  (`RunPlan.shortBase`). */
  shortBase: boolean;
  /** Week-by-week scheduled runs. weeks[0] is the current week: the
   *  lead-in, when there is one, then the plan's weeks. */
  weeks: ScheduledRunDay[][];
  /** The block inputs this plan was built from, with `weeks[0]`'s long
   *  run held, for the plan to keep (`RacePlanV2Input.blockInputs`).
   *  Absent only for a carried block from before they were kept that had
   *  no runs read, which reads them again on its next rebuild. */
  blockInputs?: RaceBlockInputs;
}

/** V2 race-prep generator. Drives from weekSchedule, applies
 *  compressed-plan safety rules, emits v2-shaped runDays. */
export function generateRacePlanV2(input: RacePlanV2Input): RacePlanV2Output {
  const config = RACE_CONFIGS[input.raceGoal.distance];
  const tuning = input.tuning ?? DEFAULT_RUN_TUNING;
  /* Run26 (2): an ultra, or a trail race at any distance, sizes its long
     runs in time on feet; a trail race's sessions are by effort, with
     climbs, and downhill running where its descents are a large part of
     it; an ultra holds back-to-back runs in its last build weeks. */
  const ultra = isUltraDistance(input.raceGoal.distance)
    ? input.raceGoal.distance
    : null;
  const trail = isTrailRace(input.raceGoal);
  const descentHeavy = isDescentHeavy(input.raceGoal);
  const target = parseLocalDate(input.raceGoal.targetDate);
  // Normalised to the anchor, the way `migrateProgramState` normalises its
  // weekStart: `buildRunDayV2` already keys every run to the week that
  // CONTAINS this date, so the week arithmetic below has to start from the
  // same day or the final week's start and the race's key disagree by up
  // to six days. Production passes an on-anchor key; a caller handing in a
  // mid-week date now gets the same plan it would from that week's Monday.
  const weekStartDate = startOfLocalWeek(parseLocalDate(input.weekStart));
  // R2: calendar weeks from the CURRENT week through the race's week,
  // measured from the week's first day — the same origin the weeks are laid
  // out from. Before this it was `ceil((target - currentDate) / 7d)`: a count
  // from TODAY, laid out from the week's FIRST day. Those agree only when
  // today is the first day and the race is not on one; a plan started on the
  // week's last day undercounted by one for every race weekday, which put
  // the race a full week past the sequential final week (#2264 re-keyed the
  // race week to the event's calendar week so the rows at least landed on
  // the right dates, and left the count itself to this change), and a race
  // exactly N weeks out on the anchor day past its own plan even from a
  // fresh Monday start.
  const calendarWeeks = raceCalendarWeeks(weekStartDate, target);
  const thisWeekKey = localWeekKey(weekStartDate);

  // `calendarWeeks` is weeks REMAINING, this one included. The block may be
  // longer — see `planTotalWeeks`. A carry shorter than the time left is
  // stale or corrupt, so it is ignored rather than trusted, unless this week
  // is the plan's lead-in, which comes before its first week.
  const carried =
    input.planTotalWeeks != null && Number.isFinite(input.planTotalWeeks)
      ? input.planTotalWeeks
      : null;
  /** The plan's own lead-in, carried on while its week lasts. */
  const carriedLeadIn =
    carried !== null &&
    input.leadInWeek === thisWeekKey &&
    carried === calendarWeeks - 1;
  const leadIn =
    calendarWeeks >= 2 &&
    (carriedLeadIn ||
      // A fresh plan, or one whose carry is ignored: made today.
      ((carried === null || carried < calendarWeeks) &&
        startsPartway(input.currentDate) &&
        localWeekKey(parseLocalDate(input.currentDate)) === thisWeekKey));
  /** The plan's weeks from its current week, or from its first when this
   *  one is the lead-in. */
  const totalWeeks = leadIn ? calendarWeeks - 1 : calendarWeeks;
  /** Whether the block is the carried plan's, which keeps what it was made
   *  with (`shortBase`, `blockInputs`), rather than a fresh one. */
  const carriedBlock = carried !== null && carried >= totalWeeks;
  /** The plan's weeks, the rolling base before its race block included. */
  const planWeeks = carriedBlock ? carried : totalWeeks;
  /* Run24 (3), deep dive D9: a race block runs at most
     `RACE_BLOCK_MAX_WEEKS`, the plan's last weeks; the weeks before it are a
     rolling base (`rollingBase`). Every week index below is the block's,
     negative before it. */
  const preBlock = raceBlockStart(planWeeks, input.raceGoal.distance);
  const blockWeeks = planWeeks - preBlock;
  /** How many weeks of the plan are already behind the runner: 0 when the
   *  plan is fresh, which is what makes the fallback byte-identical, and -1
   *  in its lead-in week. */
  const planStart = leadIn ? -1 : planWeeks - totalWeeks;
  /** This week's index in the race block: negative in the rolling base
   *  before it, and in the lead-in. */
  const startIndex = planStart - preBlock;
  const runsReadOn = input.recentRunsAsOf ?? input.currentDate;
  /* Eng1 call 14 (Run20 (5) changed): a new runner's run-walk ladder moves
     on the weeks they do, as the starter goal's does: the block keeps where
     it stands (`RaceBlockInputs.runWalk`), each rebuild weighs the weeks
     done since by the runs read, and a week not done holds its stage, so
     the first weeks end later (`runWalkProgressFor`). A fresh block begins
     it at the calendar's day; a carry the block ignores, as its other
     inputs. */
  const runWalk = runWalkProgressFor({
    stored:
      carriedBlock && isRaceBlockInputs(input.blockInputs)
        ? input.blockInputs.runWalk
        : undefined,
    calendarUntil: input.newRunnerUntil,
    weekKey: thisWeekKey,
    runsReadOn,
    runs: input.recentRuns ?? null,
    runDays: input.weeklyRunDays,
  });
  /** The day a new runner's first weeks end, as the weeks done have moved
   *  it. */
  const newRunnerUntil = runWalk?.until ?? null;
  /** A3: and the day their build counts from, as the runs done have. */
  const newRunnerFrom = runWalk?.buildFrom;

  // Both of these describe the BLOCK, not the days left. Deriving them from
  // weeks-remaining meant every plan became "compressed" in its final weeks —
  // which is why a real marathon taper had ZERO quality: the taper branch is
  // gated on `!compressed`, so the one session Bosquet et al. (2007) say must
  // survive a taper (intensity maintained, volume cut) was the one thing
  // dropped. Reading the block length fixes that as a consequence.
  //
  // Judged on the weeks the runner can TRAIN in (`trainingWeeksOf`), not on
  // the calendar block: for a fresh plan that is `raceTrainingWeeks`, and
  // because the race's weekday is fixed it is the same number on every
  // carried regen.
  const raceBehind = input.raceBehind ?? null;
  const trainingWeeks = Math.max(
    1,
    trainingWeeksOf(planWeeks, target) -
      // The weeks kept easy after a marathon build nothing.
      easyWeeksIn(raceBehind, input.raceGoal.targetDate, planWeeks)
  );
  const compressed = trainingWeeks < config.minWeeks;
  // Run9 phase-3 (Slice B): below the taper-safe floor (= taperWeeks + 1),
  // compressing is no longer safe — the week content flips to "finish-safely"
  // (all easy, no quality, the long run capped at baseLongKm so there are no
  // week-over-week jumps). belowFloor implies compressed by construction
  // (floor <= minWeeks for every distance).
  const belowFloor = trainingWeeks < getRaceFloorWeeks(input.raceGoal.distance);
  /* A1, A2: a runner coming back from a break is given the plan's own weeks
     along the return's ramp (`onReturn`), so the plan below is built as if
     they had never stopped. */
  const returnRuns = input.returnRuns ?? input.recentRuns ?? null;
  const comingBack =
    input.comingBack === undefined
      ? comingBackOn(returnRuns ?? [], runsReadOn, null)
      : input.comingBack;
  /* Run15 — see `recentLayoff` on the input: away three weeks or more, with
     no runs read to climb back from. */
  const detrained = input.recentLayoff === "detrained" && !comingBack;
  const gapAlone = input.recentLayoff !== "none" && !comingBack;
  /* B4, C2: the weeks of a new block that begin inside the recovery from the
     race before it are easy, without so much as strides: a half set eight
     days after a marathon had 1 km repeats at day 17 and race pace at 21. */
  const recoveringUntil = racedUntil(returnRuns, runsReadOn, raceBehind);
  const recoversIn = (blockWeek: number) =>
    recoveringUntil !== null &&
    localDateString(
      addLocalDays(weekStartDate, (blockWeek - startIndex) * 7)
    ) <= recoveringUntil;

  // `offset` walks the CALENDAR (weeks[0] is always this week); `w` is the
  // runner's position in the BLOCK, which drives phase and load. They
  // coincide exactly when startIndex is 0, i.e. on a fresh plan. The block
  // is sized from the week's first day, so the final week IS the race's
  // calendar week — no re-keying of the race phase is needed.
  /* Run20 (5): whether a week of the block, by its index, starts before a
     new runner's first weeks end. The build's ladder walk asks it of the
     block's earlier weeks too, so a ladder starts at its first rung when the
     six weeks are over (Run20 (4)). */
  const isNewRunnerWeek = (blockWeek: number) =>
    !!newRunnerUntil &&
    localDateString(addLocalDays(weekStartDate, (blockWeek - startIndex) * 7)) <
      newRunnerUntil;
  // A block begun as a beginner keeps its spaced schedule throughout.
  // Lifting the cap automatically after six calendar weeks would create a
  // new 3-to-6-day frequency jump without evidence of readiness. The block
  // origin survives weekly regeneration through planTotalWeeks.
  const beginnerBlock =
    !!newRunnerUntil &&
    localDateString(addLocalDays(weekStartDate, -Math.max(0, planStart) * 7)) <
      newRunnerUntil;
  /** A3: a new runner's first plan for a 5K or a 10K: one whose first week
   *  was inside the window their long run is held in, the run-walk weeks and
   *  the build to 40 minutes in one go. A half's or a marathon's climbs the
   *  plans' own ladder from that window: on the closer rungs it ran out of
   *  weeks before the race, and the simulated new runner's marathon was one
   *  to five minutes slower with no fewer injuries. */
  const newRunnerBlock =
    (input.raceGoal.distance === "5k" || input.raceGoal.distance === "10k") &&
    newRunnerHoldsLongRun(
      localWeekKey(addLocalDays(weekStartDate, -Math.max(0, planStart) * 7)),
      newRunnerUntil,
      newRunnerFrom
    );
  /** Run24 (5): a runner whose starting point says they run regularly. */
  const regularRunner =
    isRunningBaseline(input.runningBaseline) &&
    input.runningBaseline.experience === "regular";
  /* Run24 (1), (2) and (8): what sizes the block is worked out when the
     block is made and kept on its plan (`RaceBlockInputs`), so a week
     rebuilt on a rollover or an edit reads the same whichever runs were
     read, or none. Read again from each rebuild's runs, a failed read, or a
     few seconds' drift in the month's pace, moved the first weeks' long run
     a rung, and a race in the month lifted a marathon's ceiling until it
     left the window. A confirmed benchmark is the runner's own, read from
     the profile, and sizes the block while it stands. A carry the block
     ignores (above) starts it afresh, its inputs too. */
  const kept =
    carriedBlock && isRaceBlockInputs(input.blockInputs)
      ? input.blockInputs
      : null;
  /** A carried block from before its inputs were kept. */
  const unkept = carriedBlock && !kept;
  const startingPoint = raceBlockStartingPoint(input.runningBaseline);
  const readPace = input.recentRuns
    ? recentPace(input.recentRuns, runsReadOn)
    : null;
  /** The pace the block is sized at without a confirmed benchmark: the
   *  recent runs' when the block was made, kept. A block made with none
   *  read (setup reads none) takes the first pace a rebuild reads, once, so
   *  a runner with no benchmark is sized at their own pace (Run24 (1)); a
   *  new starting point, the runner saying how they run now, reads it
   *  again, keeping the last if the read fails and they gave no pace of
   *  their own. */
  const statedPace = statedPaceSPerKm(input.runningBaseline);
  const runsPaceSPerKm =
    kept?.runsPaceSPerKm != null && kept.startingPoint === startingPoint
      ? kept.runsPaceSPerKm
      : (readPace ?? (statedPace ? null : (kept?.runsPaceSPerKm ?? null)));
  /** The pace the block's distances are sized at: the confirmed easy pace,
   *  else the runs' own, else the longest run's they gave (C1), else the
   *  template minutes. Sizes only: a prescription keeps the confirmed pace
   *  alone (RUN-EV-08). */
  const blockPace = input.easyPaceSPerKm ?? runsPaceSPerKm ?? statedPace;
  /** The ladder in km this plan's long runs climb: a new runner's own
   *  (A3), else the plans'. A plan in time climbs its own in its block. */
  const kmLadder = newRunnerBlock
    ? newRunnerLadder(blockPace, input.raceGoal.distance)
    : KM_LADDER;
  const ladder = sizesLongRunsInTime(input.raceGoal) ? TIME_LADDER : kmLadder;
  /* Eng1 call 10 (owner, 28 November 2026): every minutes check of the
     block (the runner's time limits, the week held to 15% over the last,
     the taper's minutes) sizes a run at the block's pace too, confirmed or
     else the kept recent pace, as the ceiling and the climb already do. At
     the template minutes (5:37 /km on the long-run ladder) a 90-minute
     long-run limit gave a runner at 7:30 /km 16 km long runs, 120 minutes
     of running. What a run shows stays the confirmed pace's (Run21 (5)). */
  const minutesPace = blockPace;
  /* B1: the session library sized for this runner: by time once their
     kilometre repeat takes over five minutes. */
  const dose = libraryDoseFor(blockPace);
  /* Run24 (8): a block whose quality waits for a 40-minute run: one begun
     as a new runner, or a runner who came through the starter goal. */
  const qualityWaits = beginnerBlock || input.cameThroughStarter === true;
  /* Run24 (8): a beginner's first quality week, once the runs have shown
     it, is kept, so a read that fails, or a month whose 40-minute run has
     left it, doesn't take quality back out of the block. */
  const beginnerQualityFrom = qualityWaits
    ? keptBeginnerQualityWeek(kept?.qualityFrom, input.recentRuns)
    : null;
  /** The longest long run the block has held, km. A fresh block has held
   *  none; a carried one from before this was kept starts from the
   *  farthest run of the month, which its rebuilds read as that. */
  const heldLongKm = kept
    ? kept.heldLongKm
    : unkept && input.recentRuns
      ? (recentRunning(
          input.recentRuns,
          localDateString(addLocalDays(parseLocalDate(runsReadOn), 1))
        ).longestKm ?? 0)
      : 0;
  /* B4: a block under its distance's minimum weeks keeps the ordinary rules
     for a runner already running what the full-length plan would have reached
     by the week this one starts at (`readyForShortRunway`). Asked when the
     block is made and, while the answer is no, on the rebuilds of its first
     four weeks: setup reads no runs, so a runner who joins with a race close
     shows it by the faster session they then run. Kept once yes. Not a
     beginner's block, a detrained runner's, nor one below the taper-safe
     floor, whose weeks are easy whoever runs them. */
  const readyShort =
    kept?.readyShort === true ||
    (compressed &&
      !belowFloor &&
      !detrained &&
      !beginnerBlock &&
      planStart < READY_ASKED_WEEKS &&
      isRunningBaseline(input.runningBaseline) &&
      readyForShortRunway({
        experience: input.runningBaseline.experience,
        ranFasterSession: ranFasterSessionLately(input.recentRuns, runsReadOn),
        now: runningLoadNow(
          input.runningBaseline,
          input.recentRuns ?? [],
          runsReadOn
        ),
        planHolds: () =>
          fullPlanLoadBy(input, {
            weekStartDate,
            weeksLeft: totalWeeks,
            fullWeeks: config.minWeeks + (planWeeks - trainingWeeks),
            paceSPerKm: blockPace,
          }),
      }));
  /** Whether the block's faster running is held for its few weeks. */
  const heldShort = compressed && !readyShort;
  /** The inputs to keep, with the long run of `weeks[0]`, the week being
   *  reached, held too. None for a carried block from before they were kept
   *  that had no runs read, which reads them again on its next rebuild. */
  const blockInputsFor = (
    weeks: readonly ScheduledRunDay[][]
  ): RaceBlockInputs | undefined => {
    if (unkept && !input.recentRuns) return undefined;
    let held = heldLongKm;
    let heldMinutes = kept?.heldLongMinutes ?? 0;
    for (const run of weeks[0] ?? [])
      if (run.type === "long") {
        const config = RUN_TEMPLATES.find(
          (t) => t.id === run.templateId
        )?.config;
        held = Math.max(held, config?.targetDistanceKm ?? 0);
        if (config?.timeOnFeet)
          heldMinutes = Math.max(
            heldMinutes,
            config.targetDurationMinutes ?? 0
          );
      }
    return {
      startingPoint,
      runsPaceSPerKm,
      heldLongKm: held,
      // Run26 (2): a plan in time keeps its own (`peakLong`).
      ...(ladder.inTime ? { heldLongMinutes: heldMinutes } : {}),
      ...(beginnerQualityFrom !== null
        ? { qualityFrom: beginnerQualityFrom }
        : {}),
      ...(runWalk ? { runWalk } : {}),
      ...(readyShort ? { readyShort } : {}),
    };
  };

  const availableRunSlots = input.weekSchedule
    .filter((d) => d.type === "run" || d.type === "both")
    .map((d) => d.day);
  if (availableRunSlots.length === 0) {
    // No run slot at all. Setup and the run plan editor start a race plan
    // at two run days (Pgm7 A7); a plan already on one keeps it (Pgm5), and
    // a week with none is a defensive fallback: an empty plan.
    return {
      totalWeeks,
      leadInWeek: leadIn ? thisWeekKey : null,
      compressed,
      belowFloor,
      shortBase: carriedBlock && input.shortBase === true,
      weeks: [],
      blockInputs: blockInputsFor([]),
    };
  }
  /* Run24 (1), deep dive D1: the marathon's long run may take three hours
     at the block's pace, and is never held under the longest long run the
     block has held (`RaceBlockInputs.heldLongKm`), so a benchmark accepted
     mid-block cannot lower the plan below one already in it. A run that was
     no long run of the plan, a race among them, doesn't lift it. 5K to half
     keep the 150 minutes at the confirmed pace. */
  /** The ceiling on the kilometre ladder, which a plan in time keeps for
   *  the rolling base before its block. */
  const kmCeiling: LongRunCeiling = {
    paceSPerKm: blockPace,
    maxMinutes:
      input.raceGoal.distance === "marathon" || ultra
        ? MARATHON_LONG_RUN_MAX_MINUTES
        : LONG_RUN_MAX_MINUTES,
    floorKm: heldLongKm,
  };
  /* Run26 (2): a plan in time on feet sizes its long runs from the
     distance's kilometres at the block's pace, else the ladder's nominal
     one, and the race's climb (`climbEffortFactor`, ITRA's km-effort), and
     clamps them to its time: an ultra's own (`ULTRA_LONG_RUN_MAX_MINUTES`),
     a trail marathon's three hours, a shorter trail race's 150 minutes. */
  const inMinutes = (km: number) =>
    (km *
      (blockPace ?? NOMINAL_LONG_PACE_S_PER_KM) *
      climbEffortFactor(input.raceGoal)) /
    60;
  const longCeiling: LongRunCeiling | null = ladder.inTime
    ? {
        paceSPerKm: null,
        maxMinutes: ultra
          ? ULTRA_LONG_RUN_MAX_MINUTES[ultra]
          : input.raceGoal.distance === "marathon"
            ? MARATHON_LONG_RUN_MAX_MINUTES
            : LONG_RUN_MAX_MINUTES,
      }
    : kmCeiling;
  /** The plan's opening and peak long runs, in its ladder's size. */
  const baseLong = ladder.inTime
    ? inMinutes(config.baseLongKm)
    : config.baseLongKm;
  /* A plan in time never peaks under the long run its block has held
     (`RaceBlockInputs.heldLongMinutes`), so a pace confirmed mid-block,
     which sizes the block shorter, does not take back a long run already
     run, as the marathon's ceiling does not (Run24 (1)). */
  const peakLong = ladder.inTime
    ? Math.max(inMinutes(config.peakLongKm), kept?.heldLongMinutes ?? 0)
    : config.peakLongKm;
  /* Run24 (2), deep dive D3: a block starts from the runner's own week
     where it is above the plan's base (`OwnWeek`). Not a new runner's
     block, nor a detrained runner's, whose starting point is from before
     the gap. The minutes are at the block's pace (`blockPace`), the one
     the climb uses. */
  const ownWeekOn = (onLadder: LongLadder, openingLong: number) =>
    detrained || beginnerBlock
      ? null
      : ownWeekOf({
          baseline: isRunningBaseline(input.runningBaseline)
            ? input.runningBaseline
            : null,
          paceSPerKm: blockPace,
          atRacePace: !!input.easyPaceSPerKm,
          weeklyRunDays: input.weeklyRunDays,
          runSlots: availableRunSlots.length,
          openingLongKm: openingLong,
          ladder: onLadder,
        });
  /** The runner's own week on the kilometre ladder, which a rolling base
   *  before the block is run on. */
  const kmOwnWeek = ownWeekOn(KM_LADDER, config.baseLongKm);
  /** The runner's own week on the plan's ladder (Run26 (2)). */
  const baselineOwnWeek = ladder.inTime
    ? ownWeekOn(ladder, baseLong)
    : kmOwnWeek;
  /** B5: the minutes a regular runner above the plan's base runs now,
   *  which a week is topped up to (`fillToOwnWeek`). */
  const ownMinutes: OwnWeekMinutes | null = baselineOwnWeek
    ? ownWeekMinutes(
        input.runningBaseline,
        Math.min(input.weeklyRunDays, availableRunSlots.length),
        input.recentRuns ? { runs: input.recentRuns, asOf: runsReadOn } : null
      )
    : null;
  /* Run24 (3), deep dive D9: the weeks before a capped block are a rolling
     run (`raceBaseRolling`) on the cycle that runs on into the block's
     step-backs, opening where the block would and climbing to the long run
     for the race's distance, with light quality in turn. */
  const stepsBack = (w: number) =>
    w >= 0
      ? isRunStepBackWeek(w, blockWeeks, input.raceGoal.distance)
      : w >= -preBlock && isRollingStepBack(w + preBlock, preBlock);
  /** The kilometre ladder's rungs in minutes at the block's pace, which a
   *  new runner's window holds the rolling base's long run to. */
  const kmLadderMinutes = kmLadder.tiers.map((tier) =>
    tierMinutesForRunner({ km: tier.size, minutes: tier.minutes }, blockPace)
  );
  const rollingBase =
    preBlock > 0
      ? rollingRun({
          spec: {
            ...raceBaseRolling(input.raceGoal.distance),
            startLongKm: config.baseLongKm,
          },
          isStepBack: (k) => stepsBack(k - preBlock),
          own: kmOwnWeek,
          longerRuns: ownMinutes?.longerRuns ?? false,
          ownWeekMinutes:
            kmOwnWeek && isRunningBaseline(input.runningBaseline)
              ? input.runningBaseline.weeklyMinutes
              : undefined,
          detrained,
          easyPaceSPerKm: input.easyPaceSPerKm,
          ladders: dose.ladders,
          ceiling: kmCeiling,
          ladder: kmLadder,
          newRunnerSteps: newRunnerBlock,
          holdsNoQuality: (k) => holdsNoQuality(k - preBlock),
          holdsNoStrides: (k) => recoversIn(k - preBlock),
          gentler: tuning.difficulty === "gentler",
          holdsTrial: (k) => trialTakesSession(k - preBlock),
          newRunnerLongRung: (k) =>
            newRunnerLongRungCap(
              localDateString(
                addLocalDays(weekStartDate, (k - preBlock - startIndex) * 7)
              ),
              newRunnerUntil,
              kmLadderMinutes,
              newRunnerFrom
            ),
        })
      : null;
  /** The runner's own week, which the block starts from: after a rolling
   *  base, where that base has got to by the block's first week, so the
   *  block opens on the weeks before it rather than under them. A new
   *  runner's too: the base was theirs, and their fits hold the block's runs
   *  to what their running has built to, as they held the base's. */
  const ownWeek = ((): OwnWeek | null => {
    if (!rollingBase || detrained) return baselineOwnWeek;
    const open = rollingBase.levelAt(preBlock);
    // Run26 (2): a block in time opens on the time the rolling base's long
    // run took, the rung at or under it.
    const longKm = ladder.inTime
      ? ladder.tiers.find(
          (t) =>
            t.id ===
            longTierForKm(
              inMinutes(kmLadder.tiers[open.longRung].size),
              null,
              longCeiling,
              ladder
            )
        )!.size
      : kmLadder.tiers[open.longRung].size;
    if (longKm <= baseLong && open.easyMinutes <= EASY_BASE_MINUTES)
      return baselineOwnWeek;
    const cap =
      Math.min(input.weeklyRunDays, availableRunSlots.length) >=
      OWN_EASY_CAP_RUN_DAYS
        ? OWN_EASY_CAP_MINUTES
        : EASY_PEAK_MINUTES;
    return {
      longKm: Math.max(longKm, baselineOwnWeek?.longKm ?? 0),
      easyMinutes: Math.max(
        open.easyMinutes,
        baselineOwnWeek?.easyMinutes ?? 0
      ),
      easyPeakMinutes: Math.max(
        baselineOwnWeek?.easyPeakMinutes ?? 0,
        Math.min(cap, open.easyMinutes * OWN_PEAK_SHARE)
      ),
    };
  })();
  /* Run24 (2), deep dive D3: a regular runner whose own week is above the
     plan's base (`ownWeek`, so not a new runner's block nor a detrained
     one) gets a shorter base (`SHORT_BASE_SHARE`): base weeks hold no
     quality, and their easy running is the week they already run. Decided
     when the block is made; a carried block keeps the plan's choice, so its
     phases do not move as the starting point or the runs read change. */
  const shortBase = carriedBlock
    ? input.shortBase === true
    : // The runner's own week, not where a rolling base before the block
      // takes them (Run24 (3)): the base is the plan's, not theirs.
      baselineOwnWeek !== null &&
      isRunningBaseline(input.runningBaseline) &&
      input.runningBaseline.experience === "regular";
  /** The phase of week `w` of the block, by the plan's own base share. */
  const phaseOf = (w: number) =>
    getPhaseForWeek(w, blockWeeks, input.raceGoal.distance, shortBase);
  /** The long run's base and peak for the ramp: the plan's, or from the
   *  runner's own week, a peak `OWN_PEAK_SHARE` above their longest. */
  const rampBaseLongKm = ownWeek?.longKm ?? baseLong;
  const rampPeakLongKm = Math.max(
    peakLong,
    ownWeek ? ownWeek.longKm * OWN_PEAK_SHARE : 0
  );
  // Run22: the sizes the ramp gives the last build week's easy run and
  // medium-long run. A stepped taper week takes its shares of the minutes
  // that week holds (`taperBuild`), which are these where no fit shortened
  // them, and these stand in for a run the week doesn't hold.
  const lastBuildWeek = {
    weekIndex: lastRampWeekOf(
      blockWeeks,
      TAPER_WEEKS_BY_DISTANCE[input.raceGoal.distance]
    ),
    totalWeeks: blockWeeks,
    taperWeeks: TAPER_WEEKS_BY_DISTANCE[input.raceGoal.distance],
    volume: tuning.volume,
    own: ownWeek,
  };
  const lastBuildEasyMinutes = tierMinutesOfEasy(
    easyTierForMinutes(easyRunMinutesForWeek(lastBuildWeek))
  );
  const lastBuildMediumLongMinutes = tierMinutesOfEasy(
    easyTierForMinutes(
      mediumLongMinutesForWeek({
        ...lastBuildWeek,
        distance: input.raceGoal.distance,
      })
    )
  );

  /* Run24 (8): a block begun as a new runner holds no tempo or intervals
     until the runner has run 40 minutes in one go
     (`beginnerQualityWeek`), its first weeks or not; the build's easy weeks
     keep their strides until then. Without the runs it is not known, so the
     block holds none (`beginnerQualityFrom`, kept once known). Asked of
     the block's earlier weeks too, so a ladder starts at its first rung
     when quality begins (Run20 (4)). */
  const holdsNoQuality = (blockWeek: number) =>
    recoversIn(blockWeek) ||
    isNewRunnerWeek(blockWeek) ||
    (qualityWaits &&
      (beginnerQualityFrom === null ||
        localDateString(
          addLocalDays(weekStartDate, (blockWeek - startIndex) * 7)
        ) < beginnerQualityFrom));
  /** Run23: how far up the long-run ladder the block's weeks have climbed. */
  const climb: LongRunClimb = new Map();
  /** The rung a new runner's window holds the long run of block week `w`
   *  to, its rungs' minutes at the block's pace (`newRunnerLongRungCap`);
   *  null past the window and for anyone else. */
  const ladderMinutes = ladder.tiers.map((tier) =>
    ladder.inTime
      ? tier.minutes
      : tierMinutesForRunner(
          { km: tier.size, minutes: tier.minutes },
          blockPace
        )
  );
  const newRunnerLongRung = (w: number): number | null => {
    const held = newRunnerLongRungCap(
      localDateString(addLocalDays(weekStartDate, (w - startIndex) * 7)),
      newRunnerUntil,
      ladderMinutes,
      newRunnerFrom
    );
    if (held !== null || w !== 0 || !beginnerBlock || !rollingBase) return held;
    // The block's first week after a beginner's rolling base, whose long
    // run the window held: a rung past the longest the base reached, on
    // the block's ladder, not the plan's base long run.
    const baseRung = rollingBase.highestRungThrough(preBlock - 1);
    if (baseRung < 0) return 0;
    const baseMinutes = kmLadderMinutes[baseRung];
    let rung = -1;
    ladderMinutes.forEach((minutes, i) => {
      if (minutes <= baseMinutes) rung = i;
    });
    // A new runner's 5K or 10K ladder ends at the race, which a long base
    // may have reached.
    return Math.min(ladderMinutes.length - 1, rung + 1);
  };
  /** The block's weeks whose long run a return from a break holds under the
   *  plan's, as each is fitted (`fittedWeek`). */
  const longHeldBack = new Set<number>();
  const baseLongRung = ladder.tiers.findIndex(
    (t) =>
      t.id ===
      longTierForKm(baseLong, input.easyPaceSPerKm ?? null, longCeiling, ladder)
  );
  /** Week `w` of the block, before the fits below (`fittedWeek`). A week
   *  behind the runner has a negative `offset`: the taper's walk of the
   *  build builds those (`taperBuild`). */
  const blockWeekRunsAsRamped = (w: number): ScheduledRunDay[] => {
    const offset = w - startIndex;
    const weekStart = addLocalDays(weekStartDate, offset * 7);
    // Established blocks retain chosen training/taper frequency unchanged.
    const runEligibleSlots = beginnerBlock
      ? starterRunSlots(input.weekSchedule)
      : availableRunSlots;
    // The lead-in, before the plan's first week: an easy run on each of
    // the week's run days from today (Run19), so the running starting point
    // fits the runs the lead-in holds. No long run and no tempo or
    // intervals: the plan's first long run is the next weekend's (Run20
    // (2)).
    if (w < -preBlock)
      return runEligibleSlots
        .map((dayIndex) =>
          buildRunDayV2({
            dayIndex,
            templateId: "easy_30",
            type: "easy",
            weekStart,
          })
        )
        .filter((run) => !run.date || run.date >= input.currentDate)
        .sort((a, b) => weekPosition(a.dayIndex) - weekPosition(b.dayIndex));
    // Run24 (3): a week of the rolling base before the block.
    if (w < 0 && rollingBase)
      return rollingBase.weekRuns(
        w + preBlock,
        weekStart,
        runEligibleSlots,
        input.weekSchedule
      );
    const phase = phaseOf(w);
    const week: ScheduledRunDay[] = [];
    // Run20 (5): a new runner's first weeks hold no tempo or intervals.
    const newRunnerWeek = isNewRunnerWeek(w);
    /* Run24 (8), deep dive D6: a block begun as a new runner, past its
       run-walk weeks and before it holds quality, has 6 x 1 minute
       pick-ups by time in place of its strides every other week. */
    const stridesRunOf = (id: string) =>
      recoversIn(w)
        ? id
        : qualityWaits && !newRunnerWeek && holdsNoQuality(w) && w % 2 === 1
          ? pickUpsVariantOf(id)
          : stridesVariantOf(id);
    const longSlot = pickLongRunSlot(runEligibleSlots, input.weekSchedule);
    /** The week's run days besides the long run. */
    const runDays = runEligibleSlots.filter((d) => d !== longSlot);

    // Easy runs ramp with the long run in base/build. Race and below-floor
    // weeks stay at the base duration — cutting easy volume IS what those
    // weeks are for. A taper week steps down from the last build week's
    // runs as that week holds them (Run22), each in the plan's own sizes and
    // never under the base 30; the week before race week is at the base, as
    // every taper week once was.
    const taperShare =
      phase === "taper"
        ? taperStepShare({
            weekIndex: w,
            totalWeeks: blockWeeks,
            taperWeeks: TAPER_WEEKS_BY_DISTANCE[input.raceGoal.distance],
            fromStart: taperStart !== null,
          })
        : null;
    const taperStep = (buildMinutes: number) =>
      easyTierForMinutes(
        Math.max(EASY_BASE_MINUTES, (taperShare ?? 0) * buildMinutes)
      );
    const easyId =
      (belowFloor && !taperShare) ||
      phase === "race" ||
      (phase === "taper" && !taperShare)
        ? "easy_30"
        : phase === "taper"
          ? taperStep(taperBuild().easyMinutes)
          : easyTierForMinutes(
              easyRunMinutesForWeek({
                weekIndex: w,
                totalWeeks: blockWeeks,
                taperWeeks: TAPER_WEEKS_BY_DISTANCE[input.raceGoal.distance],
                volume: tuning.volume,
                own: ownWeek,
              })
            );
    // RUN-EV-11: ONE easy slot per base/build week is the medium-long run,
    // with a distance-aware ceiling (see MEDIUM_LONG_PEAK_MINUTES). Race and
    // below-floor weeks keep every run short — that cut is the point of
    // those weeks — and a detrained returner gets no medium-long for the
    // same reason they get no quality: no base to load. A stepped taper
    // week keeps it at its share of the one the last build week held
    // (Run22). 5K plans degenerate to the plain easy tier (peak == easy
    // ceiling).
    const midLongId =
      belowFloor ||
      phase === "race" ||
      detrained ||
      (phase === "taper" && !taperShare)
        ? easyId
        : phase === "taper"
          ? taperStep(taperBuild().mediumLongMinutes)
          : easyTierForMinutes(
              mediumLongMinutesForWeek({
                weekIndex: w,
                totalWeeks: blockWeeks,
                taperWeeks: TAPER_WEEKS_BY_DISTANCE[input.raceGoal.distance],
                volume: tuning.volume,
                distance: input.raceGoal.distance,
                own: ownWeek,
              })
            );
    // Run20: a medium-long run of an hour or more is demanding, so it is
    // kept off the days beside the long run and the quality sessions.
    const midLongDemanding = tierMinutesOfEasy(midLongId) >= 60;
    /** Deep dive D16's midweek run, for a week with no day clear of its hard
     *  ones. */
    const crowdedMidLongId = easyTierForMinutes(
      Math.max(CROWDED_MEDIUM_LONG_MINUTES, tierMinutesOfEasy(easyId))
    );
    /** The week's easy days in fill order, the day of the runner's midweek
     *  long run first where theirs has one (B5, `midweekLongFirst`). */
    const easyDaysInOrder = (order: {
      easyDays: number[];
      demandingDays: number[];
    }): number[] => {
      const days = easyDaysInFillOrder({
        ...order,
        mediumLongDemanding: midLongDemanding,
      });
      return ownMinutes?.longerRuns
        ? midweekLongFirst(
            days,
            order.demandingDays.filter((d) => d !== longSlot),
            longSlot
          )
        : days;
    };

    // RUN-M2: race week is identical whether or not the plan is belowFloor —
    // the race on `targetDate` (so `date === raceGoal.targetDate`) plus easy
    // shakeouts on the user's OTHER run-eligible days. The race day is placed
    // by date, not by the long-run slot, and is excluded from the easy set so
    // it isn't double-booked (it need not be a scheduled run day at all — you
    // race on race day regardless of the weekly template).
    if (phase === "race") {
      week.push({
        ...buildRunDayV2({
          dayIndex: target.getDay(),
          templateId: pickRaceTemplateId(input.raceGoal.distance),
          type: "race",
          weekStart,
        }),
        // The server reconciles the race by this exact local date.
        date: input.raceGoal.targetDate,
      });
      // Only dates before the event are shakeouts. Comparing actual dates
      // works for every weekday, including a Sunday at the end of the week
      // — and excludes the race's own date, so nothing shares its slot
      // (`raceRunDayDate.run-m2`).
      runEligibleSlots
        .filter((d) => {
          const date = dateForDayOfWeek(localWeekKey(weekStart), d);
          const lastAllowed = beginnerBlock
            ? localDateString(addLocalDays(target, -1))
            : input.raceGoal.targetDate;
          return date < lastAllowed;
        })
        // The event remains visible, not a claim of beginner race readiness.
        .slice(0, beginnerBlock ? 2 : undefined)
        // Run24 (10), deep dive D13: race week keeps its runs, as the
        // taper's evidence keeps frequency (Bosquet 2007), and each is a
        // 20-minute shake-out (a Tropos heuristic inside the deep dive's
        // 15 to 20), never above the build's own easy runs.
        .forEach((d) =>
          week.push(
            buildRunDayV2({
              dayIndex: d,
              templateId: "easy_20",
              type: "easy",
              weekStart,
            })
          )
        );
      return week.sort(
        (a, b) => weekPosition(a.dayIndex) - weekPosition(b.dayIndex)
      );
    }

    // Run9 phase-3 (Slice B) — finish-safely shape. Below the taper-safe
    // floor we DON'T silently compress quality into a doomed plan; we keep the
    // race date and emit an honest risk-managed week: the race day stays the
    // race; every other week is one capped long run (baseLongKm — no jumps
    // toward peak) + all easy, never tempo/intervals. The UI names the risk
    // via runPlan.belowFloor.
    if (belowFloor) {
      // Race week already handled above; here phase is base/build/taper.
      // With a running starting point (`taperStart`), a taper week keeps a
      // long run at its share of the person's own longest, a share of what
      // they already run rather than a jump toward anything.
      const floorLongId = pickLongTemplateId({
        weekIndex: w,
        totalWeeks: blockWeeks,
        phase,
        baseLongKm: baseLong,
        // Cap at baseLongKm (not peak) so the long run never jumps, and
        // with it the Pgm6 safety precedence: peak === base leaves no
        // headroom, so "bigger" has nothing to inflate into.
        //
        // Be clear about its status: with the CURRENT floor definition
        // this cap is belt-and-braces, not load-bearing. belowFloor means
        // totalWeeks < taperWeeks + 1, which forces longRunKmForWeek's
        // pre-taper window to zero, so the ramp is already flat here
        // whatever peak it is handed. Mutating this argument to
        // config.peakLongKm changes no output today — a fact pinned by
        // `longRunProgression.test.ts` ("a below-floor plan has no room to
        // ramp"), so that lowering getRaceFloorWeeks surfaces the
        // dependency instead of silently making this the only guard.
        peakLongKm: baseLong,
        taperWeeks: TAPER_WEEKS_BY_DISTANCE[input.raceGoal.distance],
        volume: tuning.volume,
        easyPaceSPerKm: ladder.inTime ? null : (input.easyPaceSPerKm ?? null),
        ceiling: longCeiling,
        buildLongestKm,
        climb,
        fromStart: taperStart !== null,
        ladder,
      });
      week.push(
        buildRunDayV2({
          dayIndex: longSlot,
          templateId: floorLongId,
          type: templateTypeOf(floorLongId) ?? "long",
          weekStart,
        })
      );
      runDays.forEach((d) =>
        week.push(
          buildRunDayV2({
            dayIndex: d,
            // The easy 30s, or a taper share of the starting point's.
            templateId: easyId,
            type: "easy",
            weekStart,
          })
        )
      );
      return week.sort(
        (a, b) => weekPosition(a.dayIndex) - weekPosition(b.dayIndex)
      );
    }

    // Long run (race week already handled above; phase is base/build/taper).
    // A taper week three or two weeks before race week keeps one (Run22).
    const longId = pickLongTemplateId({
      weekIndex: w,
      totalWeeks: blockWeeks,
      phase,
      baseLongKm: rampBaseLongKm,
      /* Run15 — a detrained runner ramps toward BASE, not peak.
         Deliberately not the `belowFloor` branch above: that one forces
         every non-race week into taper phase, where `pickLongTemplateId`
         short-circuits to a literal `easy_30` and no long run happens at
         all. Fine as a 2-3 week bridge; wrong for someone with six weeks
         of runway, who needs a long run that PROGRESSES within a safe
         ceiling. Capping peak at base keeps the existing ramp machinery
         and simply lowers what it climbs toward. */
      peakLongKm: detrained ? baseLong : rampPeakLongKm,
      taperWeeks: TAPER_WEEKS_BY_DISTANCE[input.raceGoal.distance],
      volume: tuning.volume,
      easyPaceSPerKm: ladder.inTime ? null : (input.easyPaceSPerKm ?? null),
      ceiling: longCeiling,
      buildLongestKm,
      climb,
      fromStart: taperStart !== null,
      ladder,
      heldRung: newRunnerLongRung,
    });
    week.push(
      buildRunDayV2({
        dayIndex: longSlot,
        templateId: longId,
        type: templateTypeOf(longId) ?? "long",
        weekStart,
      })
    );

    /* Run26 (2): an ultra's back-to-back run, beside the long run, in the
       weeks that hold one (`backToBackWeeks`), 60% of the long run's time.
       The week's other runs are placed around the pair as they are around
       the long run. */
    const b2bDay = backToBackWeeks.has(w) ? backToBackSlot : null;
    if (b2bDay !== null) {
      const longMinutes =
        ladder.tiers.find((t) => t.id === longId)?.minutes ?? 0;
      week.push(
        buildRunDayV2({
          dayIndex: b2bDay,
          templateId: backToBackIdFor(BACK_TO_BACK_SHARE * longMinutes),
          type: "easy",
          weekStart,
        })
      );
    }
    const pairDays = b2bDay !== null ? [b2bDay] : [];
    const remaining = runDays.filter((d) => d !== b2bDay);

    if (remaining.length > 0) {
      // Compressed-plan rule: cap hard sessions at 1/week (vs 1
      // long + 1 quality in standard plans during build). Also
      // skip intervals if heavily compressed (totalWeeks < minWeeks/2).
      //
      // Pgm6 difficulty knob composes with the safety rules, never
      // against them — caps only ever tighten. B8's steps:
      //   gentler → one session a week where Standard holds two, else one
      //             every OTHER week; in the build a tempo, on the first
      //             rung.
      //   harder  → a second quality session in uncompressed build
      //             weeks with spare slots, or, where Standard holds
      //             two, each a rung larger. Compressed/below-floor
      //             plans IGNORE "harder" (safety caps win).
      const gentler = tuning.difficulty === "gentler";
      // Heavy compression zeroes out ALL build quality — that safety
      // rule stays keyed on compression alone, and like `compressed` on
      // the block's weeks (`planWeeks`), not the weeks left: read from the
      // weeks left, a compressed marathon's or an ultra's later build weeks
      // lost the quality setup's preview and Train's outline showed for
      // them, once the days left dropped under half the minimum (the
      // engine tree's Q7; Eng1 call 19's fix).
      const skipQualityEntirely = heldShort && planWeeks < config.minWeeks / 2;
      /* Run15 — a returning runner gets no hard sessions at all. Intensity is
         simultaneously the least effective way to rebuild an aerobic base and
         the most likely to injure: tempo work in the first six weeks of a
         programme is associated with HIGHER injury rates, which is exactly
         what this generator used to emit (a `tempo_40` in week one back).

         This gates BOTH the build branch and the taper branch. Taper is not an
         exception: its session exists to SHARPEN an established base, and a
         runner three weeks off the road has no base for it to sharpen. Gating
         only `build` was measurably not enough — a detrained marathoner with a
         short horizon spends every week in taper, so the build gate never
         fires and they were handed `8x400` in weeks 2-3 regardless. */
      const detrainedSkipsQuality = detrained;
      /* Run24 (5): harder holds a second quality session on four run days
         or more; a regular runner holds one by default on five or more,
         a block begun as a new runner never (Run24 (8)), and gentler
         never. By default only where both sessions have a day clear of
         lifting: harder may put one on a lifting day, a default does not
         (a Tropos heuristic, for a plan beside lifting). */
      const standardHoldsTwo =
        regularRunner &&
        !beginnerBlock &&
        runEligibleSlots.length >= SECOND_QUALITY_RUN_DAYS &&
        runDays.length >= 3 &&
        chooseQualityRunSlots({
          availableDays: runDays,
          longDay: longSlot,
          count: 2,
          weekSchedule: input.weekSchedule,
        }).every(
          (d) =>
            input.weekSchedule.find((day) => day.day === d)?.type !== "both"
        );
      const harder = tuning.difficulty === "harder";
      /* B8: a larger rung needs a week with room for it. On a small week
         over many days it is the fits that size the session, and one a rung
         larger was given up where the plan's own stood. */
      const holdsLargerSessions =
        !heldShort &&
        !!input.runningBaseline &&
        input.runningBaseline.weeklyMinutes / runEligibleSlots.length >=
          LARGER_SESSION_RUN_MINUTES;
      const allowSecondQuality =
        !heldShort && !gentler && (harder || standardHoldsTwo);
      /* B8: gentler's week with a session: every week where Standard holds
         two, every other where it holds one, through the base, the build and
         the taper, so no two weeks running are without one. */
      const everyOtherWeek = gentler && !standardHoldsTwo;
      const gentlerSkips = everyOtherWeek && w % 2 !== 0;
      const hardCapApplies = heldShort || everyOtherWeek;
      /* Run24 (5), deep dive D5: a base week holds light quality, a
         fartlek or short hills in turn, in place of being all easy, where
         it has a run besides the long run and the medium-long. Not where a
         build would hold none (heavily compressed, a returner, a new
         runner's weeks and a beginner's block before 40 minutes in one go),
         nor a compressed block, whose quality is capped. */
      const lightBase =
        remaining.length >= 2 &&
        !heldShort &&
        !gentlerSkips &&
        !detrainedSkipsQuality &&
        !holdsNoQuality(w);

      if (phase === "base") {
        // Base: easy, with its light session where it holds one. The first
        // easy slot carries the medium-long (RUN-EV-11); the second gains
        // strides (WAVE1-STRIDES) — a detrained returner gets neither.
        const lightDays = lightBase
          ? chooseQualityRunSlots({
              availableDays: remaining,
              longDay: longSlot,
              count: 1,
              weekSchedule: input.weekSchedule,
              easyBeforeLong: gentler,
            })
          : [];
        // Run26 (2): a descent-heavy race's base takes a gentle downhill
        // session in turn with short hills.
        const baseLight = descentHeavy
          ? DESCENT_BASE_LIGHT_TEMPLATE_IDS
          : BASE_LIGHT_SESSIONS;
        const lightTurn = everyOtherWeek ? Math.floor(w / 2) : w;
        lightDays.forEach((d) =>
          week.push(
            buildRunDayV2({
              dayIndex: d,
              templateId: baseLight[lightTurn % baseLight.length],
              type: "intervals",
              weekStart,
            })
          )
        );
        const baseEasyDays = easyDaysInOrder({
          easyDays: remaining.filter((d) => !lightDays.includes(d)),
          demandingDays: [longSlot, ...lightDays],
        });
        /* Run24 (5), deep dive D5 ("strides twice"): on three run days the
           light session takes the strides run's day, so the week's one
           easy run, the medium-long, keeps the strides where its tier has
           them (an hour or more has none). */
        const stridesAt =
          lightDays.length > 0 && baseEasyDays.length === 1 ? 0 : 1;
        baseEasyDays.forEach((d, i) => {
          const id = i === 0 ? midLongId : easyId;
          week.push(
            buildRunDayV2({
              dayIndex: d,
              templateId: i === stridesAt && !detrained ? stridesRunOf(id) : id,
              type: "easy",
              weekStart,
            })
          );
        });
      } else if (phase === "build") {
        // 1 quality + rest easy (or all easy if compressed and the long run
        // already consumed the week's quality budget); gentler forces the
        // quality to tempo, no intervals; harder adds the other flavour.
        const rules = {
          hardCapApplies,
          skipQuality: skipQualityEntirely || detrainedSkipsQuality,
          gentler,
          secondQuality: allowSecondQuality && runDays.length >= 3,
        };
        /* Run26 (2): a week with a back-to-back run holds one quality
           session: the weekend is its load. */
        const secondQualityIn = (k: number) =>
          rules.secondQuality && !backToBackWeeks.has(k);
        const ladder = {
          totalWeeks: blockWeeks,
          taperWeeks: TAPER_WEEKS_BY_DISTANCE[input.raceGoal.distance],
          distance: input.raceGoal.distance,
          difficulty: tuning.difficulty,
        };
        const flavoursOf = (k: number) =>
          qualityFlavoursForWeek({
            weekIndex: k,
            phase: phaseOf(k),
            ...rules,
            secondQuality: secondQualityIn(k),
          });
        /** B6: which of week `k`'s sessions its race-pace long run makes
         *  easy (`easedBesideRacePace`): one of two, or the one of a two-run
         *  week. Null where it makes none, or has no such long run. */
        const easedIn = (k: number): "tempo" | "intervals" | null => {
          if (!racePaceWeeks.has(k)) return null;
          const known = racePaceEased.get(k);
          if (known !== undefined) return known;
          const flavours = flavoursOf(k);
          const eased = holdsNoQuality(k)
            ? null
            : flavours.length < 2
              ? runDays.length === 1
                ? (flavours[0] ?? null)
                : null
              : tempoRunsAtRacePace(k, sessionOf("tempo", true, k))
                ? "tempo"
                : "intervals";
          racePaceEased.set(k, eased);
          return eased;
        };
        /* Run20: the highest rung each ladder reached in the block's
           earlier weeks, walked under the same rules, so the first session
           of each kind is its first rung and a regenerated week climbs on
           from where the plan had got to; and how many of the week's
           families' turns they took (Run24 (5)). */
        const ladderBefore = (
          flavour: "tempo" | "intervals",
          at: number
        ): { highest: number; turns: number } => {
          const tiers = flavour === "tempo" ? TEMPO_TIERS : INTERVAL_TIERS;
          let highest = -1;
          let turns = 0;
          for (let k = 0; k < at; k++) {
            const planned = flavoursOf(k);
            if (!planned.includes(flavour)) continue;
            // Run24 (4): a week's time trial takes its tempo, or its one
            // quality session, which then climbs nothing and takes no
            // family's turn.
            if (
              trialTakesSession(k) &&
              flavour === (planned.includes("tempo") ? "tempo" : planned[0])
            )
              continue;
            // Run20 (5): a new runner's week held none. Run24 (5): nor
            // took a family's turn, so a beginner's first session of each
            // kind is its first family's, at its first rung (Run24 (8)).
            if (holdsNoQuality(k)) continue;
            // B6: the session a race-pace long run's week holds easy waits
            // for its flavour's next week.
            if (easedIn(k) === flavour) continue;
            turns += 1;
            const id = qualityTemplateId({
              ...ladder,
              flavour,
              weekIndex: k,
              highestBefore: highest,
            });
            highest = Math.max(
              highest,
              tiers.findIndex((tier) => tier.id === id)
            );
          }
          return { highest, turns };
        };
        /** The week's session of a flavour: its ladder's rung, in the
         *  family whose turn it is. */
        const sessionOf = (
          flavour: "tempo" | "intervals",
          /** The week holds a tempo's turn as well. */
          besideTempo: boolean,
          at = w
        ): string => {
          const before = ladderBefore(flavour, at);
          const families = (
            trail
              ? trailFamilies(descentHeavy)
              : BUILD_FAMILIES[input.raceGoal.distance]
          )[flavour];
          const rung = qualityTemplateId({
            ...ladder,
            flavour,
            weekIndex: at,
            highestBefore: before.highest,
            // Over the rung Standard's own walk gives, so its first is the
            // second rung and no week is two over it.
            rungLarger: harder && standardHoldsTwo && holdsLargerSessions,
          });
          const session = librarySessionId(
            rung,
            families[before.turns % families.length],
            dose.ladders
          );
          // B1: a 10K's repeats that became cruise intervals would be the
          // week's second threshold session beside its tempo, so there the
          // turn is repeats by time.
          return besideTempo &&
            flavour === "intervals" &&
            templateTypeOf(session) === "tempo"
            ? librarySessionId(rung, "timed", dose.ladders)
            : session;
        };
        const flavours = qualityFlavoursForWeek({
          weekIndex: w,
          phase,
          ...rules,
          secondQuality: secondQualityIn(w),
          // Run24 (8): nor a beginner's block until they can run 40
          // minutes. Its taper then holds none either: its build held none.
          skipQuality: rules.skipQuality || holdsNoQuality(w),
        });
        if (flavours.length > 0) {
          const qualityType = flavours[0];
          const secondQualityHere = flavours.length === 2;
          const qualityId = sessionOf(qualityType, secondQualityHere);
          const qualitySlots = chooseQualityRunSlots({
            availableDays: remaining,
            longDay: longSlot,
            count: secondQualityHere ? 2 : 1,
            weekSchedule: input.weekSchedule,
            otherDemanding: pairDays,
            easyBeforeLong: gentler,
          });
          week.push(
            buildRunDayV2({
              dayIndex: qualitySlots[0],
              templateId: qualityId,
              // Run26 (2): a trail plan's climbs are repeats in its tempo's
              // turn; the run is the session's own type.
              type: templateTypeOf(qualityId) ?? qualityType,
              weekStart,
            })
          );
          // Harder, or a regular runner's five run days (Run24 (5)): a
          // SECOND quality session (the other flavour) when the week has a
          // spare slot and no safety cap applies. Run18:
          // "spare" means a slot BEYOND the week's easy run — with three
          // run days the second quality session took the only easy day
          // (tempo + intervals + long, nothing easy), so it needs three
          // remaining slots, i.e. four run days or more.
          if (secondQualityHere) {
            const secondType = flavours[1];
            const secondId = sessionOf(secondType, true);
            week.push(
              buildRunDayV2({
                dayIndex: qualitySlots[1],
                templateId: secondId,
                type: templateTypeOf(secondId) ?? secondType,
                weekStart,
              })
            );
          }
          const easyOrder = easyDaysInOrder({
            easyDays: remaining.filter((day) => !qualitySlots.includes(day)),
            demandingDays: [longSlot, ...pairDays, ...qualitySlots],
          });
          /* Deep dive D16: a week with two quality sessions and no day clear
             of them and the long run put an hour-and-a-half run between
             intervals and a tempo (6 x 1 km, 90 minutes, 40 minutes of
             tempo on Monday to Wednesday). There the medium-long is held
             under the hour, so it is not one more demanding run beside
             them. A Tropos heuristic in the RUN-EV-06 register. Run26 (2):
             the same in a week with a back-to-back run, whose weekend is
             two demanding days already. B5: never under the week's other
             easy runs, which it was the shortest of for a runner of hour
             easy runs. */
          const weekMidLongId =
            (secondQualityHere || b2bDay !== null) &&
            midLongDemanding &&
            easyOrder.length > 0 &&
            !clearOf(easyOrder[0], [longSlot, ...pairDays, ...qualitySlots])
              ? crowdedMidLongId
              : midLongId;
          easyOrder.forEach((d, i) =>
            week.push(
              buildRunDayV2({
                dayIndex: d,
                // RUN-EV-11: first easy slot is the medium-long;
                // WAVE1-STRIDES: the next plain easy gains strides.
                templateId:
                  i === 0
                    ? weekMidLongId
                    : i === 1 && !detrained
                      ? stridesRunOf(easyId)
                      : easyId,
                type: "easy",
                weekStart,
              })
            )
          );
        } else {
          // Skip quality this week — all easy; first slot carries the
          // medium-long (RUN-EV-11), the second gains strides
          // (WAVE1-STRIDES).
          const easyOrder = easyDaysInOrder({
            easyDays: remaining,
            demandingDays: [longSlot, ...pairDays],
          });
          // Run26 (2): a back-to-back week's medium-long, as above.
          const weekMidLongId =
            b2bDay !== null &&
            midLongDemanding &&
            easyOrder.length > 0 &&
            !clearOf(easyOrder[0], [longSlot, ...pairDays])
              ? crowdedMidLongId
              : midLongId;
          easyOrder.forEach((d, i) =>
            week.push(
              buildRunDayV2({
                dayIndex: d,
                templateId:
                  i === 0
                    ? weekMidLongId
                    : i === 1 && !detrained
                      ? stridesRunOf(easyId)
                      : easyId,
                type: "easy",
                weekStart,
              })
            )
          );
        }
      } else if (phase === "taper") {
        // Taper: 1 short quality + easy. Compressed plans skip the
        // taper quality entirely (already low volume); gentler holds it
        // in the weeks it holds a session (B8); a detrained runner drops
        // it because there is no base to sharpen. Harder does NOT add
        // taper work — taper is about arriving fresh. The easy days take
        // the medium-long first, stepped down (Run22), in the build's
        // fill order (Run20). The fitted build must have held quality:
        // lower taper volume can release a running-baseline fit, but that
        // must not introduce intensity the build never prescribed.
        if (
          !heldShort &&
          !gentlerSkips &&
          !detrainedSkipsQuality &&
          !newRunnerWeek &&
          !recoversIn(w)
        ) {
          // Placed like every quality session (RUN-EV-10): away from the
          // long-run slot and off a lifting day where the week allows.
          const [taperDay] = chooseQualityRunSlots({
            availableDays: remaining,
            longDay: longSlot,
            count: 1,
            weekSchedule: input.weekSchedule,
            easyBeforeLong: gentler,
          });
          // Keep the sharpener's slot and the other easy runs' fill order.
          // The easy replacement is shorter than the sharpener: dropping
          // into the all-easy branch instead lengthened this run to 30
          // minutes and could move the medium-long onto another day. Each
          // distance has its own sharpener (Run24 (5), `TAPER_SHARPENER`).
          const heldQuality = taperBuild().heldQuality;
          const sharpenerId = trail
            ? TRAIL_SHARPENER
            : dose.sized(TAPER_SHARPENER[input.raceGoal.distance]);
          week.push(
            buildRunDayV2({
              dayIndex: taperDay,
              templateId: heldQuality ? sharpenerId : "easy_20",
              type: heldQuality
                ? RUN_TEMPLATES.find((t) => t.id === sharpenerId)!.type
                : "easy",
              weekStart,
            })
          );
          easyDaysInFillOrder({
            easyDays: remaining.filter((d) => d !== taperDay),
            demandingDays: [longSlot, taperDay],
            mediumLongDemanding: midLongDemanding,
          }).forEach((d, i) =>
            week.push(
              buildRunDayV2({
                dayIndex: d,
                templateId: i === 0 ? midLongId : easyId,
                type: "easy",
                weekStart,
              })
            )
          );
        } else {
          easyDaysInFillOrder({
            easyDays: remaining,
            demandingDays: [longSlot],
            mediumLongDemanding: midLongDemanding,
          }).forEach((d, i) =>
            week.push(
              buildRunDayV2({
                dayIndex: d,
                templateId: i === 0 ? midLongId : easyId,
                type: "easy",
                weekStart,
              })
            )
          );
        }
      } else {
        // Race week: 1 shakeout (the long slot already has the race),
        // rest easy
        remaining.forEach((d) =>
          week.push(
            buildRunDayV2({
              dayIndex: d,
              templateId: easyId,
              type: "easy",
              weekStart,
            })
          )
        );
      }
    }

    return week.sort(
      (a, b) => weekPosition(a.dayIndex) - weekPosition(b.dayIndex)
    );
  };

  /* Run24 (4), deep dive D4: a time trial sets the runner's paces from what
     they can run now. A block with no confirmed benchmark holds a 3 km one
     in its second week; every block then holds a 5 km one about every five
     weeks, in place of the week's tempo or its quality session, or in a
     base week its strides run; the week before a step-back where one lands
     on it, and never in the ramp's last week. Not in a week that holds no
     quality (a new runner's, one back from a gap), nor a detrained
     runner's block, nor below the taper-safe floor. */
  const lastRampWeek = lastRampWeekOf(
    blockWeeks,
    TAPER_WEEKS_BY_DISTANCE[input.raceGoal.distance]
  );
  const noBenchmark = !input.easyPaceSPerKm;
  const trialWeeks = new Set<number>();
  /** The plan's second week, the first trial's without a benchmark: in the
   *  rolling base before a capped block (Run24 (3)), the trials start there
   *  and run on into the block on the same five weeks. */
  const firstTrialWeek = 1 - preBlock;
  /** B8: whether the trial takes week `w`'s session. Gentler holds no
   *  all-out trial, so its weeks keep theirs, but for the first of a runner
   *  with no paces, an easy run that offers the trial in its place. */
  const trialTakesSession = (w: number): boolean =>
    trialWeeks.has(w) &&
    (tuning.difficulty !== "gentler" || (noBenchmark && w === firstTrialWeek));
  /* Run26 (2): a trail plan speaks in effort and holds no time trial: its
     sessions take no pace for one to set. */
  if (!belowFloor && !detrained && !trail) {
    const fits = (w: number) =>
      w >= -preBlock &&
      w < lastRampWeek &&
      !holdsNoQuality(w) &&
      phaseOf(w) !== "taper";
    if (noBenchmark && fits(firstTrialWeek)) trialWeeks.add(firstTrialWeek);
    for (
      let w = firstTrialWeek + TRIAL_EVERY_WEEKS;
      w < lastRampWeek;
      w += TRIAL_EVERY_WEEKS
    ) {
      const at = stepsBack(w) ? w - 1 : w;
      if (fits(at)) trialWeeks.add(at);
    }
  }
  /* Run24 (5), deep dive D5: a marathon's or a half's build weeks hold a
     session of their own at race pace, a long run with blocks at it
     (`racePaceLongTemplateId`), in place of the plain long run, counted
     back from the race (B6, `racePaceLongWeeks`). It is the same distance
     and minutes, so the week runs as far and the weekly hold is the plain
     run's. Not in a step-back week, nor a time trial's, which is the
     week's hard run, nor the ramp's last (the peak long run stays easy),
     nor inside the recovery from a race, nor a new runner's, a detrained,
     compressed or gentler block. */
  const racePaceRace =
    !ladder.inTime &&
    (input.raceGoal.distance === "marathon" ||
      input.raceGoal.distance === "half")
      ? input.raceGoal.distance
      : null;
  const racePaceWeeks = new Set<number>();
  if (
    racePaceRace &&
    !beginnerBlock &&
    !detrained &&
    !heldShort &&
    !belowFloor &&
    tuning.difficulty !== "gentler"
  ) {
    for (const w of racePaceLongWeeks({
      lastRampWeek,
      isBuild: (k) => k >= 0 && phaseOf(k) === "build",
      skips: (k) => stepsBack(k) || trialTakesSession(k),
    }))
      if (!recoversIn(w)) racePaceWeeks.add(w);
  }
  /** B6: the session week `w` runs easy when its long run holds race-pace
   *  blocks (`easedBesideRacePace`), by flavour, once asked. */
  const racePaceEased = new Map<number, "tempo" | "intervals" | null>();
  /* Run26 (2): an ultra's back-to-back weeks (`BACK_TO_BACK_WEEKS`): its
     last build weeks before the taper, counting back from the peak, never
     a step-back week, where the week has a run day beside the long run.
     Not a block begun as a new runner, a detrained, compressed or
     below-floor block, nor on the lighter volume. */
  const backToBackSlot = ultra ? backToBackDayOf(input.weekSchedule) : null;
  const backToBackWeeks = new Set<number>();
  if (
    ultra &&
    backToBackSlot !== null &&
    !beginnerBlock &&
    !detrained &&
    !heldShort &&
    !belowFloor &&
    tuning.volume !== "lighter"
  ) {
    for (
      let w = lastRampWeek;
      w >= 0 && backToBackWeeks.size < BACK_TO_BACK_WEEKS[ultra];
      w--
    ) {
      if (phaseOf(w) !== "build") break;
      if (!stepsBack(w)) backToBackWeeks.add(w);
    }
  }
  /** Week `w` as the plan holds it, its long run given race-pace blocks in
   *  a week that holds them. After the fits: a long run the starting
   *  point's climb holds short (`trainingBasis`), the runner still building
   *  to it, or one on the way back from a break, stays plain.
   *  Eng1 call 12 made the blocks the only race pace a long run holds; read
   *  from every run of the week, a climb that held one easy run or session
   *  short kept the long run plain in every week that would hold them, so a
   *  runner with a starting point (every plan since R5) never ran them.
   *  B6: a climb held short keeps them out for a runner still building the
   *  habit. A regular runner's long run is often a rung or two under the
   *  ramp's all the way to the taper, so the sub-3:30 marathoner whose
   *  plans this session is for ran none; theirs holds the blocks of the
   *  distance they do run, fewer kilometres in a shorter run. Who counts as
   *  regular is their own answer, and the rule is a Tropos heuristic. */
  const withRacePaceLong = (
    week: ScheduledRunDay[],
    w: number
  ): ScheduledRunDay[] => {
    if (
      !racePaceRace ||
      !racePaceWeeks.has(w) ||
      longHeldBack.has(w) ||
      (baseline?.experience !== "regular" &&
        week.some((run) => run.type === "long" && run.trainingBasis)) ||
      returnWeekOf(comingBack, week[0]?.weekKey ?? "") !== null
    )
      return week;
    const long = week.find((run) => run.type === "long" && !run.userOverride);
    const twin = long && racePaceLongTemplateId(long.templateId, racePaceRace);
    if (!twin) return week;
    const eased = easedBesideRacePace(week, w);
    const as = (
      run: ScheduledRunDay,
      templateId: string,
      type: ScheduledRunDay["type"]
    ): ScheduledRunDay => ({
      ...run,
      templateId,
      type,
      id: generateScheduledRunId(
        { dayIndex: run.dayIndex, templateId },
        run.weekKey!
      ),
    });
    return week.map((run) =>
      run === long
        ? as(run, twin, "long")
        : run === eased
          ? as(run, easyInPlaceOf(run.templateId), "easy")
          : run
    );
  };

  /* Eng3 call 5 (running 13): the breaks between the runs, for the time
     trials that wait after one. */
  const breaks = returnRuns ? breaksInRuns(returnRuns, runsReadOn) : [];
  const hardSessions = {
    ladders: dose.ladders,
    families: trail
      ? trailFamilies(descentHeavy)
      : BUILD_FAMILIES[input.raceGoal.distance],
  };
  const weekKeyOf = (w: number) =>
    localWeekKey(addLocalDays(weekStartDate, (w - startIndex) * 7));
  /** Week `w` with the recovery's own runs in it, where it is one of the
   *  weeks kept easy after a marathon or longer: none before its first run,
   *  then short easy ones. A race that soon keeps its day, with none on the
   *  day before it. */
  const withEasyAfterRace = (
    week: ScheduledRunDay[],
    w: number
  ): ScheduledRunDay[] => {
    if (!raceBehind || !isEasyWeekAfter(raceBehind, weekKeyOf(w))) return week;
    const race = week.filter((run) => run.type === "race");
    const before = localDateString(addLocalDays(target, -1));
    return [
      ...scheduleRecoveryWeekV2({
        weekSchedule: input.weekSchedule,
        weekStart: weekKeyOf(w),
        newRunnerUntil,
        race: raceBehind,
      }).filter(
        (run) => run.date! > raceBehind.targetDate && run.date! < before
      ),
      ...race,
    ];
  };
  /** Week `w` stepping back up, where it is the one after those easy weeks
   *  (two after 50 miles or 100K): the plan's own run days, every run easy
   *  (a time trial and a long run with race pace in it too) and about
   *  halfway between the recovery's 30 minutes and the plan's own. Straight
   *  from three 20-minute runs the plan's week came back whole: 56 km, two
   *  hard sessions and a long run of 139 minutes, three weeks after 100K. A
   *  Tropos heuristic. */
  const withStepUp = (
    week: ScheduledRunDay[],
    w: number
  ): ScheduledRunDay[] => {
    const weekKey = weekKeyOf(w);
    if (!isStepUpWeek(raceBehind, input.raceGoal, weekKey)) return week;
    const sizing = runSizing(ladder, minutesPace, longCeiling);
    return week.map((run) => {
      const template = RUN_TEMPLATES.find((t) => t.id === run.templateId);
      if (!template || template.type === "race") return run;
      const own = plannedRunMinutes(template, minutesPace);
      const halfway =
        (Math.max(EASY_BASE_MINUTES, own) + EASY_BASE_MINUTES) / 2;
      // The second such week, after 50 miles or 100K, asks for no shorter a
      // long run than the first: it fell on the plan's step-back week, and
      // the way back up went 8 km, then 6, then 12.
      const half =
        template.type === "long" &&
        isStepUpWeek(raceBehind, input.raceGoal, weekKeyOf(w - 1))
          ? Math.min(own, Math.max(halfway, longSince(w - 1)?.minutes ?? 0))
          : halfway;
      const onLadder = ladder.tiers.some((tier) => tier.id === template.id);
      const shorter =
        template.type !== "long"
          ? null
          : onLadder
            ? sizing.longWithin({ km: 0, minutes: half })
            : (TIME_ON_FEET_LONG_MINUTES.filter((m) => m <= half)
                .map(timeOnFeetLongId)
                .at(-1) ?? null);
      // A run already easy and no longer than 30 minutes, a run-walk among
      // them, stays as it is.
      const asItIs =
        template.type === "easy" &&
        own <= EASY_BASE_MINUTES &&
        !template.config?.strides &&
        !template.config?.pickUps;
      const templateId = asItIs
        ? template.id
        : (shorter ?? easyRunWithin(Math.min(own, half)) ?? "easy_20");
      if (templateId === run.templateId) return run;
      const { trainingBasis, clashesWithLift, ...kept } = run;
      const type = shorter ? run.type : ("easy" as const);
      return {
        ...kept,
        templateId,
        type,
        id: generateScheduledRunId(
          { dayIndex: run.dayIndex, templateId },
          weekKey
        ),
        ...(trainingBasis?.reason === "timed" ? { trainingBasis } : {}),
        ...(clashesWithLift && type === "long" ? { clashesWithLift } : {}),
      };
    });
  };
  const minutesOf = (run: ScheduledRunDay) => {
    const template = RUN_TEMPLATES.find((t) => t.id === run.templateId);
    return template ? plannedRunMinutes(template, minutesPace) : 0;
  };
  /** The long run week `w` holds since the marathon or longer behind the
   *  plan, by the calendar: its day and its minutes, or null in a week with
   *  none (the easy ones), at or before that race, or before the plan. */
  const longsSince = new Map<
    number,
    { date: string; minutes: number } | null
  >();
  const longSince = (w: number): { date: string; minutes: number } | null => {
    const known = longsSince.get(w);
    if (known !== undefined) return known;
    const weekKey = weekKeyOf(w);
    let found: { date: string; minutes: number } | null = null;
    if (
      raceBehind &&
      w >= -preBlock &&
      weekKey > raceBehind.targetDate &&
      !isEasyWeekAfter(raceBehind, weekKey)
    ) {
      const long = withClimbSinceRace(
        withStepUp(fittedWeek(blockWeekRunsWithTrial(w), "build"), w),
        w
      ).find((run) => run.type === "long" && !isBackToBackRun(run.templateId));
      if (long?.date) found = { date: long.date, minutes: minutesOf(long) };
    }
    longsSince.set(w, found);
    return found;
  };
  /** Week `w` of the build with its long run no more than a rung past the
   *  longest of the 30 days before it, once a marathon or longer behind the
   *  plan is out of them: the app's one climb rule, over the weeks that come
   *  back up. The running a race's plan starts from counts as done through
   *  its first four weeks (`RECENT_REPORT_WEEKS`), as it would be with the
   *  plan followed from its first; with those weeks kept easy it had not
   *  been, and five weeks after 100K the long run went from 10 km to 18. */
  const withClimbSinceRace = (
    week: ScheduledRunDay[],
    w: number
  ): ScheduledRunDay[] => {
    const phase = phaseOf(w);
    if (!raceBehind || phase === "taper" || phase === "race") return week;
    const at = week.findIndex(
      (run) => run.type === "long" && !isBackToBackRun(run.templateId)
    );
    const long = week[at];
    if (!long?.date) return week;
    const from = localDateString(
      addLocalDays(parseLocalDate(long.date), -LONGEST_RECENT_RUN_DAYS)
    );
    if (easyUntil(raceBehind) === null || raceBehind.targetDate >= from)
      return week;
    let longest = 0;
    for (let k = w - 1; k >= w - 5; k--) {
      const before = longSince(k);
      if (before && before.date >= from)
        longest = Math.max(longest, before.minutes);
    }
    if (longest === 0) return week;
    const rungs = ladder.tiers.some((tier) => tier.id === long.templateId)
      ? ladder.tiers.map((tier) => tier.id)
      : TIME_ON_FEET_LONG_MINUTES.map(timeOnFeetLongId);
    const next = rungs.find(
      (id) => minutesOf({ ...long, templateId: id }) > longest
    );
    if (!next || minutesOf({ ...long, templateId: next }) >= minutesOf(long))
      return week;
    return week.map((run, i) =>
      i === at
        ? {
            ...run,
            templateId: next,
            id: generateScheduledRunId(
              { dayIndex: run.dayIndex, templateId: next },
              weekKeyOf(w)
            ),
          }
        : run
    );
  };
  /** A week as the plan holds it before its fits: the ramp, the floor,
   *  the weekly hold, then its time trial, which the hold does not see. */
  const blockWeekRunsWithTrial = (w: number): ScheduledRunDay[] => {
    const week = blockWeekRuns(w);
    // Eng3 call 5: too soon after a break the week keeps its own session in
    // the trial's place; the next trial stays where it was. So does one of a
    // runner too slow for a trial, and the sessions after it stay the sizes
    // they were: without the trials they climbed a size sooner each.
    if (
      !trialWeeks.has(w) ||
      !holdsTimeTrials(blockPace) ||
      trialWaits(comingBack, breaks, weekKeyOf(w))
    )
      return week;
    if (tuning.difficulty === "gentler")
      return gentlerTrialWeek(week, {
        setsPaces: noBenchmark && w === firstTrialWeek,
        weekKey: weekKeyOf(w),
      });
    // The week's tempo, else its quality session (`ladderBefore` skips the
    // one taken), a base week's light session among them. A base week with
    // none takes its strides run where it has a day between it and the long
    // run; a week with neither holds no trial.
    return withTimeTrial(
      week,
      noBenchmark && w === firstTrialWeek
        ? "time_trial_3k"
        : dose.sized("time_trial_5k"),
      phaseOf(w) === "base"
    );
  };

  /* Deep dive D13: the taper and race week fall back to 30-minute easy runs,
     and a runner whose build held its easy runs to 20 minutes (a running
     starting point still climbing, a time limit) ran more on the weekdays
     of the taper than in the build: five 30s after five 20s. Their easy
     runs at that floor now stay at what the build held. */
  const blockWeekRunsFloored = (w: number): ScheduledRunDay[] => {
    const week = blockWeekRunsAsRamped(w);
    if (w < 0) return week;
    const phase = phaseOf(w);
    if (phase !== "taper" && phase !== "race") return week;
    const held = taperBuild().easyMinutes;
    // Race week's shake-outs are 20 minutes already (Run24 (10)): only a
    // build of shorter easy runs shortens them.
    const floorIds =
      phase === "race"
        ? new Set([...TAPER_FLOOR_IDS, "easy_20"])
        : TAPER_FLOOR_IDS;
    if (held >= (phase === "race" ? 20 : EASY_BASE_MINUTES)) return week;
    const floorId = held >= 20 ? "easy_20" : "easy_10";
    return week.map((run) =>
      run.type === "easy" && floorIds.has(run.templateId)
        ? {
            ...run,
            templateId: floorId,
            id: generateScheduledRunId(
              { dayIndex: run.dayIndex, templateId: floorId },
              run.weekKey!
            ),
          }
        : run
    );
  };

  /* Run24 (6), deep dive D2: a base or build week's planned minutes held to
     about 15% over the last week that was not a step-back, so the week
     after a cutback no longer jumps 20 to 38% past the one before it. Its
     easy runs give way, the longest first, a tier at a time; the long run
     and the quality are the ramp's own (Run23). A property of the ladder,
     never a rule shown to the runner, and a Tropos heuristic. */
  const cappedWeeks = new Map<number, ScheduledRunDay[]>();
  /** Week `w` topped up to the runner's own minutes (B5), before the hold
   *  on its step from the week before. Not in a taper or race week, a plan
   *  with too few weeks to build (`belowFloor`), or on the lighter volume,
   *  which asks for less. A week back from a break holds its share of this
   *  one (`onReturn`). */
  const ownWeekFilled = (
    w: number,
    week: ScheduledRunDay[]
  ): ScheduledRunDay[] => {
    const phase = w < 0 ? "base" : phaseOf(w);
    const weekKey = week[0]?.weekKey;
    if (
      !ownMinutes ||
      !weekKey ||
      w < -preBlock ||
      belowFloor ||
      tuning.volume === "lighter" ||
      (phase !== "base" && phase !== "build")
    )
      return week;
    return fillToOwnWeek(week, ownMinutes, {
      stage: stepsBack(w) ? "stepBack" : w > 0 ? phase : "base",
      keep: [backToBackWeeks.has(w) ? backToBackSlot : null],
      easyPaceSPerKm: minutesPace,
      weeksAhead: w - startIndex,
    });
  };
  /** A3: the day of a new runner's long run; null in anyone else's plan. */
  const buildLongDay = newRunnerUntil
    ? pickLongRunSlot(
        beginnerBlock ? starterRunSlots(input.weekSchedule) : availableRunSlots,
        input.weekSchedule
      )
    : null;
  /** The same day where that run may be an easy run by time
   *  (`newRunnerLadder`). */
  const newRunnerLongDay = newRunnerBlock ? buildLongDay : null;
  const blockWeekRuns = (w: number): ScheduledRunDay[] => {
    const cached = cappedWeeks.get(w);
    if (cached) return cached;
    let week = ownWeekFilled(w, blockWeekRunsFloored(w));
    const phase = phaseOf(w);
    // Run24 (3): the rolling base's weeks are held the same way, and the
    // block's first week against the base's last.
    let previous = w - 1;
    while (previous >= -preBlock && stepsBack(previous)) previous -= 1;
    if (
      (phase === "base" || phase === "build") &&
      w >= -preBlock &&
      previous >= -preBlock &&
      // A new runner's window goes by its own minutes (`newRunnerTemplate`).
      newRunnerLongRung(w) === null
    )
      week = easeEasyRunsUnder(
        week,
        plannedWeekMinutes(blockWeekRuns(previous), minutesPace) *
          WEEK_RISE_CAP,
        minutesPace,
        newRunnerLongDay
      );
    cappedWeeks.set(w, week);
    return week;
  };

  // Run9 phase-3 (Slice C) — clash flag. pickLongRunSlot prefers run-only
  // slots and only falls back to a "both" day when none exist, so a HARD run
  // landing on a both-day is the forced lift+run clash (the 6-day-lifter case
  // R3-placement flagged). Flag it so the UI can surface "shares a day with
  // lifting" — the run is still placed, never dropped. Easy runs on both-days
  // stay unflagged (low stress).
  const bothDays = new Set(
    input.weekSchedule.filter((d) => d.type === "both").map((d) => d.day)
  );
  /** The Monday of the block's first week. */
  const blockWeekZero = localDateString(
    addLocalDays(weekStartDate, -startIndex * 7)
  );
  /** Whether the week starting `weekKey` is one of the block's step-back
   *  weeks, which a person's climb from their starting point eases off in
   *  too (`runningClimb`). */
  const isStepBackWeek = (weekKey: string) => {
    const index = wholeWeeksBetween(blockWeekZero, weekKey);
    return index >= -preBlock && index < blockWeeks && stepsBack(index);
  };
  const baseline = isRunningBaseline(input.runningBaseline)
    ? input.runningBaseline
    : null;
  /* The pace the climb's rungs are sized at: the block's (`blockPace`), so
     a long run's rung is the minutes it takes this runner. It sizes the
     climb alone: prescriptions keep the confirmed pace only (RUN-EV-08). */
  const climbPace = blockPace;
  /* Deep dive D8: a block that opens in its taper has no build for the
     taper to take its shares of, so every week of it was easy 30s, and a
     runner who joined a race late with a 20 km long run behind them ran
     nothing over 30 minutes before a marathon. A compressed block's build
     is cut short by the calendar the same way, so its taper took its
     shares of a long run well under the runner's own. With a running
     starting point, a compressed block's taper takes its shares of the
     larger of the two: the long run the person's running has climbed to
     by the block's first week, and the rest of that week's running over
     the other run days. A share of what they already run, so never a jump.
     Not for a new runner's block, whose runs are their run-walk sessions,
     nor a detrained one, whose starting point is from before the gap. */
  const taperStart = ((): { longestKm: number; easyMinutes: number } | null => {
    if (!compressed || !baseline || detrained || beginnerBlock) return null;
    const climbed = runningClimb(baseline, blockWeekZero, {
      easyPaceSPerKm: climbPace,
      atRacePace: !!input.easyPaceSPerKm,
      timeOnFeet: ladder.inTime,
    });
    let longestKm = 0;
    for (const tier of ladder.tiers) {
      const template = RUN_TEMPLATES.find((t) => t.id === tier.id);
      if (
        template &&
        plannedRunMinutes(template, climbPace) <= climbed.longestMinutes
      )
        longestKm = Math.max(longestKm, tier.size);
    }
    const otherRuns = Math.max(
      1,
      Math.min(input.weeklyRunDays, availableRunSlots.length) - 1
    );
    return { longestKm, easyMinutes: climbed.otherMinutes / otherRuns };
  })();
  /** A3: whether a run is a new runner's long run by time, an easy rung of
   *  their ladder past the window that holds it: the ladder's own step holds
   *  it from there, as it does a long run by distance. */
  const climbsPastWindow = (row: ScheduledRunDay): boolean =>
    row.type === "easy" &&
    row.dayIndex === newRunnerLongDay &&
    !newRunnerHoldsLongRun(row.weekKey ?? "", newRunnerUntil, newRunnerFrom);
  /* A1, A2: what a return from a break makes of the plan's weeks, one rule
     for the week given and every week shown ahead (Pgm9 STATUS, owner). */
  const returning = onReturn({
    comingBack,
    runs: returnRuns,
    readOn: runsReadOn,
    sizing: runSizing(ladder, climbPace, longCeiling),
    sessions: hardSessions,
    baseline,
    openingRung: Math.max(0, baseLongRung),
    weekRuns: (weekKey) =>
      blockWeekRuns(
        Math.max(-preBlock, wholeWeeksBetween(blockWeekZero, weekKey))
      ),
    weekends: () =>
      Array.from({ length: blockWeeks }, (_, w) =>
        blockWeekRuns(w).filter((run) => isBackToBackRun(run.templateId))
      )
        .flat()
        .map(({ weekKey, templateId }) => ({ weekKey: weekKey!, templateId })),
  });
  /** B2: the faster runs of someone building a routine, gentle first. */
  const building =
    baseline?.experience === "building"
      ? buildingRunner({
          baseline,
          easyPaceSPerKm: climbPace,
          firstWeek: -preBlock,
          weekKeyOf,
          stepsBack,
          planned: blockWeekRuns,
          climb: {
            easyPaceSPerKm: climbPace,
            atRacePace: !!input.easyPaceSPerKm,
            timeOnFeet: ladder.inTime,
            isStepBack: isStepBackWeek,
          },
          now: startIndex,
          runs: hasSavedRuns(returnRuns) ? returnRuns : null,
        })
      : null;
  /** A week of the block as the plan holds it: every fit applied, and the
   *  clash flag. As `given` it is the week the person has, whose long run is
   *  by time while no pace of theirs is known (C1). As `build` it is the
   *  week a taper takes its shares of, which a return's shorter weeks are
   *  not: a taper cut from them would be cut twice. */
  const fittedWeek = (
    week: ScheduledRunDay[],
    as: "given" | "build"
  ): ScheduledRunDay[] => {
    // Run20 (5): every run but the race in a new runner's first weeks is
    // that week's run-walk session, and after them each run is held to the
    // minutes the running has built to at the runner's own pace
    // (`newRunnerTemplate`): time on feet, so a slow runner's 6 km is not
    // read as the template's 34 minutes. The long run only through the
    // window; past it the ramp's own climb holds it (`newRunnerLongRung`).
    // Applied before the fits, which leave a run-walk session as it is:
    // each fits in 30 minutes, the shortest time limit there is, and the
    // running baseline fits continuous runs. Both fits only ever shorten a
    // run.
    const dayBeforeRace = localDateString(addLocalDays(target, -1));
    const eligibleWeek = beginnerBlock
      ? week.filter((row) => row.type === "race" || row.date !== dayBeforeRace)
      : week;
    const walked = eligibleWeek.map((row) => {
      const next =
        row.type === "race" || climbsPastWindow(row)
          ? null
          : newRunnerTemplate(
              row.templateId,
              row.weekKey ?? "",
              newRunnerUntil,
              minutesPace,
              newRunnerFrom
            );
      return next ? { ...row, templateId: next.id, type: next.type } : row;
    });
    const atWeek = week[0]?.weekKey
      ? wholeWeeksBetween(blockWeekZero, week[0].weekKey)
      : null;
    const buildingWeek = (
      runs: ScheduledRunDay[],
      stage: "planned" | "fitted"
    ) =>
      building && atWeek !== null && atWeek >= -preBlock
        ? building.week(runs, atWeek, stage)
        : runs;
    const limited = buildingWeek(walked, "planned").map((row) =>
      fitRunToTimeLimit(row, input.runTimeLimits, minutesPace)
    );
    // The person's running, as it has climbed from their starting point by
    // this week. This week's climbs from what was done before it, from the
    // saved runs, once it has begun by the day they were read; a week behind
    // it, which only the taper's walk of the build builds, and the weeks
    // ahead go by the calendar, as if followed.
    const weekKey = week[0]?.weekKey;
    const isCuttingWeek = (() => {
      if (!weekKey) return false;
      const index = wholeWeeksBetween(blockWeekZero, weekKey);
      if (index < 0 || index >= blockWeeks) return false;
      const phase = phaseOf(index);
      return phase === "taper" || phase === "race";
    })();
    // A week begun by the day the runs were read, by a person who saves
    // runs (Eng1 call 13 STATUS: with none, ever, the calendar).
    const done =
      hasSavedRuns(input.recentRuns) &&
      weekKey &&
      weekKey === thisWeekKey &&
      weekKey <= runsReadOn
        ? recentRunning(
            input.recentRuns,
            weekKey,
            Math.min(input.weeklyRunDays, availableRunSlots.length),
            longRunDayOf(limited, weekKey)
          )
        : null;
    const climbOptions = (from: typeof done) => ({
      easyPaceSPerKm: climbPace,
      atRacePace: !!input.easyPaceSPerKm,
      timeOnFeet: ladder.inTime,
      isStepBack: isStepBackWeek,
      done: from,
    });
    const climbTo = (from: typeof done) =>
      baseline && weekKey
        ? runningClimb(baseline, weekKey, climbOptions(from))
        : null;
    const lately = done && weekKey ? returning.doneLately(weekKey, done) : null;
    const climb = climbTo(lately && lately.week);
    const fittedToClimb = fitWeekToRunningBaseline(
      limited,
      baseline,
      climb,
      climbPace,
      {
        // A taper or race week cuts its running (deep dive D13).
        cutting: isCuttingWeek,
        ready:
          !!baseline &&
          !!weekKey &&
          readyForOneFaster(
            baseline,
            weekKey,
            wholeWeeksBetween(blockWeekZero, weekKey) + preBlock,
            climbOptions(lately && lately.week)
          ),
        sparesSessions:
          !!lately && !!weekKey && returning.sparesSessions(weekKey),
      }
    );
    const fitted = buildingWeek(fittedToClimb, "fitted");
    // Eng1 call 13: with no starting point, this week's long run keeps the
    // one climb rule by the runs done before it, as a starting point's
    // climb does (`holdLongRunToDone`); the weeks ahead climb by the
    // plan's ramp, the same rule with every week done. A person with no
    // saved runs at all climbs by the ramp too (`hasSavedRuns`). After a
    // gap that missed no planned run, and so is no return, it counts from
    // the runs alone, not from where the plan opens.
    const heldToDone =
      !baseline && lately
        ? holdLongRunToDone(fitted, fitted, {
            tiers: ladder.tiers,
            // A3: a new runner's climbs from what they have run, not from
            // the rung the plan opens anyone else on.
            floorRung: newRunnerBlock
              ? 0
              : gapAlone
                ? Math.min(0, baseLongRung)
                : baseLongRung,
            done: lately.longRun,
            paceSPerKm: climbPace,
            readOn: runsReadOn,
            easyLongDay: newRunnerLongDay,
          })
        : fitted;
    const sized =
      as === "build" || !weekKey
        ? heldToDone
        : returning.week(
            heldToDone,
            weekKey,
            lately && climbTo(lately.longRun)?.longestMinutes
          );
    // A long run a return holds under the plan's stays plain (engine audit,
    // 1 December 2026, M17c).
    if (weekKey && longOfWeek(sized) !== longOfWeek(heldToDone))
      longHeldBack.add(wholeWeeksBetween(blockWeekZero, weekKey));
    // Run26 (2): the back-to-back run is 60% of the long run beside it,
    // which a fit above may have held shorter than the ramp's.
    const paired = backToBackBesideLongRun(sized, (row) => {
      const tier = ladder.tiers.find((t) => t.id === row.templateId);
      const template = RUN_TEMPLATES.find((t) => t.id === row.templateId);
      return (
        tier?.minutes ?? (template ? plannedRunMinutes(template, climbPace) : 0)
      );
    });
    const given =
      as === "given" && !climbPace
        ? timedLongRun(paired, baseline, {
            climb,
            timeOnFeet: ladder.inTime,
            longRunLimitMinutes: input.runTimeLimits?.longRunMinutes,
          })
        : paired;
    // A3: and a new runner's says the run it starts from after a break.
    const said =
      weekKey && weekKey === thisWeekKey && weekKey <= runsReadOn
        ? withBuildStart(given, {
            weekKey,
            longDay: buildLongDay,
            progress: runWalk,
            runs: input.recentRuns ?? null,
            runDays: input.weeklyRunDays,
            readOn: runsReadOn,
          })
        : given;
    return said.map((row) => {
      const rd =
        // A fit may give a run up (B2), which moves the rest along.
        week.includes(row)
          ? row
          : { ...row, id: generateScheduledRunId(row, row.weekKey!) };
      return HARD_RUN_TYPES.has(rd.type) && bothDays.has(rd.dayIndex)
        ? { ...rd, clashesWithLift: true }
        : rd;
    });
  };

  /* Run22: what the build held, which a stepped taper week takes its shares
     of, is what the block's weeks before the taper hold as the plan builds
     them, every fit applied: (1) the longest long run among them, and (2)
     the easy minutes the last of them holds, its medium-long and its easy
     run. Taken from the ramp, the shares stepped a build held short (a new
     runner's minutes, a time limit, a running baseline) down from runs it
     never held: a new runner's marathon built to 12 km and was asked for 15
     two weeks before race week, and three weeks out it kept the 60-minute
     medium-long its last build week held, beside a 45-minute long run. A
     taper week is built at its rollover with its build behind it, in none
     of the weeks this call returns, so the build is built again here, once,
     from the same inputs, and every taper week takes its shares of the same
     numbers. The fits only ever shorten a run, so none is past what the
     ramp asked for. */
  type TaperBuild = {
    longestKm: number;
    easyMinutes: number;
    mediumLongMinutes: number;
    heldQuality: boolean;
  };
  let heldBuild: TaperBuild | undefined;
  const taperBuild = (): TaperBuild => {
    if (heldBuild) return heldBuild;
    const firstTaperWeek =
      blockWeeks - 1 - TAPER_WEEKS_BY_DISTANCE[input.raceGoal.distance];
    // A block with no build takes its shares of the starting point alone.
    const held: TaperBuild =
      taperStart && firstTaperWeek < 1
        ? {
            longestKm: taperStart.longestKm,
            easyMinutes: taperStart.easyMinutes,
            mediumLongMinutes: taperStart.easyMinutes,
            heldQuality: false,
          }
        : {
            longestKm: 0,
            easyMinutes: lastBuildEasyMinutes,
            mediumLongMinutes: lastBuildMediumLongMinutes,
            heldQuality: false,
          };
    for (let k = 0; k < firstTaperWeek; k++) {
      // A week kept easy after a marathon built nothing to take a share of.
      if (isEasyWeekAfter(raceBehind, weekKeyOf(k))) {
        held.easyMinutes = Math.min(held.easyMinutes, EASY_BASE_MINUTES);
        held.mediumLongMinutes = held.easyMinutes;
        continue;
      }
      const planned = blockWeekRunsWithTrial(k);
      const week = withClimbSinceRace(
        withStepUp(fittedWeek(planned, "build"), k),
        k
      );
      held.heldQuality ||= week.some(
        (run) => run.type === "tempo" || run.type === "intervals"
      );
      for (const run of week)
        if (run.type === "long")
          held.longestKm = Math.max(
            held.longestKm,
            ladder.tiers.find((t) => t.id === run.templateId)?.size ?? 0
          );
      if (k < firstTaperWeek - 1) continue;
      // The last build week's easy runs, each as planned and as held: the
      // one planned longest is the medium-long, the rest its easy runs.
      // Where the medium-long was the week's one easy run, its easy run is
      // the ramp's size held to no more than the medium-long was; with no
      // easy run at all, the ramp's sizes stand.
      const easy = planned
        .flatMap((run) => {
          // A run the fit gave up (B2) was not held.
          const kept = week.find((day) => day.dayIndex === run.dayIndex);
          return kept
            ? [{ run, planned: minutesOf(run), held: minutesOf(kept) }]
            : [];
        })
        // Run26 (2): an ultra's back-to-back run is the weekend's, not
        // the week's medium-long; the taper keeps none.
        .filter(
          ({ run }) => run.type === "easy" && !isBackToBackRun(run.templateId)
        )
        .sort((a, b) => b.planned - a.planned);
      if (easy.length === 0) continue;
      held.mediumLongMinutes = easy[0].held;
      held.easyMinutes =
        easy.length > 1
          ? Math.max(...easy.slice(1).map((e) => e.held))
          : Math.min(lastBuildEasyMinutes, easy[0].held);
    }
    // A compressed build, cut short, under the starting point: the taper
    // takes its shares of the starting point.
    if (taperStart && firstTaperWeek >= 1) {
      held.longestKm = Math.max(held.longestKm, taperStart.longestKm);
      held.easyMinutes = Math.max(held.easyMinutes, taperStart.easyMinutes);
      held.mediumLongMinutes = Math.max(
        held.mediumLongMinutes,
        taperStart.easyMinutes
      );
    }
    return (heldBuild = held);
  };
  const buildLongestKm = () => taperBuild().longestKm;

  // One week per calendar week from this one: the lead-in first, when this
  // week is one, then the plan's.
  const weeks = Array.from({ length: calendarWeeks }, (_, offset) =>
    withEasyAfterRace(
      withRacePaceLong(
        withClimbSinceRace(
          withStepUp(
            fittedWeek(blockWeekRunsWithTrial(startIndex + offset), "given"),
            startIndex + offset
          ),
          startIndex + offset
        ),
        startIndex + offset
      ),
      startIndex + offset
    )
  );
  return {
    totalWeeks,
    leadInWeek: leadIn ? thisWeekKey : null,
    compressed,
    belowFloor,
    shortBase,
    weeks,
    blockInputs: blockInputsFor(weeks),
  };
}

/** The id of a week's plain long run, if it holds one. */
const longOfWeek = (week: readonly ScheduledRunDay[]) =>
  week.find((row) => row.type === "long" && !isBackToBackRun(row.templateId))
    ?.templateId;

/** How a plan sizes the runs of a week back (`onReturn`): on its own
 *  long-run ladder, at the pace the runner is sized at. */
function runSizing(
  ladder: LongLadder,
  paceSPerKm: number | null | undefined,
  ceiling: LongRunCeiling | null
): RunSizing {
  const minutesOf = (templateId: string) => {
    const template = RUN_TEMPLATES.find((t) => t.id === templateId);
    return template ? plannedRunMinutes(template, paceSPerKm) : 0;
  };
  return {
    minutesOf,
    rungs: ladder.tiers.map((tier) => ({
      km: ladder.inTime ? 0 : tier.size,
      minutes: minutesOf(tier.id),
    })),
    longWithin: (size) =>
      ladder.inTime || size.km > 0
        ? longTierForKm(
            ladder.inTime ? size.minutes : size.km,
            paceSPerKm,
            ceiling,
            ladder
          )
        : (
            ladder.tiers
              .filter((t) => minutesOf(t.id) <= size.minutes)
              .at(-1) ?? ladder.tiers[0]
          ).id,
  };
}

/** Race template IDs by distance. Centralised to avoid scattering
 *  string literals through the scheduler. Each distance maps to
 *  its own race template in RUN_TEMPLATES — pre-PR-0a this
 *  fallback returned "5k_race" for every distance, which
 *  collapsed 10K / half / marathon race days to a 5K prefill. */
function pickRaceTemplateId(distance: RaceDistance): string {
  switch (distance) {
    case "5k":
      return "5k_race";
    case "10k":
      return "10k_race";
    case "half":
      return "half_race";
    case "marathon":
      return "marathon_race";
    case "50k":
      return "50k_race";
    case "50mi":
      return "50mi_race";
    case "100k":
      return "100k_race";
  }
}

/* ─────────────────────────────────────────────
   Run24 (3) · Rolling plans, and the base before a far race
   ───────────────────────────────────────────── */

/**
 * The runner's own week where it is above a plan's opening (Run24 (2),
 * `OwnWeek`): the long run at the rung at or under their longest run, the
 * weekday runs at what the rest of their week holds a run, both climbing to
 * `OWN_PEAK_SHARE` of it. Null with no starting point, or when theirs is not
 * above the opening (`openingLongKm` and the base 30 minutes).
 */
function ownWeekOf(input: {
  baseline: RunningBaseline | null;
  paceSPerKm: number | null | undefined;
  /** C1: that pace is a race's (`withinLongestRun`). */
  atRacePace: boolean;
  weeklyRunDays: number;
  runSlots: number;
  /** The plan's opening long run, in the ladder's size. */
  openingLongKm: number;
  /** Run26 (2): the ladder its long run is on, kilometres when absent;
   *  `longKm` is then in its size. */
  ladder?: LongLadder;
}): OwnWeek | null {
  const start = input.baseline;
  if (!start) return null;
  const ladder = input.ladder ?? KM_LADDER;
  let longKm = 0;
  for (const tier of ladder.tiers) {
    const template = RUN_TEMPLATES.find((t) => t.id === tier.id);
    if (
      template &&
      withinLongestRun(
        start,
        {
          minutes: plannedRunMinutes(template, input.paceSPerKm),
          km: template.config.targetDistanceKm,
        },
        input.atRacePace
      )
    )
      longKm = Math.max(longKm, tier.size);
  }
  const runDays = Math.min(input.weeklyRunDays, input.runSlots);
  const cap =
    runDays >= OWN_EASY_CAP_RUN_DAYS ? OWN_EASY_CAP_MINUTES : EASY_PEAK_MINUTES;
  const easy = Math.min(
    cap,
    Math.max(0, start.weeklyMinutes - start.longestRunMinutes) /
      Math.max(1, runDays - 1)
  );
  if (longKm <= input.openingLongKm && easy <= EASY_BASE_MINUTES) return null;
  return {
    longKm: Math.max(longKm, input.openingLongKm),
    easyMinutes: Math.max(easy, EASY_BASE_MINUTES),
    easyPeakMinutes: Math.min(
      cap,
      Math.max(easy, EASY_BASE_MINUTES) * OWN_PEAK_SHARE
    ),
  };
}

/** B4: how many weeks into a short block its runner's readiness is still
 *  asked, the four the starting point's own running counts for
 *  (`runningClimb`). A Tropos heuristic. */
const READY_ASKED_WEEKS = 4;

/** B4: the running a person does now: the larger of what they said within
 *  the last four weeks and what their saved runs of that month show. */
function runningLoadNow(
  baseline: RunningBaseline,
  runs: readonly DatedRun[],
  onKey: string
): RunningLoad {
  const done = recentRunning(
    runs,
    localDateString(addLocalDays(parseLocalDate(onKey), 1))
  );
  const saidLately =
    wholeWeeksBetween(baseline.confirmedAt, onKey) < READY_ASKED_WEEKS;
  const longest = done.longestMinutes ?? 0;
  return {
    longestMinutes: Math.max(
      longest,
      saidLately ? baseline.longestRunMinutes : 0
    ),
    weeklyMinutes: Math.max(
      longest + (done.otherMinutes ?? 0),
      saidLately ? baseline.weeklyMinutes : 0
    ),
  };
}

/**
 * B4: the longest run and the biggest week the race's shortest full plan has
 * reached by the week that leaves `weeksLeft`: the same race on the same run
 * days at the same pace, made `fullWeeks` out by a runner who gave no
 * starting point. The most of the weeks up to it, so a step-back week does
 * not lower what is asked.
 */
function fullPlanLoadBy(
  input: RacePlanV2Input,
  at: {
    weekStartDate: Date;
    weeksLeft: number;
    fullWeeks: number;
    paceSPerKm: number | null;
  }
): RunningLoad {
  const index = Math.max(0, at.fullWeeks - at.weeksLeft);
  const start = localDateString(addLocalDays(at.weekStartDate, -index * 7));
  const full = generateRacePlanV2({
    weekSchedule: input.weekSchedule,
    raceGoal: input.raceGoal,
    weeklyRunDays: input.weeklyRunDays,
    tuning: input.tuning,
    currentDate: start,
    weekStart: start,
    recentLayoff: "none",
    easyPaceSPerKm: at.paceSPerKm,
  });
  const weeks = full.weeks.slice(0, index + 1);
  return {
    longestMinutes: Math.max(
      0,
      ...weeks.flat().flatMap((run) => {
        const template = RUN_TEMPLATES.find((t) => t.id === run.templateId);
        return template && run.type === "long"
          ? [plannedRunMinutes(template, at.paceSPerKm)]
          : [];
      })
    ),
    weeklyMinutes: Math.max(
      0,
      ...weeks.map((week) => plannedWeekMinutes(week, at.paceSPerKm))
    ),
  };
}

/** A week's planned minutes, every run but the race, at `easyPaceSPerKm`. */
function plannedWeekMinutes(
  week: readonly ScheduledRunDay[],
  easyPaceSPerKm: number | null | undefined
): number {
  return week.reduce((total, run) => {
    const template = RUN_TEMPLATES.find((t) => t.id === run.templateId);
    return (
      total +
      (template && run.type !== "race"
        ? weekMinutesOf(template, easyPaceSPerKm)
        : 0)
    );
  }, 0);
}

/**
 * A week held to `capMinutes` (Run24 (6)'s weekly hold, and a rolling
 * week's horizon): its easy runs give way, the longest first, a tier at a
 * time, never under the base 30. The long run and the quality stay, and so
 * do the run on `longDay`, a new runner's long run by time (A3), and an easy
 * run a starting point put in the long run's place (B2): in a week of two
 * runs it was the one to give way, 50 minutes to 30.
 */
function easeEasyRunsUnder(
  week: ScheduledRunDay[],
  capMinutes: number,
  easyPaceSPerKm: number | null | undefined,
  longDay: number | null = null
): ScheduledRunDay[] {
  let held = week;
  while (
    capMinutes > 0 &&
    plannedWeekMinutes(held, easyPaceSPerKm) > capMinutes
  ) {
    const easy = held
      .map((run, i) => ({ run, i, tier: easyTierBelow(run.templateId) }))
      .filter(
        ({ run, tier }) =>
          run.type === "easy" &&
          tier !== null &&
          run.dayIndex !== longDay &&
          !isLongRunTemplate(
            RUN_TEMPLATES.find(
              (t) => t.id === run.trainingBasis?.originalTemplateId
            )
          )
      )
      .sort(
        (a, b) =>
          tierMinutesOfEasy(easyVariantOf(b.run.templateId).plain) -
          tierMinutesOfEasy(easyVariantOf(a.run.templateId).plain)
      )[0];
    if (!easy) break;
    const templateId = easy.tier!;
    held = held.map((run, i) =>
      i === easy.i
        ? {
            ...run,
            templateId,
            id: generateScheduledRunId(
              { dayIndex: run.dayIndex, templateId },
              run.weekKey!
            ),
          }
        : run
    );
  }
  return held;
}

/**
 * A week with a time trial in it (Run24 (4)): the trial takes the week's
 * tempo, else its quality session, else, where `onStrides`, its strides run
 * when that has a day between it and the long run. A week with none of
 * those holds no trial. `offers` (B7) is the trial an easy run is given in
 * place of and says is there to take.
 */
function withTimeTrial(
  week: ScheduledRunDay[],
  trialId: string,
  onStrides: boolean,
  offers: { trialId: string; on: string } | null = null
): ScheduledRunDay[] {
  const type =
    RUN_TEMPLATES.find((t) => t.id === trialId)?.type === "easy"
      ? "easy"
      : "intervals";
  const tempo = week.findIndex((run) => run.type === "tempo");
  const quality =
    tempo >= 0 ? tempo : week.findIndex((run) => run.type === "intervals");
  const longDays = week
    .filter((run) => run.type === "long")
    .map((run) => run.dayIndex);
  const easyCandidates = week
    .map((run, i) => ({ run, i }))
    .filter(
      ({ run }) =>
        onStrides &&
        run.type === "easy" &&
        run.templateId.endsWith("_strides") &&
        clearOf(run.dayIndex, longDays)
    );
  const slot = quality >= 0 ? quality : (easyCandidates[0]?.i ?? -1);
  if (slot < 0) return week;
  return week.map((run, i) =>
    i === slot
      ? {
          ...run,
          templateId: trialId,
          type,
          id: generateScheduledRunId(
            { dayIndex: run.dayIndex, templateId: trialId },
            run.weekKey!
          ),
          ...(offers
            ? {
                trainingBasis: {
                  originalTemplateId: offers.trialId,
                  confirmedAt: offers.on,
                  reason: "trialOffer" as const,
                },
              }
            : {}),
        }
      : run
  );
}

/**
 * B8: a gentler plan's week whose turn a time trial comes round in. None is
 * all out. For a runner with no paces the first is an easy run that offers
 * the trial (B7's way), since running it is what sets them; a later one is a
 * light session in a week that holds none, and nothing in a week with one.
 */
function gentlerTrialWeek(
  week: ScheduledRunDay[],
  at: { setsPaces: boolean; weekKey: string }
): ScheduledRunDay[] {
  if (at.setsPaces)
    return withTimeTrial(week, easyInPlaceOf("time_trial_3k"), true, {
      trialId: "time_trial_3k",
      on: at.weekKey,
    });
  return week.some((run) => run.type === "tempo" || run.type === "intervals")
    ? week
    : withTimeTrial(week, BASE_LIGHT_SESSIONS[0], true);
}

/** Whether build week `w`'s tempo runs at race pace (`racePaceWork`): a
 *  tempo's blocks, never a progression run's finish or cruise intervals. */
const tempoRunsAtRacePace = (w: number, templateId: string): boolean =>
  !!RUN_TEMPLATES.find((t) => t.id === templateId)?.config.tempo &&
  buildTempoAtRacePace(w, templateId);

/**
 * B6: the session that is run easy in a week whose long run holds race-pace
 * blocks. Those blocks are a hard session, so a week with two others keeps
 * one of them: the tempo gives way where it would be at race pace too
 * (`tempoRunsAtRacePace`), else the repeats do. A week with one other keeps
 * it, where a third run is easy: on two runs a week the other is the easy
 * one. Holding such a week to two hard runs, and which one gives way, are
 * Tropos heuristics.
 */
function easedBesideRacePace(
  week: readonly ScheduledRunDay[],
  w: number
): ScheduledRunDay | null {
  const hard = week.filter(
    (run) => run.type === "tempo" || run.type === "intervals"
  );
  const may = hard.filter(
    (run) => !run.userOverride && !run.templateId.startsWith("time_trial")
  );
  if (hard.length < 2) return week.length === 2 ? (may[0] ?? null) : null;
  return (
    may.find((run) => tempoRunsAtRacePace(w, run.templateId)) ??
    may.find((run) => run.type === "intervals") ??
    null
  );
}

/**
 * The easy run that takes a session's place, of its length: the longest
 * everyday easy rung (30 to 50 minutes) not past the session's minutes. B6:
 * the second session of a week whose long run holds race-pace blocks.
 */
function easyInPlaceOf(sessionId: string): string {
  const minutes =
    RUN_TEMPLATES.find((t) => t.id === sessionId)?.estimatedDuration ??
    EASY_BASE_MINUTES;
  const everyday = EASY_RUN_TIERS.filter((t) => t.minutes <= 50);
  return (
    [...everyday].reverse().find((t) => t.minutes <= minutes) ?? everyday[0]
  ).id;
}

/** A rolling run's level in one week: the long run's rung, an easy run's
 *  minutes and the medium-long's. */
interface RollingLevel {
  longRung: number;
  easyMinutes: number;
  mediumLongMinutes: number;
}

/**
 * Eng1 call 13: a week's long run, for a runner with no running starting
 * point, held to the one climb rule (`climbFromDone`) by the runs done
 * before it (`done`, `recentRunning`): a rung of the plan's ladder (`tiers`)
 * past the longest run of the four weeks before the week after a week that
 * was done, and held at it after one that wasn't (a rung is done within
 * `DONE_RUNG_SHARE` of its km, or of its minutes on the time-on-feet
 * ladder, `doneRungOf`); never under the rung the plan opens on
 * (`floorRung`), and never over the rung the plan gave it. A runner with a
 * starting point is held by its own climb (`fitWeekToRunningBaseline`),
 * whose rows say so already. Called only for a person with saved runs
 * (`hasSavedRuns`): with none at all the plan's calendar stands. The long
 * run it holds says what it stands in for (`trainingBasis`, reason
 * "runs"), so the weekly long-run check and the weeks ahead still read the
 * plan's own rung, and the week keeps a plain long run
 * (`withRacePaceLong`). `planned` is the week before the long-run cap,
 * whose long run is the plan's own.
 */
function holdLongRunToDone(
  week: ScheduledRunDay[],
  planned: readonly ScheduledRunDay[],
  input: {
    tiers: readonly { id: string }[];
    floorRung: number;
    done: {
      longestMinutes: number | null;
      longestKm: number | null;
      lastWeekDone: boolean;
    };
    paceSPerKm: number | null | undefined;
    /** The day the runs were read, "YYYY-MM-DD". */
    readOn: string;
    /** A3: the day of a new runner's long run past their window, an easy run
     *  by time on their ladder's first rungs. Unheld, it asked for 50
     *  minutes of someone whose longest run ever was 30. */
    easyLongDay?: number | null;
  }
): ScheduledRunDay[] {
  if (input.floorRung < 0) return week;
  const templates = input.tiers.map((tier) =>
    RUN_TEMPLATES.find((t) => t.id === tier.id)
  );
  // A rung of the distance ladder is done by its distance, and one of the
  // time-on-feet ladder by its minutes: a slow 20 km has not run 22.
  const rungs = templates.map((t) => {
    const km = t?.config.targetDistanceKm;
    return {
      minutes: t && !km ? plannedRunMinutes(t, input.paceSPerKm) : Infinity,
      km: km ?? Infinity,
    };
  });
  const doneRung = doneRungOf(
    rungs,
    input.done.longestMinutes ?? 0,
    input.done.longestKm ?? 0
  );
  const heldWeek = week.map((row, index) => {
    if (
      (row.type !== "long" &&
        (row.type !== "easy" || row.dayIndex !== input.easyLongDay)) ||
      row.completed ||
      row.userOverride ||
      row.trainingBasis ||
      (row.status && row.status !== "planned")
    )
      return row;
    const rung = input.tiers.findIndex((tier) => tier.id === row.templateId);
    if (rung < 0) return row;
    const held = climbFromDone({
      planned: rung,
      floor: input.floorRung,
      done: doneRung,
      step: 1,
      lastWeekDone: input.done.lastWeekDone,
    });
    if (held >= rung) return row;
    return {
      ...withRun(row, input.tiers[held].id),
      trainingBasis: {
        originalTemplateId: planned[index]?.templateId ?? row.templateId,
        confirmedAt: input.readOn,
        reason: "runs" as const,
      },
    };
  });
  const long = heldWeek.find((row) => row.dayIndex === input.easyLongDay);
  return long ? withEasyRunsUnder(heldWeek, long, input.paceSPerKm) : heldWeek;
}

/**
 * A3: a new runner's week with no other easy run longer than its long run.
 * The runs done hold the long run, and the easy runs beside it went on up the
 * plan's own calendar: 60 minutes the day before a long run held to 50.
 */
function withEasyRunsUnder(
  week: ScheduledRunDay[],
  long: ScheduledRunDay,
  paceSPerKm: number | null | undefined
): ScheduledRunDay[] {
  const templateFor = (id: string) => RUN_TEMPLATES.find((t) => t.id === id);
  const minutesOf = (id: string) => {
    const template = templateFor(id);
    return template ? plannedRunMinutes(template, paceSPerKm) : 0;
  };
  const most = minutesOf(long.templateId);
  return week.map((row) => {
    if (
      row === long ||
      row.type !== "easy" ||
      row.completed ||
      row.userOverride ||
      (row.status && row.status !== "planned") ||
      minutesOf(row.templateId) <= most
    )
      return row;
    const tier = EASY_RUN_TIERS.filter((t) => t.minutes <= most).at(-1);
    if (!tier)
      return long.type === "easy" ? withRun(row, long.templateId) : row;
    const variant = /_[a-z]+$/.exec(row.templateId)?.[0] ?? "";
    const same = `${tier.id}${variant}`;
    return withRun(row, templateFor(same) ? same : tier.id);
  });
}

/**
 * A rolling run (Run24 (3)): the weeks of a rolling plan, or the rolling
 * base before a race block, week `k` from its first. It opens at the
 * runner's own week, or the spec's opening, and climbs to its horizon, the
 * spec's raised to the runner's own, so it never cuts their running: the
 * long run a rung every `spec.weeksPerLongRung` build weeks and the
 * easy runs a tier every `ROLLING_WEEKS_PER_EASY_TIER`, then holds there.
 * A step-back week (`isStepBack`) comes a rung under the longest long run
 * so far, its easy runs a tier under the week before, no medium-long and
 * strides for its quality. The build weeks rotate the spec's quality from
 * the session library as a race block holds it (Run24 (5)): a tempo or
 * intervals session in its family's turn for the spec's distance
 * (`freeFamilies`), each a rung past the one before it on its ladder, up
 * to the spec's peak; short reps on their own ladder; and in the opening
 * week and the rotation's light turns a fartlek or short hills in turn, as
 * a race block's base week holds. Tropos heuristics, RUN-EV-06 register.
 */
function rollingRun(input: {
  spec: RollingSpec;
  isStepBack: (k: number) => boolean;
  own: OwnWeek | null;
  /** The runner's own week's minutes, which the horizon's week is never
   *  under. */
  ownWeekMinutes?: number;
  /** B5: their runs besides the long one average an hour or more, so the
   *  week's midweek long run has a day of its own (`midweekLongFirst`). */
  longerRuns: boolean;
  /** A detrained runner's: the run stays at its opening and holds no
   *  quality or strides, as a race plan's weeks back do (Run15). */
  detrained: boolean;
  easyPaceSPerKm: number | null | undefined;
  /** The session library sized for the runner (`sessionDoseFor`). */
  ladders: LibraryLadders;
  ceiling: LongRunCeiling | null;
  /** The ladder in km its long run climbs: a new runner's own (A3), else
   *  the plans'. */
  ladder: LongLadder;
  /** A3: a new runner's first plan, whose long run climbs from the window
   *  that held it, on rungs closer than the plans' 2 km. */
  newRunnerSteps: boolean;
  /** Week `k` holds no tempo, intervals or light session, only strides: a
   *  new runner's weeks, a block begun as one until they have run 40
   *  minutes (Run24 (8)). */
  holdsNoQuality: (k: number) => boolean;
  /** Week `k` holds no strides either: it is inside the recovery from a
   *  race. */
  holdsNoStrides: (k: number) => boolean;
  gentler: boolean;
  /** Week `k` holds a time trial, which takes its quality session, so that
   *  session climbs nothing and takes no family's turn (as `ladderBefore`
   *  reads a block). */
  holdsTrial: (k: number) => boolean;
  /** The highest rung a new runner's window holds week `k`'s long run to
   *  (`newRunnerLongRungCap`), null outside it. */
  newRunnerLongRung?: (k: number) => number | null;
}) {
  const { spec, isStepBack } = input;
  const { tiers } = input.ladder;
  const rungOf = (km: number) =>
    tiers.findIndex(
      (t) =>
        t.id ===
        longTierForKm(km, input.easyPaceSPerKm, input.ceiling, input.ladder)
    );
  const startRung = Math.max(0, rungOf(input.own?.longKm ?? spec.startLongKm));
  const topRung = input.detrained
    ? startRung
    : Math.max(startRung, rungOf(spec.horizon.longKm));
  const startEasy = Math.max(
    EASY_BASE_MINUTES,
    input.own?.easyMinutes ?? EASY_BASE_MINUTES
  );
  const topEasy = input.detrained
    ? startEasy
    : Math.max(startEasy, spec.horizon.easyMinutes);
  const topMediumLong = input.detrained
    ? startEasy
    : Math.max(
        topEasy,
        spec.horizon.mediumLongMinutes,
        input.own?.easyPeakMinutes ?? 0
      );
  const topWeek = Math.max(spec.horizon.weekMinutes, input.ownWeekMinutes ?? 0);

  const levels: RollingLevel[] = [];
  let builds = 0;
  /** The highest rung a week has held, -1 while a new runner's window has
   *  held none. */
  let highestRung = -1;
  /** Where a new runner's window last held the long run, and the builds
   *  done by then: past the window it climbs from there, a rung the week
   *  after and one every `spec.weeksPerLongRung` builds, not from where the
   *  plan's own climb got to while they walked. */
  let window: { rung: number; builds: number } | null = null;
  /** A3: how many builds a new runner's long run takes to its next rung: the
   *  plan's own rate, a 2 km rung every `spec.weeksPerLongRung`, and one a
   *  build on the rungs closer than that. */
  const buildsTo = (rung: number) =>
    Math.max(
      1,
      Math.round(
        (spec.weeksPerLongRung * (tiers[rung].size - tiers[rung - 1].size)) / 2
      )
    );
  /** A3: a new runner's rung `done` builds past the window at `from`: one on
   *  the week after it, then at the plan's rate. */
  const newRunnerRung = (from: number, done: number) => {
    let rung = Math.min(topRung, Math.max(0, from + 1));
    let left = done;
    while (rung < topRung && left >= buildsTo(rung + 1)) {
      rung += 1;
      left -= buildsTo(rung);
    }
    return rung;
  };
  /** `highestRung` as each week left it. */
  const highestThrough: number[] = [];
  let lastEasy = startEasy;
  /** The level of week `k`, each week from the one before it. */
  const levelAt = (k: number): RollingLevel => {
    while (levels.length <= k) {
      const j = levels.length;
      let level: RollingLevel;
      if (j > 0 && isStepBack(j)) {
        const easy = Math.max(EASY_BASE_MINUTES, lastEasy - 10);
        // A3: inside a new runner's window the long run is the window's,
        // the size of the week's other runs, which no step back is under.
        const held = input.newRunnerSteps
          ? (input.newRunnerLongRung?.(j) ?? null)
          : null;
        if (held !== null) {
          window = { rung: held, builds };
          highestRung = Math.max(highestRung, held);
        }
        level = {
          longRung: Math.max(0, held ?? highestRung - 1),
          easyMinutes: easy,
          mediumLongMinutes: easy,
        };
      } else {
        const planned = Math.min(
          topRung,
          startRung + Math.floor(builds / spec.weeksPerLongRung)
        );
        const held = input.newRunnerLongRung?.(j) ?? null;
        if (held !== null) window = { rung: held, builds: builds + 1 };
        const climbed =
          held !== null
            ? input.newRunnerSteps
              ? held
              : Math.min(planned, held)
            : window && input.newRunnerSteps
              ? newRunnerRung(window.rung, builds - window.builds)
              : window
                ? Math.min(
                    planned,
                    window.rung +
                      1 +
                      Math.floor(
                        (builds - window.builds) / spec.weeksPerLongRung
                      )
                  )
                : planned;
        // A week the window holds under the ladder's first rung runs the
        // window's own run (`newRunnerTemplate`); the ladder's foot stands in.
        const longRung = Math.max(0, climbed);
        const easy = Math.min(
          topEasy,
          startEasy + 10 * Math.floor(builds / ROLLING_WEEKS_PER_EASY_TIER)
        );
        // The medium-long is a tier over the easy runs, and stays under
        // the long run, by its minutes at the runner's pace.
        const longMinutes = tierMinutesForRunner(
          { km: tiers[longRung].size, minutes: tiers[longRung].minutes },
          input.easyPaceSPerKm
        );
        level = {
          longRung,
          easyMinutes: easy,
          mediumLongMinutes: Math.max(
            easy,
            Math.min(topMediumLong, easy + 10, longMinutes - 10)
          ),
        };
        builds += 1;
        lastEasy = easy;
        highestRung = Math.max(highestRung, climbed);
      }
      levels.push(level);
      highestThrough.push(highestRung);
    }
    return levels[k];
  };

  /** Each week's quality before a time trial takes it, and its session: a
   *  ladder's rung past the last of its kind, in its family's turn, kept
   *  week by week. "strides" is a week with no session. */
  type WeekQuality = RollingQuality | "strides";
  const sessions: Array<{ quality: WeekQuality; session: string | null }> = [];
  const families = freeFamilies({
    distance: spec.distance,
    tempoWorkMinutes: spec.qualityPeak.tempoWorkMinutes,
    ownReps: spec.rotation.includes("reps"),
  });
  let buildsSeen = 0;
  /** B8: gentler's last week with a session, and the turns it has taken. */
  let gentlerLast = -2;
  let gentlerTurns = 0;
  /** How far up each ladder the run has climbed, and how many turns each
   *  kind of session has taken. */
  const climbed = { tempo: 0, intervals: 0, reps: 0 };
  const turns = { tempo: 0, intervals: 0, light: 0 };
  const topOf = (quality: "tempo" | "intervals") => {
    const tiers = quality === "tempo" ? TEMPO_TIERS : INTERVAL_TIERS;
    const peak =
      quality === "tempo"
        ? spec.qualityPeak.tempoWorkMinutes
        : spec.qualityPeak.intervalReps;
    let top = 0;
    tiers.forEach((tier, i) => {
      if (("workMinutes" in tier ? tier.workMinutes : tier.reps) <= peak)
        top = i;
    });
    return top;
  };
  const sessionAt = (
    k: number
  ): { quality: WeekQuality; session: string | null } => {
    while (sessions.length <= k) {
      const j = sessions.length;
      // The opening week is a base week, with a block's base's light
      // session: the first session of the rotation comes in the second.
      const stepsBack = j > 0 && isStepBack(j);
      let quality: WeekQuality = stepsBack ? "strides" : "light";
      if (!stepsBack && j > 0) {
        quality = spec.rotation[buildsSeen % spec.rotation.length];
        buildsSeen += 1;
      }
      if (input.detrained || input.holdsNoQuality(j)) quality = "strides";
      // B8: gentler holds a session every other week, the rotation's own
      // turns with a tempo in place of the intervals and a light session in
      // place of the short reps, on the tempo ladder's first rung.
      if (input.gentler && quality !== "strides") {
        if (j - gentlerLast < 2) quality = "strides";
        else {
          gentlerLast = j;
          if (j > 0) {
            const turn = spec.rotation[gentlerTurns % spec.rotation.length];
            quality =
              turn === "intervals" ? "tempo" : turn === "reps" ? "light" : turn;
            gentlerTurns += 1;
          }
        }
      }
      // A trial takes the week's session, which then climbs nothing and
      // takes no family's turn.
      const counts = !input.holdsTrial(j);
      let session: string | null = null;
      if (quality === "light") {
        // In turn whatever the week holds, as a block's base weeks are.
        session = BASE_LIGHT_SESSIONS[turns.light % BASE_LIGHT_SESSIONS.length];
        turns.light += 1;
      } else if (quality === "reps") {
        // Short reps at repetition pace climb their own ladder, as far as
        // the spec's intervals do.
        session =
          input.ladders.repetition[Math.min(topOf("intervals"), climbed.reps)];
        if (counts) climbed.reps += 1;
      } else if (quality === "tempo" || quality === "intervals") {
        const tiers = quality === "tempo" ? TEMPO_TIERS : INTERVAL_TIERS;
        const kinds = families[quality];
        session = librarySessionId(
          tiers[input.gentler ? 0 : Math.min(topOf(quality), climbed[quality])]
            .id,
          kinds[turns[quality] % kinds.length],
          input.ladders
        );
        if (counts) {
          climbed[quality] += 1;
          turns[quality] += 1;
        }
      }
      sessions.push({ quality, session });
    }
    return sessions[k];
  };

  /** Week `k`'s runs on `runSlots`, from the Monday `weekStart`. */
  const weekRuns = (
    k: number,
    weekStart: Date,
    runSlots: number[],
    weekSchedule: ScheduleDay[]
  ): ScheduledRunDay[] => {
    if (runSlots.length === 0) return [];
    const level = levelAt(k);
    const longSlot = pickLongRunSlot(runSlots, weekSchedule);
    const remaining = runSlots.filter((d) => d !== longSlot);
    const easyId = easyTierForMinutes(level.easyMinutes);
    const mediumLongId = easyTierForMinutes(level.mediumLongMinutes);
    const longId = tiers[level.longRung].id;
    const week: ScheduledRunDay[] = [
      buildRunDayV2({
        dayIndex: longSlot,
        templateId: longId,
        type: templateTypeOf(longId) ?? "long",
        weekStart,
      }),
    ];
    const planned = sessionAt(k);
    // A light session needs a run besides the long run and the medium-long,
    // as a block's base week does; without one the week holds strides.
    const session =
      planned.quality === "light" && remaining.length < 2
        ? null
        : planned.session;
    const qualityDays =
      session && remaining.length > 0
        ? chooseQualityRunSlots({
            availableDays: remaining,
            longDay: longSlot,
            count: 1,
            weekSchedule,
            easyBeforeLong: input.gentler,
          })
        : [];
    if (session && qualityDays.length > 0)
      week.push(
        buildRunDayV2({
          dayIndex: qualityDays[0],
          templateId: session,
          // B1: a slower runner's 10K repeats are cruise intervals.
          type: templateTypeOf(session) === "tempo" ? "tempo" : "intervals",
          weekStart,
        })
      );
    const inOrder = easyDaysInFillOrder({
      easyDays: remaining.filter((d) => !qualityDays.includes(d)),
      demandingDays: [longSlot, ...qualityDays],
      mediumLongDemanding: tierMinutesOfEasy(mediumLongId) >= 60,
    });
    const easyDays = input.longerRuns
      ? midweekLongFirst(inOrder, qualityDays, longSlot)
      : inOrder;
    easyDays.forEach((d, i) => {
      // The medium-long first, then strides on the next easy run, or on
      // the medium-long when it is the week's one easy run and the week
      // holds no session.
      const strides =
        !input.detrained &&
        !input.holdsNoStrides(k) &&
        (i === 1 || (easyDays.length === 1 && qualityDays.length === 0));
      const id = i === 0 ? mediumLongId : easyId;
      week.push(
        buildRunDayV2({
          dayIndex: d,
          templateId: strides ? stridesVariantOf(id) : id,
          type: "easy",
          weekStart,
        })
      );
    });
    // The horizon's week: past it, the easy runs give way.
    return easeEasyRunsUnder(
      week,
      topWeek,
      input.easyPaceSPerKm,
      input.newRunnerSteps ? longSlot : null
    ).sort((a, b) => weekPosition(a.dayIndex) - weekPosition(b.dayIndex));
  };

  /** The highest rung of the ladder the long run has held by the end
   *  of week `k`, -1 where a new runner's window held none. */
  const highestRungThrough = (k: number): number => {
    levelAt(k);
    return highestThrough[k];
  };

  /** The rung the long run opens on, on its ladder, which the one
   *  climb rule never holds it under (Eng1 call 13). */
  return { levelAt, weekRuns, startRung, highestRungThrough };
}

/** What a plan with no race date is built from (Run24 (3), deep dive D7).
 *  The same runner inputs as a race plan's (`RacePlanV2Input`), read off
 *  the profile the same way (`regenerateRollingPlan`). */
export interface RollingPlanInput {
  goal: RollingGoal;
  weekSchedule: ScheduleDay[];
  weeklyRunDays: number;
  /** Local "YYYY-MM-DD": the day the plan is built on, which the recent
   *  runs are read up to when `recentRunsAsOf` is absent. */
  currentDate: string;
  /** The first day (Monday) of the first week built. */
  weekStart: string;
  /** The plan's week that `weekStart` is: 0 for its first. A rolling plan
   *  is built from its first week every time, so the same plan, profile
   *  and week give the same runs. */
  planWeek: number;
  /** Run15: how long the runner has been away; required for the reason
   *  it is required on `RacePlanV2Input`. A detrained runner's plan holds
   *  at its opening and runs no quality. */
  recentLayoff: LayoffClass;
  tuning?: RunTuning;
  easyPaceSPerKm?: number | null;
  runningBaseline?: RunningBaseline | null;
  runTimeLimits?: RunTimeLimits | null;
  newRunnerUntil?: string | null;
  /** A3: the day a new runner's build counts from, where the runs done have
   *  moved it (`RunWalkProgress.buildFrom`). */
  newRunnerBuildFrom?: string | null;
  /** Run24 (8), as `RacePlanV2Input.cameThroughStarter`. */
  cameThroughStarter?: boolean;
  /** Run24 (8): the first week a plan whose quality waits may hold it, as
   *  the plan keeps it (`RunPlan.qualityFrom`), which the runs read can
   *  only bring earlier (`keptBeginnerQualityWeek`). */
  qualityFrom?: string | null;
  recentRuns?: readonly DatedRun[] | null;
  recentRunsAsOf?: string;
  /** Long runs in the plan's own kilometres though no pace is known (C1),
   *  for weighing one plan's weeks against another's. */
  longRunsInKm?: boolean;
  /** As `RacePlanV2Input.comingBack`. */
  comingBack?: ComingBack | null;
  /** As `RacePlanV2Input.returnRuns`. */
  returnRuns?: readonly DatedRun[] | null;
  /** How many weeks to build from `weekStart`: 1 when absent. */
  weeks?: number;
}

/**
 * Whether a plan with no race date holds its tempo and intervals until the
 * runner has run 40 minutes in one go (Run24 (8)), as a race block does: a
 * plan begun inside a new runner's first weeks, and the plan of a runner
 * who came through the starter goal.
 */
export function rollingQualityWaits(
  input: Pick<
    RollingPlanInput,
    "weekStart" | "planWeek" | "newRunnerUntil" | "cameThroughStarter"
  >
): boolean {
  return (
    rollingPlanBegunAsNewRunner(input) || input.cameThroughStarter === true
  );
}

/** Run20 (5) and Run24 (8): a plan whose first week, the Monday `planWeek`
 *  weeks before `weekStart`'s, is inside a new runner's first weeks. */
function rollingPlanBegunAsNewRunner(
  input: Pick<RollingPlanInput, "weekStart" | "planWeek" | "newRunnerUntil">
): boolean {
  if (!input.newRunnerUntil) return false;
  const firstWeek = localDateString(
    addLocalDays(
      startOfLocalWeek(parseLocalDate(input.weekStart)),
      -7 * Math.max(0, Math.trunc(input.planWeek))
    )
  );
  return firstWeek < input.newRunnerUntil;
}

/**
 * A plan with no race date (Run24 (3), deep dive D7): the goal's rolling
 * run (`rollingRun`, `ROLLING_SPECS`) on its four-week cycle, held week to
 * week to 15% over the last week that did not step back (Run24 (6)), with
 * the goal's time trials (Run24 (4)) and every fit a race plan's weeks take:
 * a new runner's run-walk weeks, the time limits, and the climb from the
 * runner's starting point. Pgm6's knobs apply: a lighter or bigger long
 * run moves the horizon's long run, and gentler holds a session every other
 * week, light or on the tempo ladder's first rung, with no all-out trial
 * (B8); harder changes none of these plans. Its sessions are the session
 * library's (Run24 (5)), chosen as `rollingRun` says. One week per entry,
 * from `weekStart`.
 * Tropos heuristics in the RUN-EV-06 register.
 */
export function generateRollingPlan(
  input: RollingPlanInput
): ScheduledRunDay[][] {
  const tuning = input.tuning ?? DEFAULT_RUN_TUNING;
  const goalSpec = ROLLING_SPECS[input.goal];
  const spec: RollingSpec = {
    ...goalSpec,
    horizon: {
      ...goalSpec.horizon,
      longKm: Math.max(
        goalSpec.startLongKm,
        effectivePeakKm(goalSpec.horizon.longKm, tuning.volume)
      ),
    },
  };
  /** B7: the most a week of a regular runner's Keep fit holds. */
  const topMinutes = isRunningBaseline(input.runningBaseline)
    ? keepFitTopMinutes(input.goal, input.runningBaseline)
    : null;
  const count = Math.max(1, Math.trunc(input.weeks ?? 1));
  const weekStartDate = startOfLocalWeek(parseLocalDate(input.weekStart));
  const planWeek = Math.max(0, Math.trunc(input.planWeek));
  const thisWeekKey = localWeekKey(weekStartDate);
  /** The Monday of week `k` of the plan. */
  const weekStartOf = (k: number) =>
    addLocalDays(weekStartDate, (k - planWeek) * 7);
  const weekKeyOf = (k: number) => localDateString(weekStartOf(k));
  const availableRunSlots = input.weekSchedule
    .filter((d) => d.type === "run" || d.type === "both")
    .map((d) => d.day);
  if (availableRunSlots.length === 0)
    return Array.from({ length: count }, () => []);
  const runsReadOn = input.recentRunsAsOf ?? input.currentDate;
  // A1, A2: the return from a break, as a race block reads it.
  const returnRuns = input.returnRuns ?? input.recentRuns ?? null;
  const comingBack =
    input.comingBack === undefined
      ? comingBackOn(returnRuns ?? [], runsReadOn, null)
      : input.comingBack;
  const detrained = input.recentLayoff === "detrained" && !comingBack;
  const gapAlone = input.recentLayoff !== "none" && !comingBack;
  /* Run20 (5) and Run24 (8), as a race block reads them: a new runner's
     first weeks, and a plan begun as one, hold no tempo or intervals until
     the runner has run 40 minutes in one go, and keep the spaced days. */
  const beginnerPlan = rollingPlanBegunAsNewRunner(input);
  /* Run24 (8): and a plan of a runner who came through the starter goal,
     for its quality only. Its first quality week is the plan's, kept
     (`RunPlan.qualityFrom`), as a race block keeps it. */
  const qualityWaits = rollingQualityWaits(input);
  const beginnerQualityFrom = qualityWaits
    ? keptBeginnerQualityWeek(input.qualityFrom, input.recentRuns)
    : null;
  const recoveringUntil = racedUntil(returnRuns, runsReadOn);
  /** B4, C2: a week inside the recovery from a race just run is easy, as a
   *  race block's is. */
  const recoversIn = (k: number) =>
    recoveringUntil !== null && weekKeyOf(k) <= recoveringUntil;
  const holdsNoQuality = (k: number) =>
    recoversIn(k) ||
    (!!input.newRunnerUntil && weekKeyOf(k) < input.newRunnerUntil) ||
    (qualityWaits &&
      (beginnerQualityFrom === null || weekKeyOf(k) < beginnerQualityFrom));
  const runSlots = beginnerPlan
    ? starterRunSlots(input.weekSchedule)
    : availableRunSlots;
  const baseline = isRunningBaseline(input.runningBaseline)
    ? input.runningBaseline
    : null;
  /* The pace the plan's runs are sized at: the confirmed easy pace, else
     the recent runs', else the longest run's they gave (C1). Eng1 call 10:
     every minutes check (the time limits, the week held to 15% over the
     last) reads it, as the climb does. */
  const climbPace =
    input.easyPaceSPerKm ??
    (input.recentRuns ? recentPace(input.recentRuns, runsReadOn) : null) ??
    statedPaceSPerKm(baseline);
  /* A3: a new runner's first plan climbs its long run on their own ladder,
     as a race block does, to the distance the goal builds to. */
  const newRunnerPlan = newRunnerHoldsLongRun(
    weekKeyOf(0),
    input.newRunnerUntil,
    input.newRunnerBuildFrom
  );
  const kmLadder = newRunnerPlan
    ? newRunnerLadder(climbPace, ROLLING_GOAL_DISTANCE[input.goal])
    : KM_LADDER;
  /* B1: the session library sized for this runner, as a race block's. */
  const dose = libraryDoseFor(climbPace);
  const startingWeek =
    detrained || beginnerPlan
      ? null
      : ownWeekOf({
          baseline,
          paceSPerKm: climbPace,
          atRacePace: !!input.easyPaceSPerKm,
          weeklyRunDays: input.weeklyRunDays,
          runSlots: availableRunSlots.length,
          openingLongKm: spec.startLongKm,
        });
  /* B7: a regular runner's Keep fit holds the long run they gave, not the
     rung under it (`keepFitLongRungs`), and has the top week's minutes to
     grow into whatever they start from: past the goal's own 180 minutes a
     week it held 200 and 250 at 200 and 250. */
  const keptRungs =
    startingWeek && baseline && topMinutes !== null
      ? keepFitLongRungs(
          kmLadder.tiers.map((tier) =>
            tierMinutesForRunner(
              { km: tier.size, minutes: tier.minutes },
              climbPace
            )
          ),
          baseline,
          input.weeklyRunDays
        )
      : null;
  const own =
    startingWeek && keptRungs && tuning.volume !== "lighter"
      ? {
          ...startingWeek,
          longKm: Math.max(
            startingWeek.longKm,
            kmLadder.tiers[keptRungs.kept].size
          ),
        }
      : startingWeek;
  if (own && keptRungs && topMinutes !== null) {
    const { horizon } = spec;
    const long = kmLadder.tiers[keptRungs.top];
    if (tuning.volume !== "lighter")
      horizon.longKm = Math.max(horizon.longKm, long.size);
    const otherRuns = Math.max(
      1,
      Math.min(input.weeklyRunDays, availableRunSlots.length) - 1
    );
    // An hour at most, the longest easy run beside a session and a long run.
    horizon.easyMinutes = Math.max(
      horizon.easyMinutes,
      Math.min(
        60,
        Math.ceil(
          (topMinutes -
            tierMinutesForRunner(
              { km: long.size, minutes: long.minutes },
              climbPace
            )) /
            otherRuns /
            10
        ) * 10
      )
    );
  }
  const stepsBack = (k: number) => k >= 0 && isRollingStepBack(k);
  /* The time trials, as a race block holds them: without a benchmark a
     3 km one in the second week, then a 5 km one every five weeks, a week
     earlier where that week steps back; never in a week with no quality. */
  const noBenchmark = !input.easyPaceSPerKm;
  const trialFits = (k: number) =>
    spec.timeTrials && !detrained && k >= 0 && !holdsNoQuality(k);
  const onTrialBeat = (k: number) => k > 1 && (k - 1) % TRIAL_EVERY_WEEKS === 0;
  /* Eng3 call 5 (running 13): the breaks between the runs, for the time
     trials that wait after one. */
  const breaks = returnRuns ? breaksInRuns(returnRuns, runsReadOn) : [];
  const gentler = tuning.difficulty === "gentler";
  const holdsTrial = (k: number) =>
    trialFits(k) &&
    ((noBenchmark && k === 1) ||
      (onTrialBeat(k) && !stepsBack(k)) ||
      (onTrialBeat(k + 1) && stepsBack(k + 1)));
  /* B5: a regular runner's weeks are topped up to the minutes they run now,
     as a race block's are. */
  const ownMinutes = own
    ? ownWeekMinutes(
        baseline,
        Math.min(input.weeklyRunDays, availableRunSlots.length),
        input.recentRuns ? { runs: input.recentRuns, asOf: runsReadOn } : null
      )
    : null;
  const rolling = rollingRun({
    spec,
    isStepBack: stepsBack,
    own,
    longerRuns: ownMinutes?.longerRuns ?? false,
    ownWeekMinutes:
      own && baseline ? (topMinutes ?? baseline.weeklyMinutes) : undefined,
    detrained,
    easyPaceSPerKm: input.easyPaceSPerKm,
    ladders: dose.ladders,
    ceiling: null,
    ladder: kmLadder,
    newRunnerSteps: newRunnerPlan,
    holdsNoQuality,
    holdsNoStrides: recoversIn,
    gentler,
    // B8: a gentler week keeps its session, but for the first trial's.
    holdsTrial: (k) => holdsTrial(k) && (!gentler || (noBenchmark && k === 1)),
    newRunnerLongRung: (k) =>
      newRunnerLongRungCap(
        weekKeyOf(k),
        input.newRunnerUntil,
        kmLadder.tiers.map((tier) =>
          tierMinutesForRunner(
            { km: tier.size, minutes: tier.minutes },
            climbPace
          )
        ),
        input.newRunnerBuildFrom
      ),
  });
  /** A3: a new runner's window, whose weeks go by its own minutes
   *  (`newRunnerTemplate`), and the day of their long run past it. */
  const inNewRunnerWindow = (weekKey: string) =>
    newRunnerHoldsLongRun(
      weekKey,
      input.newRunnerUntil,
      input.newRunnerBuildFrom
    );
  const newRunnerLongDay = newRunnerPlan
    ? pickLongRunSlot(runSlots, input.weekSchedule)
    : null;
  const held = new Map<number, ScheduledRunDay[]>();
  /** Week `k` as planned, held to 15% over the last week that did not
   *  step back (Run24 (6)). */
  const heldWeek = (k: number): ScheduledRunDay[] => {
    const cached = held.get(k);
    if (cached) return cached;
    const laid = rolling.weekRuns(
      k,
      weekStartOf(k),
      runSlots,
      input.weekSchedule
    );
    let week =
      ownMinutes && tuning.volume !== "lighter"
        ? fillToOwnWeek(laid, ownMinutes, {
            stage: stepsBack(k) ? "stepBack" : "base",
            keep: [],
            easyPaceSPerKm: climbPace,
            weeksAhead: k - planWeek,
          })
        : laid;
    let previous = k - 1;
    while (previous >= 0 && stepsBack(previous)) previous -= 1;
    if (previous >= 0 && !inNewRunnerWindow(weekKeyOf(k)))
      week = easeEasyRunsUnder(
        week,
        plannedWeekMinutes(heldWeek(previous), climbPace) * WEEK_RISE_CAP,
        climbPace,
        newRunnerLongDay
      );
    held.set(k, week);
    return week;
  };
  const bothDays = new Set(
    input.weekSchedule.filter((d) => d.type === "both").map((d) => d.day)
  );
  const hardSessions = {
    ladders: dose.ladders,
    families: BUILD_FAMILIES[spec.distance],
  };
  // A1, A2: what a return makes of the plan's weeks, as a race block's.
  const returning = onReturn({
    comingBack,
    runs: returnRuns,
    readOn: runsReadOn,
    sizing: runSizing(kmLadder, climbPace, null),
    sessions: hardSessions,
    baseline,
    openingRung: kmLadder.tiers.findIndex(
      (tier) =>
        tier.id === longTierForKm(spec.startLongKm, climbPace, null, kmLadder)
    ),
    weekRuns: (weekKey) =>
      heldWeek(Math.max(0, wholeWeeksBetween(weekKeyOf(0), weekKey))),
  });
  /** B2: as a race block's (`buildingRunner`). */
  const building =
    baseline?.experience === "building"
      ? buildingRunner({
          baseline,
          easyPaceSPerKm: climbPace,
          firstWeek: 0,
          weekKeyOf,
          stepsBack,
          planned: heldWeek,
          climb: {
            easyPaceSPerKm: climbPace,
            atRacePace: !!input.easyPaceSPerKm,
            isStepBack: (key: string) =>
              stepsBack(wholeWeeksBetween(weekKeyOf(0), key)),
          },
          now: planWeek,
          runs: hasSavedRuns(returnRuns) ? returnRuns : null,
        })
      : null;
  /** Week `k` with its trial and every fit, as `fittedWeek` fits a race
   *  block's. */
  const fittedWeek = (k: number): ScheduledRunDay[] => {
    // B7: Keep fit's trials after the one that sets the paces are easy runs
    // that offer the trial, on the day (`RunPlanPurpose`), one no longer than
    // the longest run they gave.
    const offersTrial = input.goal === "keep_fit" && !(noBenchmark && k === 1);
    const sizedTrial = dose.sized("time_trial_5k");
    const trialId =
      noBenchmark && k === 1
        ? "time_trial_3k"
        : offersTrial
          ? trialWithin(sizedTrial, baseline?.longestRunMinutes, climbPace)
          : sizedTrial;
    // Eng3 call 5: too soon after a break the week keeps its own session in
    // the trial's place, as a race block's does.
    const planned =
      !holdsTrial(k) ||
      !trialId ||
      !holdsTimeTrials(climbPace) ||
      trialWaits(comingBack, breaks, weekKeyOf(k))
        ? heldWeek(k)
        : gentler
          ? gentlerTrialWeek(heldWeek(k), {
              setsPaces: noBenchmark && k === 1,
              weekKey: weekKeyOf(k),
            })
          : withTimeTrial(
              heldWeek(k),
              offersTrial ? easyInPlaceOf(trialId) : trialId,
              true,
              offersTrial ? { trialId, on: weekKeyOf(k) } : null
            );
    const walked = planned.map((row) => {
      // A3: past the window, a long run by time is the ladder's own, as a
      // race block's.
      if (
        row.type === "easy" &&
        row.dayIndex === newRunnerLongDay &&
        !inNewRunnerWindow(row.weekKey ?? "")
      )
        return row;
      const next = newRunnerTemplate(
        row.templateId,
        row.weekKey ?? "",
        input.newRunnerUntil,
        climbPace,
        input.newRunnerBuildFrom
      );
      return next ? { ...row, templateId: next.id, type: next.type } : row;
    });
    const limited = (building?.week(walked, k, "planned") ?? walked).map(
      (row) => fitRunToTimeLimit(row, input.runTimeLimits, climbPace)
    );
    const weekKey = planned[0]?.weekKey;
    const done =
      hasSavedRuns(input.recentRuns) &&
      weekKey &&
      weekKey === thisWeekKey &&
      weekKey <= runsReadOn
        ? recentRunning(
            input.recentRuns,
            weekKey,
            Math.min(input.weeklyRunDays, availableRunSlots.length),
            longRunDayOf(limited, weekKey)
          )
        : null;
    const climbOptions = (from: typeof done) => ({
      easyPaceSPerKm: climbPace,
      atRacePace: !!input.easyPaceSPerKm,
      isStepBack: (key: string) =>
        stepsBack(wholeWeeksBetween(weekKeyOf(0), key)),
      done: from,
    });
    const climbTo = (from: typeof done) =>
      baseline && weekKey
        ? runningClimb(baseline, weekKey, climbOptions(from))
        : null;
    const lately = done && weekKey ? returning.doneLately(weekKey, done) : null;
    const climbed = climbTo(lately && lately.week);
    // B7: a regular runner's Keep fit stops a fifth over their start.
    const climb =
      climbed && baseline && topMinutes !== null
        ? heldToKeepFit(
            climbed,
            baseline,
            topMinutes * (stepsBack(k) ? KEEP_FIT_LIGHTER : 1),
            input.weeklyRunDays,
            (longestMinutes) => {
              const long = limited.find((row) => row.type === "long");
              return plannedWeekMinutes(
                fitWeekToRunningBaseline(
                  long ? [long] : [],
                  baseline,
                  { longestMinutes, otherMinutes: Infinity },
                  climbPace
                ),
                climbPace
              );
            }
          )
        : climbed;
    const fittedToClimb = fitWeekToRunningBaseline(
      limited,
      baseline,
      climb,
      climbPace,
      {
        ready:
          !!baseline &&
          !!weekKey &&
          readyForOneFaster(
            baseline,
            weekKey,
            k,
            climbOptions(lately && lately.week)
          ),
        sparesSessions:
          !!lately && !!weekKey && returning.sparesSessions(weekKey),
      }
    );
    /* B7: a run the plan's own top holds, not the climb, says nothing of
       being shorter for now: there is no later week it is longer in. */
    const atTop =
      !!climbed &&
      !!climb &&
      topMinutes !== null &&
      (climb.longestMinutes < climbed.longestMinutes ||
        climb.otherMinutes < climbed.otherMinutes);
    const atOwnSize = atTop
      ? fittedToClimb.map((row) => {
          const reason = row.trainingBasis?.reason;
          if (reason !== "weekly" && reason !== "longest") return row;
          const { trainingBasis: _held, ...own } = row;
          return own;
        })
      : fittedToClimb;
    const fitted = building?.week(atOwnSize, k, "fitted") ?? atOwnSize;
    // Eng1 call 13: with no starting point, this week's long run keeps the
    // one climb rule by the runs done before it, as a race block's does
    // (`holdLongRunToDone`); the weeks ahead, and a person with no saved
    // runs at all (`hasSavedRuns`), climb at the spec's top rate.
    const heldToDone =
      !baseline && lately
        ? holdLongRunToDone(fitted, fitted, {
            tiers: kmLadder.tiers,
            floorRung: newRunnerPlan || gapAlone ? 0 : rolling.startRung,
            done: lately.longRun,
            paceSPerKm: climbPace,
            readOn: runsReadOn,
            easyLongDay: newRunnerLongDay,
          })
        : fitted;
    const sized = returning.week(
      heldToDone,
      weekKeyOf(k),
      lately && climbTo(lately.longRun)?.longestMinutes
    );
    // C1: the long run by time while no pace is known, as a race block's.
    const given =
      climbPace || input.longRunsInKm
        ? sized
        : timedLongRun(sized, baseline, {
            climb,
            longRunLimitMinutes: input.runTimeLimits?.longRunMinutes,
          });
    // A3: as a race block's week back from a break says.
    const said =
      weekKey && weekKey === thisWeekKey && weekKey <= runsReadOn
        ? withBuildStart(given, {
            weekKey,
            longDay: newRunnerLongDay,
            progress: input.newRunnerUntil
              ? {
                  until: input.newRunnerUntil,
                  buildFrom: input.newRunnerBuildFrom ?? undefined,
                }
              : null,
            runs: input.recentRuns ?? null,
            runDays: input.weeklyRunDays,
            readOn: runsReadOn,
          })
        : given;
    return said.map((row) => {
      const rd = planned.includes(row)
        ? row
        : { ...row, id: generateScheduledRunId(row, row.weekKey!) };
      return HARD_RUN_TYPES.has(rd.type) && bothDays.has(rd.dayIndex)
        ? { ...rd, clashesWithLift: true }
        : rd;
    });
  };
  return Array.from({ length: count }, (_, offset) =>
    fittedWeek(planWeek + offset)
  );
}

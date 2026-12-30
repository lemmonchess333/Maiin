import type { RunningBaseline } from "@/features/program/runningBaseline";
import { isOrdinaryWeek, levelSetsUpdate } from "./levelSets";
import type { LiftUnit } from "@/lib/liftLoad";
import type { RunTimeLimits } from "./runTimeLimits";
import {
  continuingRacePlan,
  continuedBlockWeeks,
  racePlanStartedOn,
  keptInFirstWeek,
  raceWeekFromToday,
  rebuiltWeekFromToday,
} from "./racePlanContinuation";
/**
 * planBuilder · P0-C · spec v7.
 *
 * The architectural centre. ONE function that creates a complete
 * plan (profile updates + weekSchedule + programState) from user
 * inputs. Called by both Onboarding (P0-5) and Configure Plan
 * (P0-9). Single source of truth — no drift between the two surfaces.
 *
 * ## Purity contract
 *
 * `buildPlan` MUST be pure. Specifically:
 *
 *   - No Firestore writes. Callers (CFs) handle persistence.
 *   - No React hook calls. Callable from Node tests + Cloud Functions.
 *   - No implicit `new Date()`. The `currentDate` arg is the only
 *     time source.
 *   - No `toISOString().split('T')` UTC bugs. Date math goes through
 *     `src/lib/dateHelpers.ts`.
 *   - Same input → same output. Property-tested.
 *
 * The skeleton in P0-C uses existing engines (programEngine,
 * runScheduler) as building blocks. Post-processing brings the
 * v1 runScheduler output up to v2 ScheduledRunDay shape
 * (id/date/weekKey/status). P0-3 will refactor runScheduler to
 * produce v2 natively + drive scheduling from `weekSchedule`.
 *
 * ## Five sub-builders
 *
 * Per the v6 ChatGPT correction (avoid the god function):
 *
 *   buildWeekSchedule  — calls generateSchedule (Both-aware from P0-B)
 *   buildLiftProgram   — wraps existing programEngine.generateProgram
 *   buildRunPlan       — wraps runScheduler + post-processes to v2
 *   buildProfileUpdates — collates profile patch
 *   validatePlanOutput — pre-flight check matching CF validation
 *
 * `buildPlan` coordinates these. Each is independently testable.
 */

import { planningEasyPaceSPerKm, type RunFitnessInput } from "@/lib/runPaces";
import type {
  Equipment,
  Goal,
  ManualCompletion,
  PreferredSplit,
  PrimaryGoal,
  ProgramExercise,
  ProgramState,
  ProgramSettings,
  ScheduledRunDay,
  RaceDistance,
  RunPlan,
  SplitType,
  WorkoutDay,
} from "./programTypes";
import {
  CURRENT_PROGRAM_SCHEMA_VERSION,
  CURRENT_WEEKSCHEDULE_VERSION,
  DEFAULT_PROGRAM_SETTINGS,
  weightAtRace,
} from "./programTypes";
import { planWeekSchedule, type ScheduleDay } from "@/lib/scheduleUtils";
import { isLowerBodyDay, loadsTheLegs } from "./easierToday";
import {
  lastLoadFor,
  planLoadFor,
  withPlanClimb,
  type LastSetsMap,
} from "./carriedLoads";
import {
  addLocalDays,
  localDateString,
  localWeekKey,
  parseLocalDate,
  wholeWeeksBetween,
} from "@/lib/dateHelpers";
import {
  firstFullWeekKey,
  recoveryWeeksForDistance,
  weekendHoldsBackToBacks,
} from "./runPlanTiming";
import { plannedQualityRunDays } from "./runPlacement";
import { peakPlannedLongRunKm } from "./raceLongRunCheck";
import {
  applyDeload,
  generateProgram,
  expectedDayCount,
  refitSessionsASaveOverran,
  oneSetFewer,
  raceWeekSession,
  legsBackIn,
  resetToBaseSets,
  withRaceLegTrim,
} from "./programEngine";
import { legBackIn } from "./easedBack";
import { restingFrom } from "./fullLoad";
import { loadGridFor } from "./loadSteps";
import {
  firstWeekBack,
  isRaceBuildWeek,
  raceBlockWeek,
  raceLiftWeek,
} from "./weekPrescription";
import { mainRepAnchor } from "./roleTable";
import { deloadWeekKey, easeWeekKey, isSnapshotOfWeek } from "./reductionWeek";
import { starterWeekFrom } from "./starterWeek";
import { keepPause, unpaused } from "./pausedRunWeek";
import { keepingOffRecord } from "@/lib/runPause";
import { isRollingGoal, type RollingGoal } from "./rollingPlan";
import {
  longRunKmOf,
  regenerateRollingPlan,
  rollingWeekAtLevel,
} from "./rollingWeek";
import {
  recoveryHoldsWeek,
  recoveryWeekKeyOf,
  rollingPlanAfterRecovery,
  waitsOnRecovery,
} from "./rollingAfterRecovery";
import {
  layAfterRace,
  layRestAfterRace,
  legFreeAfter,
  legsStillBack,
  raceLeftUnrun,
  raceNotRun,
  liftDatesLeft,
  raceRunBefore,
  raceRunKnown,
  liftDatesOf,
  stepsBackIn,
} from "./afterRace";
import { withLiftsAroundTodaysCarried } from "./carriedLifts";
import { isRaceRestDay } from "./raceRest";
import { raceBehindPlan, type RaceBehind } from "./recoveryRace";
import { raceVerdict } from "./raceVerdict";
import { layBeforeRace, withLegsAsPlanned } from "./beforeRace";
import { isInRecoveryOn } from "@/lib/runPlanResolver";
import { isNotThisWeek } from "@/lib/scheduledRunStatus";
import { represcribeMainLifts, represcribeSwapped } from "./represcribe";
import { refitSessionsToTime, sessionMinutesFor } from "./sessionFit";
import {
  loadContextFrom,
  seedStartingLoads,
  weightAfterExerciseSwap,
} from "./startingLoads";
import { applyComplexityGate, toExperience } from "./experienceModel";
import { exerciseBank, exerciseDisplayName } from "./variationBank";
import {
  applyInjuryFiltersToWorkouts,
  applyEquipmentFilterToWorkouts,
  keepSameLifts,
  pullsIn,
  restoreSwappedLifts,
  type LiftLimits,
  standInForMissingKit,
  withoutKitSwapNotes,
} from "./matchTemplate";
import { doneByHand, readReturn, withCarriedLongRuns } from "./layoffDetection";
import { underFivePullUps, type PullUps } from "./programLabels";
import {
  isPushUpStep,
  keepHeldSteps,
  UNASSISTED_PULL_IDS,
} from "./bodyweightSteps";
import { isCalfRaise, tookOutCalfRaise } from "./calfRaise";
import { heldForInjury } from "./injurySubstitutions";
import { capSupermanVolume, withHoldRanges } from "./noEquipment";
import {
  generateRacePlanV2,
  scheduleRecoveryWeekV2,
  DEFAULT_RUN_TUNING,
  type RunTuning,
} from "./runScheduler";

/* ─── Types ─────────────────────────────────────────────────────── */

export type RunMode = "freeform" | "race_prep" | "starter";

export interface PlanBuilderInput {
  /** Training-focus enum (hypertrophy / strength / etc.). Drives
   *  rep ranges + volume in the lift engine. */
  primaryGoal: PrimaryGoal;

  /** Nutrition phase (cut / lean bulk / recomp). Distinct from
   *  primaryGoal — see programTypes.ts for the disambiguation. */
  nutritionPhase: Goal;

  experience: "beginner" | "intermediate" | "advanced";

  /**
   * The experience level the EXISTING plan was built at, when there is one:
   * every settings save passes it, and onboarding, which builds a first plan,
   * does not.
   *
   * A level change is a content edit (Lift4, restoring Pgm5's rule): it
   * never rebuilds the week or swaps an exercise. What this tells the
   * builder is that the week is someone's own, so the experience gate leaves
   * its exercises alone; only a plan being built is gated.
   *
   * Not persisted on ProgramState: the caller edits a profile and therefore
   * already knows the value it is replacing, and a stored copy would be a
   * second source of truth for something the profile already owns.
   */
  previousExperience?: string;

  /**
   * The person's answer to the lift plan editor's offer when the level goes
   * up (Eng1 call 6, `levelSetsUpdate`): true gives the supporting lifts the
   * new level's sets, sets only. Absent or false keeps them. Read only on a
   * save that keeps the week and moves the level up.
   */
  updateSupportingSets?: boolean;

  /**
   * How long a session the person has, in minutes
   * (`profile.liftTimeBudgetMinutes`, asked on the days step; Lift4 (5)). A
   * new plan's sessions are fitted to it (`sessionFit.ts`), an hour when it
   * was never answered.
   */
  sessionMinutes?: number;
  /**
   * The session length as the settings form found it. When a save changes
   * it, the plan the person has is re-fitted to the new one: sets only, so
   * their lifts and history stay (`refitSessionsToTime`). Onboarding, which
   * builds a first plan, does not pass it.
   */
  previousSessionMinutes?: number;
  /** The limits and kit as the settings form found them, for the lifts a
   *  save that changes them picks again (`restoreSwappedLifts`). */
  previousLimits?: LiftLimits;
  /** The weekly layout as saved before this save: a week after a race whose
   *  days to lift move has its leg lifts laid again on the new ones
   *  (`relaidAfterRace`). Omitted, the week keeps the weights it has. */
  previousWeekSchedule?: ScheduleDay[];

  /** Bodyweight (kg), sex and age in years: seed bodyweight-relative
   *  cold-start starting loads (D-LIFT-5). Optional: with no bodyweight the
   *  plan starts from the bar; with no age nothing is taken off. */
  bodyweightKg?: number;
  sex?: string;
  age?: number;

  /** Number of lift days the user wants per week. */
  liftDays: number;

  /** User-facing split *preference* (incl. `bro_split` / `auto`) — persisted
   *  to `profile.preferredSplit` and scored by `matchTemplate`, but INERT in
   *  plan shape (`chooseSplit` derives structure from lift days). Typed
   *  `PreferredSplit`, not the engine `SplitType` — the old `as SplitType`
   *  cast claimed a value the engine enum can't represent. */
  preferredSplit: PreferredSplit;

  runMode: RunMode;

  /** Run24 (3): a plan with no race date, on free running. Null takes it
   *  away; absent keeps the one `existingState` holds, so a lifting change
   *  never ends it (`rollingGoalFor`). Read only when runMode is
   *  "freeform". */
  rollingGoal?: RollingGoal | null;

  /** Run days per week. Ignored when runMode === "freeform" with no plan
   *  (`rollingGoalFor`). */
  weeklyRunDays: number;

  /** Required when runMode === "race_prep". */
  /** Run17 — the runner's `profile.runFitness`, so the long-run ceiling is
   *  measured at their confirmed easy pace (`planningEasyPaceSPerKm`
   *  applies RUN-EV-08's gate). Omitted → the nominal tier table. */
  runFitness?: RunFitnessInput | null;
  runningBaseline?: RunningBaseline | null;
  runTimeLimits?: RunTimeLimits | null;
  recentLayoff?: import("./layoffDetection").LayoffClass;
  /** The person's recent saved runs, which a running starting point
   *  climbs from (`RacePlanV2Input.recentRuns`). Omitted: none known. */
  recentRuns?: readonly import("./layoffDetection").DatedRun[] | null;
  /** Run20 (5): the day a new runner's first weeks end (`newRunnerUntil`),
   *  from setup's answer or the profile (`profileNewRunnerUntil`). Omitted →
   *  no new runner's weeks. */
  newRunnerUntil?: string | null;
  /** Run24 (8): the runner came through the starter goal
   *  (`cameThroughStarter`), so the run plan's quality waits for a run of
   *  40 minutes in one go. Omitted → not. */
  cameThroughStarter?: boolean;
  weekSchedule?: ScheduleDay[];
  raceGoal?: {
    distance: RaceDistance;
    targetDate: string;
    /** Optional user-entered event name, ≤60 chars. */
    eventName?: string;
    /** Run26 (2): the race's total climb, metres (`isTrailRace`). */
    climbM?: number;
    /** A2: optional goal finish time, seconds. Passed through to the
     *  profile; the scheduler does not consume it yet (goal-pace
     *  sessions are the follow-up slice). */
    targetTimeS?: number;
  };

  /** Pgm6 tuning knobs (volume preset + difficulty). Optional —
   *  omitted means `standard`/`standard`, which is byte-identical to
   *  the pre-Pgm6 plan shape. Persisted flat on the profile as
   *  `runVolume` / `runDifficulty` so weekly refresh regens read the
   *  same knobs this build used. */
  runTuning?: RunTuning;

  equipment: Equipment;

  /** Lift4 (11): a barbell and a rack beside a home gym's or a minimal
   *  setup's kit ("what do you have?"). */
  barbellAtHome?: boolean;

  /** Lift4 (11): "A pull-up bar" beside a home gym's, a minimal or a
   *  no-equipment setup's kit: pull-ups, chin-ups and the hanging leg raise
   *  (`hasPullUpBar`). Undefined keeps an older plan's, which has them. */
  pullUpBar?: boolean;

  /** How many pull-ups they can do (H5), asked beside a bar: under five,
   *  the plan starts with an easier pull. Undefined goes by level. */
  pullUps?: PullUps;

  /** The answer before this save, for a plan the person has: a pull-up in
   *  it stays while the answer does, as they may have worked up to it. */
  previousPullUps?: PullUps;

  /** Lift4 (10): the answer at race setup to "Lighten leg sessions while
   *  your runs build?". Saved on the profile, and the week being saved in
   *  takes it at once when it is a build week. */
  raceLegTrim?: boolean;

  /** Lift4 (11): "I have small plates", for a new plan's settings; a plan
   *  the person has keeps the setting it has. */
  smallPlates?: boolean;

  /** Lift18: the lifter's kit is in lb, for a new plan's settings and its
   *  starting loads; a plan the person has keeps the setting it has. */
  loadUnit?: LiftUnit;

  /**
   * Each exercise's sets in the person's last session of it
   * (`lastSetsByExercise` over their saved workouts). A lift the plan
   * builds with no history of its own starts from them before the
   * profile's guess (owner, 29 November 2026, `lastLoadFor`). Absent for a
   * caller that has not read the workouts, and empty for a new account.
   */
  lastSets?: LastSetsMap;

  injuries: string[];

  /** REQUIRED for determinism. Local YYYY-MM-DD. Never read wall
   *  clock inside buildPlan — pass this explicitly so tests are
   *  deterministic and Cloud Functions get reproducible results. */
  currentDate: string;

  /** Existing program state — provided for Configure Plan rebuilds
   *  so historical metadata (currentPhase, weekNumber, etc.) can be
   *  preserved while runDays/workouts regenerate. Omit for first-
   *  time plan creation (onboarding). */
  existingState?: ProgramState;

  /** When true, preserve `weekNumber`, `currentPhase`, `weekHistory`,
   *  `updatedAt` semantics from `existingState`. Onboarding passes
   *  false; Configure Plan passes true. */
  preserveHistory?: boolean;

  /** Builds the lift days again from the setup when their number has not
   *  changed, as a change in their number does: Train's "Rebuild for N
   *  min", for a plan whose days have outgrown their time (slice 4). Each
   *  lift keeps its weight where a new day holds it. Without it, a plan
   *  that keeps its number of days keeps its days (Pgm5 Q3). */
  rebuildLiftDays?: boolean;
}

export interface PlanBuilderOutput {
  programState: ProgramState;
  weekSchedule: ScheduleDay[];
  /** Partial profile fields the caller should write alongside
   *  programState. Always includes weekScheduleVersion. */
  profileUpdates: {
    weekSchedule: ScheduleDay[];
    weekScheduleVersion: number;
    weeklyWorkoutsTarget: number;
    weeklyRunDaysTarget: number;
    weeklyRunsTarget: number; // legacy field — keep in sync
    runMode: RunMode;
    /** Explicit null = clear the goal (freeform save via configurePlan —
     *  RUN-EV-02; the CF sanitizer preserves a literal null). The optional
     *  eventSpaceId is the catalogue binding a caller may re-attach —
     *  buildPlan itself never sets it — and so is `entry`, a race entered
     *  or run on your own (Run9). */
    raceGoal?:
      | (PlanBuilderInput["raceGoal"] & {
          eventSpaceId?: string;
          entry?: "race" | "own";
        })
      | null;
    /** Run9's starter goal, when a caller begins, finishes or ends it
     *  beside the plan (buildPlan itself never sets it). */
    starterGoal?: import("./runModeResolution").StarterGoal | null;
    primaryGoal: PrimaryGoal;
    // Pgm4: persist the plan-shaping inputs so the stored profile matches
    // the generated plan. Pre-Pgm4 these were only writable via the
    // onboarding-retake; the unified Programme Settings editor now edits
    // them, so buildPlan must emit them (all four are already in the
    // configurePlan CF sanitiser allow-list, profileSanitizer.js).
    experience: PlanBuilderInput["experience"];
    equipment: PlanBuilderInput["equipment"];
    injuries: string[];
    preferredSplit: PlanBuilderInput["preferredSplit"];
    // Pgm6: the tuning knobs persist flat so every weekly-refresh /
    // realign regen site can rebuild the SAME plan shape the user
    // saved (runTuningFromProfile reads these; missing → standard).
    runVolume: RunTuning["volume"];
    runDifficulty: RunTuning["difficulty"];
    nonRaceGoal?: import("@/lib/nonRaceGoal").NonRaceGoal | null;
    runningBaseline?: RunningBaseline | null;
    runTimeLimits?: RunTimeLimits | null;
    /** The session length the plan was built for (Lift4 (5)). */
    liftTimeBudgetMinutes?: number;
    /** A barbell and a rack beside the equipment tier's kit (Lift4 (11)). */
    barbellAtHome?: boolean;
    /** The pull-up bar answer beside it. */
    pullUpBar?: boolean;
    /** How many pull-ups they can do (H5). */
    pullUps?: PullUps;
    /** The race-setup answer on the leg trim (Lift4 (10)). */
    raceLegTrim?: boolean;
    // Pgm4: nutrition phase lives on profile.program.goal — that's what
    // every macro/calorie consumer reads (phaseNutrition, useEffectiveTargets,
    // calorieBalance, …), NOT programState.goal. Emit it so a phase change in
    // the unified editor actually moves the user's targets. The CF write is
    // merge:true on a nested map, so this updates goal while preserving the
    // existing currentPhase. (The deleted ProgramSettingsPanel
    // synced this via regenerateProgram → updateProfile; the new path must
    // carry it explicitly.)
    program: { goal: Goal };
  };
}

/* ─── Sub-builders ──────────────────────────────────────────────── */

/** Produces the 7-day type structure (lift/run/both/rest). Pure. */
function buildWeekSchedule(
  input: Pick<
    PlanBuilderInput,
    | "liftDays"
    | "runMode"
    | "weeklyRunDays"
    | "weekSchedule"
    | "rollingGoal"
    | "existingState"
    | "raceGoal"
    | "injuries"
  >
): ScheduleDay[] {
  return planWeekSchedule(
    input.liftDays,
    plannedRunDays(input),
    input.weekSchedule,
    // Run26 (2): an ultra's long run and back-to-back run are a weekend's.
    weekendHoldsBackToBacks(input.runMode, input.raceGoal),
    input.injuries
  );
}

/**
 * Run24 (3): the goal of the plan with no race date this build makes, for
 * free running: the one asked for, or, when the caller says nothing, the
 * one the programme already holds, so a save from the lift plan or the
 * weekly layout keeps it. Null for every other run mode.
 */
export function rollingGoalFor(
  input: Pick<PlanBuilderInput, "runMode" | "rollingGoal" | "existingState">
): RollingGoal | null {
  if (input.runMode !== "freeform") return null;
  if (input.rollingGoal !== undefined) return input.rollingGoal;
  const kept = input.existingState?.runPlan;
  return kept?.mode === "rolling" && isRollingGoal(kept.rollingGoal)
    ? kept.rollingGoal
    : null;
}

/** The week's run days: none on free running with no plan. */
function plannedRunDays(
  input: Pick<
    PlanBuilderInput,
    "runMode" | "weeklyRunDays" | "rollingGoal" | "existingState"
  >
): number {
  return input.runMode === "freeform" && rollingGoalFor(input) === null
    ? 0
    : input.weeklyRunDays;
}

/**
 * The gated week with every slot an injury holds given back as it was. A
 * slot is held for an injury when the lift it replaced (`swappedFrom`) is
 * one the person's injuries rule out. The gate maps each slot to one slot,
 * so they line up by position.
 */
function keepInjurySwaps(
  before: readonly WorkoutDay[],
  gated: WorkoutDay[],
  injuries: readonly string[]
): WorkoutDay[] {
  if (injuries.length === 0) return gated;
  return gated.map((day, d) => ({
    ...day,
    exercises: day.exercises.map((ex, e) => {
      const was = before[d]?.exercises[e];
      return was && heldForInjury(was, injuries) ? { ...was } : ex;
    }),
  }));
}

/**
 * Lift programme. Pgm5 (Q2 — structure-preserving regeneration): a CONTENT
 * edit (goal / nutrition / experience / equipment / injuries with the same
 * lift-day count) preserves the user's day structure and all safe exercise
 * customisations. The engine only rebuilds from template when there is no
 * existing programme or the lift-day count changes; a level change is a
 * content edit (Lift4). Explicit Reset stays destructive via a separate path
 * (useProgram.regenerateProgram → generateProgram directly).
 *
 * Injury/equipment edits re-apply their filters in place. Only an exercise
 * that is now unsafe or unavailable changes identity; it takes its own
 * role's numbers (`represcribeSwapped`), and its movement-specific
 * load/history is safely reinitialised.
 */
/** What the lift week is built from: the person's answers, and the plan
 *  they have when there is one. */
type LiftProgramInput = Pick<
  PlanBuilderInput,
  | "primaryGoal"
  | "experience"
  | "previousExperience"
  | "updateSupportingSets"
  | "sessionMinutes"
  | "previousSessionMinutes"
  | "previousLimits"
  | "previousWeekSchedule"
  | "bodyweightKg"
  | "sex"
  | "age"
  | "liftDays"
  | "runMode"
  | "weeklyRunDays"
  | "weekSchedule"
  | "raceGoal"
  | "equipment"
  | "barbellAtHome"
  | "pullUpBar"
  | "pullUps"
  | "previousPullUps"
  | "injuries"
  | "existingState"
  | "preserveHistory"
  | "rebuildLiftDays"
  | "loadUnit"
  | "smallPlates"
  | "lastSets"
> &
  Partial<Pick<PlanBuilderInput, "currentDate">>;

function buildLiftProgram(
  input: LiftProgramInput,
  /** The weekdays of the run plan's real quality runs in the week the
   *  lifts start (`plannedQualityRunDays`); absent for a week with none. */
  qualityRunDays?: readonly number[]
): {
  splitType: SplitType;
  workouts: WorkoutDay[];
  /** The session length the workouts are fitted to; absent for a plan
   *  kept as it was, built before plans were fitted to time. */
  sessionMinutes?: number;
  /** Whether the days were built, and not the plan's own kept. */
  isBuilt: boolean;
} {
  const existing = input.existingState?.workouts;
  const loadCtx = loadContextFrom({
    weightKg: input.bodyweightKg,
    experience: input.experience,
    sex: input.sex,
    age: input.age,
    liftingWeightUnit:
      input.existingState?.settings?.loadUnit ?? input.loadUnit,
  });
  // A lift built with no history of its own starts from the weight the
  // plan it replaces held it at (`planLoadFor`), then from the person's last
  // session of it (owner, 29 November 2026).
  const lastSets = input.lastSets;
  const liftUnit = input.existingState?.settings?.loadUnit ?? input.loadUnit;
  const fromSets =
    lastSets || existing?.length
      ? (exercise: ProgramExercise, reps: number) =>
          planLoadFor(exercise, reps, existing, liftUnit) ??
          (lastSets ? lastLoadFor(exercise, reps, lastSets, liftUnit) : null)
      : undefined;
  const sameDayCount =
    !!existing &&
    existing.length > 0 &&
    existing.length === expectedDayCount(input.liftDays);
  // A level change is a content edit like any other (Lift4, restoring
  // Pgm5's rule): it never rebuilds the week and never swaps an exercise.
  // It sets how the main lifts progress (below); the rest of the level
  // reaches the plan through what reads it — whether lighter weeks come and
  // the RPE row now, the exercises a plan built later picks.
  const preserve =
    sameDayCount && !!input.existingState && input.rebuildLiftDays !== true;

  const base =
    preserve && input.existingState
      ? // Content edit → preserve the user's structure + customizations.
        { splitType: input.existingState.splitType, workouts: existing }
      : // No existing plan, or lift-days changed → rebuild from template.
        // The new week starts from the plan's own numbers, not this week's
        // lighter ones, which `keepWeekLighter` applies again.
        generateProgram(
          input.liftDays,
          existing && resetToBaseSets(existing),
          input.primaryGoal,
          loadCtx,
          // Backlog #10 (M6): the week's SHAPE, derived from the SAME inputs
          // this builder uses for the schedule it is about to write, so the
          // programme is ordered against the week the user will actually get.
          // Read-only — lifts stay split-ordered (ADR-0002).
          buildWeekSchedule(input),
          toExperience(input.experience),
          sessionMinutesFor(input.sessionMinutes),
          {
            equipment: input.equipment,
            injuries: input.injuries,
            barbellAtHome: input.barbellAtHome,
            pullUpBar: input.pullUpBar,
            pullUps: worksUpTo(input),
          },
          // Run27 (19): the day before an ultra's back-to-back run is
          // kept as the day before the long run is.
          weekendHoldsBackToBacks(input.runMode, input.raceGoal),
          // The run plan's own quality days, so the day before one is
          // weighed as the long run's eve is, at half (Pgm9 STATUS).
          qualityRunDays,
          fromSets,
          {
            tookOut: tookOutCalfRaise(input.existingState),
            legsOff: placesWithLegsOff(input),
          }
        );

  // Experience gate (2026-07-28). `generateProgram` gates internally, but that
  // is not enough and a sweep proved it: the PRESERVE branch above never calls
  // `generateProgram` at all, so a beginner seeded from a template — the only
  // seed path at onboarding — was never gated once. On a generated plan it
  // runs after `generateProgram`'s own gate and filters, so it levels what
  // the time fit and the kit swaps left above the person's level.
  //
  // Only for a plan being built: a generated one, or a template seeded at
  // onboarding, the one caller with no previous level. A settings save keeps
  // the exercises the plan has. Gated there, a level change kept as a content
  // edit would come back later as swaps on an unrelated save (Lift4: the
  // engine never swaps an exercise on its own).
  //
  // A lift held for an injury keeps its place: the injury filter may give a
  // novice an above-level movement when it is the one that spares the injury
  // (`applyInjuryFiltersToWorkouts`, the gate's one documented exception).
  // Gated again here, a generated plan's injury swap went back to a lift
  // chosen with no regard for the injuries or the twice-a-week cap: a sore
  // back's Bulgarian split squat became a third leg press.
  const building = !preserve || input.previousExperience === undefined;
  const levelled = building
    ? keepInjurySwaps(
        base.workouts,
        applyComplexityGate(
          base.workouts,
          toExperience(input.experience),
          exerciseBank,
          (ex, toId) =>
            weightAfterExerciseSwap(ex as ProgramExercise, toId, loadCtx)
              .weight,
          exerciseDisplayName
        ),
        input.injuries
      )
    : base.workouts;

  // Pgm5 follow-ups: honour the user's CURRENT injuries and equipment on the
  // regeneration path (generateProgram ignores both; the preserve branch keeps
  // whatever was there). Injuries first (safety), then equipment — the
  // equipment picker is injury-aware, so a swap never reintroduces a risk,
  // and neither swap gives a lift a third day in the week.
  // Both deep-clone (the pure builder never aliases existingState) and are
  // no-ops for healthy / full-gym users.
  //
  // These run AFTER the gate and are NOT level-aware, which is a measured
  // decision — see `applyEquipmentFilterToWorkouts`. Gating them was tried and
  // either made things worse (a beginner keeping equipment they don't own) or
  // changed nothing (no simple alternative exists in the bank). What remains
  // is bank coverage, recorded in the backlog, not a filter bug.
  // A limitation lifted brings back the lifts it swapped out (Lift4 (11)).
  // A plan the person has keeps its pull-ups while their answer does (H5).
  const pullUps = preserve ? input.pullUps : worksUpTo(input);
  const pull = {
    pullUps,
    ...(!building && input.previousPullUps === input.pullUps
      ? { theirs: pullsIn(levelled) }
      : {}),
  };
  const injurySafe = applyInjuryFiltersToWorkouts(
    restoreSwappedLifts(
      levelled,
      input.injuries,
      input.equipment,
      loadCtx,
      input.barbellAtHome,
      input.pullUpBar,
      preserve ? input.previousLimits : undefined,
      pullUps
    ),
    input.injuries,
    input.equipment,
    loadCtx,
    input.barbellAtHome,
    input.pullUpBar,
    toExperience(input.experience),
    pullUps
  );
  // A lift the swaps bring in takes its own role's numbers; a new plan's
  // were swapped in the generator, before its role table. A lift nothing in
  // its movement can stand in for takes the nearest that fits in its slot,
  // and comes back with the kit (`standInForMissingKit`).
  const represcribed = represcribeSwapped(
    levelled,
    standInForMissingKit(
      applyEquipmentFilterToWorkouts(
        injurySafe,
        input.equipment,
        input.injuries,
        toExperience(input.experience),
        loadCtx,
        input.barbellAtHome,
        input.pullUpBar,
        pull
      ),
      input.equipment,
      input.injuries,
      loadCtx,
      input.pullUpBar,
      toExperience(input.experience),
      input.barbellAtHome,
      false,
      pull
    ),
    input.primaryGoal,
    toExperience(input.experience),
    input.existingState?.settings?.loadUnit ?? input.loadUnit,
    input.injuries,
    (input.existingState?.settings?.smallPlates ?? input.smallPlates) === true
  );
  const swapped =
    preserve && input.previousLimits
      ? keepSameLifts(levelled, represcribed, input.previousLimits, pullUps)
      : represcribed;
  // A plan being built carries no kit swap's note: it names a lift the
  // person was never given. A swap in the plan they have keeps its note.
  // With no equipment, the superman hold keeps to 3 sets a session and about
  // 6 a week, and a hold swapped in climbs to a minute (`noEquipment.ts`):
  // in a new plan every hold, as the level gate above can swap one in after
  // the builder capped them; in the plan the person has, only the holds
  // this save swapped in, each kept in its slot, while their own keep
  // theirs.
  const swappedHere = (d: number, e: number) =>
    levelled[d]?.exercises[e]?.exerciseId !==
    swapped[d]?.exercises[e]?.exerciseId;
  // Days built again keep the push-up or pull-up step the person has come
  // to; where their answer about pull-ups is a new one, it decides (H5).
  const stepped =
    !preserve && existing
      ? keepHeldSteps(
          existing.map((day) =>
            input.previousPullUps === input.pullUps
              ? day
              : { ...day, exercises: day.exercises.filter(isPushUp) }
          ),
          swapped,
          {
            equipment: input.equipment,
            pullUpBar: input.pullUpBar,
            injuries: input.injuries,
            experience: input.experience,
          }
        )
      : swapped;
  const firstPulls = pullUpsFromFive(
    stepped,
    pullUps,
    (d, e) =>
      building || swappedHere(d, e) || input.previousPullUps !== input.pullUps
  );
  const equipmentSafe =
    input.equipment !== "no_equipment"
      ? preserve
        ? firstPulls
        : withoutKitSwapNotes(firstPulls)
      : preserve
        ? withHoldRanges(
            capSupermanVolume(firstPulls, {
              drop: false,
              cap: (d, e) =>
                levelled[d]?.exercises[e]?.exerciseId !== "superman-hold",
            }),
            swappedHere
          )
        : withHoldRanges(
            capSupermanVolume(withoutKitSwapNotes(firstPulls), { drop: true })
          );
  // Lift4 (5): a settings save that changes the session length re-fits the
  // plan the person has, sets only. Anything else keeps the plan's sets as
  // they are, and the length it was fitted to.
  const refit =
    preserve &&
    input.sessionMinutes !== undefined &&
    input.previousSessionMinutes !== undefined &&
    input.sessionMinutes !== input.previousSessionMinutes;
  const fitted = refit
    ? refitSessionsToTime(
        equipmentSafe,
        toExperience(input.experience),
        sessionMinutesFor(input.sessionMinutes),
        liftUnit
      )
    : equipmentSafe;
  const sessionMinutes = !preserve
    ? sessionMinutesFor(input.sessionMinutes)
    : refit
      ? sessionMinutesFor(input.sessionMinutes)
      : input.existingState?.sessionMinutes;
  // Lift4 (12): a level change sets how the main lifts progress, on the
  // plan the person has (`represcribeMainLifts`), for the focus its
  // sessions are set for: the plan's own, which is a block's while one
  // runs. A focus changed in the same save with the sessions kept leaves
  // them on the old focus; one with the sessions updated re-prescribes
  // every lift afterwards anyway.
  const relevel =
    preserve &&
    input.previousExperience !== undefined &&
    toExperience(input.previousExperience) !== toExperience(input.experience);
  const levelledMains = relevel
    ? represcribeMainLifts(
        fitted,
        input.existingState?.primaryGoal ?? input.primaryGoal,
        toExperience(input.experience),
        input.existingState?.settings?.loadUnit ?? input.loadUnit,
        input.existingState?.settings?.smallPlates === true
      )
    : fitted;
  // The preserve branch above never reaches generateProgram's cold-start
  // seeding (templates once started plans that way and arrived at 0 kg;
  // they no longer start plans, `onboardingPlan.ts`). Run the idempotent
  // seeder across the final shape so both generated and preserved plans
  // are calibrated.
  // With no bodyweight, a lift with no load starts from the bar (Lift4 (5));
  // the loads a plan already shows stay.
  const workouts = seedStartingLoads(
    levelledMains,
    loadCtx,
    // Must carry the SAME rep anchor generateProgram used, or this pass
    // silently undoes it: this seeder runs last and is the one that
    // decides the final weight for every buildPlan path, including the
    // preserve branch that never reaches generateProgram at all. Omitting
    // it here made a `running` plan render 4-6 reps at the unchanged
    // 8-rep weight — the exact "tested copy vs running copy" shape, with
    // both copies in the same feature directory.
    mainRepAnchor(input.primaryGoal, toExperience(input.experience)),
    {
      unloadedOnly: !loadCtx,
      injuries: input.injuries,
      ...(fromSets ? { fromSets } : {}),
      // Pgm8 L15, as generateProgram built the week, or this pass would put
      // a lift it started at the bar back under it. The week is fitted, so
      // nothing new is built here. A save that keeps the week builds
      // nothing at all: existing plans keep their lifts.
      ...(!preserve
        ? {
            building: {
              kept: existing,
              injuries: input.injuries,
              fitted: true,
            },
          }
        : {}),
    }
  );
  // Lift15: a new level never leaves a day over its length that fitted
  // before it (`refitSessionsASaveOverran`). A level change only: an injury
  // or a change of kit swaps lifts that come back when the injury or the kit
  // does, and a cut made for the swap would outlast it. In an ordinary week
  // only, as Lift7's rollover re-fit: a lighter week, a race week or a
  // return's first week holds fewer sets than the plan's own already.
  const kept = input.existingState;
  const ordinaryWeek = kept !== undefined && isOrdinaryWeek(kept);
  const keptLength =
    relevel &&
    !refit &&
    ordinaryWeek &&
    sessionMinutes !== undefined &&
    existing
      ? refitSessionsASaveOverran(
          existing,
          workouts,
          toExperience(input.experience),
          sessionMinutesFor(sessionMinutes),
          liftUnit
        )
      : workouts;
  // Eng1 call 6: moving up a level, the person said yes to the supporting
  // lifts' sets for the new level. Sets only, on the week as the save left
  // it, and only where the offer was made (`levelSetsUpdate`).
  const levelSets =
    relevel && !refit && input.updateSupportingSets === true && kept
      ? levelSetsUpdate(
          { ...kept, workouts: keptLength, sessionMinutes },
          input.previousExperience,
          input.experience
        )
      : null;
  // Days built again keep what this week already holds (slice 4), and so
  // does a new number of days: the sessions done this week stay done, as
  // the week's count already says (engine audit, 30 November 2026, F5).
  // Carried before the week is made lighter again, so race week lays its
  // one session on a day still to do. Race week's other days were skipped
  // by the plan, not the person: it keeps as many days to do as it had,
  // and skips the rest again.
  const weekHeld =
    !preserve && existing
      ? input.existingState?.raceWeek === "race"
        ? asManyToDo(
            existing,
            keepWeekProgress(existing, workouts, { skips: false })
          )
        : keepWeekProgress(existing, workouts)
      : swapsAsFarBack(input, levelled, levelSets?.workouts ?? keptLength);
  const weekBuilt =
    !preserve || refit
      ? keepWeekLighter(input, weekHeld, buildWeekSchedule(input))
      : relaidAfterRace(
          input,
          withSwapsLighter(input, levelled, weekHeld, buildWeekSchedule(input)),
          buildWeekSchedule(input)
        );
  return {
    splitType: base.splitType,
    // New days or a new session length build the week's sets afresh, so a
    // week made lighter goes lighter again (`keepWeekLighter`).
    workouts: weekBuilt,
    isBuilt: !preserve,
    ...(sessionMinutes !== undefined ? { sessionMinutes } : {}),
  };
}

const isPushUp = (ex: ProgramExercise): boolean => isPushUpStep(ex.exerciseId);

/** The pull-ups a plan built again is built for (H5): someone who said under
 *  five and has the full one in their plan since has worked up to it, and
 *  keeps it when their days change. */
function worksUpTo(
  input: Pick<PlanBuilderInput, "pullUps" | "previousPullUps" | "existingState">
): PlanBuilderInput["pullUps"] {
  return underFivePullUps(input.pullUps) &&
    input.previousPullUps === input.pullUps &&
    idsIn(input.existingState?.workouts).some((id) =>
      UNASSISTED_PULL_IDS.has(id)
    )
    ? 5
    : input.pullUps;
}

const idsIn = (workouts: readonly WorkoutDay[] | undefined): string[] =>
  (workouts ?? []).flatMap((day) => day.exercises.map((ex) => ex.exerciseId));

/**
 * "5 or more" starts a pull-up's range at the five they said they can do
 * (H5): the table's 8 to 12 asked them for three more than that in every
 * set of the first week. The top stays. Only a pull-up this save brings in,
 * or one with no session yet when the answer comes.
 */
function pullUpsFromFive(
  workouts: readonly WorkoutDay[],
  pullUps: PlanBuilderInput["pullUps"],
  fresh: (dayIndex: number, exerciseIndex: number) => boolean
): WorkoutDay[] {
  if (pullUps !== 5) return [...workouts];
  return workouts.map((day, d) => ({
    ...day,
    exercises: day.exercises.map((ex, e) =>
      (ex.exerciseId === "pull-ups" || ex.exerciseId === "chin-ups") &&
      !(ex.weight > 0) &&
      ex.lastPerformance == null &&
      ex.reps > 5 &&
      fresh(d, e)
        ? {
            ...ex,
            reps: 5,
            baseReps: 5,
            repRangeMax: ex.repRangeMax ?? ex.reps,
            progressionType: "double" as const,
          }
        : ex
    ),
  }));
}

/**
 * A week's lift days built again, in place or to a new number of days,
 * keep what the week holds: a day done or skipped stays done or skipped,
 * with the session it was saved as, so Train's next day and the week's
 * count stand after a rebuild (slice 4, F5). Each old day's state goes to
 * the new day of its name, else to the day in its place, else to the
 * first day left, so none is lost when a day was renamed or moved; a
 * shorter week holds as many as it has days. Without a name to go by, a day
 * goes to the one with its own main leg lift where there is one left, then to
 * one with leg lifts as it has them or not, so an upper-body session done
 * isn't counted as the week's squats, nor the week's deadlifts.
 */
export function keepWeekProgress(
  before: readonly WorkoutDay[],
  after: readonly WorkoutDay[],
  /** `skips: false` carries the days done only: race week's skipped days
   *  are the plan's, which `raceWeekSession` lays again. */
  { skips = true }: { skips?: boolean } = {}
): WorkoutDay[] {
  const days = after.map((day) => ({
    ...day,
    completed: false,
    skipped: undefined as boolean | undefined,
    completedWorkoutId: undefined as string | undefined,
  }));
  const taken = new Set<number>();
  const marked = before
    .map((day, index) => ({ day, index }))
    .filter(({ day }) => day.completed || (skips && day.skipped === true));
  const claim = (i: number) => {
    taken.add(i);
    return i;
  };
  // Names first, over every marked day, so a day matched by place never
  // takes the one another day is named for.
  const target = new Map<number, number>();
  for (const { day, index } of marked) {
    const named = days.findIndex(
      (d, i) => !taken.has(i) && d.dayName === day.dayName
    );
    if (named >= 0) target.set(index, claim(named));
  }
  for (const { day, index } of marked) {
    if (target.has(index)) continue;
    const legs = isLowerBodyDay(day);
    const main = mainLegLift(day);
    const sameMain = (i: number) => !!main && mainLegLift(days[i]) === main;
    const alike = (i: number) => isLowerBodyDay(days[i]) === legs;
    const left = [index, ...days.keys()].filter(
      (i) => i < days.length && !taken.has(i)
    );
    const placed = left.find(sameMain) ?? left.find(alike) ?? left[0];
    if (placed !== undefined) target.set(index, claim(placed));
  }
  for (const { day, index } of marked) {
    const i = target.get(index);
    if (i === undefined) continue;
    days[i].completed = day.completed;
    days[i].skipped = day.skipped;
    days[i].completedWorkoutId = day.completedWorkoutId;
  }
  return days.map(({ skipped, completedWorkoutId, ...day }) => ({
    ...day,
    ...(skipped !== undefined ? { skipped } : {}),
    ...(completedWorkoutId !== undefined ? { completedWorkoutId } : {}),
  }));
}

/** The leg lift a day leads with, among its main lifts. */
const mainLegLift = (day: Pick<WorkoutDay, "exercises">): string | undefined =>
  day.exercises.find((ex) => ex.isAccessory !== true && loadsTheLegs(ex))
    ?.exerciseId;

/** A week built again with as many days still to do as `before` had at
 *  most, the first of them; the rest are skipped. */
function asManyToDo(
  before: readonly WorkoutDay[],
  after: WorkoutDay[]
): WorkoutDay[] {
  const toDo = (day: WorkoutDay) => !day.completed && day.skipped !== true;
  let left = before.filter(toDo).length;
  return after.map((day) =>
    !toDo(day) ? day : left-- > 0 ? day : { ...day, skipped: true }
  );
}

/** The answers a first plan's lift week is built from (`freshLiftWeek`). */
export type FreshLiftAnswers = Pick<
  PlanBuilderInput,
  | "primaryGoal"
  | "experience"
  | "sessionMinutes"
  | "bodyweightKg"
  | "sex"
  | "age"
  | "liftDays"
  | "equipment"
  | "barbellAtHome"
  | "pullUpBar"
  | "pullUps"
  | "injuries"
>;

/**
 * The lift week a first plan built from these answers holds: the same
 * build setup and a rebuild make, with no plan to keep. The volume cards
 * read what the days and time can fit from it (`weeklyVolumeTargets`), so
 * it has to be the person's own week, on their kit, injuries, level and
 * bodyweight, not a generic one. The week's layout among run days only
 * orders the days; the lifts and sets are the same.
 */
export function freshLiftWeek(answers: FreshLiftAnswers): WorkoutDay[] {
  return buildLiftProgram({
    ...answers,
    runMode: "freeform",
    weeklyRunDays: 0,
  }).workouts;
}

/** The race just run, for a plan saved on race day, in the week after or in
 *  the one its legs step back in: the next race can take its place on the
 *  run plan before the days it is counted for are over. None for a race that
 *  wasn't run (`raceNotRun`). */
export function raceRunKept(
  input: Pick<PlanBuilderInput, "existingState" | "preserveHistory"> &
    Partial<Pick<PlanBuilderInput, "currentDate" | "recentRuns">>
): ProgramState["raceRun"] {
  const kept = input.preserveHistory ? input.existingState : undefined;
  if (kept && legsStillBack(kept)) return kept.raceRun;
  if (kept?.raceWeek !== "race" && kept?.raceWeek !== "after") return undefined;
  // The plan's own answer: `raceSaidSince` alone changes it.
  if (kept.raceRun) return raceRunKnown(kept, kept.raceRun, input.recentRuns);
  if (!input.currentDate) return undefined;
  const tomorrow = addLocalDays(parseLocalDate(input.currentDate), 1);
  return (
    raceRunBefore(kept, localDateString(tomorrow), input.recentRuns) ??
    undefined
  );
}

/** Which of the week's lift days, as places in it, come in the days after a
 *  race with nothing heavy for the legs, this week or the next. */
function placesWithLegsOff(input: LiftProgramInput): ReadonlySet<number> {
  const window = legFreeAfter(raceRunKept(input));
  if (!window || !input.currentDate) return new Set();
  const monday = parseLocalDate(
    localWeekKey(parseLocalDate(input.currentDate))
  );
  return new Set(
    [0, 7].flatMap((days) =>
      liftDatesOf(
        localDateString(addLocalDays(monday, days)),
        buildWeekSchedule(input)
      ).flatMap((date, place) =>
        date >= window.from && date <= window.to ? [place] : []
      )
    )
  );
}

/** The race a plan left as not run, as it carries it; or the one a save on
 *  race day moves on from with the runs off, which can still be run that day
 *  (`raceSaidSince`). */
function raceUnrunKept(
  input: PlanBuilderInput,
  raceGone: boolean
): ProgramState["raceUnrun"] {
  const kept = input.preserveHistory ? input.existingState : undefined;
  if (!kept || !raceGone || !raceNotRun(kept, input.recentRuns))
    return kept?.raceUnrun;
  const race = raceLeftUnrun(kept);
  return race && race.targetDate <= input.currentDate ? race : kept.raceUnrun;
}

/** The race's final week a save finds the plan in, its race not run yet:
 *  a race plan in its taper or race week kept. */
function finalWeekKept(input: PlanBuilderInput): "taper" | "race" | null {
  const kept = input.preserveHistory ? input.existingState : undefined;
  if (kept?.raceWeek !== "taper" && kept?.raceWeek !== "race") return null;
  if (kept.runPlan?.mode !== "race_prep") return null;
  // A taper's race is still to come, whichever race was run before it.
  if (kept.raceWeek === "race" && raceRunKept(input)) return null;
  return kept.raceWeek;
}

/** A race's final week given back: each lift at its own sets and weight, and
 *  the days the race rested to do again (`raceWeekSession`, `raceRestSkips`).
 *  Any other skip in the taper is the person's own, and stays. So does a
 *  session done, as it was done; the next week has its own sets back. */
function backFromFinalWeek(
  workouts: WorkoutDay[],
  input: PlanBuilderInput
): WorkoutDay[] {
  const kept = input.existingState;
  const raceRested =
    kept?.raceWeek === "race" ||
    isRaceRestDay(kept?.runPlan, input.currentDate);
  return workouts.map((day) => {
    if (day.completed) return day;
    const [own] = resetToBaseSets([day]);
    return raceRested && day.skipped === true
      ? { ...own, skipped: false }
      : own;
  });
}

/**
 * Lifts built again, still climbing back from a race or a break where the
 * plan they replace was: built again on day 15 after a marathon, a squat on
 * its way to 87.5 kg took 80 for its own weight and was at 82.5 two months
 * on. A climb back from misses is kept only where `any` says so.
 */
export function withClimbsKept(
  kept: Pick<ProgramState, "workouts" | "settings">,
  built: readonly WorkoutDay[],
  any: (ex: ProgramExercise) => boolean = () => false
): WorkoutDay[] {
  return built.map((day) => ({
    ...day,
    exercises: day.exercises.map((ex) =>
      withPlanClimb(
        ex,
        kept.workouts,
        kept.settings?.smallPlates === true,
        kept.settings?.loadUnit ?? "kg",
        !any(ex)
      )
    ),
  }));
}

/**
 * A rebuild inside a lighter week keeps the week lighter (the precedence
 * table in the lifting handoff): half the sets in a lighter week, with race
 * week's one short session, light legs in the days after a long race, and the
 * legs a step back past a marathon's; one set fewer in the first week back.
 * Without it, new lift days or a new session length gave the week its full
 * sets while it still read as lighter.
 */
export function keepWeekLighter(
  input: Pick<
    LiftProgramInput,
    "existingState" | "preserveHistory" | "currentDate"
  > &
    Pick<PlanBuilderInput, "recentRuns">,
  built: WorkoutDay[],
  schedule: readonly ScheduleDay[],
  /** For lifts just swapped in (`withSwapsLighter`): the sessions stay in the
   *  order they are in, and each lift is at a full weight of its own, not one
   *  this week has already brought down. */
  inPlace = false
): WorkoutDay[] {
  const kept = input.preserveHistory ? input.existingState : undefined;
  if (!kept) return built;
  // In the two weeks after a marathon or longer the legs step back from
  // where a lift is climbing to, which days built again would have lost.
  const stillBack = legsStillBack(kept);
  const legsStepBack =
    stillBack ||
    (kept.raceWeek === "after" && stepsBackIn(raceRunKept(input)?.distance));
  const smallPlates = kept.settings?.smallPlates === true;
  const unit = kept.settings?.loadUnit ?? "kg";
  const workouts = inPlace
    ? built
    : withClimbsKept(kept, built, (ex) => legsStepBack && loadsTheLegs(ex));
  const down =
    inPlace || !stillBack
      ? undefined
      : new Set(
          kept.workouts.flatMap((day) =>
            day.exercises
              .filter((ex) => ex.weight > 0)
              .map((ex) => ex.exerciseId)
          )
        );
  if (kept.currentPhase === "deload") {
    const lighter = applyDeload(workouts);
    if (stillBack)
      return legsBackIn(lighter, smallPlates, unit, {
        down,
        lighterWeek: true,
      });
    if (kept.raceWeek === "race")
      return raceWeekSession(lighter, smallPlates, unit);
    if (kept.raceWeek === "after" && input.currentDate)
      return layRestAfterRace(lighter, {
        liftWeekKey: kept.liftWeekKey,
        today: input.currentDate,
        schedule,
        raceRun: raceRunKept(input),
        smallPlates,
        unit,
        inPlace,
      });
    if (kept.raceWeek === "taper" && input.currentDate)
      return layBeforeRace(
        lighter,
        liftDatesLeft(
          lighter,
          kept.liftWeekKey ?? localWeekKey(parseLocalDate(input.currentDate)),
          input.currentDate,
          schedule
        ),
        kept.runPlan,
        smallPlates,
        unit,
        input.currentDate
      );
    return lighter;
  }
  if (stillBack) return legsBackIn(workouts, smallPlates, unit, { down });
  return firstWeekBack(kept) ? oneSetFewer(workouts) : workouts;
}

/**
 * The week after a race with its days to lift moved: the sessions still to do
 * laid again on the new days, from the plan's own weights. Only a new number
 * of days did that, so a layout saved the Monday after a Sunday half marathon,
 * with Friday's session moved to Tuesday, asked for deadlifts at full weight
 * two days after the race. A week whose days stay as they are keeps its
 * weights to the letter.
 *
 * Today counts as done only where the old layout and the new one both say so
 * by the sessions done: the plan doesn't hold which day each was on, and a
 * session laid a day early is lighter, never heavier.
 */
export function relaidAfterRace(
  input: Pick<
    LiftProgramInput,
    "existingState" | "preserveHistory" | "currentDate" | "previousWeekSchedule"
  > &
    Pick<PlanBuilderInput, "recentRuns">,
  workouts: WorkoutDay[],
  schedule: readonly ScheduleDay[]
): WorkoutDay[] {
  const kept = input.preserveHistory ? input.existingState : undefined;
  const today = input.currentDate;
  const before = input.previousWeekSchedule;
  if (kept?.raceWeek !== "after" || !before?.length || !today) return workouts;
  const week = localWeekKey(parseLocalDate(today));
  if ((kept.liftWeekKey ?? week) !== week) return workouts;
  const old = liftDatesOf(week, before);
  const dates = liftDatesOf(week, schedule);
  if (old.join() === dates.join()) return workouts;
  const done = workouts.filter((day) => day.completed).length;
  const upTo = (days: readonly string[]) =>
    days.filter((date) => date <= today).length;
  const doneToday =
    old.includes(today) && done >= Math.max(upTo(old), upTo(dates));
  return layAfterRace(
    workouts.map((day) =>
      day.completed || day.skipped === true
        ? day
        : applyDeload(resetToBaseSets([day]))[0]
    ),
    dates.filter((date) => date > today || (date === today && !doneToday)),
    legFreeAfter(raceRunKept(input)),
    kept.settings?.smallPlates === true,
    kept.settings?.loadUnit ?? "kg"
  );
}

/** The weeks a race makes lighter: its own, the one after, and a marathon's
 *  second. A lift swapped in then is as light as the rest
 *  (`withSwapsLighter`). */
const raceMakesLighter = (kept: ProgramState) =>
  kept.raceWeek === "race" || kept.raceWeek === "after" || legsStillBack(kept);

/** The days after a marathon or longer in which a leg lift coming back to the
 *  plan has not been lifted at its own weight since: the climb back takes
 *  about a month. Tropos heuristic. */
const CLIMB_BACK_DAYS = 28;

/**
 * From the third week after a marathon: a leg lift a sore area or new kit
 * brings in is as far on the way back as the lift it takes the place of. In
 * for one still climbing, it comes in at the same share of its own weight,
 * never under where those weeks start a lift (`legBackIn`). One that comes
 * back for a stand-in that has finished its own climb starts there: it has
 * not been lifted since. In at its own weight, a deadlift was at 102.5 kg
 * once a sore back had cleared, where it was last at 50 (25 December 2026).
 * Train's Replace takes the slot's share too (`standInLoads`).
 */
function swapsAsFarBack(
  input: Pick<
    LiftProgramInput,
    "existingState" | "preserveHistory" | "currentDate"
  > &
    Pick<PlanBuilderInput, "recentRuns">,
  before: readonly WorkoutDay[],
  after: WorkoutDay[]
): WorkoutDay[] {
  const kept = input.preserveHistory ? input.existingState : undefined;
  if (!kept || raceMakesLighter(kept)) return after;
  const today = input.currentDate;
  // The next race may have its place on the plan by now, which then holds the
  // one behind it (`raceBehindPlan`), or a save that left no race does.
  const climbBack =
    !!today &&
    [
      raceRunBefore(kept, today, input.recentRuns),
      kept.runPlan?.recoveryRace,
      kept.recoveringFrom,
    ].some(
      (race) =>
        !!race &&
        race.targetDate < today &&
        stepsBackIn(race.distance) &&
        today <=
          localDateString(
            addLocalDays(parseLocalDate(race.targetDate), CLIMB_BACK_DAYS)
          )
    );
  const smallPlates = kept.settings?.smallPlates === true;
  const unit = kept.settings?.loadUnit ?? "kg";
  return after.map((day, d) => ({
    ...day,
    exercises: day.exercises.map((ex, e) => {
      const was = before[d]?.exercises[e];
      if (!was || was.exerciseId === ex.exerciseId || ex.lowered) return ex;
      const way = restingFrom(was);
      if (way?.rested !== "race")
        return climbBack && was.swappedFrom?.exerciseId === ex.exerciseId
          ? legBackIn(ex, smallPlates, unit)
          : ex;
      const raced = weightAtRace(way);
      const at = Math.max(was.weight, was.preDeloadWeight ?? 0);
      const start = at < raced ? legBackIn(ex, smallPlates, unit) : ex;
      if (!start.lowered) return ex;
      const weight = Math.max(
        start.weight,
        loadGridFor(ex.exerciseId, smallPlates, unit).nearest(
          (ex.weight * at) / raced
        )
      );
      return weight < ex.weight
        ? { ...start, weight, lowered: { ...start.lowered, lifted: true } }
        : ex;
    }),
  }));
}

/**
 * The leg lifts a sore area or new kit brings into a week the person keeps,
 * as light as a race's weeks have the rest: race week's, and the two after a
 * long race. Each starts at its own full weight, as a swap in any other week
 * does; without this one came in heavy on the days with nothing heavy for the
 * legs. Everything else in the week stays as it is.
 */
function withSwapsLighter(
  input: Parameters<typeof keepWeekLighter>[0],
  before: readonly WorkoutDay[],
  after: WorkoutDay[],
  schedule: readonly ScheduleDay[]
): WorkoutDay[] {
  const kept = input.preserveHistory ? input.existingState : undefined;
  if (!kept || !raceMakesLighter(kept)) return after;
  const swappedIn = (d: number, e: number) =>
    loadsTheLegs(after[d].exercises[e]) &&
    before[d]?.exercises[e]?.exerciseId !== after[d].exercises[e].exerciseId;
  if (!after.some((day, d) => day.exercises.some((_, e) => swappedIn(d, e))))
    return after;
  const lighter = keepWeekLighter(input, after, schedule, true);
  return after.map((day, d) => ({
    ...day,
    exercises: day.exercises.map((ex, e) =>
      swappedIn(d, e) ? lighter[d].exercises[e] : ex
    ),
  }));
}

/**
 * The race build's leg trim on the week a plan is saved in (Lift4 (10)):
 * a yes at race setup trims the leg lifts at once in a build week, where
 * the rollover would have; a no gives back what a trim took. Not inside a
 * lighter week, a race's final weeks or the first week back, which have
 * fewer sets already. A week kept (`preserveHistory`) keeps which race week
 * it is, unless the save left the race's final weeks (`raceGone`): the week
 * is then an ordinary one of the plan saved.
 */
function raceLegTrimNow(
  input: PlanBuilderInput,
  workouts: WorkoutDay[],
  runPlan: RunPlan | undefined,
  raceGone: boolean
): { workouts: WorkoutDay[]; raceWeek: ProgramState["raceWeek"] } {
  const existing = input.preserveHistory ? input.existingState : undefined;
  const kept =
    existing && raceGone
      ? {
          ...existing,
          raceWeek: undefined,
          currentPhase: "progression" as const,
        }
      : existing;
  const raceWeek = kept?.raceWeek;
  const trim =
    input.raceLegTrim === true &&
    isRaceBuildWeek(raceBlockWeek(runPlan)) &&
    kept?.currentPhase !== "deload" &&
    (raceWeek === undefined || raceWeek === "build") &&
    !(kept && firstWeekBack(kept));
  if (trim)
    return { workouts: withRaceLegTrim(workouts, true), raceWeek: "build" };
  // A lighter week taken in a build week has its own sets: they stay.
  if (raceWeek === "build" && kept?.currentPhase !== "deload")
    return { workouts: withRaceLegTrim(workouts, false), raceWeek: undefined };
  return { workouts, raceWeek };
}

/**
 * The race's final weeks on the week a plan is made or a race is added
 * (Lift4 (10)). Only the rollover applied them, so a race 6 to 20 days out
 * left the week's lifting whole: squats 4 × 3 three days before a 10K, and
 * a full week after it (training deep dive, hybrid-week defect 4). Now the
 * days still to do take the taper's lighter sets, race week's one short
 * session is the first of them, and the week is the race's, so the week
 * after it is lighter too.
 *
 * Which of them the lift week is (`firstLiftWeekKey`), which is not always
 * the run plan's current week: a plan made from a Thursday on starts its runs
 * on the Monday after (`leadInWeek`, or a week with no run day left), and an
 * existing plan's lifts can be in this week then. "past" is a lift week after
 * the race's; null none of them, or no race.
 *
 * The next race booked on the day of one, or in the week after it, leaves
 * the week as it is: the race just run decides it (`raceLiftWeek`). Only the
 * next one's own race week takes the week after's place.
 */
function raceFinalWeekOf(
  input: PlanBuilderInput,
  run: { runPlan: RunPlan | undefined; runDays: readonly ScheduledRunDay[] }
): "taper" | "race" | "past" | null {
  const current = raceBlockWeek(run.runPlan);
  if (current === null) return null;
  // A race gone by stays on the plan until it is logged or let go, and its
  // plan built again has a week or two to run: with the lift days changed
  // after a race not run, the week was a taper for it.
  const raceDay = run.runPlan?.raceGoal?.targetDate;
  if (raceDay && raceDay < firstLiftWeekKey(input)) return "past";
  const thisWeek = localWeekKey(parseLocalDate(input.currentDate));
  const leadIn = run.runPlan?.leadInWeek;
  const currentKey = leadIn
    ? localDateString(addLocalDays(parseLocalDate(leadIn), 7))
    : (run.runDays.find((day) => day.weekKey)?.weekKey ??
      // The runs off (D2): the week they would be in.
      run.runPlan?.emptyRunWeekKey ??
      thisWeek);
  const weekIndex =
    current.weekIndex + wholeWeeksBetween(currentKey, firstLiftWeekKey(input));
  // A lift week past the race is the week after it, which the rollover
  // gives from the race week it leaves.
  if (weekIndex >= current.totalWeeks) return "past";
  const raceWeek = raceLiftWeek({ ...current, weekIndex }, undefined);
  const kept = input.preserveHistory ? input.existingState : undefined;
  if (raceWeek === "after") return null;
  if (kept?.raceWeek === "race" && raceRunKept(input)) return null;
  if (kept?.raceWeek === "after" && raceWeek !== "race") return null;
  return raceWeek;
}

/** The days still to do as the race's final week has them. */
function inFinalWeek(
  input: PlanBuilderInput,
  workouts: WorkoutDay[],
  raceWeek: "taper" | "race",
  settings: ProgramSettings,
  runPlan: RunPlan | undefined,
  schedule: readonly ScheduleDay[]
): WorkoutDay[] {
  const smallPlates = settings.smallPlates === true;
  const unit = settings.loadUnit ?? "kg";
  const kept = input.preserveHistory ? input.existingState : undefined;
  // A race moved inside its taper has other days before it: the week is laid
  // again from the plan's own weights.
  const planned =
    kept?.raceWeek === "taper"
      ? withLegsAsPlanned(workouts, settings)
      : workouts;
  const halved = planned.map((day) =>
    day.completed || day.skipped === true ? day : applyDeload([day])[0]
  );
  // In the week after a marathon the legs take their step back here: the
  // week they would have taken it in is now the one after this race.
  const lighter =
    kept?.raceWeek === "after" && stepsBackIn(raceRunKept(input)?.distance)
      ? legsBackIn(halved, smallPlates, unit, { lighterWeek: true })
      : halved;
  return raceWeek === "race"
    ? raceWeekSession(lighter, smallPlates, unit)
    : layBeforeRace(
        lighter,
        liftDatesLeft(
          lighter,
          firstLiftWeekKey(input),
          input.currentDate,
          schedule
        ),
        runPlan,
        smallPlates,
        unit,
        input.currentDate
      );
}

/**
 * The race whose recovery the person is still in on `currentDate`, though
 * the plan is no longer in it: a race plan booked since took its place, or a
 * save took the plan away. Null with none, or with the plan itself in one.
 */
function recoveringFromNow(
  input: Pick<PlanBuilderInput, "currentDate" | "recentRuns" | "existingState">
): { race: RaceBehind; until: string } | null {
  const kept = input.existingState;
  const plan = kept?.runPlan;
  if (!kept) return null;
  const goal = plan?.raceGoal;
  const race = [
    goal && raceVerdict(kept, goal.targetDate, input.recentRuns) === "run"
      ? goal
      : null,
    plan?.recoveryRace,
    kept.recoveringFrom,
  ].find(
    (behind) =>
      behind &&
      behind.targetDate <= input.currentDate &&
      recoveryEndsOn(behind) > input.currentDate
  );
  return race
    ? {
        race: { distance: race.distance, targetDate: race.targetDate },
        until: recoveryEndsOn(race),
      }
    : null;
}

/** The first day out of a race's recovery, as the server sets it when the
 *  race is logged (`recoveryEndDate`, `functions/lib/raceReconciliation.js`),
 *  or "" for a distance it does not know. */
function recoveryEndsOn(race: RaceBehind): string {
  const weeks = recoveryWeeksForDistance(race.distance as RaceDistance);
  return weeks
    ? localDateString(addLocalDays(parseLocalDate(race.targetDate), weeks * 7))
    : "";
}

/**
 * The recovery the plan was in before a race was booked in it, from today,
 * for a goal with no race date to wait on: booking a 10K and changing your
 * mind the next day put the goal's fartlek three days after the marathon.
 * Null where the plan is in its recovery already, or there is none. The
 * days gone stay as they were.
 */
function recoveryAgain(
  input: PlanBuilderInput,
  weekSchedule: ScheduleDay[],
  weekStart: string
): { runDays: ScheduledRunDay[]; runPlan: RunPlan } | null {
  const plan = input.existingState?.runPlan;
  if (plan?.phase === "recovery" || recoveryHoldsWeek(plan, weekStart))
    return null;
  const behind = recoveringFromNow(input);
  if (!behind) return null;
  const runDays = rebuiltWeekFromToday(
    { ...input.existingState, recentRuns: input.recentRuns },
    scheduleRecoveryWeekV2({
      weekSchedule,
      weekStart,
      newRunnerUntil: input.newRunnerUntil,
      race: behind.race,
    }),
    input.currentDate,
    weekStart,
    { weekSchedule }
  );
  return {
    runDays,
    runPlan: {
      mode: "race_prep",
      phase: "recovery",
      recoveryEndDate: behind.until,
      raceGoal: behind.race,
      ...(plan?.completedRaces ? { completedRaces: plan.completedRaces } : {}),
      ...(runDays.length === 0 ? { emptyRunWeekKey: weekStart } : {}),
    },
  };
}

/** Builds runDays + runPlan for the requested mode. Pure (relies on
 *  injected currentDate, not wall clock). Uses the V2 scheduler API
 *  (P0-3) — `generateRacePlanV2` drives from `weekSchedule` directly and
 *  emits native v2-shaped runDays. Free running has a plan only with a
 *  rolling goal (Run24 (3), `generateRollingPlan`). */
function buildRunPlan(
  input: PlanBuilderInput,
  weekSchedule: ScheduleDay[]
): {
  runDays: ScheduledRunDay[];
  runPlan: RunPlan | undefined;
  /** A race plan's first full week as its generator laid it out: the one
   *  after a lead-in, and every day of it, the days before today included.
   *  Absent where the run days are that week already. */
  firstFullWeek?: readonly ScheduledRunDay[];
} {
  // The week containing `currentDate` is the plan's week 0. Use
  // localWeekKey to find its first day (Monday — see WEEK_STARTS_ON).
  const weekStart = localWeekKey(parseLocalDate(input.currentDate));

  if (input.runMode === "freeform") {
    // Run24 (3): a plan with no race date. One kept through a change of
    // layout or lifts keeps its week, laid again from today on the new
    // days; a new one starts at its first week, and a new goal at the
    // runner's level (Eng2 call 1).
    const goal = rollingGoalFor(input);
    if (!goal) return { runDays: [], runPlan: undefined };
    const inRecovery = input.preserveHistory
      ? recoveryAgain(input, weekSchedule, weekStart)
      : null;
    const existing = inRecovery?.runPlan ?? input.existingState?.runPlan;
    // Eng3 call 3 (L1): chosen while a race's recovery runs, the goal waits
    // for it. The recovery's runs stay as they are, and the goal starts the
    // Monday after it ends, at its opening (`rollingAfterRecovery.ts`). A
    // save during the wait keeps it waiting.
    if (
      input.preserveHistory &&
      existing &&
      (isInRecoveryOn(existing, input.currentDate) ||
        recoveryHoldsWeek(existing, weekStart))
    )
      return {
        runDays: inRecovery?.runDays ?? input.existingState?.runDays ?? [],
        runPlan: rollingPlanAfterRecovery(
          goal,
          existing,
          inRecovery
            ? weekStart
            : (recoveryWeekKeyOf(existing, input.existingState?.runDays) ??
                weekStart)
        ),
      };
    // A goal that waited, once the recovery is over: its opening.
    const waited = input.preserveHistory && waitsOnRecovery(existing);
    const continuing =
      input.preserveHistory &&
      existing?.mode === "rolling" &&
      existing.rollingGoal === goal;
    const weekKey =
      continuing && existing.rollingWeekKey
        ? existing.rollingWeekKey
        : weekStart;
    const runner = {
      tuning: input.runTuning ?? DEFAULT_RUN_TUNING,
      easyPaceSPerKm: planningEasyPaceSPerKm(input.runFitness),
      runningBaseline: input.runningBaseline ?? null,
      runTimeLimits: input.runTimeLimits ?? null,
      newRunnerUntil: input.newRunnerUntil ?? null,
      cameThroughStarter: input.cameThroughStarter === true,
    };
    // Eng2 call 1: another goal with no race date starts where the plan
    // left stands, at the week of its own whose long run is the one held
    // now, not at its opening.
    const switching =
      input.preserveHistory &&
      existing?.mode === "rolling" &&
      !!existing.rollingGoal &&
      existing.rollingGoal !== goal;
    const startWeek = switching
      ? rollingWeekAtLevel({
          runner,
          goal,
          longKm: longRunKmOf(input.existingState?.runDays ?? []),
          weekSchedule,
          weeklyRunDays: input.weeklyRunDays,
          weekStart,
          recentLayoff: input.recentLayoff ?? "none",
        })
      : 0;
    const { runDays, runPlan } = regenerateRollingPlan({
      record: input.existingState ?? null,
      runner,
      goal,
      runWalk: continuing ? existing.runWalk : undefined,
      // Run24 (8): the first week a 40-minute run let quality in is the
      // runner's, kept through a change of goal as the level is (Eng2
      // call 1).
      qualityFrom:
        input.preserveHistory && existing?.mode === "rolling"
          ? existing.qualityFrom
          : undefined,
      planWeek: waited
        ? 0
        : (continuing ? (existing.currentWeek ?? 0) : startWeek) +
          Math.max(0, wholeWeeksBetween(weekKey, weekStart)),
      weekSchedule,
      weeklyRunDays: input.weeklyRunDays,
      currentDate: input.currentDate,
      weekStart,
      recentLayoff: input.recentLayoff ?? "none",
      recentRuns: input.recentRuns ?? null,
      plannedFrom: input.currentDate,
      // One made at the weekend starts next week, and its count with it.
      fresh: !continuing || weekKey > weekStart,
      ...(input.preserveHistory && {
        prior: {
          // A new goal keeps none of the week before it, and asks again for
          // no long run or faster session done in it.
          runDays: (input.existingState?.runDays ?? []).filter(
            (run) => continuing || !isNotThisWeek(run)
          ),
          manualCompletions: input.existingState?.manualCompletions,
          recentRuns: input.recentRuns,
          ...(!continuing && { isNewPlan: true }),
        },
      }),
    });
    return { runDays, runPlan };
  }

  // Run9's starter goal: a change of layout or lifts keeps its stage, and
  // its week is laid again on the new run days from today. A plan with no
  // starter stage yet begins at the first.
  if (input.runMode === "starter") {
    const existing = input.existingState?.runPlan;
    return starterWeekFrom({
      weekSchedule,
      stage: existing?.mode === "starter" ? (existing.stage ?? 1) : 1,
      stageStartedWeek:
        existing?.mode === "starter"
          ? (existing.stageStartedWeek ?? existing.stageWeekKey)
          : undefined,
      today: input.currentDate,
      prior:
        existing?.mode === "starter"
          ? { ...input.existingState, recentRuns: input.recentRuns }
          : undefined,
      carry: existing?.mode === "starter" ? existing : undefined,
    });
  }

  if (input.runMode === "race_prep") {
    if (!input.raceGoal) {
      // race_prep without raceGoal is an invalid input; the
      // validator catches this. Return empty + undefined defensively.
      return { runDays: [], runPlan: undefined };
    }
    const continued = input.preserveHistory
      ? continuingRacePlan(
          input.existingState?.runPlan,
          input.raceGoal,
          input.currentDate
        )
      : undefined;
    if (continued?.phase === "recovery") {
      return {
        runDays: input.existingState?.runDays ?? [],
        runPlan: continued,
      };
    }
    const raceGoal = input.raceGoal;
    // The marathon or ultra just run, whose first weeks after stay easy
    // whatever is booked next.
    const raceBehind = input.preserveHistory
      ? raceBehindPlan(
          input.existingState,
          raceGoal,
          input.currentDate,
          input.recentRuns
        )
      : null;
    // A2: a plan made or changed in a return keeps its easier weeks.
    const recentRuns = withCarriedLongRuns(
      input.recentRuns ?? null,
      input.existingState
    );
    const coming = readReturn(
      recentRuns,
      // New plans have no prior layoff read; settings pass the same
      // account-scoped evidence as the live weekly generator.
      input.recentLayoff ?? "none",
      input.currentDate,
      input.existingState
    );
    const { comingBack } = coming;
    const marked = doneByHand(
      recentRuns,
      input.currentDate,
      input.existingState
    );
    // Run19: the week from today, or next week's when none of its run days
    // is left (`raceWeekFromToday`).
    const {
      plan: racePlan,
      runDays,
      weekStart: runWeekStart,
    } = raceWeekFromToday(
      (from) =>
        generateRacePlanV2({
          weekSchedule,
          raceGoal,
          weeklyRunDays: input.weeklyRunDays,
          currentDate: from.currentDate,
          weekStart: from.weekStart,
          tuning: input.runTuning ?? DEFAULT_RUN_TUNING,
          easyPaceSPerKm: planningEasyPaceSPerKm(input.runFitness),
          runningBaseline: input.runningBaseline,
          runTimeLimits: input.runTimeLimits,
          newRunnerUntil: input.newRunnerUntil,
          cameThroughStarter: input.cameThroughStarter === true,
          planTotalWeeks: continued?.totalWeeks,
          leadInWeek: continued?.leadInWeek,
          // Run24 (1), (2), (8): an edit to the same race's plan keeps what
          // its block is sized from.
          blockInputs: continued?.blockInputs,
          shortBase: continued?.shortBase,
          recentRuns,
          raceBehind,
          ...coming,
        }),
      { currentDate: input.currentDate, weekStart },
      input.currentDate,
      keptInFirstWeek(input.existingState, continued, input.recentRuns, {
        weekSchedule,
        raceDate: raceGoal.targetDate,
        comingBack,
      })
    );
    const totalWeeks = continuedBlockWeeks(racePlan.totalWeeks, continued);
    const startedOn = racePlanStartedOn(continued, input.currentDate);
    const {
      leadInWeek: _keptLeadIn,
      blockInputs: _keptInputs,
      shortBase: _keptShortBase,
      comingBack: _keptComingBack,
      doneByHand: _keptMarks,
      recoveryRace: _keptRaceBehind,
      ...kept
    } = continued ?? {};
    return {
      runDays,
      firstFullWeek:
        racePlan.weeks.find(
          (week) => week.length > 0 && week[0].weekKey !== racePlan.leadInWeek
        ) ?? runDays,
      runPlan: {
        ...kept,
        mode: "race_prep",
        raceGoal: input.raceGoal,
        totalWeeks,
        currentWeek: totalWeeks - racePlan.totalWeeks,
        // A plan made partway through a week starts on the Monday after:
        // the days left before it are its lead-in (`startsPartway`).
        ...(racePlan.leadInWeek ? { leadInWeek: racePlan.leadInWeek } : {}),
        // P2-1: thread the compressed flag through so the Programme
        // run section can surface a "your plan is compressed" banner.
        compressed: racePlan.compressed,
        // Run9 phase-3 (Slice B): an initial plan set inside the taper-safe
        // floor is finish-safely — carry the marker so the UI names the risk.
        belowFloor: racePlan.belowFloor,
        ...(racePlan.blockInputs ? { blockInputs: racePlan.blockInputs } : {}),
        // Run24 (11): what the plan builds to, for the weekly race check.
        peakLongRunKm: peakPlannedLongRunKm(racePlan.weeks),
        // Run24 (2): the block's shorter base, as the generator kept or
        // decided it.
        ...(racePlan.shortBase ? { shortBase: true } : {}),
        ...(comingBack ? { comingBack } : {}),
        ...(marked.length > 0 ? { doneByHand: marked } : {}),
        ...(startedOn ? { startedOn } : {}),
        ...(raceBehind ? { recoveryRace: raceBehind } : {}),
        // The rollover moves the plan on from its runs' week: a week off
        // after a marathon has none, and says which it is itself.
        ...(raceBehind && runDays.length === 0
          ? { emptyRunWeekKey: runWeekStart }
          : {}),
      },
    };
  }

  // Every mode returns above. Defensively, no plan and no planned runs.
  return { runDays: [], runPlan: undefined };
}

/** Collates the profile-side patch that callers must persist
 *  alongside programState. Single source of truth for what
 *  onboarding + Configure Plan write to `users/{uid}`. */
function buildProfileUpdates(
  input: PlanBuilderInput,
  weekSchedule: ScheduleDay[]
): PlanBuilderOutput["profileUpdates"] {
  const updates: PlanBuilderOutput["profileUpdates"] = {
    weekSchedule,
    weekScheduleVersion: CURRENT_WEEKSCHEDULE_VERSION,
    weeklyWorkoutsTarget: input.liftDays,
    weeklyRunDaysTarget: plannedRunDays(input),
    weeklyRunsTarget: plannedRunDays(input),
    runMode: input.runMode,
    runVolume: (input.runTuning ?? DEFAULT_RUN_TUNING).volume,
    runDifficulty: (input.runTuning ?? DEFAULT_RUN_TUNING).difficulty,
    primaryGoal: input.primaryGoal,
    experience: input.experience,
    equipment: input.equipment,
    injuries: input.injuries,
    preferredSplit: input.preferredSplit,
    program: { goal: input.nutritionPhase },
  };
  if (input.sessionMinutes !== undefined)
    updates.liftTimeBudgetMinutes = sessionMinutesFor(input.sessionMinutes);
  if (input.barbellAtHome !== undefined)
    updates.barbellAtHome = input.barbellAtHome;
  if (input.pullUpBar !== undefined) updates.pullUpBar = input.pullUpBar;
  if (input.pullUps !== undefined) updates.pullUps = input.pullUps;
  if (input.raceLegTrim !== undefined) updates.raceLegTrim = input.raceLegTrim;
  if (input.runningBaseline !== undefined)
    updates.runningBaseline = input.runningBaseline;
  if (input.runTimeLimits !== undefined)
    updates.runTimeLimits = input.runTimeLimits;
  if (input.runMode === "race_prep" && input.raceGoal) {
    updates.raceGoal = input.raceGoal;
  }
  return updates;
}

/** Pre-flight validator. Mirrors the Cloud Function validation
 *  rules (P0-4) so client-side preflight catches malformed output
 *  before the network round-trip. Throws on first failure with a
 *  diagnostic message. */
export function validatePlanOutput(output: PlanBuilderOutput): void {
  const { programState, weekSchedule, profileUpdates } = output;

  if (!Array.isArray(weekSchedule) || weekSchedule.length !== 7) {
    throw new Error(
      `planBuilder: weekSchedule must have exactly 7 entries (got ${weekSchedule?.length})`
    );
  }
  const validTypes = new Set(["rest", "lift", "run", "both"]);
  weekSchedule.forEach((d, i) => {
    if (!validTypes.has(d.type)) {
      throw new Error(
        `planBuilder: weekSchedule[${i}].type = "${d.type}" is invalid`
      );
    }
    if (d.day !== i) {
      throw new Error(
        `planBuilder: weekSchedule[${i}].day mismatch (expected ${i}, got ${d.day})`
      );
    }
  });

  const validStatuses = new Set([
    "planned",
    "completed_exact",
    "completed_modified",
    "completed_late",
    "skipped",
    "race_no_show",
    "race_completed_unlinked",
  ]);
  (programState.runDays ?? []).forEach((rd, i) => {
    if (!rd.id) throw new Error(`planBuilder: runDays[${i}].id missing`);
    if (!rd.date || !/^\d{4}-\d{2}-\d{2}$/.test(rd.date)) {
      throw new Error(
        `planBuilder: runDays[${i}].date invalid (got "${rd.date}")`
      );
    }
    if (!rd.weekKey)
      throw new Error(`planBuilder: runDays[${i}].weekKey missing`);
    if (!rd.templateId)
      throw new Error(`planBuilder: runDays[${i}].templateId missing`);
    if (!rd.status || !validStatuses.has(rd.status)) {
      throw new Error(
        `planBuilder: runDays[${i}].status invalid (got "${rd.status}")`
      );
    }
    if (rd.userOverride !== undefined && typeof rd.userOverride !== "string") {
      throw new Error(`planBuilder: runDays[${i}].userOverride must be string`);
    }
    // No UTC ISO leak
    if (rd.date.includes("T") || rd.weekKey.includes("T")) {
      throw new Error(
        `planBuilder: runDays[${i}] date/weekKey appears to be UTC ISO`
      );
    }
  });

  if (profileUpdates.runMode === "race_prep") {
    if (!profileUpdates.raceGoal) {
      throw new Error(
        "planBuilder: race_prep mode requires raceGoal in profileUpdates"
      );
    }
    // Parity with the server gate (functions/lib/validatePlanPayload.js):
    // race_prep also requires the materialized programState.runPlan.raceGoal.
    // Unlike runMode-vocabulary and weekScheduleVersion-is-number — which the
    // typed PlanBuilderOutput already guarantees, so the client need not
    // re-check what the server validates off untyped wire data — this is a
    // SEMANTIC invariant TS can't enforce (runPlan and runPlan.raceGoal are
    // both optional). Without it, a buildPlan bug that drops runPlan.raceGoal
    // for a race-prep plan slips past the client preflight and only surfaces
    // as a server rejection.
    if (!programState.runPlan || !programState.runPlan.raceGoal) {
      throw new Error(
        "planBuilder: race_prep mode requires programState.runPlan.raceGoal"
      );
    }
  }

  // Parity with the server gate: a starter's run mode goes with a starter
  // plan, as the race's does with its goal.
  if (
    profileUpdates.runMode === "starter" &&
    programState.runPlan?.mode !== "starter"
  ) {
    throw new Error("planBuilder: starter mode requires a starter runPlan");
  }

  if (programState.programSchemaVersion !== CURRENT_PROGRAM_SCHEMA_VERSION) {
    throw new Error(
      `planBuilder: programState.programSchemaVersion must be ${CURRENT_PROGRAM_SCHEMA_VERSION} (got ${programState.programSchemaVersion})`
    );
  }
}

/* ─── Orchestrator ──────────────────────────────────────────────── */

/**
 * The runs marked done by hand that a save keeps (M27): every plan's, not
 * only a race plan's. A run day the save keeps has the same id (a race
 * plan's and one with no race date through `preserveEditedRunDays`, which
 * holds a marked day on its date; a starter's days before today and its runs
 * already done through `rebuiltWeekFromToday`), so its mark follows it. A mark whose run day the
 * plan had and the save took out goes with it (P19, `manualCompletions` on
 * `ProgramState`). One for a day the plan no longer held, an earlier
 * week's, is kept as the rollover keeps it: the emails after a break read
 * the last of them (`functions/updateEmails.js`). Entries are kept whole.
 */
function keptManualCompletions(
  existing: ProgramState,
  runDays: readonly ScheduledRunDay[]
): Record<string, ManualCompletion> | undefined {
  const marks = existing.manualCompletions;
  if (!marks) return undefined;
  const ids = (days: readonly ScheduledRunDay[]) =>
    new Set(days.map((run) => run.id).filter(Boolean));
  const now = ids(runDays);
  const before = ids(existing.runDays ?? []);
  const kept = Object.entries(marks).filter(
    ([id]) => now.has(id) || !before.has(id)
  );
  return kept.length > 0 ? Object.fromEntries(kept) : undefined;
}

/**
 * A lighter week's or an easier week's snapshot (`deloadSnapshot`,
 * `easeSnapshot`) while it is the rebuilt plan's week's: the calendar week
 * the server's Undo checks (`revertDeloadWeek`, `revertEaseWeek`), as does
 * its refusal of a second easier week (`applyEaseWeek`), and the
 * rollover's count of a lighter week taken (`advanceWeek`); the week
 * number for one stored before snapshots carried their week
 * (`reductionWeek.ts`). One from an earlier week is inert there, and is
 * left behind, as is an easier week whose runs the rebuild moved to
 * another week.
 */
function thisWeeks<T extends { weekKey?: string; weekNumber?: number }>(
  snapshot: T | undefined,
  week: { key: string | undefined; number: number }
): T | undefined {
  return isSnapshotOfWeek(snapshot, week) ? snapshot : undefined;
}

export function buildPlan(input: PlanBuilderInput): PlanBuilderOutput {
  const weekSchedule = buildWeekSchedule(input);
  // The runs first: the lift order reads where their quality sessions fall
  // in the plan's first full week (the runs never read the lifts).
  // D2: a plan saved while something hurts, or ill, keeps the pause: its
  // week is built as ever, then eased or emptied.
  // One from a plan that has ended goes with it: the server keeps a finished
  // race's plan, with its race taken off, and someone ill before a race they
  // missed was given no runs on the next plan they made, two months on.
  const kept = input.preserveHistory ? input.existingState?.runPlan : undefined;
  const pause =
    kept?.mode === "race_prep" && !kept.raceGoal ? undefined : kept?.pause;
  const { runDays, runPlan, firstFullWeek } = keepPause(
    buildRunPlan(
      pause && input.existingState
        ? { ...input, existingState: unpaused(input.existingState) }
        : input,
      weekSchedule
    ),
    pause,
    {
      from: input.currentDate,
      weekSchedule,
      previous: input.existingState?.runDays,
    }
  );
  const { splitType, workouts, sessionMinutes, isBuilt } = buildLiftProgram(
    input,
    plannedQualityRunDays(firstFullWeek ?? runDays)
  );
  // The race's final weeks left behind: its race taken away (F7), or moved
  // out of reach of this week. The week goes back to the plan's own sessions,
  // as the week after a lighter one does (`resetToBaseSets`), with the days
  // race week rested to do again; it stayed in race week, two lifts rested
  // and one at half weight, and the week after was one to recover from a race
  // nobody had run (engine audit, 30 November 2026). A race moved by days
  // keeps its final weeks: race week turned taper week has its days back too,
  // at the taper's sets.
  const finalWeek = raceFinalWeekOf(input, { runPlan, runDays });
  const wasFinalWeek = finalWeekKept(input);
  const raceGone = wasFinalWeek !== null && finalWeek === null;
  const { workouts: trimmedWorkouts, raceWeek: trimWeek } = raceLegTrimNow(
    input,
    raceGone || (wasFinalWeek === "race" && finalWeek === "taper")
      ? backFromFinalWeek(workouts, input)
      : workouts,
    runPlan,
    raceGone
  );
  // A plan the person has keeps its settings; a new one takes "I have small
  // plates" from the "what do you have?" list (Lift4 (11)).
  const settings: ProgramSettings = input.existingState?.settings ?? {
    ...DEFAULT_PROGRAM_SETTINGS,
    ...(input.smallPlates !== undefined
      ? { smallPlates: input.smallPlates }
      : {}),
    ...(input.loadUnit !== undefined ? { loadUnit: input.loadUnit } : {}),
  };
  const lighterWeek =
    finalWeek === "taper" || finalWeek === "race" ? finalWeek : null;
  // The legs are a step back after the race before it all the same.
  const legsBack =
    raceGone && !!input.existingState && legsStillBack(input.existingState);
  const weekWorkouts = lighterWeek
    ? inFinalWeek(
        input,
        trimmedWorkouts,
        lighterWeek,
        settings,
        runPlan,
        weekSchedule
      )
    : legsBack
      ? legsBackIn(
          trimmedWorkouts,
          settings.smallPlates === true,
          settings.loadUnit ?? "kg",
          {
            down: new Set(
              trimmedWorkouts.flatMap((day) =>
                day.exercises.map((ex) => ex.exerciseId)
              )
            ),
          }
        )
      : trimmedWorkouts;
  const raceWeek = lighterWeek ?? (legsBack ? ("back" as const) : trimWeek);
  // Not in the next race's own race week, whose race it would be read as.
  const raceRun = lighterWeek === "race" ? undefined : raceRunKept(input);
  const raceUnrun = raceUnrunKept(input, raceGone);
  // The race just run, where no plan is left to hold it: the next one booked
  // keeps its easy weeks.
  const recoveringFrom =
    input.preserveHistory && !runPlan?.recoveryRace && !runPlan?.phase
      ? recoveringFromNow(input)?.race
      : undefined;
  const profileUpdates = buildProfileUpdates(input, weekSchedule);

  // Blk2. This literal spreads nothing from `existingState`, so every
  // preserved field has to be named — and `configurePlan` writes the result
  // with `batch.set`, a full replace. Omitting the block would delete it on
  // every settings save (equipment, injuries, days), silently in both
  // directions: nothing errors, and the user's focus quietly reverts.
  // Carried on the same condition as currentPhase/weekNumber; a plan built
  // fresh legitimately has no block.
  const carriedBlock =
    input.preserveHistory && input.existingState?.trainingBlock
      ? input.existingState.trainingBlock
      : undefined;
  // M27: the week the person is in, named for the same reason. A run
  // marked done by hand, on any plan, and this week's easier or lighter
  // week, whose Undo the server keys to the week number: unnamed, a save
  // reverted the mark, changed the week's counts, lost the Undo, and let a
  // second easier week step the eased days down again.
  const carried =
    input.preserveHistory && input.existingState
      ? input.existingState
      : undefined;
  const weekNumber = carried ? carried.weekNumber : 1;
  // "Run it easy" stands while its race does (`easyRace.ts`), and says
  // nothing of another.
  const easyRaceOn =
    carried?.easyRaceOn && carried.easyRaceOn === runPlan?.raceGoal?.targetDate
      ? carried.easyRaceOn
      : undefined;
  const manualCompletions = carried
    ? keptManualCompletions(carried, runDays)
    : undefined;
  const liftWeekKey = firstLiftWeekKey(input);
  const deloadSnapshot = thisWeeks(carried?.deloadSnapshot, {
    key: deloadWeekKey({ liftWeekKey, runDays, runPlan }),
    number: weekNumber,
  });
  const easeSnapshot = thisWeeks(carried?.easeSnapshot, {
    key: easeWeekKey({ runDays, runPlan }),
    number: weekNumber,
  });

  const programState: ProgramState = {
    goal: input.nutritionPhase,
    /* LIFT-EV-02 (owner decision 2026-08-09): a fresh plan opens in
       "progression" — the engine's own lifecycle vocabulary (rollover
       writes "progression"/"deload", programEngine ~line 2695) — instead
       of the historical "Hypertrophy" literal, which falsely labelled
       every non-hypertrophy plan's first week. Stimulus labels now come
       from primaryGoal at the display layer (Home) and from
       trainingSignals for nutrition; currentPhase encodes lifecycle
       only. */
    currentPhase: lighterWeek
      ? "deload"
      : raceGone
        ? "progression"
        : input.preserveHistory && input.existingState
          ? input.existingState.currentPhase
          : "progression",
    weekNumber,
    splitType,
    workouts: weekWorkouts,
    updatedAt: parseLocalDate(input.currentDate).getTime(),
    settings,
    weekHistory:
      input.preserveHistory && input.existingState
        ? (input.existingState.weekHistory ?? [])
        : [],
    runDays,
    runPlan,
    // Blk2: while a block is active it OWNS the focus, so the focus the
    // caller passed loses. Enforced here rather than by asking every call
    // site to thread `block.focus` — this literal is the single place a
    // ProgramState is constructed, so making the pair un-driftable here
    // means no future caller can reintroduce the drift by forgetting.
    primaryGoal: carriedBlock ? carriedBlock.focus : input.primaryGoal,
    // Lift4 (5): named for the same reason as the block above.
    ...(sessionMinutes !== undefined ? { sessionMinutes } : {}),
    programSchemaVersion: CURRENT_PROGRAM_SCHEMA_VERSION,
    // D1: the lift-week calendar anchor. Same no-merge reasoning as the block
    // above — unnamed here means deleted on every settings save, which would
    // silently disable the automatic week rollover for the exact user it was
    // built for. Derived from `input.currentDate` rather than the clock so
    // `buildPlan` stays a pure function of its input.
    // A start late in the week is anchored on next week (firstLiftWeekKey).
    liftWeekKey,
    ...(carriedBlock ? { trainingBlock: carriedBlock } : {}),
    // Lift4 (11): a rebuild in the weeks back after a break keeps them, or
    // a calendar lighter week could follow the break straight away.
    ...(input.preserveHistory && input.existingState?.easingBack
      ? { easingBack: input.existingState.easingBack }
      : {}),
    // Lift4 (10): and one in a race's final weeks keeps which it is, as it
    // keeps the week's phase.
    ...(raceWeek ? { raceWeek } : {}),
    ...(raceRun ? { raceRun } : {}),
    ...(raceUnrun ? { raceUnrun } : {}),
    // The calf raise the person took out, until a plan holds one again.
    ...(input.existingState?.calfRaiseOut &&
    !weekWorkouts.some((day) => day.exercises.some(isCalfRaise))
      ? { calfRaiseOut: true as const }
      : {}),
    ...(recoveringFrom ? { recoveringFrom } : {}),
    ...(manualCompletions ? { manualCompletions } : {}),
    ...(deloadSnapshot ? { deloadSnapshot } : {}),
    ...(easeSnapshot ? { easeSnapshot } : {}),
    ...(easyRaceOn ? { easyRaceOn } : {}),
    // The weeks as they ended, which Sunday's long run is offered from on
    // Monday, and the run weekdays the plan gave no run on.
    ...(carried?.runWeekHistory
      ? { runWeekHistory: carried.runWeekHistory }
      : {}),
    ...(carried?.restedRunDays ? { restedRunDays: carried.restedRunDays } : {}),
  };

  const output: PlanBuilderOutput = {
    // The days the plan held off, a pause that ends here with its plan
    // included.
    programState: carried
      ? keepingOffRecord(
          carried,
          // D4: days built again on the Monday Sunday's long run is done on.
          isBuilt
            ? withLiftsAroundTodaysCarried(
                programState,
                input.currentDate,
                weekSchedule
              )
            : programState,
          input.currentDate
        )
      : programState,
    weekSchedule,
    profileUpdates,
  };

  validatePlanOutput(output);
  return output;
}

/**
 * The week the lift rollover counts the plan's current week as. The
 * rollover moves on when this week has passed.
 *
 * A fresh plan built Thursday to Sunday is anchored on the NEXT week, so
 * its week 1 runs on to the following Sunday (an owner call). Rolled
 * on the first Monday, a Friday sign-up's week 1 had three days in it,
 * and its later workouts were dropped before a training day came round.
 * Monday to Wednesday still leaves most of a week.
 *
 * Rebuilding an existing plan (a settings save) keeps its anchor: one
 * already ahead, as that long first week and the manual "next week" both
 * write one, instead of pulling it back to this week, and one behind, for
 * the rollover to move on (K2).
 */
export function firstLiftWeekKey(input: {
  currentDate: string;
  preserveHistory?: boolean;
  existingState?: { liftWeekKey?: string };
}): string {
  const today = parseLocalDate(input.currentDate);
  const thisWeek = localWeekKey(today);
  if (input.preserveHistory && input.existingState) {
    // An anchor behind the calendar is kept too: the plan has not rolled
    // yet (a session still on the phone holds it), and the rollover moves
    // it on from its own week, putting that week's lifts in its history.
    // Stamped with this week, a save in those hours made last week's done
    // lifts this week's and held the week's number, so every lighter week
    // after it came a week late (engine audit, 30 November 2026, K2).
    return input.existingState.liftWeekKey ?? thisWeek;
  }
  return firstFullWeekKey(input.currentDate);
}

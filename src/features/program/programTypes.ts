/* ================================
   PROGRAM ENGINE TYPES
================================ */

import type { RanAll, RunningBefore } from "@/types/run";
import type { LiftUnit } from "@/lib/liftLoad";
import { inferMovementCategory } from "@/lib/exerciseMovementCategory";
import { catalogueName } from "@/lib/exerciseNames";

/* MovementCategory lives in lib/exerciseMovementCategory.ts (the module
   that also owns its inference) and is re-exported here for the many
   existing importers. Breaking the programTypes <-> inference cycle
   (2026-07-11 repo audit batch 3): this file imports the inference
   function, so the inference module must not import back from here. */
import type { MovementCategory } from "@/lib/exerciseMovementCategory";
export type { MovementCategory } from "@/lib/exerciseMovementCategory";

export type SplitType =
  | "full_body"
  | "upper_lower"
  | "ppl"
  | "ppl_ul"
  | "ppl_x2"
  | "ppl_x2_fb"
  // No equipment, five or six days: no Pull day to build (`chooseSplit`).
  | "upper_lower_fb";

/**
 * User-facing split *preference* vocabulary — distinct from the engine's
 * `SplitType` above. This is the coarse choice surfaced in onboarding and
 * Programme Settings (Full Body / Upper-Lower / PPL / Bro Split / Auto), NOT
 * the structural split the engine builds.
 *
 * Two values here have no `SplitType` equivalent: `"bro_split"` (the engine
 * never builds a bro split) and `"auto"` (let the engine choose from weekly
 * lift days). The preference is persisted on `profile.preferredSplit` and
 * read by `matchTemplate` as a template-scoring signal — it is INERT in plan
 * generation (`chooseSplit` derives structure from lift days, per Pgm5 Q1).
 *
 * It previously lived as four hand-copied unions (Onboarding, TrainingSection,
 * UserProfile, planBuilder's input cast). Consolidated here so the preference
 * vocabulary has one source of truth, and the `as SplitType` cast-lie at the
 * planBuilder boundary — which claimed a value `SplitType` can't represent —
 * is gone.
 */
export type PreferredSplit =
  "full_body" | "upper_lower" | "ppl" | "bro_split" | "auto";

export type Goal = "cut" | "lean bulk" | "recomp";

/**
 * Lifting goal from onboarding — orthogonal to the `Goal` type above.
 * `Goal` describes the nutrition phase (cut / lean bulk / recomp), which the
 * lifting doesn't read (Lift4 (4)). `PrimaryGoal` describes the
 * training stimulus the user wants — strength vs hypertrophy vs fat loss
 * vs general vs running-supportive.
 *
 * Before W1a these two axes were conflated. `generateProgram()` only
 * received the nutrition `Goal` and hardcoded rep ranges, meaning a user
 * who declared "strength" at onboarding silently got hypertrophy reps on
 * every regenerate. `PrimaryGoal` + `GoalProfile` below fix that seam.
 */
export type PrimaryGoal =
  "hypertrophy" | "strength" | "fat_loss" | "general" | "running";

/**
 * Training-stimulus parameters derived from the user's `PrimaryGoal`.
 * Consumed by the procedural engine (`generateProgram`) so main- and
 * accessory-lift rep ranges, volume, and progression type track what the
 * user actually asked for.
 */
export interface GoalProfile {
  mainReps: number;
  accessoryReps: number;
  /**
   * Top of the authored rep range for mains / accessories (training-book
   * backlog #7, H3/N2). `mainReps`..`mainRepsMax` is what the double
   * progression climbs before load moves. The procedural engine had no
   * ranges at all before #7 — only template-derived programs did — so the
   * range machinery shipped in P1 never reached generated programs.
   */
  mainRepsMax: number;
  accessoryRepsMax: number;
  volumeMultiplier: number;
  mainProgression: ProgressionType;
}

export type ProgressionType = "double" | "linear";

/**
 * What `reps` counts (training-book backlog #7's time axis, N2). Absent
 * means repetitions — the overwhelming default, and what every legacy row
 * carries. `"seconds"` marks an isometric hold, where the same number means
 * a duration: a plank prescribed "30-45s" was being stored AND displayed as
 * "30 reps", and any overshoot tripped the 20-rep bodyweight cap into
 * advising "add load" at what is an ordinary hold length.
 */
export type RepUnit = "reps" | "seconds";

/* ================================
   PERFORMANCE HISTORY
================================ */

export interface PerformanceRecord {
  date: string;
  weight: number;
  repsCompleted: number;
  repsTarget: number;
}

/* ================================
   EXERCISE
================================ */

export interface ProgramExercise {
  name: string;
  exerciseId: string;
  /**
   * Stable per-instance id (#1038). `exerciseId` is NOT unique — the same
   * exercise can appear twice in a day — so it can't key a reorderable list.
   * This is the dnd-kit sortable id + React key for the Programme exercise
   * rows, so drag/swipe-delete reconcile by EXERCISE instead of by position
   * (positional keys leaked a row's swipe/drag state onto whichever exercise
   * slid into that slot). Assigned lazily by `normalizeExercise` on first
   * load (idempotent — kept once present) so legacy plans backfill without a
   * migration. Optional for back-compat; render falls back to a positional id
   * when absent.
   */
  instanceId?: string;
  movementCategory: MovementCategory;
  sets: number;
  reps: number;
  baseReps?: number; // original prescribed rep target — used as reset anchor on weight increase
  /**
   * Top of the authored rep range (P1, training-book backlog). When present
   * and progressionType is "double", the rep target climbs from baseReps
   * toward this ceiling as targets are completed; load rises only when the
   * ceiling is reached, then the target resets to baseReps. Absent (all
   * generated programs today, and legacy docs) → the pre-range behaviour:
   * load rises on a 2-rep overshoot. Optional field with a default → no
   * programSchemaVersion bump (see docs/proposals/schema-versioning.md).
   */
  repRangeMax?: number;
  /**
   * The lift's set count, the anchor each week starts from
   * (`resetToBaseSets`). Stamped at generation (after the time fit) and
   * lazily on first advance for legacy docs. Deriving each week's sets from
   * it is what keeps a lighter week's cut from compounding into the next
   * cycle. Any future UI
   * that edits an exercise's set count MUST update baseSets too, or the
   * next weekly advance will revert the edit. Optional + defaulting
   * readers → no schema bump.
   */
  baseSets?: number;
  /**
   * Build-time only (Lift21): the lift's place in the order its day gives
   * lifts up when the day is sized to its time. The lower, the longer it is
   * kept. `generateProgram` removes it before a plan leaves the builder, so
   * no stored plan holds one.
   */
  keepRank?: number;
  /**
   * Lift22: done as a superset with the lift after it, whose `instanceId`
   * this is. Written by a 30 or 45 minute plan (`planSupersets.ts`), and a
   * pair only while the two stand together. Absent on every other lift.
   */
  supersetWith?: string;
  /**
   * Load stored on entering an automatic deload week and restored
   * (max(live, stored)) on meso exit, then removed. Absent outside a
   * deload cycle.
   */
  preDeloadWeight?: number;
  /**
   * Rep target stored on entering an automatic deload week and restored
   * (max(live, stored)) on meso exit, then removed. Only the post-novice
   * deload recipe (backlog #8) cuts reps, but the stash is unconditional
   * so the restore can't depend on which recipe ran — a user who changes
   * their experience level mid-mesocycle must still get their reps back.
   */
  preDeloadReps?: number;
  /** Unit for `reps` / `repRangeMax`. Absent = repetitions. */
  repUnit?: RepUnit;
  /**
   * Per-exercise rest between sets in seconds, carried from
   * TemplateExercise.restSeconds. It stands in for the plan's suggestion by
   * role and reps (`restTime.ts`); a rest the person fixes in Workout
   * preferences wins over both. Absent on generated programmes.
   */
  restSeconds?: number;
  weight: number;
  progressionType: ProgressionType;
  // Exercise-specific progression
  lastSuccessfulWeight: number;
  lastAttemptedWeight: number;
  consecutiveFailures: number;
  /**
   * Times the lift has been lowered since its last success (`countMiss`),
   * back to 0 on a success. Nothing reads it, by design: the engine never
   * swaps a lift on its own (Lift4 (2)). It stays as the record of a lift's
   * stalls that a suggestion on one would need (Lift20).
   */
  plateauCount: number;
  performanceHistory: PerformanceRecord[];
  // Legacy compat
  lastPerformance: {
    sets: number;
    reps: number;
    weight: number;
    completed: boolean;
  } | null;
  /** Server-owned baseline so corrections replace one session's progression. */
  sessionProgression?: {
    id: string;
    baseline: Omit<ProgramExercise, "sessionProgression">;
  };
  /**
   * Optional free-text note surfaced in the UI. Currently used by
   * `applyInjuryFiltersToWorkouts` to say what a lift stands in for ("In
   * place of Barbell Squat, for your knee.") or that nothing does
   * ("Nothing here stands in for ..."). Carried from `TemplateExercise.notes` through
   * `templateExToProgEx` so the warning survives the template →
   * program-state conversion.
   */
  notes?: string;
  /**
   * True for assistance/isolation lifts (built via `makeAccessory`), false for
   * the day's main compounds (`makeExercise`). Used by the weekly-volume
   * balancer (D-LIFT-1 active) to know which sets it may nudge toward the
   * landmark — mains are the progression anchor and are never auto-adjusted.
   * Optional for back-compat: legacy programs (no flag) are simply not balanced
   * until their next regeneration.
   */
  isAccessory?: boolean;
  /**
   * Lift4 (7): the plan lowered this lift itself, after two sessions in a
   * row under its reps at the weight it asked for (`loweringOf` reads it).
   * Also Lift4 (11): the person eased back in after a break, in which case
   * it is marked shown from the start, since they chose it.
   */
  lowered?: LoweredBy;
  /**
   * Pgm7 A3: the plan stretched this lift's target past its range, because
   * the next weight is too big a step to take on its own (Lift4 (6)). Set by
   * the session where the target first climbs past the range's top at this
   * weight, for one line on the next session, whose finish drops it
   * (`stretchOf` reads it).
   */
  stretched?: StretchedBy;
  /**
   * H5: the last session was too hard for this bodyweight lift, or reached
   * the top of its range, so the next one offers the step below or above it
   * (`bodyweightSteps.ts`). That session's finish drops it.
   */
  stepOffer?: StepOffer;
  /**
   * Lift4 (11): the lift an equipment or injury swap put this one in place
   * of, so a save that lifts the limitation brings it back
   * (`restoreSwappedLifts`).
   */
  swappedFrom?: { exerciseId: string };
}

/** What the plan lowered a lift from, and the target it was missing. */
export interface LoweredBy {
  /** The exercise it lowered. A swap to another leaves this behind, and
   *  nothing reads it there (`loweringOf`). */
  exerciseId: string;
  /** The weight it came down from, which the lift climbs back to
   *  (`nextOnTheWayBack`); or a bodyweight lift's reps or hold, which climb back by the
   *  usual rules. */
  from: number;
  unit: "kg" | "reps" | "s";
  /** The reps, or a hold's seconds, two sessions in a row fell short of. */
  target: number;
  /** Set once the next session has shown the line ("Down from 100 kg: two
   *  sessions under 5 reps"), which it shows only then; set from the start
   *  when the person eased back in (`easeBackIn`), with no line to show. */
  shown?: true;
  /** Set while the lift is down for a rest, a marathon's or a break's, and
   *  for all of its climb back: `from` is the person's own weight for it the
   *  whole way (`restingFrom`), so days built again, a new focus or another
   *  lift in its place climb back to it too. Dropped with the first session
   *  after the rest, it left all of those at the lighter weight for good. */
  rested?: "race" | "break";
  /** Set once a session has lifted the slot since that rest: another rest
   *  then takes it down again (`easedBack`), where one not lifted since
   *  stays as it is. */
  lifted?: true;
  /** The weight it was at when a race brought it down, where it was already
   *  under `from` then, on its way back from two misses or a break. The way
   *  back closes by halves only this far, and the rest goes on a step a
   *  session as it was before the race (`nextOnTheWayBack`). */
  atRace?: number;
}

/** The plan's own lowering of this lift, if it was this lift's. */
export function loweringOf(
  exercise: Pick<ProgramExercise, "exerciseId" | "lowered">
): LoweredBy | undefined {
  return exercise.lowered?.exerciseId === exercise.exerciseId
    ? exercise.lowered
    : undefined;
}

/** A way back moved to another weight at its top, a new lift's or the same
 *  one's at new reps or on other plates, with the race's own part of it moved
 *  as far. The server's copy is in `functions/lib/loadKit.js`. */
export function loweredTo(lowering: LoweredBy, from: number): LoweredBy {
  const { atRace, ...rest } = lowering;
  return atRace === undefined || !(lowering.from > 0)
    ? { ...rest, from }
    : {
        ...rest,
        from,
        atRace:
          from === lowering.from ? atRace : (atRace * from) / lowering.from,
      };
}

/** The weight the race found a lift at that it has on its way back: where it
 *  was then, or the top of the way back where it was at that. */
export const weightAtRace = (lowering: Pick<LoweredBy, "from" | "atRace">) =>
  Math.min(lowering.from, lowering.atRace ?? lowering.from);

/** How far the plan stretched a lift's target, and why: the weight it
 *  climbs at, and the next one, too big a step to take on its own. The
 *  next session's line reads "Up to 19 reps on 10 kg: 12.5 kg is a big
 *  jump". */
export interface StretchedBy {
  /** The exercise it stretched. A swap to another leaves this behind, and
   *  nothing reads it there (`stretchOf`). */
  exerciseId: string;
  /** The weight the target climbs at. */
  weight: number;
  /** The next weight up, more than about 15% heavier (`automaticStepUp`). */
  next: number;
  /** The reps the target climbs to at `weight`: the same effort as the
   *  range's bottom at `next` (`stretchedRepCeiling`). */
  ceiling: number;
}

/** An offer to move a push-up or a pull-up a step down or up. */
export interface StepOffer {
  /** The exercise it was made for. A swap to another leaves this behind, and
   *  nothing reads it there (`stepOfferOf`). */
  exerciseId: string;
  way: "easier" | "harder";
}

/** The plan's own stretch of this lift's target, if it was this lift's. */
export function stretchOf(
  exercise: Pick<ProgramExercise, "exerciseId" | "stretched">
): StretchedBy | undefined {
  return exercise.stretched?.exerciseId === exercise.exerciseId
    ? exercise.stretched
    : undefined;
}

/* ================================
   WORKOUT DAY
================================ */

/** A session's place in the week's heavier and lighter days (backlog #3,
 *  N9; Lift4 (5) keeps them for intermediates, unlabelled). */
export type DayRole = "heavy" | "moderate" | "pump";

export interface WorkoutDay {
  /** Exact saved session for this completed programme day. */
  completedWorkoutId?: string;
  dayName: string;
  dayType: string;
  exercises: ProgramExercise[];
  completed: boolean;
  isCustom?: boolean;
  skipped?: boolean;
  /**
   * The session's day role, set when the plan is built (`withDayRoles`).
   * It stays with the session: the week's order carries over by moving
   * whole days (Lift4 (11)), so a role read from a day's position would
   * pass to another session, and a block's start or end, which shifts the
   * reps by role (`represcribeWorkouts`), would make a lighter session
   * heavy. Older plans have none until a block re-prescribes them.
   */
  dayRole?: DayRole;
  /** Where the day was in the plan's order before the week after a race
   *  moved it (`layAfterRace`), or Sunday's long run done on that week's
   *  Monday (`withLiftsAroundCarried`). The next rollover puts it back and
   *  drops this, so one race never leaves two leg days side by side for
   *  good. */
  placeBeforeRace?: number;
}

/* ================================
   SETTINGS
================================ */

export interface ProgramSettings {
  autoProgression: boolean;
  /**
   * Lift4 (6): "I have small plates", so a barbell, and the belt on a
   * bodyweight lift (Pgm8 L6), step 1.25 kg instead of 2.5 kg
   * (`loadSteps.ts`). Off until the person turns it on. It replaced
   * Microloading, whose retired `microloading` key the server deletes
   * (`RETIRED_PROGRAM_STATE_SUBKEYS` in functions/lib/programStateSanitizer.js).
   */
  smallPlates: boolean;
  /**
   * Lift18: the lifter's plates, rack and stacks are in lb, so loads round
   * to them (`loadSteps.ts`). The engine's copy of the profile's
   * `liftingWeightUnit`, which the screens read: the engine runs from a
   * ProgramState alone (the rollover, a corrected session, race week,
   * easing back in). Missing is kg; one control writes both, and useProgram
   * puts this right when it differs.
   */
  loadUnit?: LiftUnit;
}

/** A new plan's settings. */
export const DEFAULT_PROGRAM_SETTINGS: ProgramSettings = {
  autoProgression: true,
  smallPlates: false,
};

/* ================================
   WEEK SNAPSHOT (for history)
================================ */

export interface WeekSnapshot {
  weekNumber: number;
  workouts: WorkoutDay[];
  /** A lighter week, so the next can't be one too (Lift4 (9)). */
  lighter?: true;
  weekKey?: string;
  restedLifts?: number;
}

/**
 * A run week as it ended (engine audit, 30 November 2026, C6): the run days
 * the plan held for it and the ones marked done by hand, kept by the
 * rollover that replaces them with the next week's (`rollRunWeek`). The
 * weekly review counts last week on Monday, after the rollover, and read
 * the new week's run days for it: Sunday's "2 of 3 runs" became "2 runs",
 * and a run marked done by hand with no run behind it went uncounted.
 * `trainingWeek` reads a week's runs from here once it has rolled.
 */
export interface RunWeekSnapshot {
  /** The week's Monday, "yyyy-MM-dd". */
  weekKey: string;
  runDays: ScheduledRunDay[];
  /** The marks on the week's run days, by `runDay.id`. */
  manualCompletions?: Record<string, ManualCompletion>;
}

/** How many run weeks the plan keeps: the review's week and the one before
 *  it, which it counts beside it, and the four that "Plan for three?" reads
 *  (D3, `plannedDaysOffer.ts`). */
export const RUN_WEEKS_KEPT = 4;

/**
 * PROGRAM-DELOAD-01: pre-deload stash written by the server
 * `applyDeloadWeek` command and consumed (removed) by
 * `revertDeloadWeek`. Scoped to the lift week it was taken in
 * (`weekKey`, `reductionWeek.ts`): one from an earlier week is inert, and
 * `advanceWeek` drops it with the lift week it lightened.
 * Optional-with-default on ProgramState: no schema version bump (readers
 * tolerate absence).
 */
export interface DeloadSnapshot {
  /**
   * The plan's week number, on a snapshot of a plan with no week key or one
   * stored before snapshots carried their week. One with `weekKey` has none
   * since Compat1 (19 December 2026).
   */
  weekNumber?: number;
  /**
   * The lift week it was taken in (`deloadWeekKey`). Absent on a snapshot
   * taken before snapshots carried their week, which is read by
   * `weekNumber` until the next rollover drops it.
   */
  weekKey?: string;
  workouts: WorkoutDay[];
  /**
   * The pre-deload run week. Written unconditionally by `applyDeloadWeek`
   * since the deload grew a run half (#1930) — it is the only record of
   * what each day was, because the swap overwrites `templateId` as well as
   * `userOverride`.
   *
   * Optional because a snapshot taken before that shipped has no such
   * field, and the server's revert guards on `Array.isArray` for exactly
   * that reason. Undeclared here until 2026-08-11: the server wrote it and
   * the type did not admit it existed, so any client that wanted to read
   * it — such as the banner copy describing what the deload changed —
   * could not do so without a cast.
   */
  runDays?: ScheduledRunDay[];
  currentPhase: string;
  appliedAt: number;
}

/**
 * RUN-EASE-01: pre-ease stash written by the server `applyEaseWeek`
 * command and consumed (removed) by `revertEaseWeek`.
 *
 * Runs only — an easier week never touches the lift side, which is the
 * whole reason it is a separate stash from `DeloadSnapshot` rather than a
 * field on it.
 *
 * Week-scoped for a stronger reason than the deload's. `runDays` are
 * regenerated wholesale at every rollover, so an easier week already
 * expires by itself: next Monday the plan returns at full prescription.
 * Held to the run week it was taken in (`weekKey`), the snapshot retires
 * at exactly the moment the week it could restore stops existing — which
 * is also why there is no per-day `preEase…` field. That shape belongs to
 * `preDeloadWeight`, where lift weights DO carry forward and a cut has to
 * be explicitly given back.
 */
export interface EaseSnapshot {
  /** As `DeloadSnapshot.weekNumber`: only where there is no `weekKey`. */
  weekNumber?: number;
  /**
   * The run week it was taken in (`easeWeekKey`). Absent on a snapshot
   * taken before snapshots carried their week, which is read by
   * `weekNumber` until the next rollover drops it.
   */
  weekKey?: string;
  runDays: ScheduledRunDay[];
  appliedAt: number;
}

/* ================================
   PROGRAM STATE
================================ */

/* ================================
   SCHEDULE VERSION CONSTANTS
   ================================

   Bumped when the on-disk shape of weekSchedule or programState
   changes incompatibly. Read-side migrations (src/features/program/
   migrations.ts) gate on these values to populate missing fields
   without regenerating plans. */
/**
 * Rest-timer target for a user who has never set one, in seconds.
 *
 * Shared because the two ends disagreed: `WorkoutSession` fell back to 90
 * while the Settings select initialised its shown value to 120, so an
 * untouched profile READ "2:00" on the settings page and RESTED for 1:30 in
 * the session. Same shape as the protein figure HOME-TARGET-01 fixed — a
 * displayed default and a behavioural default drifting apart because each
 * was written where it was needed.
 *
 * 90 rather than 120 deliberately: it is what the timer has always actually
 * done, so this corrects the label rather than silently lengthening every
 * user's rest.
 */
export const DEFAULT_REST_SECONDS = 90;

export const CURRENT_WEEKSCHEDULE_VERSION = 1 as const;
// v3 (2026-08-04): one-time coverage backfill for plans generated before the
// lateral-raise and calf slots existed. Version-gated precisely so it runs
// ONCE — a user who deletes those slots afterwards keeps them deleted.
// v5: Lift4's one-time repairs — a load a swap carried onto a bodyweight
// lift (`repairSwappedBodyweightLoad`), and every miss count, kept under
// the old rule (`resetMissCount`). One-shot for the same reason.
// v6: Lift8 (1)'s one-time reorder, a Full Body day leading with the lift
// it is named for (`leadWithNamedLift`). One-shot, so a person's own order
// stands afterwards.
export const CURRENT_PROGRAM_SCHEMA_VERSION = 6 as const;

/* ================================
   SCHEDULED RUN
   ================================ */

/** Run-template categories the scheduler emits. Narrows the legacy
 *  `type: string` field to known values. Existing v1 docs from the
 *  scheduler have always used one of these; the union is purely a
 *  type-safety tightening, not a runtime change. */
export type RunPlannedType = "easy" | "tempo" | "intervals" | "long" | "race";

/**
 * Run types that impose HIGH glycogen demand (long / tempo / intervals /
 * race). Single source of truth shared by the run scheduler (clash flagging)
 * and the nutrition day-intensity classifier (HARD tier). `easy` is the only
 * non-hard planned type. Declared here (the shared types module) so neither
 * consumer re-derives the set and drifts. */
export const HARD_RUN_TYPES: ReadonlySet<string> = new Set([
  "long",
  "tempo",
  "intervals",
  "race",
]);

/** State machine for scheduled-run completion lifecycle.
 *
 *  Legal transitions (enforced by `transitionStatus`):
 *    planned → completed_exact | completed_modified | completed_late | skipped
 *    planned → race_no_show
 *    race_no_show → completed_exact | completed_modified | completed_late
 *      (PR-D: race_no_show is recoverable. The auto-transition that
 *      writes it is an inferred state — if the user later logs the
 *      race via reconciliation, the slot becomes completed_*.)
 *
 *  Disallowed (no silent reverts):
 *    completed_* → planned | skipped
 *    skipped → completed_* (without explicit reconciliation)
 *
 *  Note on "missing" statuses:
 *    "missed" is DERIVED at view time, not stored. PR-J Q1 + Q5
 *      refined: a runDay is missed when it has no claim in the
 *      computed claim map AND date < today − 7d (Q5 P83 derived
 *      `expired` threshold). See `scheduledRunCompletion.ts`.
 *    "moved" is METADATA (movedFromDate/movedToDate), not a status —
 *      a moved run stays `status: "planned"` on its new date.
 *    "freeform_extra" lives on the saved RUN DOCUMENT's planMetadata,
 *      not on ScheduledRunDay — extras aren't planned-day states. */
/** Active status union — the values writers produce going forward.
 *  PR-J Q4 P59 + Q8 P102: split from the legacy completed_* triple
 *  so the post-PR-J writer surface (which produces only these
 *  values) is type-distinct from the legacy values still readable
 *  on past runDays. */
export type ScheduledRunStatus = "planned" | "skipped" | "race_no_show";

/** Legacy status union — values that exist on past runDays but
 *  will never be written by post-PR-J code. PR-J Q1 P8 commits to
 *  keeping them readable forever; the derivation's
 *  `isLegacyCompleted` branch (Q2 P27) treats any of these as
 *  "completion holds." A migration write to drop them would lose
 *  the original recorded state with no upside — the field stays
 *  as-is on existing docs. */
export type LegacyScheduledRunStatus =
  "completed_exact" | "completed_modified" | "completed_late";
// PR-D: `race_completed_unlinked` dropped from the enum. Defined
// pre-PR-D but never written by any code path — paper status with
// dead UI branches across DayPeekCard, DayActionSheet,
// ProgrammeRunSection, and trainingResolver. The reconciliation
// flow in RunSummary writes completed_exact directly via
// completeRunDay; the unlinked intermediate state was never
// necessary.

export interface ScheduledRunDay {
  /** Stable scheduled-run identity. Generated by `generateScheduledRunId`
   *  during plan creation; preserved across moves (date changes,
   *  `id` does not). Used as the `?scheduledRunId=...` URL param so
   *  RunSummary can complete the exact instance.
   *
   *  Optional in v1 type so legacy docs read without TS errors;
   *  `migrateProgramState` backfills lazily on first read. */
  id?: string;

  /** Week key (local-date "YYYY-MM-DD"): the week's FIRST day under
   *  `WEEK_STARTS_ON`, which is Monday. Used for week-bucket queries and
   *  adherence calculations. Optional in v1 type; backfilled by
   *  migration, and pre-v4 Sunday keys are re-anchored on read — see
   *  `programSchemaVersion` below. */
  weekKey?: string;

  /** Calendar date the run is scheduled for (local "YYYY-MM-DD").
   *  Optional in v1 type; backfilled by migration. */
  date?: string;

  /** 0=Sun..6=Sat. Derived from `date` post-migration; present in
   *  legacy docs as the only date-shaped field. */
  dayIndex: number;

  /** Run template ID (from `RUN_TEMPLATES`). */
  templateId: string;

  /** Legacy free-text label of the run type. Pre-v7 the field was
   *  `type: string`; v7 narrows the values to `RunPlannedType` for
   *  type safety. Existing data uses the same strings. */
  type: RunPlannedType | string;

  /** Legacy completion boolean. Preserved for back-compat during
   *  migration. New code should read `status` instead — the
   *  migration sets `status = "completed_exact"` when this is true. */
  completed?: boolean;

  /** User override template ID. Pre-v7 was the only way to swap a
   *  scheduled run's template at runtime. Still a string (verified
   *  at `runPlanMetadata.ts:490` — must not become boolean). */
  userOverride?: string;

  /** Explains a shorter generated prescription selected for saved availability. */
  timeLimit?: { minutes: number; originalTemplateId: string };
  /** A run the plan held short of its own session, which it names: to a
   *  running starting point confirmed on `confirmedAt` ("experience",
   *  "longest", "weekly", "review"), or (Eng1 call 13) a long run with no
   *  starting point held to the runs done before its week ("runs"), whose
   *  `confirmedAt` is the day those runs were read. "timed" (C1): a long
   *  run by time, of a person whose pace isn't known yet. "build" (A3): a
   *  new runner's long run in the week back from a break, which starts from
   *  the longest run of the month, `minutes`; the run is the plan's own.
   *  "trial" (B2): an easy run in place of a time trial, for someone still
   *  building, who may choose to run it. "trialOffer" (B7): the same in a
   *  Keep fit plan, whose trials after the first are the runner's to take,
   *  whoever they are. */
  trainingBasis?: {
    originalTemplateId: string;
    confirmedAt: string;
    reason:
      | "experience"
      | "longest"
      | "weekly"
      | "review"
      | "runs"
      | "timed"
      | "build"
      | "trial"
      | "trialOffer";
    minutes?: number;
  };

  /** Authoritative status enum (v7+). Optional in v1 type because
   *  legacy docs lack the field; migration backfills based on
   *  `completed`. New code (planBuilder, runScheduler) always sets
   *  it.
   *
   *  PR-J Q8 P102: accepts both the active union (what writers
   *  produce going forward) and the legacy union (preserved on
   *  past docs). Readers narrow via `isLegacyCompleted` from
   *  `scheduledRunStatus.ts` per Q2 P27's derivation formula. */
  status?: ScheduledRunStatus | LegacyScheduledRunStatus;

  /** Why a `skipped` run is off the week, when the person said so for the
   *  week and not for the day (D1): "crowded", the runs they took out of a
   *  crowded week. Such a run is "Not this week", never one they missed: it
   *  leaves the week's planned count (`trainingWeek`) and the Monday check
   *  (`functions/lib/fellBehindWeek.js`). Goes when the run is put back.
   *  Read it through `isNotThisWeek`. */
  skipReason?: "crowded";

  // PR-J Q1 P9: `linkedRunId` removed. The "navigation hook from
  // completed runDay → saved run" the field was reserved for is
  // deferred until needed; the link is recomputable at click time
  // from (runDay.date, runDay.templateId) → saved-run lookup.
  // Existing docs may carry the field; the type widening allows
  // extra unread properties, so no runtime cleanup is needed.

  /** Original scheduled date before user moved this instance. The
   *  `id` is preserved across moves; `date` + `dayIndex` update.
   *  Both `movedFromDate` and `movedToDate` are optional and set
   *  only when the user explicitly reschedules within a week. */
  movedFromDate?: string;
  movedToDate?: string;

  /** D4: Sunday's long run, done on the Monday after instead
   *  (`carriedRun.ts`). A run sits on the day the plan holds it on, so it is
   *  planned and done in Monday's week, and last week no longer planned it.
   *  Until the rollover its `weekKey` is still the week it came from. */
  carried?: {
    /** The day it was on, "yyyy-MM-dd": Sunday. */
    from: string;
    /** Monday's own run, which came out for it and goes back with Undo.
     *  Absent when Monday had none, or the week isn't built yet. */
    inPlaceOf?: ScheduledRunDay;
    /** Last week's fell-behind flag as it stood before the run left that
     *  week, for Undo. */
    flag?: ProgramState["pendingFellBehindPrompt"];
    /** The runs of Monday's week made lighter for it, as they were, for
     *  Undo (`lighterAfterCarry`). */
    lighter?: ScheduledRunDay[];
  };

  /** Run9 phase-3 (Slice C): true when a HARD run (long / tempo / intervals /
   *  race) had to be placed on a "both" day (lift + run on the same day)
   *  because no run-only slot was available — the 6-day-lifter clash the
   *  scheduler must FLAG rather than silently drop (R3-placement). The run is
   *  still placed; the UI surfaces a "shares a day with lifting" note so the
   *  user can move a lift if they want. Easy runs on both-days are NOT flagged
   *  (low stress). Set by generateRacePlanV2. */
  clashesWithLift?: boolean;
}

/**
 * Run24 (1), (2) and (8): what a race block's sizes are read from, worked
 * out when the block is made and kept on its plan, so every rebuild of a
 * week reads the same whichever runs it was given, or none
 * (`generateRacePlanV2`). Read again from each rollover's runs, a failed
 * read or a few seconds' drift in the month's pace moved the long run a
 * rung, and a race in the month lifted a marathon's ceiling until it left
 * the window. The block's shorter base (`RunPlan.shortBase`) is decided
 * and kept the same way, beside these, and carried by the same rebuilds.
 */
export interface RaceBlockInputs {
  /** The starting point the pace was read with
   *  (`raceBlockStartingPoint`), null with none: a new one, the runner
   *  telling the plan how they run now, reads the pace again. */
  startingPoint: string | null;
  /** The pace of the recent runs when they were read, seconds a km: what
   *  the block's distances are sized at without a confirmed benchmark.
   *  Null while none has been read: the template minutes size the block,
   *  and the first rebuild that reads a pace keeps it. */
  runsPaceSPerKm: number | null;
  /** The longest long run the block has held so far, km: a marathon's
   *  ceiling never comes under it. */
  heldLongKm: number;
  /** Run26 (2): the longest long run in time on feet the block has held,
   *  minutes, in a plan in time: its peak never comes under it when a pace
   *  confirmed mid-block sizes the block shorter. Absent elsewhere. */
  heldLongMinutes?: number;
  /** A beginner's block: the first week that may hold quality, a week key,
   *  once the runs have shown it (`beginnerQualityWeek`). */
  qualityFrom?: string;
  /** Eng1 call 14: where a new runner's run-walk ladder stands, moved on
   *  the weeks they do (`advanceRunWalk`). Absent for anyone else. */
  runWalk?: RunWalkProgress;
  /** B4: a block under its distance's minimum weeks whose runner was already
   *  running what the full-length plan would have reached
   *  (`readyForShortRunway`): it keeps the ordinary rules. Kept once true, so
   *  a week skipped later takes nothing out. Absent otherwise. */
  readyShort?: true;
}

/**
 * Eng1 call 14 (owner, 28 November 2026; Run20 (5) changed): a new
 * runner's run-walk ladder moves on done weeks in every plan, as the
 * starter goal's does (`nextStarterStage`): two running days at a stage
 * move it on, a week short of them repeats it, and the week that makes
 * three in a row with no run steps it back two. Kept on the plan
 * (`RaceBlockInputs.runWalk`, `RunPlan.runWalk` for a plan with no race
 * date), as the day the first weeks end, which a repeated week moves a week
 * later and a step back three.
 */
export interface RunWalkProgress {
  /** The day the run-walk weeks end, as the weeks done have moved it: the
   *  first weeks' `newRunnerUntil`. Never before the calendar's. */
  until: string;
  /** The first week at the stage the ladder stands at, a week key: its
   *  running days count towards it while it repeats. */
  stageStartedWeek: string;
  /** The first week not yet weighed, a week key: the weeks before it are. */
  weighedTo: string;
  /** E2: the week the runner asked to do again, a week key: the week after
   *  it holds the ladder's stage, or the build's minutes, and starts its
   *  count afresh. Gone once it has. */
  repeatWeek?: string;
  /** E2: the stage a break stepped the ladder back from, 1 to its last,
   *  until a run is done (`leftOffAfterWeek`). */
  leftOff?: number;
  /** A3: the day the build after the run-walk weeks counts from, where the
   *  runs done have moved it past `until` (`newRunnerBuildFrom`). */
  buildFrom?: string;
}

/** The goals a plan with no race date can have (Run24 (3)); its specs and
 *  words are `rollingPlan.ts`'s. */
export type RollingGoal = "build_5k" | "build_10k" | "faster_5k" | "keep_fit";

/** A runner's return from a break, as their runs show it on a day. Kept on
 *  the plan its week was built for (`RunPlan.comingBack`) until the person
 *  is back at the plan's own week: the runs read are the latest 20, which a
 *  runner on six a week fills before a long return is over. */
export interface ComingBack {
  /** The last day run before the break, "YYYY-MM-DD". */
  lastRun: string;
  /** The day of the first run after it, or the day asked about while they
   *  are still away: the plan reads them as coming back that day. */
  back: string;
  /** The days off the return climbs back from: the break's own, and where
   *  it came before an earlier return was over, what was left of that. */
  daysOff: number;
  /** What was left of an earlier return when this break began, in days. */
  left?: number;
  /** They had not run again when this was read, so `back` is not yet the
   *  day of a run. */
  isAway?: true;
  before: RunningBefore;
  /** D1: the only runs planned in the gap are ones the person took out of a
   *  crowded week. The week is laid the same and nothing calls it a week
   *  back: they were never away (`returnSpokenOf`). */
  crowdedOut?: true;
  /** B7: this week of the return is the plan's own week, no shorter for the
   *  break: Keep fit is held near the person's start, and was back there a
   *  fortnight before the return's own weeks ended. Nothing then calls it
   *  shorter or building back up (`returnSpokenOf`). */
  planWeek?: true;
  /** D2: the day the person said something hurt or they were ill, where the
   *  return is from that (`comingBackFromPause`). Easy running since then
   *  shows no gap, and holds no harder session. */
  pausedFrom?: string;
  /** D2: the longest run of a pause that ended on the run and walk ladder,
   *  or was a week or more of easy running. The long run climbs from it:
   *  `before` is from before the pause. */
  climbsFrom?: { km: number; minutes: number };
  /** D2: the day of the longest run before the pause. The climb from
   *  `climbsFrom` may take the longer step within a month of it. */
  longestOn?: string;
  /** D2: the pause held any of the easy weeks after a marathon or longer,
   *  which hold the runs short themselves. The long run climbs as after the
   *  same days ill, not a rung a week from `climbsFrom`. */
  asAfterDaysOff?: true;
  /** D2: the runs were off right up to `back`, or a week or more of short
   *  ones: the first seven days are easy, and the first long run is short and
   *  five days away or more (`returnWeek.ts`). */
  startsLow?: true;
  /** D2: from something that hurt: no strides until a harder session is due,
   *  a flat one first, and hills weeks after it (`returnWeek.ts`). */
  fromPain?: true;
  /** D2: off the run and walk ladder: for this many weeks no two easy runs
   *  are on days side by side, and then a day comes back each week. */
  alternateWeeks?: number;
  /** D2: the weeks ahead of a paused plan, laid as if it were better on
   *  `back`, a day still to come. A preview's, never stored. */
  expected?: true;
}

/** A planned run marked done by hand, with no saved run behind it. */
export interface DoneRun {
  date: string;
  templateId: string;
}

/**
 *   - `sore`     something hurts and easy running is fine: easy runs only,
 *                and a shorter long run;
 *   - `stopped`  it hurts to run: the runs are off;
 *   - `ill`      an illness that reaches the whole body: the runs are off;
 *   - `cold`     a cold and nothing more: easy runs at half the length;
 *   - `ladder`   back after a bone injury someone is looking after: run and
 *                walk on alternate days, the starter goal's stages.
 */
export type RunPauseKind = "sore" | "stopped" | "ill" | "cold" | "ladder";

interface WeekBeforePause {
  runDays: ScheduledRunDay[];
  runPlan: RunPlan;
  easeSnapshot?: ProgramState["easeSnapshot"];
  /** The runs of a lighter week's own undo. */
  deloadRunDays?: ScheduledRunDay[];
}

export interface RunPause {
  kind: RunPauseKind;
  /** The day it was said, "YYYY-MM-DD". */
  since: string;
  /** The day the first was said, where this one took another's place with no
   *  "Better" between: no run since then was a hard one. */
  from?: string;
  /** The Monday of the week it was last asked about. */
  askedWeek: string;
  /** `sore`: the long run the plan gave last, its minutes at the person's
   *  own pace: none is longer than it until it is better. */
  long?: { km?: number; minutes?: number };
  /** `sore`: the most minutes its weeks hold, and the most one of their runs
   *  is: what they were running when it was said (`runningHeldAt`). */
  most?: { week: number; run: number };
  /** `sore` or `stopped`: whether someone is looking after a bone injury, once
   *  asked. */
  bone?: boolean;
  /** The day the runs came off, where they were off before what stands now:
   *  the weeks from then planned none (`runsOffInWeek`). */
  offFrom?: string;
  /** `ladder`: the stage, and the week it began. */
  stage?: number;
  stageStartedWeek?: string;
  /** The week as it stood when the first was said, until that week is built
   *  again: said by mistake and taken back the same day, it is put back
   *  (`takenBack`, `runPauseChange.ts`). */
  undo?: WeekBeforePause;
  /** `ladder`: what they were running before the runs came off, which the
   *  plan climbs back to after the last stage. The runs read by then are the
   *  ladder's own. */
  before?: RunningBefore;
}

export interface RunPlan {
  /** `starter`: Run9's starter goal, 30 minutes without stopping, a week
   *  at each stage (`starterPlan.ts`). A stored "structured" plan (retired,
   *  App1 Q25) is dropped as it is read (`migrateProgramState`). */
  mode: "race_prep" | "starter" | "rolling";
  /** `rolling` (Run24 (3), deep dive D7): a plan with no race date, on a
   *  four-week cycle that climbs to its goal's horizon and holds there
   *  (`generateRollingPlan`). Its goal, and its week, `currentWeek` from
   *  0. The profile stays on free running (no race goal, no starter
   *  goal); the plan is the programme's alone (`rollingGoalOf`). */
  rollingGoal?: RollingGoal;
  /** A rolling plan's week: the Monday key of the week `currentWeek` is
   *  for, which the rollover moves on from when the week holds no run. */
  rollingWeekKey?: string;
  /** A starter plan's stage, 1 to 9: the session every run in its week
   *  takes. It moves on only once its week was done. */
  stage?: number;
  /** A starter plan's week: the Monday key of the week `stage` is for,
   *  which the next rollover weighs. */
  stageWeekKey?: string;
  /** First week at this starter stage, retained while it repeats. Legacy
   * plans begin counting at their existing stageWeekKey, never signup age. */
  stageStartedWeek?: string;
  /** A starter plan's `RunWalkProgress.repeatWeek` (E2). Kept through the
   *  week it repeated in, which says so. */
  repeatWeek?: string;
  /** A starter plan's `RunWalkProgress.leftOff` (E2). */
  leftOff?: number;
  /** Calendar anchor for an intentionally empty race-training week. */
  emptyRunWeekKey?: string;
  /** Eng1 call 14: a plan with no race date's run-walk ladder, as a race
   *  block keeps it (`RaceBlockInputs.runWalk`). */
  runWalk?: RunWalkProgress;
  /** Run24 (8): a plan with no race date whose quality waits for a
   *  40-minute run (`rollingQualityWaits`): the first week it may hold
   *  tempo or intervals, a week key, once the runs have shown it, as a race
   *  block keeps it (`RaceBlockInputs.qualityFrom`). Absent elsewhere. */
  qualityFrom?: string;
  /** C1: the pace of the recent runs a plan with no race date was last
   *  sized at, seconds a km, as a race block keeps its own
   *  (`RaceBlockInputs.runsPaceSPerKm`): what a long run's card times it at
   *  without a confirmed benchmark (`longRunPaceSPerKm`). Kept when a read
   *  fails. Absent until runs give one. */
  runsPaceSPerKm?: number;
  raceGoal?: {
    distance: string;
    targetDate: string;
    eventName?: string;
    /** Run26 (2): the race's total climb, metres (`isTrailRace`). */
    climbM?: number;
  };
  totalWeeks?: number;
  currentWeek?: number;
  /** P2-1: true when totalWeeks fell below the ideal for the race
   *  distance (5k=4, 10k=6, half=8, marathon=12). Race-prep users
   *  with a tight target date see a "compressed plan" banner in
   *  Programme so they understand the plan dropped intervals or
   *  trimmed long-run progression. Source: generateRacePlanV2's
   *  `compressed` output. */
  compressed?: boolean;
  /** Run9 phase-3 (Slice B): true when weeks-remaining fell BELOW the
   *  taper-safe floor (= taperWeeks + 1 per distance: 5k=2, 10k=2, half=3,
   *  marathon=4). At/above the floor a tight plan still `compressed`s to keep
   *  the date; below it, compressing is no longer safe, so the generator
   *  emits a "finish-safely" plan — all easy, no quality, the long run capped
   *  at baseLongKm (no week-over-week jumps) — and the UI NAMES the risk
   *  instead of silently shortening. `belowFloor` implies `compressed`.
   *  Source: generateRacePlanV2's `belowFloor` output. */
  belowFloor?: boolean;
  /** Run24 (11): the longest long run the plan builds to from the week it
   *  was built for, in km, by what the plan put on each long run's day
   *  before fitting it to the running done (`plannedLongRunKm`). The weekly
   *  race check holds the runner's reach to it where it is under half the
   *  race, as a plan at the long run's time ceiling or a short block peaks.
   *  Written whenever a race plan's week is built; absent on a record built
   *  before the plan carried it, until its next build. */
  peakLongRunKm?: number;
  /** PR-D / PR-E: post-race recovery phase. Entered automatically
   *  when the race-day runDay transitions to completed_* (per
   *  `completeRunDay`). All template generation during this phase
   *  emits `easy_30` regardless of weekly position. Exits when
   *  `today >= recoveryEndDate` (via the post-race card's "what's
   *  next?" prompt, PR-C variant 3) or via the user's explicit
   *  "Skip recovery early" affordance. */
  phase?: "recovery";
  /** Local YYYY-MM-DD string. Computed at recovery-phase entry as
   *  `raceGoal.targetDate + recoveryWeeksForDistance × 7d`. Read
   *  by the card to display "N days left" and by the load effect
   *  to detect phase-end. */
  recoveryEndDate?: string;
  /** Eng3 call 3 (L1): on a plan with no race date chosen during a race's
   *  recovery, the race that recovery follows, which grades its weeks
   *  (`scheduleRecoveryWeekV2`). Kept apart from `raceGoal`, which every
   *  reader takes for the plan's own race goal. Present until the goal's
   *  first week is built, at its opening (`rollingAfterRecovery.ts`). On a
   *  race plan, the marathon or ultra run before it, whose next two weeks
   *  stay easy and whose next one or two step back up (`raceBehindPlan`),
   *  for as long as the plan lasts. Only one the app holds as run
   *  (`raceVerdict`). */
  recoveryRace?: { distance: string; targetDate: string };
  /** PR-J Q2 P28: race-day runDay IDs that have already triggered
   *  the recovery-entry effect. Prevents the effect from re-firing
   *  on the same race after exit (P14 → P28 refinement). Supports
   *  multi-race plans (Round 3 stress #52) by tracking per-race
   *  entry rather than a single boolean. */
  completedRaces?: string[];
  /** The week key of a lead-in week: a plan made from a Thursday on has
   *  its first week from the Monday after, and the days left before it hold
   *  easy runs only (`startsPartway`). Set while that week lasts; the
   *  rollover into the plan's first week drops it, and that week is
   *  `currentWeek` 0. */
  leadInWeek?: string;
  /** A race plan's block inputs (`RaceBlockInputs`), carried with
   *  `totalWeeks` into every rebuild of its weeks. Absent on a plan made
   *  before they were kept: it reads them from the runs it is given, and
   *  keeps them from the first rebuild that reads runs. */
  blockInputs?: RaceBlockInputs;
  /** Run24 (2), deep dive D3: the plan was made for a regular runner whose
   *  own week was above the plan's base, so its base is a shorter share of
   *  the weeks before the taper (`SHORT_BASE_SHARE`). Decided when the block
   *  is made (`generateRacePlanV2`'s `shortBase`) and carried by every
   *  rebuild of the same block, so its phases stay put as the runner's
   *  starting point and runs change. Absent: the plan's base is
   *  `BASE_SHARE`, as every plan without it reads. */
  shortBase?: boolean;
  /** A1, A2: the return from a break the plan's weeks were last built for
   *  (`comingBackOn`): what a week already built when the runs come to show
   *  one, or a longer one, is built again by (`rebuiltOnReturn`), and what
   *  the weeks after it climb back by (`returnWeek.ts`). Absent for anyone
   *  who hasn't been away. */
  comingBack?: ComingBack;
  /** The runs of the last weeks marked done by hand (`doneByHand`), which a
   *  return from a break counts as run: `runWeekHistory` keeps four weeks,
   *  and a break is read over more. Absent for anyone who saves every run. */
  doneByHand?: DoneRun[];
  /** D2: running is eased or off because the person said something hurts or
   *  they're ill (Train's Adjust this week), until they say it is better.
   *  A health detail: written only for an account that has agreed to them
   *  being stored (`runPause.ts`, docs/data-model.md), and taken off by
   *  "Better". The starting point and the block's inputs stay as they
   *  were. */
  pause?: RunPause;
  /** The day a race plan was made, "YYYY-MM-DD", carried by every rebuild
   *  of it and by a race moved to another date (`continuingRacePlan`). The
   *  weeks cannot say it: a moved race keeps their number and counts them
   *  back from its new date. Read by `racePlanAccess.ts`, which asks
   *  whether the runner trained on this plan with Pro. */
  startedOn?: string;
}

/* ================================
   STATUS TRANSITION VALIDATOR
   ================================

   Pure boolean function — call before every status write to gate
   illegal transitions. Use case: RunSummary.completeRunDay validates
   `transitionStatus(current, "completed_exact")` before writing. */

/** Status union accepted by `transitionStatus` and `LEGAL_TRANSITIONS`
 *  keys + values. PR-J Q8 P104: the function consumes both unions so
 *  callers don't need to narrow at the boundary; legacy values are
 *  hard-terminal (no outgoing transitions) per the existing semantics. */
type AnyScheduledRunStatus = ScheduledRunStatus | LegacyScheduledRunStatus;

const LEGAL_TRANSITIONS: Record<
  AnyScheduledRunStatus,
  AnyScheduledRunStatus[]
> = {
  // PR-J Q2 chunk B2: completeRunDay deleted, so planned no longer
  // transitions to completed_* via the writer (completion is now
  // derived per Q1 P27). Legacy completed_* values remain in the
  // table as terminal so existing data type-checks; new writers
  // can only produce active-union values.
  planned: ["skipped", "race_no_show"],
  // PR-D: race_no_show is recoverable.
  // PR-J Q2 P15: race_no_show → planned is the reversal path when
  // a matching saved run lands post-no-show. The race-no-show
  // effect performs this transition automatically (chunk B4).
  race_no_show: ["planned"],
  // PR-J Q1 P7: skipped is reversible — a user who manual-completes
  // a skipped slot follows the two-step transition
  // skipped → planned → manualCompletions[id] (Q2 P20).
  skipped: ["planned"],
  // Hard terminal — legacy values stay terminal forever.
  completed_exact: [],
  completed_modified: [],
  completed_late: [],
};

/** Returns true iff `to` is a legal transition from `from`.
 *  Callers should throw on `false` rather than silently no-op so
 *  illegal writes surface in dev rather than corrupt data in prod.
 *
 *  PR-J Q8 P104: accepts the union so callers like
 *  `getScheduledRunStatus` (which may return a legacy value) can
 *  pass through without narrowing. Legacy values are terminal in
 *  the table → false for any outgoing transition. */
export function transitionStatus(
  from: AnyScheduledRunStatus,
  to: AnyScheduledRunStatus
): boolean {
  return LEGAL_TRANSITIONS[from]?.includes(to) ?? false;
}

/** PR-J Q2 P11: explicit user intent to mark a runDay slot complete
 *  without a real saved run. Distinct from the legacy `completed: true`
 *  boolean (which migrated to `status: "completed_exact"`) — this map
 *  records the INTENT, the derivation produces the visible ✅. Stored
 *  on `programState` rather than on the runDay so plan-regenerate
 *  cleanup (P19) can drop orphan keys in a single pass. */
export interface ManualCompletion {
  completedAt: { seconds: number; nanoseconds: number } | Date | number;
  /** Eng2 call 2: the saved run the person counted for this planned run,
   *  from earlier in its week ("Count Monday's run for this"). The claim
   *  map gives the planned run that run (`computeClaims`), and the week
   *  counts it once. Absent for a plain Mark as done. */
  savedRunId?: string;
  /** "Did you run all of it?", asked as a run-walk or non-stop session is
   *  marked done: the run-walk ladder counts a mark with "all"
   *  (`countsForLadder`). Absent for every other session, and on a mark
   *  that counts a saved run, which carries its own answer. */
  ranAll?: RanAll;
}

/** What Mark as done says besides that the run was done: the saved run it
 *  counts, or the answer to "Did you run all of it?". One or the other. */
export type ManualMark =
  | { savedRunId: string; ranAll?: undefined }
  | { ranAll: RanAll; savedRunId?: undefined };

/**
 * How hard a training block asks the user to go (Blk2).
 *
 * The second of the block's two axes, and the reason `BlockPreset` was
 * retired. The old five presets mixed three training STIMULI (strength /
 * muscle / hybrid) with two adherence POSTURES (consistency reset / return
 * to training) — one list, two questions — which is exactly why
 * `presetProgrammeGoal` had to return `null` twice. `PrimaryGoal` has
 * values on the first axis only. Splitting them means a returning strength
 * lifter can finally say "get stronger, easing back in" instead of picking
 * which half of their situation to describe.
 */
export type BlockPace = "full" | "lighter" | "easing";

export type BlockDurationWeeks = 4 | 8 | 12;

/**
 * The training block that owns the lift prescription right now (Blk2).
 *
 * Lives on `programState` rather than in `users/{uid}/trainingBlocks`, which
 * is what makes start and release atomic — block, focus and workouts are one
 * document, so Firestore's own single-document guarantee replaces a
 * transaction and overlap becomes structurally impossible. The subcollection
 * stays as the ARCHIVE of finished blocks.
 *
 * Absent means no block, which is exactly today's behaviour — the reason
 * this needs no schema-version bump.
 */
export interface ActiveTrainingBlock {
  /** Archive doc id, `${startDate}-${createdAt}`. */
  id: string;
  /**
   * Whether this block owns the prescription. False for a legacy block
   * adopted at deploy: it was created as a narrative wrapper, never
   * represcribed anything, and must not have a prescription applied or
   * released retroactively.
   */
  owned: boolean;
  focus: PrimaryGoal;
  pace: BlockPace;
  durationWeeks: BlockDurationWeeks;
  /** Local YYYY-MM-DD. Block weeks are counted from here. */
  startDate: string;
  /**
   * The standing focus to restore at release, captured from the profile at
   * start. This one scalar is the entire inverse of the block — see
   * `represcribe.ts` on why there is no per-slot snapshot.
   */
  goalBefore: PrimaryGoal;
  /**
   * Lifts a week this block asks for. Display and the review denominator
   * only — NEVER mirrored to `profile.weeklyWorkoutsTarget`, which feeds
   * `expectedDayCount` and would silently send the user's next unrelated
   * settings save down the REBUILD branch with `liftDaysChanged` false, so
   * the loss-disclosing confirm never fires.
   */
  weeklyLiftTarget: number;
  anchorExerciseIds: string[];
  why: string;
  createdAt: number;
  /**
   * Embedded discriminator, not a document version — the one-version-per
   * -document rule is untouched. An unrecognised value reads as
   * `owned: false` so an unknown shape can never drive a prescription.
   */
  schemaVersion: 1;
}

export interface ProgramState {
  currentPhase: string;
  weekNumber: number;
  splitType: SplitType;
  workouts: WorkoutDay[];
  /**
   * When the plan was last written. An operations timestamp: nothing
   * decides anything from it, and it stays for saying when a plan last
   * changed (App1 Q24).
   */
  updatedAt: number;
  settings?: ProgramSettings;
  weekHistory?: WeekSnapshot[];
  /** The last run weeks as they ended, newest last (`RunWeekSnapshot`). */
  runWeekHistory?: RunWeekSnapshot[];
  runDays?: ScheduledRunDay[];
  runPlan?: RunPlan;
  nextWorkoutOverride?: number;
  /** PR-J Q2 P11: manualCompletions map keyed by `runDay.id`.
   *  Optional + sparse — only contains entries for slots the user
   *  has explicitly marked complete via DayActionSheet → "Mark
   *  complete (manual)". The derivation (Q2 P27) ORs this map's
   *  presence against saved-run matching + legacy status to surface
   *  the slot's ✅ state. Cleanup sweep on auto-rollover + plan
   *  regenerate (P19) drops orphan keys.
   *
   *  Optional in v2 type so existing v2 docs without the map field
   *  read cleanly via TS (treated as empty map by readers).
   *  `migrateProgramState` doesn't backfill — empty is correct. */
  manualCompletions?: Record<string, ManualCompletion>;
  /**
   * PR-L L4: server-set flag indicating the user fell behind on
   * their weekly run target the prior week (<50% of prescribed runs
   * with real saved-run matches). Written by `weeklyFellBehindCheck`
   * (05:00 on the person's own Monday). Read by the client on app open; rendered as
   * the adaptive-plan bottom sheet (shift / compress / skip per Q24).
   * Cleared by any of the three user choices.
   *
   * Optional — only present when the user fell behind a given week.
   */
  pendingFellBehindPrompt?: {
    /** YYYY-MM-DD first day of the week the user fell behind on —
     *  a MONDAY, matching the app's week anchor (`WEEK_STARTS_ON`).
     *  Server-written by `weeklyFellBehindCheck`, which buckets the
     *  person's own prior week Mon..Sun; this field is display/idempotency data,
     *  never re-derived here. */
    weekKey: string;
    /** Ratio of real runs / weekly target. e.g. 0.25 = 1/4. */
    completedRatio: number;
    realRunCount: number;
    weeklyTarget: number;
  };

  /**
   * The race the person said they will run easy (D3, `easyRace.ts`), by its
   * date. It says nothing once the race moves or another one is set, so
   * nothing has to clear it. The owner's app alone writes it.
   */
  easyRaceOn?: string;
  /**
   * D2: the stretches the plan itself held no runs, oldest first, so their
   * weeks are not read as missed once the runs are back (`runsOffInWeek`). `until` is
   * the day they came back, or the day something else was said. `lifts` says the
   * lifts waited with them, which only an illness makes them do. Written by
   * `runPauseChange.ts`, and by whatever ends a plan with a pause on it
   * (`keepingOffRecord`; functions/lib/runsOff.js).
   */
  runsOff?: { from: string; until: string; lifts?: true }[];
  /**
   * The run weekdays of the weeks gone by that the plan gave no run on,
   * "YYYY-MM-DD", oldest first: rest days, whatever the layout says. The
   * streak's (`restDays.ts`), and kept as far back as it reads. Written by
   * the rollover (`restedRunDaysAfter`).
   */
  restedRunDays?: string[];
  /**
   * Lifting goal declared at onboarding. Added in W1a so the procedural
   * engine can scale rep ranges to the user's actual request on regen,
   * and so Train can name the focus (its week row, in Settings' words).
   * Optional for backward compatibility with pre-W1a docs —
   * `normalizeProgramState` backfills from `UserProfile.primaryGoal` at
   * read time; UI reads a still-missing one as the general focus.
   */
  primaryGoal?: PrimaryGoal;
  /**
   * The session length, in minutes, the plan's sets were fitted to (Lift4
   * (5)): 30, 45, 60 or 75 for "75+". A plan built for 30 minutes also rests
   * less (`suggestedRestSeconds`). Absent on a plan built before plans were
   * fitted to time; for those, Start still trims to the person's usual time.
   */
  sessionMinutes?: number;

  /**
   * Schema version for the `programState` doc shape. Read-side
   * migrations gate on this — when `< CURRENT_PROGRAM_SCHEMA_VERSION`,
   * `migrateProgramState()` repairs the shape in place (adds
   * id/date/weekKey/status to existing runDays without regenerating
   * the plan). Missing in legacy docs is treated as v1.
   *
   * Bump pattern: increment when adding new required fields that
   * existing data lacks, or when the MEANING of a stored value
   * changes. v2 added the run-identity tuple (id/date/weekKey/status)
   * to ScheduledRunDay. v4 is a meaning change rather than a shape
   * one: `WEEK_STARTS_ON` moved to Monday, so every stored week key
   * written under the Sunday anchor is re-anchored once on read. v5
   * repairs, once, a load a swap carried onto a bodyweight lift, and
   * resets the miss counts kept under the old miss rule.
   */
  programSchemaVersion?: number;
  /**
   * Blk2: the training block that owns the lift prescription, or absent for
   * the overwhelmingly common no-block case. Optional with a defaulting
   * reader → no schema bump, same pattern as `sessionMinutes` above.
   *
   * Client-written and never read by a function, but it is allow-listed in
   * `functions/lib/programStateSanitizer.js` — keep in lockstep, and note
   * the two server paths fail in OPPOSITE directions without the entry:
   * `applyProgramCommand` rejects the whole command (the deload button
   * throws), `configurePlan` warns and drops (the block silently vanishes
   * on every settings save).
   */
  trainingBlock?: ActiveTrainingBlock;
  /**
   * PROGRAM-DELOAD-01: present only between a user-applied deload and
   * its undo (or the end of the lift week it lightened, when
   * `advanceWeek` drops it). Server-written by the applyDeloadWeek
   * command; also allow-listed in functions/programStateSanitizer.js —
   * keep in lockstep.
   */
  deloadSnapshot?: DeloadSnapshot;
  /**
   * RUN-EASE-01: present only between a user-applied easier week and its
   * undo (or the run rollover out of its week, which drops it, as the
   * regenerated runDays make it moot). Server-written by the
   * applyEaseWeek command; also allow-listed in
   * functions/lib/programStateSanitizer.js — keep in lockstep.
   */
  easeSnapshot?: EaseSnapshot;
  /**
   * D1: local week key (`localWeekKey()`, the week's first day) of the
   * week the current
   * `workouts` were generated for. The LIFT side's calendar anchor.
   *
   * Why it had to exist. The auto week-rollover was keyed on
   * `runDays[0].weekKey` — a RUN field — and returned early for freeform
   * users, who have no runDays. So a pure lifter had no automatic rollover at
   * all, and the only other path was a manual button gated on every day being
   * completed-or-skipped. Miss one Friday, never tap "skip", and the
   * programme froze on week N permanently: no deload, no adjustment rule, no
   * mesocycle rotation, forever. Per CLAUDE.md's design-for-the-user-base
   * rule that is the modal path, not an edge case.
   *
   * Written by `advanceWeek`, so both the manual and automatic paths stamp it
   * without either having to remember. Backfilled to the CURRENT week by
   * `migrateProgramState` — a legacy doc has no anchor, and treating "absent"
   * as "stale since epoch" would roll a returning user forward twelve weeks
   * and three deloads on first open.
   *
   * Optional with a defaulting reader → no schema bump (see
   * docs/proposals/schema-versioning.md).
   */
  liftWeekKey?: string;

  /**
   * Lift4 (11): the person eased back in after a break, on the Welcome back
   * sheet (`easeBackIn`). The return's weeks left to train: the first has
   * one set fewer on each lift, and no calendar lighter week comes in it or
   * the next, since the break was the rest (`advanceWeek`, which counts
   * them down by trained weeks and drops this when they're done). The loads
   * came down once, when the person chose it, and climb back a step a
   * session on each lift (`lowered`).
   */
  easingBack?: { weeksLeft: number };

  /**
   * Lift4 (10): which of the race's weeks this is, set at the rollover: a
   * build week with its leg lifts trimmed (a yes at race setup), or one of
   * the race's final weeks (`raceLiftWeek`): the last two before the race,
   * race week, or the week after. Each final week is a lighter week
   * (`currentPhase` "deload"); this names which, for Train's label and the
   * banner. `back` is the week after that one, once a marathon or longer
   * was run: an ordinary week whose leg lifts step back in (`legsBackIn`).
   * With the next race's taper there already it is `taper`, and the legs step
   * back in all the same (`legsStillBack`).
   */
  raceWeek?: "build" | "taper" | "race" | "after" | "back";

  /**
   * The person took the plan's last calf raise out, by Remove, Replace or a
   * swap kept at Finish, so days built again leave it out
   * (`calfRaise.ts`). Cleared when they put one back.
   */
  calfRaiseOut?: true;

  /**
   * The race just run, from race day until the week after it is over, and
   * for a marathon or longer the week after that: what the leg-free days are
   * counted from (`legFreeWindow`), and which week still has its legs a step
   * back (`legsStillBack`). On the plan
   * itself because the run plan stops naming it as soon as the next race is
   * saved, or the recovery is skipped. Never a race that was not run
   * (`raceNotRun`). `saved` is a race known to be run by the run saved that
   * day, where what was said (its day skipped, the runs off) says otherwise.
   * `noShow` is one nobody said anything of and the server found no run for,
   * kept when the plan is built again without its day.
   */
  raceRun?: {
    distance: string;
    targetDate: string;
    saved?: true;
    noShow?: true;
  };

  /**
   * The race a plan left as not run (`raceNotRun`), until the week after it
   * is over: a run of it saved late lays that week after all
   * (`raceSaidSince`).
   */
  raceUnrun?: { distance: string; targetDate: string };

  /**
   * The race the person is recovering from, where no run plan is left to
   * hold it: written by a save that takes the plan away inside the recovery
   * (`buildPlan`), so a race booked the next day keeps the same easy weeks
   * (`raceBehindPlan`). Read only until that recovery would have ended, and
   * left out by the first save after it.
   */
  recoveringFrom?: { distance: string; targetDate: string };

  /**
   * The last exercise removed through the command boundary, stashed verbatim
   * so `restoreExercise` can undo it (P6).
   *
   * SERVER-WRITTEN. `removeExercise` fills it; `restoreExercise` consumes and
   * clears it. The client never sets it — that is the point: the client cannot
   * reconstruct a removed exercise's logged history or calibrated load, so an
   * undo that rebuilt from the catalog would silently return a different
   * exercise wearing the same name.
   *
   * ONE slot, overwritten by the next removal. A history of removals is a
   * different feature; the v8 evaluation argues specifically for "a
   * single-slot lastEngineChange + one-tap undo" over an immutable version
   * store, and this is that shape.
   *
   * Optional with a defaulting reader → no schema bump. Absent means "nothing
   * to undo", correct for every existing document.
   */
  lastRemovedExercise?: {
    dayIndex: number;
    /** Position it held, so the undo puts it back where it was. */
    index: number;
    exercise: ProgramExercise;
    /** Epoch ms — the server refuses a restore older than its window. */
    removedAt: number;
  };
}

/**
 * Top-level keys a plan used to carry that nothing reads or writes now
 * (App1 Q24): the retired fatigue shave's score, the retired adjustment
 * rule's count, the handwritten template a plan was matched to (the plan's
 * own `templateId`, never a run day's), the retired recovery session's
 * muscles, and its copy of the calorie goal, which is the profile's alone
 * (`getNutritionPhase`). None is on `ProgramState`.
 *
 * A one-off strip removed the first four from every stored plan (on 18
 * November 2026, 0 of 8 held one), and an app from before a change can write
 * one back. The server deletes them from every plan a programme command
 * writes, and never refuses a write for one
 * (`RETIRED_PROGRAM_STATE_KEYS` in functions/lib/programStateSanitizer.js,
 * which this list is pinned to by `retiredProgramKeys.cross.test.ts`); the
 * week's rollover drops them (`withoutRetiredProgramKeys`), so this app
 * never writes one back.
 */
export const RETIRED_PROGRAM_STATE_KEYS = [
  "fatigueScore",
  "plateauResponses",
  "templateId",
  "recoveringMuscles",
  "goal",
] as const;

/** The plan without the retired top-level keys a stored copy may carry. */
export function withoutRetiredProgramKeys(state: ProgramState): ProgramState {
  const stored = state as ProgramState & Record<string, unknown>;
  if (!RETIRED_PROGRAM_STATE_KEYS.some((key) => key in stored)) return state;
  const kept: Record<string, unknown> = { ...stored };
  for (const key of RETIRED_PROGRAM_STATE_KEYS) delete kept[key];
  return kept as unknown as ProgramState;
}

/* ================================
   WEEKLY PRESCRIPTION
================================ */

/**
 * Transient — computed per call by `generateWeekPrescription`, never persisted.
 *
 * `intensityMultiplier` and `volumeModifier` were removed here after a grep
 * across `src/` and `functions/` found zero readers: they were written on
 * every call and consumed by nothing, so the advertised 2.5%/week intensity
 * ramp was never behaviour. See `generateWeekPrescription` for why they were
 * deleted rather than wired.
 */
export interface WeeklyPrescription {
  week: number;
  deload: boolean;
}

/* ================================
   BACKWARD-COMPAT NORMALIZER
================================ */

/**
 * Stable per-instance id for a ProgramExercise (#1038). Prefers
 * crypto.randomUUID; falls back to a timestamp+random token in environments
 * without it (older WebViews / jsdom without the global).
 */
function randomInstanceId(): string {
  if (
    typeof crypto !== "undefined" &&
    typeof crypto.randomUUID === "function"
  ) {
    return crypto.randomUUID();
  }
  return `ex_${Date.now().toString(36)}_${Math.random()
    .toString(36)
    .slice(2, 10)}`;
}

let instanceIdSource: () => string = randomInstanceId;

export function generateInstanceId(): string {
  return instanceIdSource();
}

/**
 * Swap where new instance ids come from — tests and the simulator only, so
 * two builds of the same plan come out identical (`src/test/instanceIds.ts`).
 * Returns a function that puts the previous source back; `null` restores the
 * random default.
 */
export function setInstanceIdSource(source: (() => string) | null): () => void {
  const previous = instanceIdSource;
  instanceIdSource = source ?? randomInstanceId;
  return () => {
    instanceIdSource = previous;
  };
}

/**
 * The instanceId a pre-packet-18 row (stored without one) is given, from its
 * position. MIRRORS `legacyInstanceId` in functions/lib/programCommands.js
 * (pinned by programCommands.cross.test.ts). A loaded legacy row used to get
 * a RANDOM UUID here while the server signed it as `undefined`, so the
 * day's precondition signature could never match until the write-back
 * landed — and never matched on a cache-first paint or a refetch before it
 * did. Every command on such a day failed with "This workout changed since
 * you started" (owner: "some things don't work", 2026-09-02).
 */
export function legacyInstanceId(
  dayIndex: number,
  exerciseIndex: number,
  exerciseId: string
): string {
  return `legacy-d${dayIndex}-${exerciseIndex}-${exerciseId || "unknown"}`;
}

export function normalizeExercise(
  ex: Partial<ProgramExercise> & { name: string; exerciseId: string },
  opts?: {
    /** For rows loaded from storage: the deterministic id the server would
     *  also derive. New rows (no position yet) keep the random UUID. */
    fallbackInstanceId?: string;
  }
): ProgramExercise {
  return {
    // A name an injury swap once wrote is the catalogue's (S5): persisted
    // on the first read, as the instance id below is.
    name: catalogueName(ex.exerciseId, ex.name),
    exerciseId: ex.exerciseId,
    // #1038: assign once, keep thereafter — idempotent so the persist-if-
    // changed guard on read only writes the first time a legacy plan loads.
    instanceId:
      ex.instanceId ?? opts?.fallbackInstanceId ?? generateInstanceId(),
    movementCategory:
      ex.movementCategory ?? inferMovementCategory(ex.name, ex.exerciseId),
    sets: ex.sets ?? 3,
    reps: ex.reps ?? 8,
    baseReps: ex.baseReps ?? ex.reps ?? 8,
    // Optional fields must be carried explicitly — this function rebuilds
    // the object field-by-field, so anything omitted here is silently
    // stripped on every load. Conditional spread keeps `undefined` out of
    // the object (Firestore rejects undefined values at the setDoc site).
    ...(ex.repRangeMax !== undefined ? { repRangeMax: ex.repRangeMax } : {}),
    ...(ex.baseSets !== undefined ? { baseSets: ex.baseSets } : {}),
    ...(ex.preDeloadWeight !== undefined
      ? { preDeloadWeight: ex.preDeloadWeight }
      : {}),
    ...(ex.preDeloadReps !== undefined
      ? { preDeloadReps: ex.preDeloadReps }
      : {}),
    ...(ex.repUnit !== undefined ? { repUnit: ex.repUnit } : {}),
    ...(ex.restSeconds !== undefined ? { restSeconds: ex.restSeconds } : {}),
    ...(ex.isAccessory !== undefined ? { isAccessory: ex.isAccessory } : {}),
    weight: ex.weight ?? 0,
    progressionType: ex.progressionType ?? "linear",
    lastSuccessfulWeight: ex.lastSuccessfulWeight ?? ex.weight ?? 0,
    lastAttemptedWeight: ex.lastAttemptedWeight ?? ex.weight ?? 0,
    consecutiveFailures: ex.consecutiveFailures ?? 0,
    plateauCount: ex.plateauCount ?? 0,
    performanceHistory: ex.performanceHistory ?? [],
    lastPerformance: ex.lastPerformance ?? null,
    ...(ex.sessionProgression !== undefined
      ? { sessionProgression: ex.sessionProgression }
      : {}),
    ...(ex.notes !== undefined ? { notes: ex.notes } : {}),
    ...(ex.lowered !== undefined ? { lowered: ex.lowered } : {}),
    ...(ex.stretched !== undefined ? { stretched: ex.stretched } : {}),
    ...(ex.stepOffer !== undefined ? { stepOffer: ex.stepOffer } : {}),
    ...(ex.swappedFrom !== undefined ? { swappedFrom: ex.swappedFrom } : {}),
    ...(ex.supersetWith !== undefined ? { supersetWith: ex.supersetWith } : {}),
  };
}

export function normalizeProgramState(
  state: ProgramState,
  backfill?: { primaryGoal?: PrimaryGoal }
): ProgramState {
  // Backfill primaryGoal from UserProfile for pre-W1a docs. Keeps the
  // program-page legibility line functional for legacy users without
  // forcing a migration. If both `state.primaryGoal` and
  // `backfill.primaryGoal` are missing, we DO NOT write the field —
  // adding `primaryGoal: undefined` as an explicit property would
  // crash the `setDoc` call site in useProgram.ts because Firestore
  // rejects `undefined` field values. The UI falls back to a generic
  // label when the field is absent (issue #845).
  const resolvedPrimaryGoal = state.primaryGoal ?? backfill?.primaryGoal;
  return {
    ...state,
    settings: {
      autoProgression: state.settings?.autoProgression ?? true,
      smallPlates: state.settings?.smallPlates === true,
      ...(state.settings?.loadUnit === "lbs" ||
      state.settings?.loadUnit === "kg"
        ? { loadUnit: state.settings.loadUnit }
        : {}),
    },
    weekHistory: state.weekHistory ?? [],
    ...(resolvedPrimaryGoal !== undefined && {
      primaryGoal: resolvedPrimaryGoal,
    }),
    workouts: (state.workouts ?? []).map((day, d) => ({
      ...day,
      skipped: day.skipped ?? false,
      exercises: (day.exercises ?? []).map((ex, i) =>
        normalizeExercise(ex, {
          fallbackInstanceId: legacyInstanceId(d, i, ex.exerciseId),
        })
      ),
    })),
  };
}

/* ── Plan-measure value vocabularies (D3 — single source) ─────────────────
   These plan-shaping enums were duplicated across the onboarding + settings
   capture surfaces (Onboarding.tsx, ProgrammeSettings.tsx, TrainingSection.tsx)
   and ~5 lib modules — each able to drift. Canonicalise here next to Goal /
   PrimaryGoal / PreferredSplit. The `VALID_*` arrays are the runtime allow-
   lists; the types derive from them so the two can't disagree. RunMode stays
   in planBuilder (it already exports the 3-state union; runModeResolution's
   2-state variant is a deliberately distinct type). */
export const VALID_EXPERIENCE = [
  "beginner",
  "intermediate",
  "advanced",
] as const;
export type Experience = (typeof VALID_EXPERIENCE)[number];

export const VALID_EQUIPMENT = [
  "full_gym",
  "home_gym",
  "minimal",
  // Bodyweight only: the floor, a wall and a sturdy table (`noEquipment.ts`).
  "no_equipment",
] as const;
export type Equipment = (typeof VALID_EQUIPMENT)[number];

/** The road races a plan prepares for, 5K to marathon. */
export const ROAD_RACE_DISTANCES = ["5k", "10k", "half", "marathon"] as const;
export type RoadRaceDistance = (typeof ROAD_RACE_DISTANCES)[number];
/** Run26 (2): the ultras a plan prepares for, 50K, 50 miles and 100K. 100
 *  miles is left out until its own call. */
export const ULTRA_RACE_DISTANCES = ["50k", "50mi", "100k"] as const;
export type UltraRaceDistance = (typeof ULTRA_RACE_DISTANCES)[number];
export const VALID_RACE_DISTANCE = [
  ...ROAD_RACE_DISTANCES,
  ...ULTRA_RACE_DISTANCES,
] as const;
export type RaceDistance = (typeof VALID_RACE_DISTANCE)[number];

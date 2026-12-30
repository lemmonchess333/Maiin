import type {
  ScheduledRunDay,
  DayRole,
  Experience,
  GoalProfile,
  MovementCategory,
  PrimaryGoal,
  ProgramExercise,
  ProgramState,
  SplitType,
  WorkoutDay,
} from "./programTypes";
import type { LiftUnit } from "@/lib/liftLoad";
import {
  addLocalDays,
  localDateString,
  parseLocalDate,
} from "@/lib/dateHelpers";
import { countedHardRun } from "@/lib/hybridGuidance";
import { isLongScheduledRun } from "@/lib/runSpacing";
import type { RunRecord } from "@/lib/runStatsEligibility";
import { plannedQualityRunDays } from "./runPlacement";
import {
  generateInstanceId,
  loweringOf,
  withoutRetiredProgramKeys,
} from "./programTypes";
import {
  calendarLighterWeek,
  EASING_BACK_WEEKS,
  LIGHTER_WEEK_EVERY,
  lighterWeeksScheduled,
  isRaceBuildWeek,
  raceLiftWeek,
  type RaceBlockWeek,
} from "./weekPrescription";
import { isLowerBodyDay, loadsTheLegs } from "./easierToday";
import { weeklyVolumeByMuscle } from "./volumeModel";
import { easedBack, legBackIn, nextOnTheWayBack } from "./easedBack";
import { effortCueFor } from "./effortCue";
import { withCalfRaise, withoutCalfRaise } from "./calfRaise";
import { restingFrom } from "./fullLoad";
import {
  isEasierStep,
  stepOfferOf,
  stepsFrom,
  TOO_HARD_REPS,
} from "./bodyweightSteps";
import {
  pickExercise,
  pickAccessory,
  exerciseBank,
  exerciseDisplayName,
} from "./variationBank";
import { inferMovementCategory } from "@/lib/exerciseMovementCategory";
import {
  refitSessionsToTime,
  sessionFits,
  sizeSessionsToTime,
  sessionMinutesFor,
  warmupsOutgrewFit,
} from "./sessionFit";
import { withPairsTogether } from "./pairSlot";
import {
  applyEquipmentFilterToWorkouts,
  dropUnavailableAccessories,
  applyInjuryFiltersToWorkouts,
  restoreSwappedLifts,
  standInForMissingKit,
  withoutKitSwapNotes,
} from "./matchTemplate";
import { frequencyAdditions } from "./weeklyFrequency";
import { heldForInjury } from "./injurySubstitutions";
import {
  seedStartingLoads,
  weightAfterExerciseSwap,
  type StartingLoadContext,
} from "./startingLoads";
import {
  automaticStepUp,
  climbsInReps,
  loadGridFor,
  loweredLoad,
  lowerWithinKit,
  MISSES_BEFORE_LOWERING,
  stretchedRepCeiling,
  type LoadGrid,
} from "./loadSteps";
import {
  capRepeatedLifts,
  lowCostAlternative,
  orderForAdjacency,
  sessionsBeforeLongRuns,
  surplusExposures,
} from "./overlapModel";
import { applyComplexityGate, offerableTo } from "./experienceModel";
import {
  hasSixRepFloor,
  injurySwapReps,
  isMainFloorDeadlift,
  LOWERING_ONLY_ID,
  LOWERING_ONLY_REPS,
  mainRepAnchor,
  MIN_BODYWEIGHT_REPS,
  roleRepsFor,
  SIX_REP_FLOOR,
  takesBodyweightFloor,
} from "./roleTable";
import { nextUpIndex } from "./nextUpCursor";
import {
  layAfterRace,
  raceNotRun,
  raceRunBefore,
  raceSaidSince,
  raceStands,
  raceUnrunInto,
  stepsBackIn,
  legFreeAfter,
  liftDatesOf,
  withLightLegs,
  withPlacesBack,
} from "./afterRace";
import { layBeforeRace } from "./beforeRace";
import { opensAroundCarried, withLiftsAroundCarried } from "./carriedLifts";
import { deloadIsThisWeeks, easeIsThisWeeks } from "./reductionWeek";
import { buildsNoPullDay, type PullUps } from "./programLabels";
import { capSupermanVolume, withHoldRanges } from "./noEquipment";
import {
  HOLD_STEP_SECONDS,
  MAX_HOLD_SECONDS,
  MIN_HOLD_SECONDS,
} from "./repUnits";
import {
  hardestEffort,
  recordedReps,
  sameWeight,
  sessionOutcome,
  type SessionRead,
} from "./sessionSets";
import { isBodyweightExerciseId } from "@/lib/exercises";
import { format } from "date-fns";

/* ================================
   GOAL PROFILE — maps PrimaryGoal → rep ranges / volume / progression
   ================================
   Reconciles the two-enum drift that existed before W1a: the procedural
   engine only consumed the nutrition `Goal` (cut/lean bulk/recomp) and
   hardcoded main-lift reps at 6, so a user whose `primaryGoal = "strength"`
   silently received hypertrophy reps on every regenerate. `goalProfileFor`
   is the single seam where lifting stimulus now tracks what the user
   actually asked for in onboarding.
*/

const GOAL_PROFILES: Record<PrimaryGoal, GoalProfile> = {
  strength: {
    mainReps: 5,
    mainRepsMax: 7,
    accessoryReps: 8,
    accessoryRepsMax: 12,
    volumeMultiplier: 0.9,
    mainProgression: "linear",
  },
  hypertrophy: {
    mainReps: 8,
    mainRepsMax: 12,
    accessoryReps: 12,
    accessoryRepsMax: 15,
    volumeMultiplier: 1.0,
    mainProgression: "double",
  },
  /**
   * A deficit is a phase to PRESERVE through, not a reason to train light.
   *
   * This row used to read 12-15 / 15-20 — the "high reps to get lean" idea,
   * and it inverts the principle the project's own corpus states. Fleck &
   * Kraemer p.179, quoted in `lifting-v8-evaluation.md` §3.12: "To maintain
   * strength gains the INTENSITY should be maintained, but the volume and
   * frequency of training can be reduced." The old row did the reverse — it
   * dropped intensity and held volume at 1.0.
   *
   * Being precise about what the evidence does and does not say, because the
   * obvious framing overstates it:
   *
   *   - Schoenfeld et al. 2017 (JSCR meta): hypertrophy is SIMILAR across
   *     load ranges when sets are taken near failure. So 12-15 was never
   *     wrong for holding muscle, and calling it a myth outright would be.
   *   - The same meta: maximal strength significantly favours HEAVY loads.
   *     Strength is load-specific, and a cut is exactly when you are trying
   *     not to lose it.
   *   - Roth et al. 2023 (Scand J Med Sci Sports): resistance-training VOLUME
   *     does not influence lean-mass preservation during energy restriction,
   *     which is why a cut leaves the lifting's volume alone (Lift4 (4)).
   *
   * So: same mains as `general` (8-12), and the accessories come with them.
   * Nothing here is a fat-loss-specific stimulus, because there is no such
   * thing — the deficit does the fat loss, the training protects what is
   * under it.
   */
  fat_loss: {
    mainReps: 8,
    mainRepsMax: 12,
    accessoryReps: 12,
    accessoryRepsMax: 15,
    volumeMultiplier: 1.0,
    mainProgression: "linear",
  },
  general: {
    mainReps: 8,
    mainRepsMax: 12,
    accessoryReps: 12,
    accessoryRepsMax: 15,
    volumeMultiplier: 1.0,
    mainProgression: "double",
  },
  /**
   * A runner lifts HEAVY and briefly. The mains are a strength prescription;
   * the low `volumeMultiplier` is what keeps it from competing with the run
   * training.
   *
   * This row used to read 8-12 with the note "matches the fullBodyBeginner
   * prescription: moderate reps, lower volume" — a justification taken from a
   * template rather than from the outcome a runner lifts for. The evidence
   * runs the other way, and it is specific about the band:
   *
   *   Llanos-Lagos et al. 2024 (Sports Medicine 54:1801-1833) — a systematic
   *   review + meta-analysis of strength methods in middle- and long-distance
   *   runners. High load is defined as >=80% 1RM, submaximal as 40-79%. High
   *   load improved running economy across 8.64-17.85 km/h and time-trial
   *   performance; SUBMAXIMAL LOAD DID NOT IMPROVE RUNNING ECONOMY AT ALL,
   *   and neither did isometric work. Combining high load with plyometrics
   *   was better still.
   *
   * 8-12 reps is roughly 70-80% 1RM — the submaximal band the meta found
   * ineffective for the one adaptation a runner is chasing. 4-6 is ~85-90%.
   *
   * Undulation keeps the whole week inside the band rather than straddling
   * it: `repDeltaForRole` shifts heavy days -2 (clamped at the rep floor of
   * 3, so 3-5 ~= 87-93%) and pump days +2 (6-8 ~= 80-85%). Both ends clear
   * 80%, which the old 8-12 band did not.
   *
   * `mainProgression` stays "linear" deliberately: the linear arm adds load
   * at `actualReps >= reps + 2`, which at a 4-rep target is exactly the top
   * of the 4-6 band. The rep range is the trigger, not decoration.
   *
   * NOTE the load half is what actually delivers this — see
   * `startingLoads.repScaledSeed`. Fewer reps at an unchanged weight is a
   * strictly easier session, so this row on its own would have inverted its
   * own rationale.
   */
  running: {
    mainReps: 4,
    mainRepsMax: 6,
    accessoryReps: 10,
    accessoryRepsMax: 12,
    volumeMultiplier: 0.85,
    mainProgression: "linear",
  },
};

export function goalProfileFor(primaryGoal?: PrimaryGoal): GoalProfile {
  return GOAL_PROFILES[primaryGoal ?? "general"];
}

// Progression tuning (D-LIFT-6 / D-LIFT-11).
/** A logged set at this RPE or above holds load/reps for the cycle. */
const RPE_HOLD_THRESHOLD = 9.5;
/** Bodyweight rep target stops climbing here; the user is prompted to add load. */
const MAX_BODYWEIGHT_REPS = 20;
/**
 * Where a bodyweight lift's reps stop climbing when the person has nothing
 * to add load with (no equipment, Lift4 (11)): one rep a session past its
 * range, to 30, as the owner set it. The cap is the evidence's: muscle
 * grows about as much from 6 reps as from 30 when sets end near failure
 * (Schoenfeld, Grgic, Ogborn and Krieger 2017, J Strength Cond Res
 * 31(12):3508-3523, a meta-analysis of low- against high-load training).
 * Holds keep their 30 to 60 seconds.
 */
export const NO_LOAD_MAX_REPS = 30;
/**
 * Ceilings the GENERATOR will not prescribe past (2026-07-28 audit).
 *
 * A pump day's role shifts its reps +2 with a floor and no ceiling
 * (`represcribeWorkouts`, on a plan that keeps day roles), and the range's
 * top is then stamped `reps + span`. On the higher-rep goal profiles the two
 * compounded into prescriptions nobody would write:
 * `Pull-Ups 3×17-22`, `Barbell Squat 4×17-20`, `Deadlift 3×15-20`.
 *
 * 20 is not a new number — `MAX_BODYWEIGHT_REPS` above is already the point
 * where the progression engine stops adding reps and tells the user to add
 * load. Prescribing past it asks for something the app's own advice says to
 * stop doing. Bodyweight lifts stop earlier still: they cannot be loaded
 * DOWN, so a high-rep target is the wrong tool rather than a hard one, and a
 * beginner handed 17-rep pull-ups simply cannot start the set.
 */
const MAX_PRESCRIBED_REPS = MAX_BODYWEIGHT_REPS;
const MAX_PRESCRIBED_BODYWEIGHT_REPS = 15;

/**
 * Highest rep target the generator may prescribe for this exercise.
 *
 * Exported for `represcribe.ts` (Blk2), which re-derives a whole week's
 * prescription for a new training focus without going near a builder. It
 * has to clamp exactly as generation does or a block could hand out the
 * `Pull-Ups 3×17-22` this ceiling exists to prevent.
 */
export function prescribedRepCeiling(ex: {
  exerciseId?: string;
  repUnit?: string;
}): number {
  // Timed holds count seconds, not reps — a 30-45s plank is not a 30-rep set.
  if (ex.repUnit === "seconds") return Number.POSITIVE_INFINITY;
  return isBodyweightExerciseId(ex.exerciseId)
    ? MAX_PRESCRIBED_BODYWEIGHT_REPS
    : MAX_PRESCRIBED_REPS;
}

/**
 * The rep ceiling a range-LESS double progression already implies.
 *
 * `repRangeMax` is stamped by generation's final pass, so a freshly generated
 * plan always has one. Several LIVE writers do not, and each was checked
 * rather than assumed: the v3 coverage backfill in `migrations.ts` appends
 * calf raises and a lateral raise as `progressionType: "double"` with no
 * range; `templateExToProgEx` leaves per-side forms ("10/leg" — 15 of the
 * 245 authored template exercises) range-less; and every document generated
 * before backlog #7 carries range-less mains.
 *
 * All of them took the legacy arm in `applyProgression`, which fires only
 * when the lifter SPONTANEOUSLY exceeds the prescription by two — so the
 * target itself never moved, and a lifter who does exactly what the app asks
 * for is frozen. Measured over 12 sessions driven from those real writers: a
 * migration-added calf raise sat at 3×12@40 kg the entire time while a ranged
 * accessory beside it took three load steps.
 *
 * The ceiling returned here is NOT new policy — it is the one the legacy arm
 * already acts on, made explicit so the TARGET can climb toward it:
 *
 *   weighted   — `resetReps + 2`, the overshoot at which the legacy arm steps
 *                the load and resets the target;
 *   bodyweight — `MAX_BODYWEIGHT_REPS`, the ceiling `bumpBodyweightReps`
 *                already falls back to when no range is authored.
 *
 * On the WEIGHTED arm that makes the fallback exactly behaviour-preserving
 * for a lifter who does overshoot by two — same load step, same reset —
 * and the only change is that a compliant lifter is now ASKED for the next
 * rep instead of having to volunteer it. The BODYWEIGHT arm is not identical
 * and shouldn't be: an overshoot to 10 used to set the next target to 9
 * (current + 1), and now sets it to 11, because the range-aware bodyweight
 * contract is "one past what was actually done". A range-less pull-up now
 * behaves like a ranged one instead of like a different feature.
 *
 * Anchored on `resetReps`, never on the live `reps`: a ceiling derived from a
 * target that is itself climbing would never terminate.
 *
 * Seconds are excluded deliberately. A hold climbs in 5-second steps toward
 * `MAX_HOLD_SECONDS`, so `resetReps + 2` would mean two seconds — the same
 * rep-shaped reasoning LIFT-EV-01 took out of the hold deload. Holds keep
 * today's behaviour until the time axis is looked at on its own terms.
 *
 * "Bodyweight" here is a lift that climbs in reps alone (`climbsInReps`): a
 * bodyweight lift with load added takes the weighted ceiling (Pgm8 L6).
 *
 * An easier step of a push-up or a pull-up stops four reps up, the width of
 * the table's own ranges, where the next step is offered (H5): at 12 knee
 * push-ups the next thing is a full one, not 20 on the knees.
 */
function impliedDoubleRangeMax(
  resetReps: number,
  repsOnly: boolean,
  isTimed: boolean,
  easierStep = false
): number | undefined {
  if (isTimed) return undefined;
  if (repsOnly && easierStep) return resetReps + 4;
  const ceiling = repsOnly ? MAX_BODYWEIGHT_REPS : resetReps + 2;
  return ceiling > resetReps ? ceiling : undefined;
}

/**
 * The reps a lift is set, as the person reads them (Lift4 (3)): a range for
 * a lift that climbs reps before it adds weight ("8–12"), the target alone
 * for a fixed one ("5"). The range runs from the bottom the reps return to
 * after a step to the top that earns one, or past it where the next weight
 * is too big a step and the target has climbed on (`loadSteps.ts`). A
 * range-less bodyweight lift's top depends on whether it carries load
 * (`climbsInReps`); with no weight given, it carries none.
 */
export function prescribedRepRange(
  ex: Pick<
    ProgramExercise,
    "exerciseId" | "reps" | "baseReps" | "repRangeMax" | "repUnit"
  > & {
    progressionType?: ProgramExercise["progressionType"];
    weight?: number;
  }
): { bottom: number; top: number } {
  const base = ex.baseReps ?? ex.reps;
  const top =
    ex.progressionType === "double"
      ? (ex.repRangeMax ??
        impliedDoubleRangeMax(
          base,
          climbsInReps(ex.exerciseId, ex.weight ?? 0),
          ex.repUnit === "seconds",
          isEasierStep(ex.exerciseId)
        ))
      : undefined;
  return {
    bottom: Math.min(base, ex.reps),
    top: Math.max(ex.reps, top ?? ex.reps),
  };
}

/**
 * Per-exercise `performanceHistory` ceiling.
 *
 * D2: this was `.slice(-10)` here, but `.slice(-20)` on `useProgram`'s
 * block-amnesty branch — so how much history a lifter kept silently depended
 * on whether a training block happened to be holding progression that week.
 * Exported so the sites share one number.
 *
 * NOT raised to cover the multi-week phenomena the lifting arc cares about
 * (interference takes ~8 weeks to appear, periodisation diverges after ~6),
 * even though 10 sessions is plainly shorter than that. The reason is
 * document size, not principle: `advanceWeek` snapshots the WHOLE `workouts`
 * array into `weekHistory` and keeps 8 of them, so every record here is
 * multiplied ~9× inside one programState doc — and
 * `programStateTooLarge` rejects the command outright past its ceiling.
 * Raising it needs that size analysis first.
 *
 * It is also less urgent than it looks: the durable evidence now lives in the
 * per-session workout documents, which are uncapped (D2). This array is a
 * convenience cache on programState, not the record of truth.
 */
export const PERFORMANCE_HISTORY_CAP = 10;

/* ================================
   SPLIT SELECTION
================================ */

/**
 * A setup that builds no Pull day (`buildsNoPullDay`: no equipment, with or
 * without a doorway bar) runs a week of five or six days as upper / lower
 * twice and the rest as full-body days, every muscle still about twice a
 * week (Lift4 (11)). Two to four days build as any setup's do.
 */
export function chooseSplit(weeklyTarget: number, noPull = false): SplitType {
  if (noPull && Math.min(6, weeklyTarget) >= 5) return "upper_lower_fb";
  if (weeklyTarget <= 0) return "full_body"; // run-only athlete — no lift days
  // Cap at 6. 7 hard lift days/week is the wrong default for every tier
  // (beginner through advanced) — recovery needs at least one non-lift
  // slot. If a user sets 7, we return the 6-day split and the scheduler
  // fills the 7th weekday as active rest / mobility.
  const clamped = Math.min(6, weeklyTarget);
  if (clamped === 1) return "full_body";
  // 2-day is full-body for the same frequency reason as 3-day below — an
  // upper/lower pair trains every muscle ONCE a week (the 2026-08-03
  // coach-read audit measured it: 1×/week for all 13 judgement groups
  // except upper back), which is the exact 1×-vs-2× gap Schoenfeld 2016
  // found inferior at matched volume. Every reference 2-day prescription
  // (full-body A/B — Starting Strength, Helms' pyramid, RP's minimums) is
  // full-body; upper/lower only reaches 2×/muscle from 4 days up.
  if (clamped === 2) return "full_body";
  // 3-day full-body beats 3-day PPL for hypertrophy (2× weekly frequency
  // > 1×, Schoenfeld 2016 at matched volume). Pre-W1a the procedural
  // engine returned "ppl" here, silently contradicting the 3-day
  // full-body hand-written templates.
  if (clamped === 3) return "full_body";
  if (clamped === 4) return "upper_lower";
  if (clamped === 5) return "ppl_ul";
  return "ppl_x2";
}

/**
 * The split's name, or "" for one this build doesn't know. The value is
 * stored on the plan and read back by every app that opens it, an older
 * one included, so a split added later (as `upper_lower_fb` was) reaches
 * apps that can't name it: they say nothing rather than "undefined".
 */
export function splitLabel(split: SplitType | undefined): string {
  switch (split) {
    case "full_body":
      return "Full Body";
    case "upper_lower":
      return "Upper / Lower";
    case "ppl":
      return "Push / Pull / Legs";
    case "ppl_ul":
      return "Push / Pull / Legs + Upper / Lower";
    case "ppl_x2":
      return "Push / Pull / Legs ×2";
    case "ppl_x2_fb":
      return "Push / Pull / Legs ×2 + Full Body";
    case "upper_lower_fb":
      return "Upper / Lower + Full Body";
    default: {
      // Every SplitType is named above: a new one fails the typecheck
      // here until it is. What reaches this at runtime is a value from a
      // newer app, or none.
      const unnamed: undefined = split;
      void unnamed;
      return "";
    }
  }
}

/**
 * D-LIFT-7: the one-line "why" behind the days→split mapping, so the derived
 * split (Pgm5 Q1: structure follows lift-days, not a user toggle) reads as a
 * deliberate coaching choice rather than an ignored preference. Mirrors
 * `chooseSplit`; the thread is weekly per-muscle FREQUENCY.
 */
export function splitRationale(weeklyLiftDays: number, noPull = false): string {
  const d = Math.min(6, Math.max(0, Math.round(weeklyLiftDays)));
  if (chooseSplit(d, noPull) === "upper_lower_fb")
    return d === 5
      ? "Five days runs upper / lower twice and a full-body day, so each muscle trains about twice a week."
      : "Six days runs upper / lower twice and two full-body days, so each muscle trains about twice a week.";
  switch (d) {
    case 0:
      return "No lift days set. Add some to build a split.";
    case 1:
      return "One day a week is full-body so you still train everything.";
    case 2:
      return "Two days runs full-body twice, so every muscle trains in both.";
    case 3:
      return "Three days stays full-body: every muscle 3× a week beats a 3-way split at the same volume.";
    case 4:
      return "Four days is upper and lower twice, so each muscle trains twice a week.";
    case 5:
      return "Five days layers push/pull/legs onto upper/lower to keep most muscles near 2× a week.";
    default:
      return "Six days runs push, pull and legs twice, so each muscle trains twice a week.";
  }
}

/* ================================
   EXERCISE BUILDER HELPER
================================ */

/**
 * The level the builders pick at. Every plan is built from the intermediate
 * tier's standard lifts, then `applyComplexityGate` re-points what a beginner
 * can't be offered; an advanced lifter's specialised variations come in only
 * when they pick one. Named here because a pick without a level is a
 * beginner's (`toExperience`).
 */
const BUILDER_TIER: Experience = "intermediate";

/**
 * Build a programme exercise from the PRIMARY variation pool, preserving an
 * existing row's load/history/instanceId across a regenerate.
 *
 * `isAccessory` marks a supporting slot rather than one of the session's
 * main lifts: the role table reads it (`exerciseRole.ts`), and the time fit
 * and the volume balance cut supporting slots first. `buildFullBody` needs to mark supporting slots WITHOUT `makeAccessory`,
 * which re-picks from the non-primary pool and can't carry `existing` —
 * using it there would rewrite users' exercises and wipe their logged loads
 * on every regenerate. Hence the parameter (backlog #15).
 *
 * `existing` is only carried when it is the SAME MOVEMENT. The builders find
 * it positionally (`findExisting(dayIdx, exIdx)`), which assumes the saved
 * plan's slots line up with the ones being built — true for a
 * generated→generated regenerate, and false for anyone whose plan came from a
 * TEMPLATE. Measured 2026-07-28 on a template user's first settings change:
 * `Bench Press@100 [from Barbell Squat]`, `Pull-Ups@106 [from Deadlift]` —
 * a deadlift's load landed on a bodyweight pull-up. The category check makes
 * the corruption impossible; a slot with no same-movement predecessor falls
 * back to defaults and is then seeded, which loses a load but never lies
 * about one. (`carryExistingAccessories` has always guarded this way.)
 */
function makeExercise(
  category: MovementCategory,
  sets: number,
  reps: number,
  weight: number,
  progression: "double" | "linear",
  existingAtSlot?: ProgramExercise,
  isAccessory = false,
  /** The variation a new slot starts on, in place of the category's
   *  primary. A carried exercise always wins. */
  freshExerciseId?: string
): ProgramExercise {
  const existing =
    existingAtSlot?.movementCategory === category ? existingAtSlot : undefined;
  const bank = exerciseBank[category] ?? [];
  const currentOption = existing
    ? bank.find((option) => option.id === existing.exerciseId)
    : undefined;
  const freshOption = freshExerciseId
    ? bank.find((option) => option.id === freshExerciseId)
    : undefined;
  // Keep a carried variation, stalled or not: the engine never swaps a lift
  // on its own (Lift4 (2)). The builders pick at the intermediate tier, so
  // asking `pickExercise` to validate it here would silently turn an
  // advanced specialist lift back into the primary on the next
  // regeneration; the complexity gate owns downgrades.
  const ex =
    currentOption ??
    freshOption ??
    pickExercise(category, undefined, BUILDER_TIER);
  const identityChanged =
    existing !== undefined && existing.exerciseId !== ex.id;
  const w = identityChanged
    ? weightAfterExerciseSwap(existing, ex.id).weight
    : (existing?.weight ?? weight);
  return {
    name: exerciseDisplayName(ex.id),
    exerciseId: ex.id,
    instanceId:
      existing && !identityChanged ? existing.instanceId : generateInstanceId(), // #1038
    movementCategory: category,
    sets,
    reps,
    baseReps: reps,
    weight: w,
    progressionType: progression,
    lastSuccessfulWeight:
      existing && !identityChanged ? existing.lastSuccessfulWeight : w,
    lastAttemptedWeight:
      existing && !identityChanged ? existing.lastAttemptedWeight : w,
    consecutiveFailures:
      existing && !identityChanged ? existing.consecutiveFailures : 0,
    plateauCount: existing && !identityChanged ? existing.plateauCount : 0,
    performanceHistory:
      existing && !identityChanged ? existing.performanceHistory : [],
    lastPerformance:
      existing && !identityChanged ? existing.lastPerformance : null,
    isAccessory,
    ...(existing && !identityChanged && existing.swappedFrom
      ? { swappedFrom: existing.swappedFrom }
      : {}),
  };
}

function swapExerciseIdentity(
  ex: ProgramExercise,
  // Id only. The display name comes from the catalogue (11b) — a caller that
  // also happens to hold a name must not be able to write a different one.
  to: { id: string },
  loadCtx?: StartingLoadContext,
  calibrationSource: ProgramExercise = ex
): ProgramExercise {
  if (ex.exerciseId === to.id) return ex;
  const calibrated = weightAfterExerciseSwap(calibrationSource, to.id, loadCtx);
  return {
    ...ex,
    exerciseId: to.id,
    name: exerciseDisplayName(to.id),
    instanceId: generateInstanceId(),
    movementCategory: calibrated.movementCategory,
    weight: calibrated.weight,
    lastSuccessfulWeight: calibrated.weight,
    lastAttemptedWeight: calibrated.weight,
    consecutiveFailures: 0,
    plateauCount: 0,
    performanceHistory: [],
    lastPerformance: null,
  };
}

function makeAccessory(
  category: MovementCategory,
  sets: number,
  reps: number,
  weight: number,
  excludeId?: string
): ProgramExercise {
  const ex = pickAccessory(category, excludeId, BUILDER_TIER);
  return {
    name: ex.name,
    exerciseId: ex.id,
    instanceId: generateInstanceId(), // #1038
    movementCategory: category,
    sets,
    reps,
    baseReps: reps,
    weight,
    // Backlog #7 (H3): isolations progress by REPS, not load — `isAccessory`
    // is exactly Helms's compound/isolation discriminator. The rep range that
    // makes this meaningful is stamped in generateProgram's final pass.
    progressionType: "double",
    lastSuccessfulWeight: weight,
    lastAttemptedWeight: weight,
    consecutiveFailures: 0,
    plateauCount: 0,
    performanceHistory: [],
    lastPerformance: null,
    isAccessory: true,
  };
}

/**
 * An accessory slot pinned to a SPECIFIC catalogue exercise rather than drawn
 * from the variation bank's category rotation.
 *
 * Exists for muscles the bank cannot reach: the bank groups by movement
 * pattern, and calves have no pattern of their own (the four calf raises are
 * decreed `knee_dominant` in exerciseMovementCategory.ts, but putting them in
 * that bank pool would offer a calf raise as a SQUAT swap). Measured before
 * this helper existed: every goal × day-count combination produced 0 direct
 * calf sets — below maintenance volume everywhere, i.e. the generated
 * programmes were literally atrophying calves by RP's own landmark model,
 * because `balanceWeeklyVolume` is add-only and had no calf slot to grow.
 *
 * State carry across regenerates is positional, same as every accessory —
 * `carryExistingAccessories` matches on (dayIndex, exIndex, category), so
 * these slots must be appended at stable positions (the END of a day).
 */
function makeNamedAccessory(
  exerciseId: string,
  sets: number,
  reps: number,
  weight: number
): ProgramExercise {
  return {
    name: exerciseDisplayName(exerciseId),
    exerciseId,
    instanceId: generateInstanceId(),
    movementCategory: inferMovementCategory(
      exerciseDisplayName(exerciseId),
      exerciseId
    ),
    sets,
    reps,
    baseReps: reps,
    weight,
    progressionType: "double",
    lastSuccessfulWeight: weight,
    lastAttemptedWeight: weight,
    consecutiveFailures: 0,
    plateauCount: 0,
    performanceHistory: [],
    lastPerformance: null,
    isAccessory: true,
  };
}

/** A variation a new slot starts on in place of the primary, when the
 *  lifter's level may be offered it (the complexity gate's own rule). */
function startingVariation(
  experience: Experience | undefined,
  category: MovementCategory,
  id: string
): string | undefined {
  const option = (exerciseBank[category] ?? []).find((o) => o.id === id);
  return option && offerableTo(experience, option) ? id : undefined;
}

/**
 * A builder's slot with its place in the order its day gives lifts up when
 * it is sized to its time (Lift21): the lower the rank, the longer the lift
 * is kept, and rank 1 is the day's main lift. Each day's ranks follow what
 * a day of its kind must hold first: a push day its two presses, then side
 * delts and triceps; a pull day a pull and a row, then a curl and rear
 * delts; a leg day a squat pattern and a hinge, then one more leg lift and
 * calves. A second lift for a muscle the day already trains goes before
 * any of those. A full-body day keeps a leg lift, a press and a pull; the
 * third day's squat pattern outranks both, since the week's other two days
 * lead with a squat and a deadlift and three-lift days would otherwise
 * train the quads once a week.
 *
 * No pass adds pulling sets to a built week, so the ranks also keep a short
 * week pulling about as much as it presses (D-LIFT-3): where one day's
 * press outranks its pull, the next day's pull outranks its press (the two
 * upper days; the squat and deadlift full-body days), and the third
 * full-body day keeps its pull before its press. `sessionSizing.test.ts`
 * holds the balance and the sizes over every setup.
 *
 * The rank is build-time only: `generateProgram` takes it off before a plan
 * leaves the builder.
 */
function rank(keepRank: number, exercise: ProgramExercise): ProgramExercise {
  return { ...exercise, keepRank };
}

/** The movement patterns of the lower body; every other pattern is the
 *  upper body's. */
const LOWER_PATTERNS: ReadonlySet<MovementCategory> = new Set([
  "knee_dominant",
  "hip_dominant",
]);

/**
 * One heavy main lift for each half of the body a day trains (Lift21). The
 * first main slot of the upper body, and of the lower, stays a main lift;
 * a later one in the same half becomes a supporting compound, with that
 * role's reps and rests. So an upper day's row follows its bench as
 * supporting work and a leg day's hinge its squat, while a full-body day
 * keeps a squat and a press both heavy: demoted, a Get stronger week on
 * three days never pressed at five reps. A floor deadlift keeps its own row
 * wherever it sits, which is a beginner's second deadlift day (L7).
 */
function oneMainLiftADay(workouts: WorkoutDay[]): WorkoutDay[] {
  return workouts.map((day) => {
    const led = new Set<boolean>();
    return {
      ...day,
      exercises: day.exercises.map((ex) => {
        if (ex.isAccessory === true) return ex;
        const lower = LOWER_PATTERNS.has(ex.movementCategory);
        if (!led.has(lower)) {
          led.add(lower);
          return ex;
        }
        return isMainFloorDeadlift(ex) ? ex : { ...ex, isAccessory: true };
      }),
    };
  });
}

/**
 * The hinge on a day that leads with a squat (Lift21): a Romanian deadlift
 * where the lifter's level may be offered one, since the deadlift is the
 * week's main hinge once, on its own day. This slot used to start on the
 * deadlift, so one a saved plan holds here gives way on a rebuild, its load
 * carried across (`swapExerciseIdentity`); any other lift held here stays.
 * A beginner isn't offered the Romanian deadlift and keeps the deadlift on
 * both days (L7).
 */
function hingeAfterSquat(
  profile: GoalProfile,
  sets: number,
  existingAtSlot: ProgramExercise | undefined,
  experience: Experience | undefined
): ProgramExercise {
  const rdl = startingVariation(
    experience,
    "hip_dominant",
    "romanian-deadlift"
  );
  const built = makeExercise(
    "hip_dominant",
    sets,
    profile.mainReps,
    80,
    profile.mainProgression,
    existingAtSlot,
    false,
    rdl
  );
  return rdl !== undefined && isMainFloorDeadlift(built)
    ? swapExerciseIdentity(built, { id: rdl })
    : built;
}

/* ================================
   SPLIT TEMPLATES
================================ */

function buildFullBody(
  profile: GoalProfile,
  count: number,
  existing?: WorkoutDay[],
  experience?: Experience
): WorkoutDay[] {
  const vm = profile.volumeMultiplier;
  const round = (n: number) => Math.max(1, Math.round(n));
  const findExisting = (dayIdx: number, exIdx: number) =>
    existing?.[dayIdx]?.exercises[exIdx];
  const startsOnIfOfferable = (category: MovementCategory, id: string) =>
    startingVariation(experience, category, id);
  const main = profile.mainReps;
  const acc = profile.accessoryReps;

  const dayA: WorkoutDay = {
    dayName: "Full Body — Squat Focus",
    dayType: "full_body",
    completed: false,
    exercises: [
      rank(
        1,
        makeExercise(
          "knee_dominant",
          round(3 * vm),
          main,
          80,
          profile.mainProgression,
          findExisting(0, 0)
        )
      ),
      rank(
        2,
        makeExercise(
          "horizontal_push",
          round(3 * vm),
          main,
          60,
          profile.mainProgression,
          findExisting(0, 1)
        )
      ),
      rank(
        3,
        makeExercise(
          "vertical_pull",
          round(3 * vm),
          acc,
          0,
          profile.mainProgression,
          findExisting(0, 2),
          true
        )
      ),
      // A new slot starts on the Romanian deadlift where the level takes
      // it (Lift21): the deadlift is day B's main lift, once a week.
      rank(
        4,
        makeExercise(
          "hip_dominant",
          round(3 * vm),
          acc,
          60,
          "linear",
          findExisting(0, 3),
          true,
          startsOnIfOfferable("hip_dominant", "romanian-deadlift")
        )
      ),
      rank(
        5,
        makeExercise(
          "core",
          round(2 * vm),
          12,
          15,
          "linear",
          findExisting(0, 4),
          true
        )
      ),
      // Direct calf work — the bank has no calves category, so this is a
      // named slot (see makeNamedAccessory).
      rank(6, makeNamedAccessory("standing-calf-raise", round(2 * vm), 12, 40)),
    ],
  };

  if (count === 1) return [dayA];

  const dayB: WorkoutDay = {
    dayName: "Full Body — Deadlift Focus",
    dayType: "full_body",
    completed: false,
    exercises: [
      rank(
        1,
        makeExercise(
          "hip_dominant",
          round(3 * vm),
          main,
          80,
          profile.mainProgression,
          findExisting(1, 0)
        )
      ),
      rank(
        3,
        makeExercise(
          "vertical_push",
          round(3 * vm),
          main,
          40,
          profile.mainProgression,
          findExisting(1, 1)
        )
      ),
      rank(
        2,
        makeExercise(
          "horizontal_pull",
          round(3 * vm),
          acc,
          50,
          profile.mainProgression,
          findExisting(1, 2),
          true
        )
      ),
      rank(
        4,
        makeExercise(
          "knee_dominant",
          round(3 * vm),
          acc,
          60,
          "linear",
          findExisting(1, 3),
          true
        )
      ),
      rank(
        5,
        makeExercise(
          "arms_biceps",
          round(2 * vm),
          12,
          10,
          "linear",
          findExisting(1, 4),
          true
        )
      ),
    ],
  };

  if (count === 2) {
    // A 2-day week never sees day C's seated raise, leaving calves one
    // ~3-set slot — under even the calf-specific maintenance floor. Give
    // day B the soleus-biased partner directly, at the 3-base the
    // upper/lower builders use: the balancer can't top this week up later
    // (both sessions run at the session-size guard). Only for count 2, so
    // the 3-day rotation keeps its A-standing / C-seated split unchanged.
    return [
      dayA,
      {
        ...dayB,
        exercises: [
          ...dayB.exercises,
          rank(
            6,
            makeNamedAccessory("seated-calf-raise", round(3 * vm), 15, 30)
          ),
        ],
      },
    ];
  }

  // 3 days — add a posterior-emphasis day to complete the rotation. Its
  // hinge is the Romanian deadlift where the lifter's level takes it, so the
  // week holds one heavy deadlift (day B's) rather than the same one twice
  // (Lift8 (2)). A beginner keeps the deadlift on both days (L7), and a
  // stored plan keeps the hinge it has.
  const dayC: WorkoutDay = {
    dayName: "Full Body — Posterior Focus",
    dayType: "full_body",
    completed: false,
    exercises: [
      rank(
        1,
        makeExercise(
          "hip_dominant",
          round(3 * vm),
          main,
          80,
          profile.mainProgression,
          findExisting(2, 0),
          false,
          startsOnIfOfferable("hip_dominant", "romanian-deadlift")
        )
      ),
      rank(
        4,
        makeExercise(
          "horizontal_push",
          round(3 * vm),
          acc,
          60,
          profile.mainProgression,
          findExisting(2, 1),
          true
        )
      ),
      rank(
        3,
        makeExercise(
          "vertical_pull",
          round(3 * vm),
          acc,
          0,
          profile.mainProgression,
          findExisting(2, 2),
          true
        )
      ),
      rank(
        2,
        makeExercise(
          "knee_dominant",
          round(3 * vm),
          acc,
          60,
          "linear",
          findExisting(2, 3),
          true
        )
      ),
      rank(
        6,
        makeExercise(
          "core",
          round(2 * vm),
          12,
          15,
          "linear",
          findExisting(2, 4),
          true
        )
      ),
      // Soleus-biased partner to day A's standing raise (bent knee shifts
      // the load — same split the hand-authored templates use).
      rank(5, makeNamedAccessory("seated-calf-raise", round(2 * vm), 15, 30)),
    ],
  };

  return [dayA, dayB, dayC];
}

function buildUpperLower(
  profile: GoalProfile,
  existing?: ReadonlyArray<WorkoutDay | undefined>,
  experience?: Experience
): WorkoutDay[] {
  const vm = profile.volumeMultiplier;
  const round = (n: number) => Math.max(1, Math.round(n));
  const findExisting = (dayIdx: number, exIdx: number) =>
    existing?.[dayIdx]?.exercises[exIdx];
  const main = profile.mainReps;
  const acc = profile.accessoryReps;

  return [
    {
      dayName: "Upper — Chest & Back",
      dayType: "upper",
      completed: false,
      exercises: [
        rank(
          1,
          makeExercise(
            "horizontal_push",
            round(4 * vm),
            main,
            60,
            profile.mainProgression,
            findExisting(0, 0)
          )
        ),
        rank(
          2,
          makeExercise(
            "horizontal_pull",
            round(4 * vm),
            main,
            60,
            profile.mainProgression,
            findExisting(0, 1)
          )
        ),
        rank(
          4,
          makeExercise(
            "vertical_push",
            round(3 * vm),
            acc,
            30,
            "linear",
            findExisting(0, 2)
          )
        ),
        // The day's second pull (Lift21): two presses and one row left an
        // upper/lower week with about twice the pressing sets of its
        // pulling ones, and nothing adds sets to a built week any more.
        rank(
          3,
          makeAccessory("vertical_pull", round(3 * vm), acc, 40, "pull-ups")
        ),
        rank(
          5,
          makeExercise(
            "arms_biceps",
            round(3 * vm),
            12,
            12,
            "double",
            findExisting(0, 4),
            true
          )
        ),
        rank(
          6,
          makeExercise(
            "arms_triceps",
            round(3 * vm),
            12,
            15,
            "double",
            findExisting(0, 5),
            true
          )
        ),
      ],
    },
    {
      dayName: "Lower — Squat Focus",
      dayType: "lower",
      completed: false,
      exercises: [
        rank(
          1,
          makeExercise(
            "knee_dominant",
            round(4 * vm),
            main,
            80,
            profile.mainProgression,
            findExisting(1, 0)
          )
        ),
        rank(
          2,
          hingeAfterSquat(
            profile,
            round(4 * vm),
            findExisting(1, 1),
            experience
          )
        ),
        rank(3, makeAccessory("knee_dominant", round(3 * vm), 12, 40, "squat")),
        rank(
          6,
          makeExercise(
            "core",
            round(3 * vm),
            12,
            15,
            "double",
            findExisting(1, 3),
            true
          )
        ),
        // Direct calf work (named slot — see makeNamedAccessory). Appended
        // last so the findExisting positions above stay valid.
        rank(
          4,
          makeNamedAccessory("standing-calf-raise", round(3 * vm), 12, 40)
        ),
        // Knee flexion (Lift21): the hinge above trains the hamstrings at
        // the hip only.
        rank(5, makeNamedAccessory("seated-leg-curl", round(3 * vm), 12, 30)),
      ],
    },
    {
      dayName: "Upper — Shoulders & Arms",
      dayType: "upper",
      completed: false,
      exercises: [
        rank(
          1,
          makeExercise(
            "vertical_push",
            round(4 * vm),
            main,
            40,
            profile.mainProgression,
            findExisting(2, 0)
          )
        ),
        rank(
          2,
          makeExercise(
            "vertical_pull",
            round(4 * vm),
            main,
            0,
            profile.mainProgression,
            findExisting(2, 1)
          )
        ),
        rank(
          3,
          makeAccessory(
            "horizontal_push",
            round(3 * vm),
            acc,
            30,
            "bench-press"
          )
        ),
        // The day's second pull (see the Upper — Chest & Back note). It
        // gives way before the curl: the week's other upper day holds two
        // pulls already, and this is the day named for arms.
        rank(
          6,
          makeAccessory(
            "horizontal_pull",
            round(3 * vm),
            acc,
            30,
            "barbell-row"
          )
        ),
        rank(
          4,
          makeExercise(
            "arms_biceps",
            round(2 * vm),
            12,
            10,
            "double",
            findExisting(2, 4),
            true
          )
        ),
        rank(
          7,
          makeExercise(
            "arms_triceps",
            round(2 * vm),
            12,
            12,
            "double",
            findExisting(2, 5),
            true
          )
        ),
        // Direct side-delt work (named slot — see makeNamedAccessory). The
        // 2026-08-03 coach-read audit measured 0 side-delt sets across every
        // goal × day-count: presses credit the FRONT delt, the bank has no
        // raise pattern, and `balanceWeeklyVolume` is add-only — the same
        // no-slot-to-grow failure the calf slots fixed. The hand-authored
        // templates already prescribe this on every shoulder day. Appended
        // last so the findExisting positions above stay valid.
        rank(5, makeNamedAccessory("lateral-raise", round(3 * vm), 12, 8)),
      ],
    },
    {
      dayName: "Lower — Deadlift Focus",
      dayType: "lower",
      completed: false,
      exercises: [
        rank(
          1,
          makeExercise(
            "hip_dominant",
            round(4 * vm),
            main,
            80,
            profile.mainProgression,
            findExisting(3, 0)
          )
        ),
        rank(
          2,
          makeAccessory("knee_dominant", round(3 * vm), acc, 50, "squat")
        ),
        rank(
          3,
          makeAccessory("hip_dominant", round(3 * vm), 12, 40, "deadlift")
        ),
        rank(
          4,
          makeExercise(
            "core",
            round(3 * vm),
            12,
            15,
            "double",
            findExisting(3, 3),
            true
          )
        ),
        // Seated (soleus-biased) on the deadlift day, standing on the squat
        // day — the same standing/seated split the templates author.
        rank(5, makeNamedAccessory("seated-calf-raise", round(3 * vm), 15, 30)),
        // The day's sixth lift (Lift21), which only a long session reaches.
        rank(6, makeNamedAccessory("leg-extension", round(3 * vm), 15, 30)),
      ],
    },
  ];
}

function buildPPL(
  profile: GoalProfile,
  existing?: WorkoutDay[],
  experience?: Experience
): WorkoutDay[] {
  const vm = profile.volumeMultiplier;
  const round = (n: number) => Math.max(1, Math.round(n));
  const findExisting = (dayIdx: number, exIdx: number) =>
    existing?.[dayIdx]?.exercises[exIdx];
  const main = profile.mainReps;
  const acc = profile.accessoryReps;

  return [
    {
      dayName: "Push — Chest Focus",
      dayType: "push",
      completed: false,
      exercises: [
        rank(
          1,
          makeExercise(
            "horizontal_push",
            round(4 * vm),
            main,
            60,
            profile.mainProgression,
            findExisting(0, 0)
          )
        ),
        rank(
          2,
          makeExercise(
            "vertical_push",
            round(3 * vm),
            acc,
            30,
            "linear",
            findExisting(0, 1)
          )
        ),
        rank(
          5,
          makeAccessory("horizontal_push", round(3 * vm), 12, 30, "bench-press")
        ),
        rank(
          4,
          makeExercise(
            "arms_triceps",
            round(3 * vm),
            12,
            15,
            "double",
            findExisting(0, 3),
            true
          )
        ),
        rank(
          6,
          makeAccessory(
            "arms_triceps",
            round(3 * vm),
            15,
            10,
            "rope-tricep-pushdown"
          )
        ),
        // Direct side-delt slot (see the Upper — Shoulders & Arms note):
        // 2 base sets here, 3 on the shoulder-focus push day; a 5-day week
        // (which slices PPL to this one push day) still gets direct work.
        rank(3, makeNamedAccessory("lateral-raise", round(2 * vm), 12, 8)),
      ],
    },
    {
      dayName: "Pull — Lat Focus",
      dayType: "pull",
      completed: false,
      exercises: [
        rank(
          1,
          makeExercise(
            "vertical_pull",
            round(4 * vm),
            main,
            0,
            profile.mainProgression,
            findExisting(1, 0)
          )
        ),
        rank(
          2,
          makeExercise(
            "horizontal_pull",
            round(3 * vm),
            acc,
            50,
            "linear",
            findExisting(1, 1)
          )
        ),
        rank(
          5,
          makeAccessory("vertical_pull", round(3 * vm), 12, 40, "pull-ups")
        ),
        rank(
          3,
          makeExercise(
            "arms_biceps",
            round(3 * vm),
            12,
            12,
            "double",
            findExisting(1, 3),
            true
          )
        ),
        rank(
          6,
          makeAccessory("arms_biceps", round(3 * vm), 15, 8, "barbell-curl")
        ),
        // Direct rear-delt work (Lift21): a pull day's rows credit the rear
        // delts and nothing trained them on their own. A named slot at the
        // end, like the side-delt one, so the positions above stay valid.
        rank(4, makeNamedAccessory("face-pulls", round(3 * vm), 15, 15)),
      ],
    },
    {
      dayName: "Legs — Squat Focus",
      dayType: "legs",
      completed: false,
      exercises: [
        rank(
          1,
          makeExercise(
            "knee_dominant",
            round(4 * vm),
            main,
            80,
            profile.mainProgression,
            findExisting(2, 0)
          )
        ),
        rank(
          2,
          hingeAfterSquat(
            profile,
            round(4 * vm),
            findExisting(2, 1),
            experience
          )
        ),
        rank(3, makeAccessory("knee_dominant", round(3 * vm), 12, 40, "squat")),
        rank(
          6,
          makeExercise(
            "core",
            round(3 * vm),
            15,
            15,
            "double",
            // Was findExisting(2, 4) — an off-by-one. This day has four slots
            // (0-3), so index 4 never resolved and the core lift was rebuilt
            // from defaults on EVERY regenerate, silently dropping the user's
            // logged weight and history. Same family as #17; found by the
            // regenerate-preserves-load test rather than by reading indices.
            findExisting(2, 3),
            true
          )
        ),
        // Direct calf work (named slot — see makeNamedAccessory). Appended
        // last so the findExisting positions above stay valid.
        rank(
          4,
          makeNamedAccessory("standing-calf-raise", round(3 * vm), 12, 40)
        ),
        // Knee flexion (Lift21): the hinge above trains the hamstrings at
        // the hip only.
        rank(5, makeNamedAccessory("seated-leg-curl", round(3 * vm), 12, 30)),
      ],
    },
    {
      dayName: "Push — Shoulder Focus",
      dayType: "push",
      completed: false,
      exercises: [
        rank(
          1,
          makeExercise(
            "vertical_push",
            round(4 * vm),
            main,
            40,
            profile.mainProgression,
            findExisting(3, 0)
          )
        ),
        rank(
          2,
          makeAccessory(
            "horizontal_push",
            round(3 * vm),
            acc,
            40,
            "bench-press"
          )
        ),
        rank(
          5,
          makeAccessory(
            "vertical_push",
            round(3 * vm),
            12,
            20,
            "overhead-press"
          )
        ),
        rank(
          4,
          makeExercise(
            "arms_triceps",
            round(3 * vm),
            12,
            15,
            "double",
            findExisting(3, 3),
            true
          )
        ),
        // Direct side-delt slot (see the Upper — Shoulders & Arms note).
        rank(3, makeNamedAccessory("lateral-raise", round(3 * vm), 12, 8)),
        // The day's sixth lift (Lift21), which only a long session reaches.
        rank(
          6,
          makeAccessory(
            "arms_triceps",
            round(3 * vm),
            15,
            10,
            "rope-tricep-pushdown"
          )
        ),
      ],
    },
    {
      dayName: "Pull — Row Focus",
      dayType: "pull",
      completed: false,
      exercises: [
        rank(
          1,
          makeExercise(
            "horizontal_pull",
            round(4 * vm),
            main,
            60,
            profile.mainProgression,
            findExisting(4, 0)
          )
        ),
        rank(
          2,
          makeAccessory("vertical_pull", round(3 * vm), acc, 40, "pull-ups")
        ),
        rank(
          5,
          makeAccessory("horizontal_pull", round(3 * vm), 12, 30, "barbell-row")
        ),
        rank(
          3,
          makeExercise(
            "arms_biceps",
            round(3 * vm),
            12,
            10,
            "double",
            findExisting(4, 3),
            true
          )
        ),
        // Direct rear-delt slot (see the Pull — Lat Focus note).
        rank(4, makeNamedAccessory("reverse-flyes", round(3 * vm), 15, 5)),
        // The day's sixth lift (Lift21), which only a long session reaches.
        rank(
          6,
          makeAccessory("arms_biceps", round(3 * vm), 15, 8, "barbell-curl")
        ),
      ],
    },
  ];
}

/** Legs B — flipped emphasis from Legs A.
 *  Legs A leads with squat (knee), Legs B leads with deadlift (hip).
 *  Accessories also swap order for different training stimulus. */
function buildLegsB(profile: GoalProfile, existing?: WorkoutDay[]): WorkoutDay {
  const vm = profile.volumeMultiplier;
  const round = (n: number) => Math.max(1, Math.round(n));
  // Use index 5 for existing exercises (Legs B is the 6th workout day)
  const findExisting = (exIdx: number) => existing?.[5]?.exercises[exIdx];
  const main = profile.mainReps;
  const acc = profile.accessoryReps;

  return {
    dayName: "Legs — Deadlift Focus",
    dayType: "legs",
    completed: false,
    exercises: [
      // Flipped: hip-dominant leads
      rank(
        1,
        makeExercise(
          "hip_dominant",
          round(4 * vm),
          main,
          80,
          profile.mainProgression,
          findExisting(0)
        )
      ),
      rank(
        2,
        makeExercise(
          "knee_dominant",
          round(4 * vm),
          acc,
          60,
          profile.mainProgression,
          findExisting(1)
        )
      ),
      // Accessories in reversed order with different rep ranges
      rank(3, makeAccessory("hip_dominant", round(3 * vm), 10, 40, "deadlift")),
      // One set traded to the calf slot below: at 6d the audit measured
      // quads OVER the volume ceiling and calves below maintenance, and
      // this day was already at the 18-set session budget — the swap moves
      // a set from the surplus muscle to the deficient one instead of
      // growing the session.
      rank(5, makeAccessory("knee_dominant", round(2 * vm), 10, 40, "squat")),
      rank(
        4,
        makeExercise(
          "core",
          round(3 * vm),
          12,
          15,
          "double",
          findExisting(4),
          true
        )
      ),
      // Seated pairs with Legs A's standing raise (see makeNamedAccessory).
      rank(6, makeNamedAccessory("seated-calf-raise", round(2 * vm), 15, 30)),
    ],
  };
}

/* ================================
   GENERATE FULL PROGRAM
================================ */

/**
 * Number of lift WorkoutDays `generateProgram` emits for a weekly lift-day
 * target. Mirrors `chooseSplit` + the per-case slicing in generateProgram
 * (full_body caps at 3, UL slices to 2 at ≤2 days, ppl_ul = 5, ppl_x2 = 6) —
 * the net length equals the target, capped at 6 (chooseSplit clamps 7→6), and
 * 0 for a non-positive target. Pgm5 (Q2): planBuilder uses this to distinguish
 * a CONTENT edit (same day count → preserve the user's workouts) from a
 * lift-days change (→ rebuild). Pinned to `generateProgram(...).workouts.length`
 * by a parity test, so a future template change that breaks the equality is
 * caught rather than silently misrouting edits.
 */
export function expectedDayCount(weeklyTarget: number): number {
  if (weeklyTarget <= 0) return 0;
  return Math.min(weeklyTarget, 6);
}

/**
 * D-LIFT-12: within each day, ensure no exercise id appears twice. A duplicate
 * (a main carried on a variation an accessory also picked) is re-pointed
 * to the first unused variation in the same movement category. Deterministic;
 * leaves the duplicate as-is only if the category has no free alternative.
 * Pure — returns a new array.
 */
export function dedupeDayExercises(workouts: WorkoutDay[]): WorkoutDay[] {
  return workouts.map((day) => {
    const seen = new Set<string>();
    const exercises = day.exercises.map((ex) => {
      if (!seen.has(ex.exerciseId)) {
        seen.add(ex.exerciseId);
        return ex;
      }
      const alt = (exerciseBank[ex.movementCategory] ?? []).find(
        (o) => !seen.has(o.id)
      );
      if (!alt) {
        seen.add(ex.exerciseId);
        return ex; // no free variation — leave it
      }
      seen.add(alt.id);
      return swapExerciseIdentity(ex, alt);
    });
    return { ...day, exercises };
  });
}

/* ================================
   DAY ROLES (backlog #3 — N9 daily undulating periodization)
================================ */

export type { DayRole };

/** Rep shift a day role applies on top of the goal profile's base. */
export function repDeltaForRole(role: DayRole): number {
  return role === "heavy" ? -2 : role === "pump" ? 2 : 0;
}

/**
 * Per-EXERCISE undulation delta: the pump day's +2 does not apply to a
 * hip-dominant MAIN. A heavy hinge is the one movement class the corpus
 * consistently warns against prescribing high-rep as a session baseline —
 * form decays under fatigue with the spine loaded, so a 4×10 deadlift was
 * the audit's flagged output (6d Legs — Deadlift Focus lands the pump
 * role). The heavy day's −2 still applies (a 4-6 rep hinge is exactly what
 * heavy days are for), hinge ACCESSORIES still undulate (an RDL or
 * back-extension at 12 is normal), and the double-progression range climb
 * is untouched — that climb is earned over weeks and resets on a load
 * step, which is different from opening the session at +2.
 */
export function undulationDeltaFor(
  ex: { movementCategory?: string; isAccessory?: boolean; exerciseId?: string },
  role: DayRole
): number {
  // Lowering only is the same few reps on every day (H5).
  if (ex.exerciseId === LOWERING_ONLY_ID) return 0;
  const delta = repDeltaForRole(role);
  if (
    delta > 0 &&
    ex.movementCategory === "hip_dominant" &&
    ex.isAccessory !== true
  ) {
    return 0;
  }
  return delta;
}

/** Lowest rep target a shifted day may fall to, by session role; eight for
 *  an easy bodyweight lift with no load added (`takesBodyweightFloor`,
 *  Lift4 (11)); and six for a dumbbell, kettlebell or one-leg lift
 *  (`hasSixRepFloor`, training deep dive D5): a heavy day's -2 took a split
 *  squat to four. The lowering-only pull-up keeps its own four. */
export function repFloorFor(ex: {
  isAccessory?: boolean;
  exerciseId?: string;
  weight?: number;
  repUnit?: string;
}): number {
  if (ex.exerciseId === LOWERING_ONLY_ID) return LOWERING_ONLY_REPS.bottom;
  if (
    ex.exerciseId !== undefined &&
    takesBodyweightFloor({ ...ex, exerciseId: ex.exerciseId })
  )
    return MIN_BODYWEIGHT_REPS;
  if (ex.exerciseId !== undefined && hasSixRepFloor(ex.exerciseId))
    return SIX_REP_FLOOR;
  return ex.isAccessory === true ? 6 : 3;
}

/**
 * The stamped top of an exercise's rep range, or `undefined` when the goal
 * profile authors no span (in which case the field is omitted, not zeroed).
 *
 * Clamped at both ends: a target already clamped to the prescribed ceiling
 * must not still advertise a higher top end, or double progression climbs
 * straight back through it. Shared by generation's final pass and by
 * `represcribe.ts`, so a block's ranges are stamped by the same rule.
 */
export function repRangeMaxFor(
  ex: { exerciseId?: string; repUnit?: string },
  reps: number,
  span: number
): number | undefined {
  const ceiling = Math.min(reps + span, prescribedRepCeiling(ex));
  return span > 0 && ceiling > reps ? ceiling : undefined;
}

/**
 * A lift's reps and the top of its range, from the reps its row and its
 * session give it. Where the ceiling (`prescribedRepCeiling`) leaves less
 * than two reps of room, the range starts lower and keeps its width: a
 * lighter day's +2 on a bodyweight 12-15 read "14-15", a range of one rep
 * (training deep dive, D5). Used where the day shift applies
 * (`represcribeWorkouts`); the server's copy is in
 * `functions/lib/represcribe.js`.
 */
export function rangedReps(
  ex: { exerciseId?: string; repUnit?: string; isAccessory?: boolean },
  reps: number,
  span: number
): { reps: number; rangeMax: number | undefined } {
  const ceiling = prescribedRepCeiling(ex);
  const start =
    span >= 2 && ceiling - reps < 2
      ? Math.max(repFloorFor(ex), ceiling - span)
      : reps;
  return { reps: start, rangeMax: repRangeMaxFor(ex, start, span) };
}

/**
 * Deterministic role per generated day: first half of the week heavier,
 * back half higher-rep, an odd middle day at the goal base, and a
 * single-day week entirely at base.
 *
 * Was module-private ("the only contract is generateProgram's output").
 * Exported for `represcribe.ts` (Blk2): a training block re-derives the
 * week's rep targets for a new focus WITHOUT calling a builder, so it has
 * to reproduce this role delta itself. Writing a flat per-tier rep target
 * instead would silently delete weekly undulation for every intermediate
 * and advanced user — the shift below happens after the goal profile, so
 * it is invisible to anything reading `GOAL_PROFILES` alone.
 */
export function assignDayRoles(count: number): DayRole[] {
  if (count <= 1) return count === 1 ? ["moderate"] : [];
  return Array.from({ length: count }, (_, i) => {
    if (i < Math.floor(count / 2)) return "heavy";
    if (i >= Math.ceil(count / 2)) return "pump";
    return "moderate";
  });
}

const DAY_ROLES: ReadonlySet<string> = new Set(["heavy", "moderate", "pump"]);

/**
 * The role a session takes: the one it was given when the plan was built
 * (`withDayRoles`), or, on an older plan that keeps none, its position's,
 * as every role was read before they were kept.
 */
export function dayRoleOf(
  day: Pick<WorkoutDay, "dayRole">,
  byPosition: DayRole
): DayRole {
  return typeof day.dayRole === "string" && DAY_ROLES.has(day.dayRole)
    ? day.dayRole
    : byPosition;
}

/**
 * Gives each session of a built week its role, which the session keeps
 * (`WorkoutDay.dayRole`). A role shifts a whole day's reps two either side
 * of the role table's (backlog #3, N9), which gave a pump day's curls 12 to
 * 17 and its squats 10 to 14. Since Lift21 a shift is only for a lift held
 * as the main lift on two days of the week, and the builders give each day
 * a main lift of its own (the bench press leads two days of a five-day
 * week, at the same reps: shifting one lift is the re-prescriber's to
 * learn). So every built session is moderate: its reps are the role
 * table's, and a block's start or end (`represcribeWorkouts`) leaves them
 * there. A plan built before this keeps the roles it has, and an older one
 * that keeps none reads them from its days' positions (`dayRoleOf`).
 */
export function withDayRoles(workouts: WorkoutDay[]): WorkoutDay[] {
  return workouts.map((day) => ({ ...day, dayRole: "moderate" }));
}

/** A built lift's row: its role's, or a lift held for an injury's 8 to 12
 *  (`injurySwapReps`, training deep dive D2). */
function builtRow(
  goal: PrimaryGoal | undefined,
  ex: ProgramExercise,
  experience: Experience | undefined,
  injuries: readonly string[]
) {
  return heldForInjury(ex, injuries)
    ? injurySwapReps(goal, ex, experience)
    : roleRepsFor(goal, ex, experience);
}

/**
 * Lift4 (5): every lift's sets, reps and progression from its role
 * (`roleTable.ts`). A range climbs ("double"); a fixed target steps whenever
 * every set reaches it ("linear"). Timed holds keep their seconds.
 */
function applyRoleTable(
  workouts: WorkoutDay[],
  goal: PrimaryGoal | undefined,
  experience: Experience | undefined,
  injuries: readonly string[] = []
): WorkoutDay[] {
  return workouts.map((day) => ({
    ...day,
    exercises: day.exercises.map((ex) => {
      if (ex.repUnit === "seconds") return ex;
      const row = builtRow(goal, ex, experience, injuries);
      return {
        ...ex,
        sets: row.sets,
        reps: row.bottom,
        baseReps: row.bottom,
        progressionType: row.top === undefined ? "linear" : "double",
      };
    }),
  }));
}

/**
 * Carry a user's accessories through a regenerate (backlog #17).
 *
 * `makeAccessory` takes no `existing` — unlike `makeExercise` — so it re-rolls
 * `pickAccessory` (which is `Math.random()`-backed) and rebuilds from the
 * passed defaults on EVERY regenerate. Measured on main: regenerating a 4-day
 * programme turned a 55 kg Bulgarian Split Squat with logged history into a
 * 40 kg Hack Squat with none, and reset an Incline DB Press from 55 kg to 30.
 * A regenerate is what a settings change triggers — goal, days per week,
 * split — so changing any of those silently wiped every accessory's load and
 * history and shuffled the exercises.
 *
 * Done as a post-pass rather than threading `existing` through fifteen
 * `makeAccessory` call sites: one place to reason about, and it uses the same
 * positional correspondence `findExisting` already relies on. Only IDENTITY
 * and LOGGED state carry — sets and reps stay whatever the builders and the
 * volume machinery just computed, so a genuine prescription change still
 * lands. Guarded on category equality, so a slot that legitimately changed
 * movement (see `applyOverlapCaps`) is left alone.
 */
function carryExistingAccessories(
  workouts: WorkoutDay[],
  existing?: WorkoutDay[]
): WorkoutDay[] {
  if (!existing) return workouts;
  return workouts.map((day, dayIndex) => ({
    ...day,
    exercises: day.exercises.map((ex, exIndex) => {
      if (ex.isAccessory !== true) return ex; // makeExercise already carries
      const prev = existing[dayIndex]?.exercises[exIndex];
      if (
        !prev ||
        prev.isAccessory !== true ||
        prev.movementCategory !== ex.movementCategory
      ) {
        return ex;
      }
      return { ...ex, ...carriedState(prev) };
    }),
  }));
}

/** What a regenerate carries of an accessory the plan already had: its
 *  identity and what has been logged against it. Sets and reps are the new
 *  build's. */
function carriedState(prev: ProgramExercise): Partial<ProgramExercise> {
  return {
    exerciseId: prev.exerciseId,
    name: prev.name,
    instanceId: prev.instanceId,
    weight: prev.weight,
    lastSuccessfulWeight: prev.lastSuccessfulWeight,
    lastAttemptedWeight: prev.lastAttemptedWeight,
    consecutiveFailures: prev.consecutiveFailures,
    plateauCount: prev.plateauCount,
    performanceHistory: prev.performanceHistory,
    lastPerformance: prev.lastPerformance,
    // A swapped lift keeps its way back (Lift4 (11)).
    ...(prev.swappedFrom !== undefined
      ? { swappedFrom: prev.swappedFrom }
      : {}),
  };
}

/**
 * Add the lifts the week's frequency needs (`frequencyAdditions`, Eng1 call
 * 5: big muscles on two days, calves, side delts, abs and arms a lift of
 * their own once), each at the end of its day: the time fit lets them go
 * before the builders' own lifts. A
 * regenerate keeps one the plan already had, with its load and history: the
 * same lift on the day of the same name first, then anywhere in the old
 * week, never one the new week already holds.
 */
function addFrequencyLifts(
  workouts: WorkoutDay[],
  existing?: WorkoutDay[]
): WorkoutDay[] {
  const additions = frequencyAdditions(workouts);
  if (additions.length === 0) return workouts;
  const held = new Set(
    workouts.flatMap((d) => d.exercises.map((e) => e.instanceId))
  );
  const carried = new Set<ProgramExercise>();
  const days = workouts.map((d) => ({ ...d, exercises: [...d.exercises] }));
  for (const { day, exerciseId } of additions) {
    const sameName = existing?.filter((d) => d.dayName === days[day].dayName);
    const prev = [...(sameName ?? []), ...(existing ?? [])]
      .flatMap((d) => d.exercises)
      .find(
        (e) =>
          e.exerciseId === exerciseId &&
          !carried.has(e) &&
          (e.instanceId === undefined || !held.has(e.instanceId))
      );
    // Sets, reps and load are placeholders: the role table and the seeding
    // below give the lift its own.
    const fresh = makeNamedAccessory(exerciseId, 3, 12, 0);
    const lift = prev ? { ...fresh, ...carriedState(prev) } : fresh;
    if (prev) carried.add(prev);
    days[day].exercises.push(lift);
  }
  return days;
}

/**
 * Backlog #10 (training-book backlog; D1 + M6 + H6): re-point the
 * expensive-pattern slots that exceed the overlap caps. The decision is pure
 * (overlapModel.ts); this only rewrites `exerciseId` / `name` on the chosen
 * slots.
 *
 * A demoted slot keeps its category, its sets, its reps, its accessory role,
 * its position and its history — the ONLY thing that moves is which variation
 * of the same movement fills it, from a barbell pull to something that spares
 * the lower back. That is the whole of what the cap is trying to achieve, and
 * keeping everything else fixed is what makes the pass safe: the positional
 * accessory carry still matches, the muscle keeps its weekly volume, and the
 * builder's authoring of the day is not second-guessed.
 *
 * See `lowCostAlternative` for the three defects the previous cross-category
 * version shipped, all of them measured.
 */
function applyOverlapCaps(
  workouts: WorkoutDay[],
  experience?: Experience,
  loadCtx?: StartingLoadContext
): WorkoutDay[] {
  const surplus = surplusExposures(workouts);
  if (surplus.length === 0) return workouts;

  const out = workouts.map((d) => ({ ...d, exercises: [...d.exercises] }));
  for (const { dayIndex, exIndex } of surplus) {
    const day = out[dayIndex];
    const old = day.exercises[exIndex];
    const swap = lowCostAlternative(
      old.movementCategory,
      new Set(day.exercises.map((e) => e.exerciseId)),
      old.isAccessory !== true,
      experience
    );
    // No back-sparing variation left in the category that isn't already in
    // the day. Leave the slot alone — the cap is a bias, not a guarantee, and
    // dropping the work or importing a foreign movement are both worse.
    if (!swap) continue;
    day.exercises[exIndex] = swapExerciseIdentity(old, swap, loadCtx);
  }
  return out;
}

export function generateProgram(
  weeklyTarget: number,
  existingWorkouts?: WorkoutDay[],
  primaryGoal?: PrimaryGoal,
  loadCtx?: StartingLoadContext,
  /**
   * The user's planned week SHAPE (backlog #10, M6 adjacency). Read-only, and
   * used for one thing: knowing whether the planned lift days are
   * back-to-back, so two posterior-chain-heavy sessions aren't scheduled on
   * consecutive days. This does NOT date-pin lifts — ADR-0002 keeps them
   * split-ordered on purpose, because pinning would mark a
   * Tuesday-instead-of-Monday session as "missed Monday" and drop its volume.
   * Absent → adjacency is simply not applied.
   */
  weekSchedule?: ReadonlyArray<{ day: number; type: string }>,
  /**
   * The lifter's level (`experienceModel.ts`). Gates movement COMPLEXITY,
   * whether the week undulates, and the role table's beginner column
   * (`roleTable.ts`): a beginner's main lifts take a fixed target and
   * everything else two sets.
   *
   * Deliberately its OWN parameter rather than read off `loadCtx.experience`,
   * even though the context carries it: `loadCtx` is undefined whenever the
   * bodyweight is unknown, so reading it there would silently hand a beginner
   * the intermediate programme for an unrelated reason. Absent → a
   * beginner's, as an unknown level is everywhere (Lift4 (5)); every plan
   * build passes the person's (`toExperience`).
   */
  experience?: Experience,
  /**
   * The session length the plan is built for (Lift4 (5), `sessionFit.ts`):
   * each session is sized to it. Every plan build passes one
   * (`sessionMinutesFor`); absent, no lift is taken from a day.
   */
  sessionMinutes?: number,
  /**
   * What the person can do (Lift4 (11)): their equipment and injuries. A
   * lift they can't do or that their injury rules out is swapped
   * (`matchTemplate.ts`) before the role table, the seeding and the time
   * fit, so the plan's numbers and its fit are the lifts they'll do.
   * Absent: a full gym and no injuries.
   */
  limits?: {
    equipment?: string;
    injuries?: readonly string[];
    /** A barbell and a rack beside a home gym's kit. */
    barbellAtHome?: boolean;
    /** A pull-up bar beside the setup's kit (`hasPullUpBar`). */
    pullUpBar?: boolean;
    /** How many pull-ups they can do (H5): under five, the plan starts with
     *  an easier pull. */
    pullUps?: PullUps;
  },
  /**
   * Run27 (19): whether the plan's weekend holds an ultra's back-to-back
   * runs beside its long run (`weekendHoldsBackToBacks`). Read with
   * `weekSchedule`, for one thing: the session the day before the
   * back-to-back is weighed as the one before the long run is (Lift13).
   * Absent: no back-to-back.
   */
  backToBacks?: boolean,
  /**
   * The weekdays of the plan's real quality runs in the week the lifts
   * start (`plannedQualityRunDays` on the run plan's own sessions). Read
   * with `weekSchedule`, for one thing: the session the day before one is
   * weighed as the long run's eve is, at half weight. Absent or empty: a
   * plan with no quality run, and nothing is weighed.
   */
  qualityRunDays?: readonly number[],
  /**
   * A lift's first weight from the person's own saved sets, or null for a
   * lift they have not done (owner, 29 November 2026): tried before the
   * profile's guess for every lift the week builds with no history
   * (`seedStartingLoads`). Built by the caller from the saved workouts
   * (`lastLoadFor` over `lastSetsByExercise`). Absent: the profile's guess.
   */
  fromSets?: (exercise: ProgramExercise, reps: number) => number | null,
  /**
   * What a runner's calf raise has to respect in a plan built again
   * (`withCalfRaise`): that the person took it out, and which of the week's
   * lift days come while the legs are off after a race, as places in the
   * week. Absent: neither.
   */
  calfRaise?: { tookOut?: boolean; legsOff?: ReadonlySet<number> }
): { splitType: SplitType; workouts: WorkoutDay[] } {
  // 0 lift days → run-only athlete, return empty workouts
  if (weeklyTarget <= 0) {
    return { splitType: "full_body", workouts: [] };
  }

  // The training stimulus (reps / main-lift progression / volume) now
  // tracks the user's declared `primaryGoal`. Before W1a the engine only
  // knew the nutrition goal, so strength users silently got hypertrophy
  // reps on every regenerate. `goalProfileFor` defaults to "general" if
  // `primaryGoal` wasn't passed (e.g. legacy call sites).
  const profile = goalProfileFor(primaryGoal);

  const splitType = chooseSplit(
    weeklyTarget,
    buildsNoPullDay(limits?.equipment)
  );

  const buildSplit = (existingWorkouts?: WorkoutDay[]): WorkoutDay[] => {
    let workouts: WorkoutDay[];

    switch (splitType) {
      case "full_body": {
        // `chooseSplit` now returns "full_body" for 3-day targets too
        // (beats 3-day PPL for hypertrophy). Cap at 3 days of rotation.
        const fbDays = Math.min(weeklyTarget, 3);
        workouts = buildFullBody(profile, fbDays, existingWorkouts, experience);
        break;
      }
      case "ppl":
        workouts = buildPPL(profile, existingWorkouts, experience).slice(0, 3);
        break;
      case "upper_lower": {
        const ul = buildUpperLower(profile, existingWorkouts, experience);
        // 2-day uses first upper + first lower only
        workouts = weeklyTarget <= 2 ? ul.slice(0, 2) : ul;
        break;
      }
      case "ppl_ul": {
        // The second builder holds the week's positions 3 and 4, so it is
        // handed the saved plan's days from there, each at the builder's
        // own index for it: its `findExisting(0, …)` means "my first day",
        // not "the week's first day". Without that the Upper/Lower half of
        // a 5-day plan carried its loads from the Push/Pull days; found
        // 2026-07-28 once the carry test used distinct per-lift weights
        // instead of stamping 61 everywhere. The lower day is the
        // deadlift's (Lift21): the week's other leg day leads with the
        // squat, and two of those left a five-day week no deadlift.
        const ul = buildUpperLower(
          profile,
          existingWorkouts && [
            existingWorkouts[3],
            undefined,
            undefined,
            existingWorkouts[4],
          ],
          experience
        );
        workouts = [
          ...buildPPL(profile, existingWorkouts, experience).slice(0, 3),
          ul[0],
          ul[3],
        ];
        break;
      }
      case "ppl_x2": {
        const ppl = buildPPL(profile, existingWorkouts, experience);
        workouts = [...ppl, buildLegsB(profile, existingWorkouts)];
        break;
      }
      case "upper_lower_fb":
        // No equipment, five or six days (Lift4 (11)): upper / lower twice,
        // then the full-body days, which start at week position 4 (the same
        // offset rule as `ppl_ul`).
        workouts = [
          ...buildUpperLower(profile, existingWorkouts, experience),
          ...buildFullBody(
            profile,
            Math.min(weeklyTarget, 6) - 4,
            existingWorkouts?.slice(4),
            experience
          ),
        ];
        break;
      case "ppl_x2_fb": {
        // Retained for backward-compat — `chooseSplit` no longer returns
        // this (capped at 6 days) but existing programState rows on disk
        // may still pass through here on regeneration.
        const ppl7 = buildPPL(profile, existingWorkouts, experience);
        // Same offset rule as `ppl_ul` — this day sits at week position 6.
        const fb = buildFullBody(profile, 1, existingWorkouts?.slice(6));
        workouts = [
          ...ppl7,
          buildLegsB(profile, existingWorkouts),
          {
            ...fb[0],
            dayName: "Full Body (Recovery)",
            completed: false,
            exercises: fb[0].exercises.map((ex) => ({ ...ex })),
          },
        ];
        break;
      }
      default:
        workouts = buildUpperLower(profile, existingWorkouts, experience);
    }
    return workouts;
  };

  /**
   * Align a saved plan to the builders' CANONICAL day order before handing it
   * over (backlog #10).
   *
   * The builders carry a saved exercise by POSITION (`findExisting(dayIdx,
   * exIdx)`), which silently assumes the saved plan is in the same day order
   * the builder emits. Adjacency ordering breaks that assumption, and the
   * failure is data corruption rather than a visible error: with a saved
   * order of Pull,Push,Legs and a builder order of Push,Pull,Legs, the user's
   * logged pull-up weight lands on bench press.
   *
   * Matching on `dayName` fixes it, and fixes it generally — the carry stops
   * depending on day order at all, so ANY future reordering is safe. A probe
   * build (no existing, so it is pure and cheap) supplies the canonical order.
   *
   * SLOTS are aligned the same way, and for the same reason one layer down
   * (added 2026-07-28). Day names only line up between two GENERATED plans;
   * a plan seeded from a template has names the generator never emits
   * ("Full Body A", "Upper A", "Push A"), so alignment bailed and every
   * template user's first settings change carried their saved loads onto
   * whatever the builder happened to put at the same index. `makeExercise`
   * now refuses a cross-movement carry outright, which makes that safe; this
   * pass is what makes it lossLESS as well, by putting each saved lift at the
   * index its own movement will be built at.
   */
  const alignSlots = (saved: WorkoutDay, reference: WorkoutDay): WorkoutDay => {
    const pool = [...saved.exercises];
    const slots: (ProgramExercise | undefined)[] = reference.exercises.map(
      () => undefined
    );
    const fill = (
      match: (e: ProgramExercise, ref: ProgramExercise) => boolean
    ) =>
      reference.exercises.forEach((ref, i) => {
        if (slots[i]) return;
        const at = pool.findIndex((e) => match(e, ref));
        if (at >= 0) slots[i] = pool.splice(at, 1)[0];
      });
    const sameRole = (e: ProgramExercise, ref: ProgramExercise) =>
      (e.isAccessory === true) === (ref.isAccessory === true);
    // In passes, so an exact same-lift match is never stolen by a
    // same-category slot that happens to come first; and a slot of the
    // same role before one of the other, so a day's main lift stays its
    // main lift when a supporting slot's default happens to be the same
    // lift (a beginner's lat pulldown, which leads the day and is also what
    // the builder draws for the third pull).
    fill((e, ref) => e.exerciseId === ref.exerciseId && sameRole(e, ref));
    fill(
      (e, ref) =>
        e.movementCategory === ref.movementCategory && sameRole(e, ref)
    );
    fill((e, ref) => e.exerciseId === ref.exerciseId);
    fill((e, ref) => e.movementCategory === ref.movementCategory);
    // Leftovers keep their identity at the tail; unmatched slots take a
    // placeholder the category guard in `makeExercise` will reject.
    return {
      ...saved,
      exercises: slots.map((e, i) => e ?? pool[i] ?? saved.exercises[i]),
    };
  };

  const alignExistingTo = (
    saved: WorkoutDay[] | undefined,
    reference: WorkoutDay[]
  ): WorkoutDay[] | undefined => {
    if (!saved || saved.length < reference.length) return saved;
    const byName = new Map<string, WorkoutDay[]>();
    for (const d of saved) {
      const list = byName.get(d.dayName);
      if (list) list.push(d);
      else byName.set(d.dayName, [d]);
    }
    // Names match one-for-one → a generated plan; align days by name. Any
    // mismatch means the plan came from somewhere else (a template) and the
    // day ORDER is all we can keep.
    const namesLineUp = reference.every(
      (c) => (byName.get(c.dayName) ?? []).length > 0
    );
    // A shorter week takes each day from the one it is named for, or as it
    // always did where the names are another split's. Three days in the order
    // Deadlift, Posterior, Squat brought down to two gave the deadlift day the
    // Posterior day's Romanian deadlift, and the plan had no deadlift from the
    // floor until the days changed again.
    if (saved.length > reference.length && !namesLineUp) return saved;
    const dayAligned: WorkoutDay[] = [];
    if (namesLineUp) {
      const pool = new Map([...byName].map(([k, v]) => [k, [...v]]));
      for (const c of reference) {
        const list = pool.get(c.dayName);
        if (!list || list.length === 0) return saved;
        dayAligned.push(list.shift() as WorkoutDay);
      }
    } else {
      dayAligned.push(...saved);
    }
    return dayAligned.map((d, i) => alignSlots(d, reference[i]));
  };

  const existingForBuild = alignExistingTo(
    existingWorkouts,
    buildSplit(undefined)
  );
  let workouts = buildSplit(existingForBuild);

  // D-LIFT-12: ensure no day picks the same exercise twice (e.g. a main
  // carried on a variation an accessory then matched). Re-picks the duplicate
  // to another variation in the same movement category.
  // The week's order (backlog #10's adjacency, Lift13's long run eve) is
  // chosen at the end, once each day is sized (Eng1 call 9): every pass
  // below works on the builders' order.

  // Everything below still matches the saved plan POSITIONALLY, so realign it
  // to the order the week actually ended up in. Missing this is exactly the
  // bug above, one layer down: the builders carried correctly and then the
  // accessory carry put day 0's accessories on whatever day now sits first.
  const alignedExisting = alignExistingTo(existingWorkouts, workouts);

  // Backlog #17: accessories keep their identity and logged state across a
  // regenerate — makeAccessory rebuilds from defaults and re-rolls its
  // random pick, so without this a settings change wipes them.
  workouts = carryExistingAccessories(workouts, alignedExisting);
  workouts = dedupeDayExercises(workouts);
  // Backlog #10: cap expensive-pattern overlap BEFORE day roles and the
  // volume balancers, so a re-pointed slot is shifted and budgeted exactly
  // like an originally-built one rather than escaping both.
  workouts = applyOverlapCaps(workouts, experience, loadCtx);
  // Experience gate: no movement above the lifter's level. Runs with the
  // other identity-only post-passes, and BEFORE the repeat cap so the cap
  // counts the exercises the user will actually receive.
  workouts = applyComplexityGate(
    workouts,
    experience,
    exerciseBank,
    (ex, toId) =>
      weightAfterExerciseSwap(ex as ProgramExercise, toId, loadCtx).weight,
    exerciseDisplayName
  );
  // Variety: no single lift more than twice a week. Must run BEFORE the
  // volume balancers so they budget against the shape the user actually
  // gets, and AFTER the overlap caps so a re-pointed slot is counted.
  workouts = capRepeatedLifts(workouts, experience, (ex, to) =>
    swapExerciseIdentity(ex, to, loadCtx)
  );
  // Eng1 call 5 (replacing Lift4 (5)'s every muscle twice): big muscles on
  // two days a week, the small ones a lift of their own once. After the
  // identity passes, so it counts the lifts the person gets, and before the
  // role table, the seeding and the time fit, which treat what it adds like
  // any other lift.
  workouts = addFrequencyLifts(workouts, existingWorkouts);
  // Lift4 (11): injuries first (safety), then equipment, whose picker is
  // injury-aware; both keep a slot's place, so what the passes above
  // settled, the added lifts included, stays where it is. Both keep the
  // repeat cap too, as `capRepeatedLifts` can't run again after them (its
  // picker doesn't know the kit or the injuries): a swap doesn't give a
  // lift a third day in the week.
  if (limits) {
    const injuries = [...(limits.injuries ?? [])];
    workouts = applyInjuryFiltersToWorkouts(
      restoreSwappedLifts(
        workouts,
        injuries,
        limits.equipment ?? "full_gym",
        loadCtx,
        limits.barbellAtHome,
        limits.pullUpBar,
        undefined,
        limits.pullUps
      ),
      injuries,
      limits.equipment,
      loadCtx,
      limits.barbellAtHome,
      limits.pullUpBar,
      experience,
      limits.pullUps
    );
    workouts = applyEquipmentFilterToWorkouts(
      workouts,
      limits.equipment ?? "full_gym",
      injuries,
      experience,
      loadCtx,
      limits.barbellAtHome,
      limits.pullUpBar,
      { pullUps: limits.pullUps }
    );
    // Lift14 and H1: a supporting lift the kit can't do goes, and the time
    // fit below gives its minutes to the lifts that stay.
    workouts = dropUnavailableAccessories(
      workouts,
      limits.equipment,
      limits.barbellAtHome,
      limits.pullUpBar,
      injuries,
      limits.pullUps
    );
    // A main lift nothing in its movement can stand in for takes the nearest
    // that fits the kit and every sore area, or a hold or floor lift, so no
    // day is left with one it can't do, or with none (Lift4 (11), H1).
    workouts = standInForMissingKit(
      workouts,
      limits.equipment,
      injuries,
      loadCtx,
      limits.pullUpBar,
      experience,
      limits.barbellAtHome,
      true,
      { pullUps: limits.pullUps }
    );
    // The kit swaps of a plan being built name lifts it never gave.
    workouts = withoutKitSwapNotes(workouts);
    // The floor plan's superman hold: 3 sets a session, about 6 a week, its
    // extra days' holds gone before the days are sized, so the time they
    // leave goes to the lifts that stay.
    if (limits.equipment === "no_equipment")
      workouts = capSupermanVolume(workouts, { drop: true });
  }
  // Lift4 (5): each lift's reps and progression come from its role
  // (`roleTable.ts`), once the identity passes have settled who is where
  // and each day has its one main lift (Lift21).
  workouts = withDayRoles(
    applyRoleTable(
      oneMainLiftADay(workouts),
      primaryGoal,
      experience,
      limits?.injuries
    )
  );
  // D-LIFT-5: seed bodyweight-relative cold-start loads on never-trained lifts
  // (lifts with logged history keep theirs; with no bodyweight, the plan
  // starts from the bar). After every pass that settles who is where, so it
  // calibrates whatever the caps above re-pointed, and before the time fit,
  // which prices each lift's warm-up from its load. Pgm8 L15: a lift this
  // build adds never starts under the bar; the saved plan's lifts are the
  // person's own and keep theirs.
  workouts = seedStartingLoads(
    workouts,
    loadCtx,
    mainRepAnchor(primaryGoal, experience),
    {
      building: { kept: existingWorkouts, injuries: limits?.injuries },
      injuries: limits?.injuries,
      ...(fromSets ? { fromSets } : {}),
    }
  );
  // Lift21: time sets how many lifts a day has, not how many sets each
  // gets. Each day is sized to the minutes the person has
  // (`sizeSessionsToTime`): every lift at its place's sets, lifts off the
  // end of the day's order (each slot's `rank`) while it runs over, and sets back
  // on the lifts it keeps while there is time left. No weekly ceiling takes
  // a set or a lift from a built plan; the Weekly volume card reports them.
  // One the person took out stays out, before the days are sized, so the
  // time it would have had goes to the lifts they kept.
  if (calfRaise?.tookOut) workouts = withoutCalfRaise(workouts);
  const drafted = workouts;
  workouts = sizeSessionsToTime(
    workouts,
    sessionMinutes ?? Number.POSITIVE_INFINITY,
    experience,
    loadCtx?.unit ?? "kg"
  );
  // The sizing gives each lift its place's sets, a hold's among them, so
  // the superman hold's cap is held again on the sized days, and the floor
  // plan's holds climb to a minute (`withHoldRanges`).
  if (limits?.equipment === "no_equipment")
    workouts = withHoldRanges(capSupermanVolume(workouts, { drop: true }));

  // Backlog #10 (M6 adjacency) and Lift13: order the week so back-to-back
  // days aren't the two that hammer the same lower back, and the heaviest
  // leg day is off the long run's eve. Eng1 call 9 (28 November 2026,
  // build-plan defect 7): chosen once each day is sized, so it weighs the
  // days the person gets rather than the builders' drafts, and among the
  // rotations of the builders' week only, so the six-day rotation (Pull,
  // Push, Legs, Push, Pull, Legs) keeps its two halves. Whole days move, each
  // with its own lifts, so nothing carried by name or position is touched.
  workouts = orderForAdjacency(workouts, weekSchedule, backToBacks, {
    qualityRunDays,
    rotationsOnly: true,
  });
  // A runner's week keeps a calf raise (`calfRaise.ts`): once the days are in
  // their order, so it can pass over those the legs are off.
  if (
    weekSchedule?.some((day) => day.type === "run" || day.type === "both") &&
    calfRaise?.tookOut !== true
  )
    workouts = withCalfRaise(workouts, drafted, {
      minutes: sessionMinutes ?? Number.POSITIVE_INFINITY,
      experience,
      unit: loadCtx?.unit ?? "kg",
      legsOff: calfRaise?.legsOff,
      unloaded: (ex) =>
        applyRoleTable(
          [
            {
              ...drafted[0],
              exercises: [
                swapExerciseIdentity(
                  ex,
                  { id: "single-leg-calf-raise" },
                  loadCtx
                ),
              ],
            },
          ],
          primaryGoal,
          experience,
          limits?.injuries
        )[0].exercises[0],
    });

  // Backlog #5: stamp the steady-state volume anchor AFTER balancing and
  // seeding — advanceWeek derives each week's sets from baseSets.
  // Backlog #7: stamp the rep-range ceiling in the same pass, from the
  // FINAL `reps` and the role's span, so the range keeps its width wherever
  // its bottom sits (`represcribeWorkouts` stamps a shifted day's the same
  // way). A fixed target has none. The build-time rank goes here too.
  workouts = workouts.map((day) => ({
    ...day,
    exercises: day.exercises.map((ex) => {
      const { keepRank: _rank, ...built } = ex;
      const out: ProgramExercise = { ...built, baseSets: ex.sets };
      if (ex.repUnit === "seconds") return out;
      const row = builtRow(primaryGoal, ex, experience, limits?.injuries ?? []);
      const span = row.top === undefined ? 0 : row.top - row.bottom;
      // The ceiling is clamped at both ends inside `repRangeMaxFor` —
      // otherwise a target clamped to 15 still advertises a 20-rep top end
      // and the double progression climbs straight back through it.
      const rangeMax = repRangeMaxFor(ex, ex.reps, span);
      if (rangeMax !== undefined) out.repRangeMax = rangeMax;
      return out;
    }),
  }));

  return { splitType, workouts };
}

/* ================================
   EXERCISE-SPECIFIC PROGRESSION
================================ */

/**
 * The load a session moves a lift's prescription to before any step: the
 * weight actually lifted, however far above or below the prescription it
 * was. The owner's rule, which reverses Lift2 (plan file): the plan adjusts
 * to what was lifted, so a seed that is too light or too heavy is put right
 * by the first session rather than typed over in every session after it.
 *
 * A bodyweight movement's load is the load added to it, which the plan
 * follows like any other weight (Pgm8 L6), and none is a load too: the body
 * alone, from which the lift climbs in reps. `null` only when a loaded lift
 * has no load to follow: a set saved with none (a cleared weight field
 * saves 0).
 */
export function liftedLoad(
  exerciseId: string | undefined,
  actualWeight: number
): number | null {
  const loaded = Number.isFinite(actualWeight) && actualWeight > 0;
  if (isBodyweightExerciseId(exerciseId)) return loaded ? actualWeight : 0;
  return loaded ? actualWeight : null;
}

/** The end of the prompt the rep climb leaves at its top (D-LIFT-11). A
 *  plan saved before carries the dashed prompt, which is read the same way. */
const ADD_LOAD_PROMPT =
  ". Add load (a weighted vest or band) to keep progressing.";
const LEGACY_ADD_LOAD_PROMPT =
  " \u2014 add load (weighted vest / band) to keep progressing.";

/**
 * A lift without the prompt the rep climb left at its top ("Hitting 12+
 * reps. Add load…"), once the plan carries load added to it: the prompt
 * has been acted on, and the plan follows that load (Pgm8 L6). Any other
 * note stays, and so does the prompt while there is no load.
 */
export function withoutAddLoadPrompt(
  exercise: ProgramExercise
): ProgramExercise {
  if (
    !(exercise.weight > 0) ||
    !(
      exercise.notes?.endsWith(ADD_LOAD_PROMPT) ||
      exercise.notes?.endsWith(LEGACY_ADD_LOAD_PROMPT)
    )
  )
    return exercise;
  const { notes: _prompt, ...rest } = exercise;
  return rest;
}

export function applyProgression(
  exercise: ProgramExercise,
  actualReps: number,
  actualWeight: number,
  smallPlates: boolean,
  actualRpe?: number,
  /** How much a miss here counts: half for a leg lift within a day after a
   *  long or hard run (Lift4 (7)), one otherwise. */
  missCounts = 1,
  /** The session's local date (yyyy-MM-dd) for its history record, so the
   *  record belongs to the day the session started (Lift3) and the engine
   *  reads no clock. Today when absent. */
  date: string = format(new Date(), "yyyy-MM-dd"),
  /** The lifter's kit (Lift18, `settings.loadUnit`): the weight steps on
   *  lb plates and an lb rack. */
  unit: LiftUnit = "kg",
  /** The person has nothing to add load with (no equipment, Lift4 (11)):
   *  a bodyweight lift climbs its reps to `NO_LOAD_MAX_REPS`, and nothing
   *  asks for load. */
  noLoad = false
): ProgramExercise {
  const record = {
    date,
    weight: actualWeight,
    repsCompleted: actualReps,
    repsTarget: exercise.reps,
  };
  const history = [...(exercise.performanceHistory || []), record].slice(
    -PERFORMANCE_HISTORY_CAP
  );

  const updated: ProgramExercise = {
    ...exercise,
    lastAttemptedWeight: actualWeight,
    performanceHistory: history,
    lastPerformance: {
      sets: exercise.sets,
      reps: actualReps,
      weight: actualWeight,
      completed: actualReps >= exercise.reps,
    },
  };

  // Use the static EXERCISES.equipment field to identify true
  // bodyweight movements (Pull-Ups, Dips, etc.). The previous
  // `weight === 0` shortcut couldn't distinguish bodyweight from
  // "weighted exercise with no calibrated starting weight yet" — so
  // a fresh Lat Pulldown or Leg Press at 0kg got progressed via the
  // BW path (rep increases instead of load increases) and rendered
  // in history as "BW × 10" with 0kg volume.
  const isBodyweight = isBodyweightExerciseId(exercise.exerciseId);
  // Uncalibrated weighted exercise — skip progression entirely. We
  // can't add a sensible load increment from 0, and the "add reps"
  // BW fallback would mislabel the movement going forward.
  const isUncalibrated = !isBodyweight && exercise.weight === 0;
  if (isUncalibrated) {
    const calibratedWeight =
      Number.isFinite(actualWeight) && actualWeight > 0
        ? actualWeight
        : exercise.weight;
    return {
      ...updated,
      weight: calibratedWeight,
      lastSuccessfulWeight: calibratedWeight,
      lastAttemptedWeight: calibratedWeight,
      consecutiveFailures: 0,
      plateauCount: 0,
    };
  }
  const resetReps = exercise.baseReps ?? exercise.reps; // anchor to original prescription

  // D-LIFT-6 (RPE autoregulation): a logged near-maximal effort (RPE ≥ 9.5)
  // means the load is already at the edge — HOLD this cycle rather than add
  // load/reps, even on a completed set. No RPE logged → progress as before.
  const rpeOk = actualRpe == null || actualRpe < RPE_HOLD_THRESHOLD;
  // The plan follows the load lifted (see `liftedLoad`).
  // A loaded lift's prescription moves to the weight actually lifted,
  // heavier or lighter and by any margin. There is no typo guard: a wrong
  // number is put right by lifting the right one next session. Success is
  // the target reps at that weight, and the steps below run from it: the
  // range climb, the step at the top of a range or on a fixed target, and
  // the RPE hold. Reps missed: the prescription still
  // moves to the load lifted and the miss counts, and two in a row lower the
  // lift (`countMiss`). No load logged: nothing to follow, so the session is
  // recorded and the prescription and its failure count stay as they were.
  // A bodyweight movement's load is the load added to it, followed the same
  // way (Pgm8 L6): done with some, it climbs, steps and comes down as any
  // loaded lift does; done with none, the plan follows it to none and the
  // lift climbs in reps (`climbsInReps`). No note is written beyond the rep
  // climb's prompt at its top — `notes` is the injury-warning slot.
  const anchor = liftedLoad(exercise.exerciseId, actualWeight);
  if (anchor === null) return updated;
  updated.weight = anchor;
  const repsOnly = climbsInReps(exercise.exerciseId, anchor);
  const completed = actualReps >= exercise.reps;
  // Lift4 (6): the weight steps on its equipment's grid (`loadSteps.ts`),
  // and a step of more than about 15% is never taken on its own: the target
  // climbs a rep past what was done instead, as far as the next weight's
  // equal effort, and the plan follows the heavier weight once the person
  // picks it up (`applySessionSets`). `top` is the top of the range the
  // target climbs, or a fixed target itself. The session where the target
  // first climbs past it at this weight leaves the record for the next
  // session's one line (`stretched`, Pgm7 A3); a target already past it
  // at this weight, climbing on, leaves none.
  //
  // A bodyweight lift's plate is always taken (Pgm8 L6): the weight it moves
  // is the person as well as the belt, and a 2.5 kg plate is 15% only of
  // 16.7 kg, so its target never stretches.
  const grid = loadGridFor(exercise.exerciseId, smallPlates, unit);
  const stepOrStretch = (top: number) => {
    const next = isBodyweight
      ? grid.above(anchor)
      : automaticStepUp(grid, anchor);
    if (next !== null) {
      updated.weight = next;
      updated.reps = resetReps;
      return;
    }
    const heavier = grid.above(anchor);
    const ceiling = stretchedRepCeiling(anchor, heavier, resetReps);
    updated.reps = Math.max(exercise.reps, Math.min(actualReps + 1, ceiling));
    const pastAlready =
      exercise.reps > top && sameWeight(exercise.weight, anchor);
    if (updated.reps > top && !pastAlready)
      updated.stretched = {
        exerciseId: exercise.exerciseId,
        weight: anchor,
        next: heavier,
        ceiling,
      };
  };
  // D-LIFT-11: bodyweight rep target rises by 1 per success, but is capped —
  // a pull-up shouldn't drift to "25 reps"; at the cap, prompt adding load.
  // Backlog #7's time axis (N2). A timed hold counts SECONDS, not reps, so
  // neither the +1 step nor the 20-rep ceiling means anything to it: a plank
  // prescribed 30-45s starts ABOVE the rep cap, so any overshoot immediately
  // advised "add load" at an ordinary hold length. Time climbs in 5-second
  // steps toward the authored ceiling, and the add-load prompt waits until
  // the hold is genuinely long.
  const isTimed = exercise.repUnit === "seconds";
  // With nothing to add load with, a bodyweight lift in reps climbs past
  // its range to `NO_LOAD_MAX_REPS` and stops there, and a hold stays at
  // its 60 seconds, without a word: the "add load" prompt asks for kit the
  // person doesn't have.
  // An easier step of a push-up or a pull-up does neither: its range's top is
  // where the next step is offered (H5).
  const easierStep = isEasierStep(exercise.exerciseId);
  const climbsToNoLoadTop = noLoad && !isTimed && !easierStep;
  const atTop = (message: string) => {
    if (!noLoad && !easierStep) updated.notes = `${message}${ADD_LOAD_PROMPT}`;
  };
  const bumpBodyweightReps = () => {
    if (isTimed) {
      const ceiling = exercise.repRangeMax ?? MAX_HOLD_SECONDS;
      if (exercise.reps >= ceiling) {
        atTop("Holding this long already");
      } else {
        updated.reps = Math.min(ceiling, exercise.reps + HOLD_STEP_SECONDS);
      }
      return;
    }
    const ceiling = climbsToNoLoadTop
      ? NO_LOAD_MAX_REPS
      : (exercise.repRangeMax ?? MAX_BODYWEIGHT_REPS);
    if (exercise.reps >= ceiling) {
      atTop(`Hitting ${ceiling}+ reps`);
    } else {
      updated.reps = Math.min(ceiling, exercise.reps + 1);
    }
  };

  if (exercise.progressionType === "double") {
    if (completed) {
      // Authored ceiling, or the one the legacy arm below already implies —
      // see `impliedDoubleRangeMax`. Without the fallback a range-less double
      // never progresses at all for a lifter who hits the prescription.
      const rangeMax =
        exercise.repRangeMax ??
        impliedDoubleRangeMax(resetReps, repsOnly, isTimed, easierStep);
      // The rep climb's top: past the range to 30 with nothing to load.
      const repsTop =
        repsOnly && climbsToNoLoadTop ? NO_LOAD_MAX_REPS : rangeMax;
      if (repsOnly && repsTop != null && repsTop > resetReps) {
        // Range-aware BODYWEIGHT progression. This branch did not exist:
        // the range-aware arm below was gated `!isBodyweight`, so a
        // bodyweight main fell through to the legacy +2-overshoot arm —
        // the exact "target itself never moved" defect P1's comment says
        // it fixed, left in place for the one movement class with no load
        // dial. Measured before the fix by a 13-week compliant-user
        // emulation: pull-ups sat frozen at 4×6 the entire time while
        // every loaded lift climbed.
        //
        // Same climb contract as the weighted arm (next target = one past
        // what was done, capped at the range; RPE >= threshold holds), but
        // the top of the range prompts ADDING LOAD instead of silently
        // adding weight the movement doesn't have. Timed holds keep their
        // 5-second step via bumpBodyweightReps — a +1 target move means
        // one second, which is noise, not progression. Load added, the
        // plan follows it and the weighted arm takes over (Pgm8 L6).
        if (rpeOk) {
          if (isTimed) {
            bumpBodyweightReps();
          } else if (actualReps >= repsTop) {
            // The target is the top now, not where it stood: 30 done of
            // 8 asked asked for 8 again next time (H4).
            updated.reps = repsTop;
            atTop(`Hitting ${repsTop}+ reps`);
          } else {
            updated.reps = Math.min(repsTop, actualReps + 1);
          }
        }
      } else if (!repsOnly && rangeMax != null && rangeMax > resetReps) {
        // Range-aware double progression (P1, training-book backlog): the
        // rep TARGET climbs through [baseReps, repRangeMax] as targets are
        // completed; load rises only once the top of the range is reached,
        // then the target resets to the bottom. Pre-range behaviour (below)
        // waited for the user to spontaneously overshoot by 2 — the target
        // itself never moved. RPE ≥ threshold holds the climb, same hold
        // contract as every other progression path.
        if (rpeOk) {
          if (actualReps >= rangeMax) {
            stepOrStretch(rangeMax);
          } else {
            // Next target: one past what was actually done (monotonic —
            // completed ⇒ actualReps >= exercise.reps), capped at the range.
            updated.reps = Math.min(rangeMax, actualReps + 1);
          }
        }
      } else if (actualReps >= exercise.reps + 2 && rpeOk) {
        // Legacy double progression (no authored range): accumulate reps
        // until a 2-rep overshoot, then increase weight
        if (repsOnly) {
          // Bodyweight: progress via rep target increase (capped)
          bumpBodyweightReps();
        } else {
          // No range above the target to climb (a loaded hold has none):
          // the target is its own top.
          stepOrStretch(resetReps);
        }
      }
      // Otherwise: success recorded but reps still accumulating toward ceiling.
      // The success is at the load followed, which is the weight lifted, or
      // 0 for a bodyweight lift done with none (`liftedLoad`).
      updated.lastSuccessfulWeight = anchor;
      updated.consecutiveFailures = 0;
      updated.plateauCount = 0;
    } else {
      countMiss(
        updated,
        exercise,
        anchor,
        repsOnly,
        isTimed,
        grid,
        missCounts,
        unit
      );
    }
  } else {
    if (completed) {
      if (repsOnly) {
        // A fixed target has no range, so it takes the ceiling a range-less
        // double does (`impliedDoubleRangeMax`): every set at the target is
        // a step, and a bodyweight lift's step is a rep (Lift4 (6), on the
        // axis (7) lowers it on). Without it a pull-up main on a fixed
        // target climbed only on a 2-rep overshoot, and then a single rep.
        // With load added, its step is a plate, below (Pgm8 L6).
        const rangeMax = climbsToNoLoadTop
          ? NO_LOAD_MAX_REPS
          : (exercise.repRangeMax ??
            impliedDoubleRangeMax(resetReps, repsOnly, isTimed, easierStep));
        if (rangeMax != null && rangeMax > resetReps) {
          // Range-aware bodyweight climb on the LINEAR path too — a
          // running-goal pull-up main (4-6, linear) was frozen for a
          // compliant user exactly like the double-path case above.
          // Same contract; timed holds keep the 5-second step.
          if (rpeOk) {
            if (isTimed) {
              bumpBodyweightReps();
            } else if (actualReps >= rangeMax) {
              updated.reps = rangeMax;
              atTop(`Hitting ${rangeMax}+ reps`);
            } else {
              updated.reps = Math.min(rangeMax, actualReps + 1);
            }
          }
        } else if (actualReps >= exercise.reps + 2 && rpeOk) {
          // No ceiling to climb to: a timed hold, whose time axis
          // `impliedDoubleRangeMax` leaves as it was, or a target already
          // at the cap. Climb on a 2-rep overshoot (capped), as before.
          bumpBodyweightReps();
        }
      } else if (rpeOk) {
        // A fixed target met on every set: the weight goes up a step.
        stepOrStretch(resetReps);
      }
      updated.lastSuccessfulWeight = anchor;
      updated.consecutiveFailures = 0;
      updated.plateauCount = 0;
    } else {
      countMiss(
        updated,
        exercise,
        anchor,
        repsOnly,
        isTimed,
        grid,
        missCounts,
        unit
      );
    }
  }

  return updated;
}

/** Misses in a row that lower a lift (Lift4, owner call (1)): two, as
 *  Madcow and Helms use, since most lifts come round once or twice a week. */

/**
 * A miss at the plan's weight (Lift4 (7)). The first holds, silently: the
 * sets explain it. The second in a row lowers the lift. A loaded lift comes
 * down 10% on its grid, by at least one step (`loweredLoad`), with the rep
 * target kept,
 * and climbs back to the weight it came from (`applySessionSets`); never
 * under the empty bar or to nothing (`lowerWithinKit`), and a lift with
 * nowhere lighter to go keeps its weight, the stall recorded. A
 * bodyweight lift done with no load added comes down a rep, and a hold five
 * seconds (LIFT-EV-01: a rep-sized step walked a plank down one second at a
 * time); done with load added, its load comes down as any other weight does
 * (Pgm8 L6), to none from the lightest plate. Either way the record
 * (`lowered`) gives the next session its one line, and `plateauCount`
 * records the stall.
 */
function countMiss(
  updated: ProgramExercise,
  exercise: ProgramExercise,
  anchor: number,
  repsOnly: boolean,
  isTimed: boolean,
  grid: LoadGrid,
  missCounts: number,
  unit: LiftUnit
): void {
  updated.consecutiveFailures =
    (exercise.consecutiveFailures || 0) + missCounts;
  if (updated.consecutiveFailures < MISSES_BEFORE_LOWERING) return;
  if (repsOnly) {
    updated.reps = isTimed
      ? Math.max(MIN_HOLD_SECONDS, exercise.reps - HOLD_STEP_SECONDS)
      : Math.max(4, exercise.reps - 1);
    updated.lowered = {
      exerciseId: exercise.exerciseId,
      from: exercise.reps,
      unit: isTimed ? "s" : "reps",
      target: exercise.reps,
    };
  } else {
    const weight = lowerWithinKit(
      exercise.exerciseId,
      anchor,
      loweredLoad(grid, anchor),
      unit
    );
    if (weight !== null) {
      updated.weight = weight;
      updated.lowered = {
        exerciseId: exercise.exerciseId,
        from: anchor,
        unit: "kg",
        target: exercise.reps,
      };
    }
  }
  updated.consecutiveFailures = 0;
  updated.plateauCount = (exercise.plateauCount || 0) + 1;
}

/**
 * One finished session's progression for an exercise, read from all its
 * working sets (Lift4). `sessionSets.ts` decides which sets count and what
 * they earned; the climb and the steps are `applyProgression`'s.
 *
 * - step: the climb or the load step from the weight followed, with the
 *   weakest counted set as the reps done, so the next target is one past
 *   what every set reached, and the hardest logged effort as the session's;
 * - miss: `applyProgression`'s miss, at the plan's own weight;
 * - hold: the plan follows the weight lifted, and a run of misses ends
 *   there. A heavier weight starts the reps from the bottom again, as the
 *   plan's own step does: the target climbed at the lighter weight isn't
 *   one for it.
 *
 * A lift the plan lowered climbs back first, after each session that is not a
 * miss, to the weight it came down from (`lowered`): a step at a time, or half
 * of what is left where a race brought it down (`nextOnTheWayBack`). Then the usual
 * rules resume. Its line was the next session's alone, so the record goes
 * on only as that way back.
 *
 * The session's record shows the average set at the weight followed
 * (`recordedReps`), so a session that met its target never records under
 * it. An uncalibrated lift, or a loaded one logged with no
 * load, goes to `applyProgression` whatever the sets earned: it calibrates
 * the first, and keeps the second as it was.
 */
export function applySessionSets(
  exercise: ProgramExercise,
  read: SessionRead,
  smallPlates: boolean,
  /** How much a miss counts (`applyProgression`). */
  missCounts = 1,
  /** The session's local date for its history record (`applyProgression`). */
  date: string = format(new Date(), "yyyy-MM-dd"),
  /** The lifter's kit (`applyProgression`). */
  unit: LiftUnit = "kg",
  /** Nothing to add load with (`applyProgression`). */
  noLoad = false
): ProgramExercise {
  const isBodyweight = isBodyweightExerciseId(exercise.exerciseId);
  const reps = recordedReps(read);
  const weakest = Math.min(...read.counted.map((set) => set.reps));
  const lifted = liftedLoad(exercise.exerciseId, read.weight);
  const outcome = sessionOutcome(read, exercise);
  const uncalibrated =
    !isBodyweight && (exercise.weight === 0 || lifted === null);

  const exemptLastSet =
    effortCueFor(exercise, { isLastSet: true, deloadWeek: false })?.kind ===
    "push";
  const effort = hardestEffort(read, { exemptLastSet });
  const rpeOk = effort === undefined || effort < RPE_HOLD_THRESHOLD;

  const progressed = (ex: ProgramExercise) =>
    withRecordedReps(
      applyProgression(
        ex,
        weakest,
        read.weight,
        smallPlates,
        effort,
        missCounts,
        date,
        unit,
        noLoad
      ),
      reps
    );
  const lowering = loweringOf(exercise);
  const { lowered: _line, ...base } = exercise;

  // Climbing back to where the plan lowered the lift from: on after a session
  // that is not a miss, reaches at least the rep floor even at a lighter
  // load, and is not redlined on RPE — at most to that weight, and the rep
  // target as it was. At it or past it, the usual rules take over.
  if (
    lowering?.unit === "kg" &&
    !uncalibrated &&
    lifted !== null &&
    lifted < lowering.from
  ) {
    const climbing: ProgramExercise = {
      ...base,
      lowered: {
        ...lowering,
        shown: true,
        ...(lowering.rested ? { lifted: true } : {}),
      },
    };
    if (outcome === "miss") return progressed(climbing);
    const repFloor = Math.min(
      exercise.reps,
      exercise.baseReps ?? exercise.reps
    );
    const totalReps = read.counted.reduce((sum, set) => sum + set.reps, 0);
    const shortOfFloor =
      read.counted.length === 0 || totalReps < repFloor * read.counted.length;
    if (!rpeOk || shortOfFloor || (isBodyweight && noLoad)) {
      return {
        ...recorded(climbing, read, reps, false, date),
        weight: lifted,
      };
    }
    // Half the way back after a race takes the plan's weight with every set
    // made; one the person took lighter goes on a step from there.
    const weight = nextOnTheWayBack(
      lowering,
      lifted,
      weakest >= repFloor && lifted > exercise.weight - 0.01,
      exercise.exerciseId,
      smallPlates,
      unit
    );
    return {
      ...recorded(
        weight < lowering.from ? climbing : base,
        read,
        reps,
        outcome === "step",
        date
      ),
      weight,
      ...(outcome === "step" ? { lastSuccessfulWeight: read.weight } : {}),
    };
  }

  const offered = (next: ProgramExercise) =>
    withStepOffer(next, exercise, read, outcome, { weakest, rpeOk, noLoad });
  if (uncalibrated || outcome !== "hold") return offered(progressed(base));
  const heavier = lifted !== null && lifted > exercise.weight + 0.01;
  return offered({
    ...recorded(base, read, reps, false, date),
    ...(lifted === null ? {} : { weight: lifted }),
    ...(heavier && base.baseReps !== undefined ? { reps: base.baseReps } : {}),
  });
}

/**
 * A lift on its way back from a rest, its next weight up (`nextOnTheWayBack`)
 * after a session that got every rep, for the two that don't progress it
 * (`applySessionSets`): an easier session's, and any with automatic
 * progression off, whose lift is at the weight followed. `asPlanned`: not a
 * weight the person took under the plan's.
 */
export function backUpTheWay(
  exercise: ProgramExercise,
  read: SessionRead,
  smallPlates: boolean,
  unit: LiftUnit,
  asPlanned = true
): ProgramExercise {
  const climb = restingFrom(exercise);
  if (!climb) return exercise;
  const floor = Math.min(exercise.reps, exercise.baseReps ?? exercise.reps);
  const effort = hardestEffort(read);
  const earned =
    read.counted.length > 0 &&
    read.counted.every((set) => set.reps >= floor) &&
    (effort === undefined || effort < RPE_HOLD_THRESHOLD);
  const { weight: at } = exercise;
  const weight =
    earned && at < climb.from
      ? nextOnTheWayBack(
          climb,
          at,
          asPlanned,
          exercise.exerciseId,
          smallPlates,
          unit
        )
      : at;
  const { lowered: _wayBack, ...back } = exercise;
  return weight < climb.from ? { ...exercise, weight } : { ...back, weight };
}

/**
 * A push-up or a pull-up done with nothing added, after a session that was
 * too hard to build on or reached the top of its range, with the offer of
 * the step below or above it (H5). Too hard is a miss at about three reps a
 * set or fewer, or any set with none. The top is the range's, or a fixed target's
 * climb; a full push-up offers a harder one only once it has climbed to
 * `NO_LOAD_MAX_REPS` with nothing to load, as anyone else is told to add
 * load. Which step it comes to is the person's kit, level and sore areas
 * (`offeredStep`), and taking it is theirs.
 */
function withStepOffer(
  next: ProgramExercise,
  done: ProgramExercise,
  read: SessionRead,
  outcome: ReturnType<typeof sessionOutcome>,
  {
    weakest,
    rpeOk,
    noLoad,
  }: { weakest: number; rpeOk: boolean; noLoad: boolean }
): ProgramExercise {
  const { exerciseId } = done;
  if (
    done.repUnit === "seconds" ||
    !climbsInReps(exerciseId, liftedLoad(exerciseId, read.weight) ?? 0)
  )
    return next;
  if (outcome !== "step") {
    const tooHard =
      weakest === 0 ||
      (outcome === "miss" && recordedReps(read) <= TOO_HARD_REPS);
    return tooHard && stepsFrom(exerciseId, "easier").length > 0
      ? { ...next, stepOffer: { exerciseId, way: "easier" } }
      : next;
  }
  if (!rpeOk || stepsFrom(exerciseId, "harder").length === 0) return next;
  const easierStep = isEasierStep(exerciseId);
  if (!easierStep && !noLoad) return next;
  const top = easierStep
    ? (done.repRangeMax ??
      impliedDoubleRangeMax(done.baseReps ?? done.reps, true, false, true))
    : NO_LOAD_MAX_REPS;
  return top !== undefined && weakest >= top
    ? { ...next, stepOffer: { exerciseId, way: "harder" } }
    : next;
}

/**
 * An easier step whose offer of the next one up was shown and not taken goes
 * on climbing a rep a session, to `NO_LOAD_MAX_REPS`. The next step can be one
 * the person can't be offered: already on the day, kit they don't have, or
 * hard on a sore area. A beginner training on the floor stayed at 12 knee
 * push-ups for good, with no line to say why (25 December 2026).
 */
export function pastOfferedStep(
  next: ProgramExercise,
  done: Pick<ProgramExercise, "exerciseId" | "stepOffer" | "reps">,
  read: SessionRead
): ProgramExercise {
  // Shown last time, or gone with a session short of a rep on the way up.
  const climbing = stepOfferOf(done)?.way === "harder" || done.reps > next.reps;
  if (
    !climbing ||
    stepOfferOf(next)?.way !== "harder" ||
    !isEasierStep(next.exerciseId)
  )
    return next;
  const weakest = Math.min(...read.counted.map((set) => set.reps));
  return { ...next, reps: Math.min(NO_LOAD_MAX_REPS, weakest + 1) };
}

/**
 * A lift once a session has shown its lowered line: the line said, and a
 * lowered weight's way back kept. A record a swap left behind goes.
 */
export function afterLoweredLine(exercise: ProgramExercise): ProgramExercise {
  if (!exercise.lowered) return exercise;
  const lowering = loweringOf(exercise);
  const { lowered: _line, ...rest } = exercise;
  return lowering?.unit === "kg" && exercise.weight < lowering.from
    ? { ...rest, lowered: { ...lowering, shown: true } }
    : rest;
}

/**
 * A lift once a session has shown its stretched line (Pgm7 A3): the line
 * said, and the record gone with it, since nothing else reads it. A record
 * a swap left behind goes too.
 */
export function afterStretchedLine(exercise: ProgramExercise): ProgramExercise {
  if (!exercise.stretched) return exercise;
  const { stretched: _line, ...rest } = exercise;
  return rest;
}

/** A session recorded with no step and no miss: its history line, what was
 *  lifted, and the end of any run of misses. */
function recorded(
  exercise: ProgramExercise,
  read: SessionRead,
  reps: number,
  completed: boolean,
  date: string
): ProgramExercise {
  return {
    ...exercise,
    lastAttemptedWeight: read.weight,
    performanceHistory: [
      ...(exercise.performanceHistory || []),
      {
        date,
        weight: read.weight,
        repsCompleted: reps,
        repsTarget: exercise.reps,
      },
    ].slice(-PERFORMANCE_HISTORY_CAP),
    lastPerformance: {
      sets: exercise.sets,
      reps,
      weight: read.weight,
      completed,
    },
    consecutiveFailures: 0,
  };
}

/** `applyProgression` records the reps it was given; the session's record
 *  shows its average set instead. */
function withRecordedReps(
  exercise: ProgramExercise,
  reps: number
): ProgramExercise {
  const history = exercise.performanceHistory ?? [];
  return {
    ...exercise,
    ...(history.length
      ? {
          performanceHistory: history.map((record, i) =>
            i === history.length - 1
              ? { ...record, repsCompleted: reps }
              : record
          ),
        }
      : {}),
    ...(exercise.lastPerformance
      ? { lastPerformance: { ...exercise.lastPerformance, reps } }
      : {}),
  };
}

/* ================================
   FATIGUE / DELOAD / ADVANCEMENT
================================ */

/**
 * A lighter week (Lift4 (9)): one recipe for everyone, half the working
 * sets, rounded up, at the same weights and reps. It halves the plan's own
 * sets (`baseSets`, stamped here on a plan that predates it), so it can't
 * compound, and the next week's reset puts them back. A lighter week's
 * sessions can move a weight up, never down (`applySessionProgression`).
 */
export function applyDeload(workouts: WorkoutDay[]): WorkoutDay[] {
  return workouts.map((day) => ({
    ...day,
    exercises: day.exercises.map((ex) => {
      const base = ex.baseSets ?? ex.sets;
      const lastWeight = ex.lastPerformance?.weight;
      const holdLastWeight =
        ex.lastPerformance?.completed === true &&
        typeof lastWeight === "number" &&
        lastWeight > 0 &&
        typeof ex.weight === "number" &&
        lastWeight < ex.weight;
      return {
        ...ex,
        baseSets: base,
        sets: Math.max(1, Math.ceil(base / 2)),
        ...(holdLastWeight
          ? {
              weight: lastWeight,
              preDeloadWeight: Math.max(ex.weight, ex.preDeloadWeight ?? 0),
            }
          : {}),
      };
    }),
  }));
}

export function shouldAdvanceWeek(workouts: WorkoutDay[]): boolean {
  return workouts.every((day) => day.completed || day.skipped);
}

/**
 * Whether "Start next week" is open: every lift of the week done or skipped,
 * and never in race week (`layOutWeek`'s `liftsDone`). The app itself skips
 * the lifts left from two days before a race, so everyone who lifts was
 * offered the button before theirs, and a tap took the plan into recovery
 * from a race not yet run, with squats to do. The rollover moves race week on.
 */
export function canStartNextWeek(
  state: Pick<ProgramState, "workouts" | "raceWeek">
): boolean {
  return state.raceWeek !== "race" && shouldAdvanceWeek(state.workouts);
}

/**
 * Each week starts from the plan's own sets: every lift is set back to its
 * `baseSets` anchor (stamped here on a plan that predates it), so a lighter
 * week's cut lasts that week and nothing compounds. Leaving a lighter week
 * also restores the weight and reps it stashed; `max()` keeps anything the
 * person progressed during it.
 */
export function resetToBaseSets(workouts: WorkoutDay[]): WorkoutDay[] {
  return workouts.map((day) => ({
    ...day,
    exercises: day.exercises.map((ex) => {
      const base = ex.baseSets ?? ex.sets;
      const out: ProgramExercise = { ...ex, baseSets: base, sets: base };
      if (typeof ex.preDeloadWeight === "number") {
        out.weight = Math.max(out.weight, ex.preDeloadWeight);
        delete out.preDeloadWeight;
      }
      // The same max()-wins restore for the rep target, which the
      // post-novice deload recipe cuts; without it the cut would decay the
      // prescription every cycle.
      if (typeof ex.preDeloadReps === "number") {
        out.reps = Math.max(out.reps, ex.preDeloadReps);
        delete out.preDeloadReps;
      }
      return out;
    }),
  }));
}

/**
 * Lift7 (decisions.md L5, F8): the plan prices each loaded lift's warm-up at
 * the heavier of its weight and an established lifter's (`sessionFit.ts`), so
 * a lift loaded past that gains warm-up sets the fit never priced, and a
 * fitted day comes to run over its length. Such a day (`warmupsOutgrewFit`)
 * is re-fitted as a plan the person has is re-fitted to a new length
 * (`refitSessionsToTime`, as a settings save does) and keeps only that
 * re-fit's cuts: sets come off in the fit's order, a main lift keeps at
 * least two, no lift is dropped, added or swapped, and none gains a set (a
 * re-fit can give a lift one, where there is time). A cut lift's `baseSets`
 * moves with its sets, so the weeks after start from them. Every other day
 * comes back as it was, and a week with no day to re-fit comes back whole.
 */
export function refitOutgrownSessions(
  workouts: WorkoutDay[],
  experience: Experience | undefined,
  minutes: number,
  /** The plan's kit (`settings.loadUnit`), its warm-ups' steps. */
  unit: LiftUnit = "kg"
): WorkoutDay[] {
  // Lift22: a lift the person moved away from its partner breaks the pair,
  // and the day prices the two apart. That is their order, not weights
  // that grew, so each day is judged, and re-fitted, with its pairs
  // together, as the plan fitted it (training deep dive, D11).
  const together = workouts.map((day) => ({
    ...day,
    exercises: withPairsTogether(day.exercises),
  }));
  return keepRefitCuts(
    workouts,
    together.map((day) => warmupsOutgrewFit(day.exercises, minutes, unit)),
    experience,
    minutes,
    unit,
    together
  );
}

/**
 * Lift15: a new level never leaves a day over its length that fitted
 * before it. A level change sets how the main lifts progress (Lift4 (12)):
 * an intermediate's heavier, lower-rep main lifts take more warm-ups, and
 * nothing re-fitted the day, since a save re-fits only a new length and the
 * rollover only a day its warm-ups outgrew. Such a day gets Lift7's re-fit:
 * sets come off in the fit's order, a main lift keeps at least two, no lift
 * is dropped, added or swapped. A day that was over before the save (lifts
 * the person added, a short session the fit could not bring inside its
 * length) is left as it is, as Lift7 leaves it.
 */
export function refitSessionsASaveOverran(
  before: readonly WorkoutDay[],
  after: WorkoutDay[],
  experience: Experience | undefined,
  minutes: number,
  /** The plan's kit (`settings.loadUnit`), its warm-ups' steps. */
  unit: LiftUnit = "kg"
): WorkoutDay[] {
  return keepRefitCuts(
    after,
    after.map(
      (day, d) =>
        !sessionFits(day.exercises, minutes, unit) &&
        before[d] !== undefined &&
        sessionFits(before[d].exercises, minutes, unit)
    ),
    experience,
    minutes,
    unit
  );
}

/** Re-fit the week to `minutes` and keep the re-fit's cuts to sets on the
 *  days `which` names; every other day comes back as it was. The re-fit
 *  reads `fitWeek`, the same lifts in the order to judge them in. */
function keepRefitCuts(
  workouts: WorkoutDay[],
  which: readonly boolean[],
  experience: Experience | undefined,
  minutes: number,
  unit: LiftUnit,
  fitWeek: WorkoutDay[] = workouts
): WorkoutDay[] {
  const outgrown = which;
  if (!outgrown.includes(true)) return workouts;
  const refitted = refitSessionsToTime(fitWeek, experience, minutes, unit);
  return workouts.map((day, d) => {
    if (!outgrown[d]) return day;
    // The re-fit moves sets only: each lift is found by its slot, or, with
    // none, where it was in the day.
    const fitted = refitted[d].exercises;
    let cut = false;
    const exercises = day.exercises.map((ex, e) => {
      const match =
        ex.instanceId !== undefined
          ? fitted.find(
              (f) =>
                f.instanceId === ex.instanceId && f.exerciseId === ex.exerciseId
            )
          : fitted[e]?.exerciseId === ex.exerciseId &&
              fitted[e]?.instanceId === undefined
            ? fitted[e]
            : undefined;
      if (match === undefined || !(match.sets < ex.sets)) return ex;
      cut = true;
      return { ...ex, sets: match.sets, baseSets: match.sets };
    });
    return cut ? { ...day, exercises } : day;
  });
}

export function advanceWeek(
  left: ProgramState,
  experience?: Experience,
  /**
   * D1: local week key the rolled-into week belongs to. Stamped onto
   * `liftWeekKey` so the calendar rollover has an anchor to compare against
   * next time. Passed in rather than read from the clock here to keep this
   * function pure — every other input is already explicit.
   *
   * Optional so existing callers and the whole test suite keep compiling; when
   * omitted the anchor is carried forward unchanged, which is the correct
   * degenerate behaviour (a caller that does not know the date must not
   * pretend the week moved).
   */
  nextWeekKey?: string,
  /**
   * Where the run plan stands in the week rolled into, when a race plan
   * runs (`raceBlockWeek` of the next week's run plan): its step-back weeks
   * are then the lighter weeks (Lift4 (9)), and its final weeks the race's
   * (Lift4 (10)). Absent, lighter weeks come every 4th trained week.
   */
  nextRaceWeek?: RaceBlockWeek | null,
  options: {
    /** The answer at race setup (`raceLegTrim` on the profile): yes trims
     *  the leg lifts from the run plan's build weeks until the two lighter
     *  weeks before the race (Lift4 (10), `isRaceBuildWeek`). */
    raceLegTrim?: boolean;
    /** The person's own focus (`primaryGoal` on the profile), whose role
     *  sets the plan's are: Lift7's re-fit starts from them, as a settings
     *  save's re-fit for a new length does. A block's focus moves reps,
     *  never sets, so it isn't this. */
    primaryGoal?: PrimaryGoal;
    /** Weekly schedule so rollover preserves leg/long-run separation after
     *  rotating unfinished sessions to the front. */
    weekSchedule?: ReadonlyArray<{ day: number; type: string }> | null;
    /** Whether the plan carries ultra weekend back-to-back runs. */
    backToBacks?: boolean;
    /** The weekdays of the coming week's real quality runs
     *  (`plannedQualityRunDays` on the run days the rollover just built),
     *  so the reorder weighs the quality runs that week holds. */
    qualityRunDays?: readonly number[];
    /** The coming week's actual schedule. No guessed weekend run in a
     *  recovery week or on a day the person took off. */
    nextRunDays?: readonly ScheduledRunDay[];
    /** The week's runs, where Sunday's long run is done on its Monday: its
     *  lifts are ordered around it (`carriedLifts.ts`). */
    carriedRunDays?: readonly ScheduledRunDay[];
    /** The saved runs, null or absent when they weren't read: whether the
     *  race of the week left was run (`raceNotRun`). */
    recentRuns?: readonly RunRecord[] | null;
  } = {}
): ProgramState {
  /* The race judged as its week was left, where a run of it was saved after
     (`raceSaidSince`): the week after it was due, so its own next is too. */
  const said = raceSaidSince(left, options.recentRuns);
  const { raceWeek: _said, raceRun: _run, raceUnrun: _unrun, ...own } = left;
  const state: ProgramState = said ? { ...own, ...said } : left;
  /* Did the week being rolled OUT of actually happen?
     `liftWeekKey` tracks where the user is in TIME; `weekNumber` tracks where
     they are in the TRAINING BLOCK. Those are different things, and conflating
     them would count weeks nobody trained toward the next lighter week. */
  const weekWasTrained = state.workouts.some((day) => day.completed);

  /* Cap at 52 weeks (1 year) then recycle — the 4-week periodization cycle
     continues via modulo, but the number stays meaningful for UI display.

     An untrained week HOLDS the number. A cycle accumulates training, so a
     week with no session accumulated nothing and did not move the person
     through it: the lighter week comes every 4th TRAINED week (Lift4 (9)),
     and a returning lifter resumes at the position they left. The calendar
     anchor still advances every iteration, so the rollover loop still
     terminates and nobody is stuck re-rolling the same week. */
  const heldOrNext = !weekWasTrained
    ? state.weekNumber
    : state.weekNumber >= 52
      ? 1
      : state.weekNumber + 1;
  /* Lift4 (10): the race's final weeks (`raceLiftWeek`). The week after
     the race ends a cycle, so the calendar's count starts again after it.
     A lighter week the person took (the `applyDeloadWeek` command's
     snapshot, taken in this lift week: `deloadIsThisWeeks`) ends one too, where the calendar brings lighter
     weeks: it counts as the calendar's, so the next comes four trained
     weeks later (Lift4 (9), and the lifting handoff's lighter-week
     precedence table). An untrained one holds the number, as any week
     does. Without a calendar cycle, or with a race plan placing the
     lighter weeks, the number carries on. The final weeks of a race that
     was not run, or was moved to a later date (`raceNotRun`), have no week
     after it: the plan is back, or goes on to the race's new date. They were
     lighter weeks too, so they count the same way. */
  const runs = options.recentRuns;
  const isRaceNotRun = raceNotRun(state, runs);
  const raced = nextWeekKey ? raceRunBefore(state, nextWeekKey, runs) : null;
  const raceWeek = raceLiftWeek(
    nextRaceWeek,
    isRaceNotRun ? undefined : state.raceWeek,
    raced !== null
  );
  const takenLighter =
    weekWasTrained &&
    state.currentPhase === "deload" &&
    // A week after a race that the race's late run made one (or a race not
    // run after all) didn't end the cycle as it was entered.
    (isRaceNotRun || deloadIsThisWeeks(state) || state.raceWeek === "after") &&
    !nextRaceWeek &&
    lighterWeeksScheduled(experience, state.workouts.length);
  const cycleEnd =
    Math.ceil(state.weekNumber / LIGHTER_WEEK_EVERY) * LIGHTER_WEEK_EVERY;
  const nextWeek =
    raceWeek === "after"
      ? Math.ceil(heldOrNext / 4) * 4
      : takenLighter && cycleEnd !== state.weekNumber
        ? cycleEnd >= 52
          ? 1
          : cycleEnd + 1
        : heldOrNext;

  /* Archive only weeks that happened. `weekHistory` is capped at 8, so
     archiving absent weeks would let a 12-week catch-up evict every real
     week the user trained and replace it with eight copies of an empty one —
     an archive that says nothing happened for two months is not the "honest
     record" the unattended-days trade-off was defending; that reasoning is
     about a week the user was PRESENT for and left unfinished. */
  const restedLifts =
    state.raceWeek === "race"
      ? state.workouts.filter((d) => d.skipped && !d.completed).length
      : 0;
  const history = weekWasTrained
    ? [
        ...(state.weekHistory ?? []),
        {
          weekNumber: state.weekNumber,
          workouts: state.workouts,
          ...(state.currentPhase === "deload"
            ? { lighter: true as const }
            : {}),
          ...(restedLifts > 0 && state.liftWeekKey
            ? { weekKey: state.liftWeekKey, restedLifts }
            : {}),
        },
      ].slice(-8)
    : (state.weekHistory ?? []);

  // Reset BOTH completed and skipped for the new week. Carrying
  // `skipped: true` forward meant a user who skipped Day 3 last week
  // would still see Day 3 as skipped on the fresh week — even though
  // the week and prescription are new. Previously only `completed`
  // was reset, leaving `skipped` to leak across weeks.
  let workouts: WorkoutDay[] = state.workouts.map((day) => ({
    ...day,
    completed: false,
    skipped: false,
  }));
  // Miss counts start again after a lighter week (Lift4 (7)): a miss from
  // before it says nothing about the lifter coming out of it.
  if (state.currentPhase === "deload") {
    workouts = workouts.map((day) => ({
      ...day,
      exercises: day.exercises.map((ex) =>
        ex.consecutiveFailures ? { ...ex, consecutiveFailures: 0 } : ex
      ),
    }));
  }

  /* A deload dissipates ACCUMULATED fatigue. A week with no completed session
     accumulated none, so there is nothing to dissipate — and running the
     recipe anyway is not merely a no-op, it hands the user a REDUCED week
     (sets re-anchored down, loads and reps cut) at the exact moment they are
     returning to training and need their plan intact.

     This was live: `advanceWeek` branched on `prescription.deload` alone, so
     an untrained week 3→4 produced a deload IDENTICAL to a fully-trained
     one — measured, not inferred (sets 3→2, reps 8→6 on both). The calendar
     rollover runs unattended on open, and its catch-up loop iterates up to 12
     weeks, so a user back from a month away rolled through multiple deloads
     of a plan they had never touched. Per CLAUDE.md, lapsed-and-returning is
     a real user segment, not an edge case.

     Note this withholds the RECIPE only. The rollover itself is untouched:
     the calendar anchor still advances and the weekly reset still runs, so
     nobody gets stuck. (`weekWasTrained` is computed at the top of
     this function, where it also decides whether the week number and the
     history archive move.) */
  /* Lift4 (9): the calendar's lighter week is for intermediates and up on
     three or more lift days (`lighterWeeksScheduled`), falls on the run
     plan's step-back week with a race plan (`calendarLighterWeek`), and
     lighter weeks come one at a time: never straight after one, a manual
     one included. */
  /* Lift4 (11): the weeks of a return after a break count down by trained
     weeks. The first keeps its set fewer until it has been trained, and no
     calendar lighter week comes in either of them: the break was the
     rest. */
  const easingLeft = state.easingBack
    ? state.easingBack.weeksLeft - (weekWasTrained ? 1 : 0)
    : 0;
  /* The race's final weeks are lighter for everyone with a race plan,
     whatever the level or the week before, and win over every other
     lightening (the precedence table in the lifting handoff). */
  const applyDeloadThisWeek =
    raceWeek !== null ||
    (weekWasTrained &&
      state.currentPhase !== "deload" &&
      easingLeft <= 0 &&
      calendarLighterWeek(nextWeek, nextRaceWeek ?? null) &&
      lighterWeeksScheduled(experience, state.workouts.length));

  workouts = applyDeloadThisWeek
    ? applyDeload(resetToBaseSets(workouts))
    : resetToBaseSets(workouts);
  if (raceWeek === null && easingLeft >= EASING_BACK_WEEKS) {
    workouts = oneSetFewer(workouts);
  }
  /* The race build's leg trim (Lift4 (10)), on a yes at race setup. Last in
     the order the precedence table gives: never in a lighter week or the
     first week back, which take sets away already. */
  const legTrim =
    options.raceLegTrim === true &&
    raceWeek === null &&
    !applyDeloadThisWeek &&
    easingLeft < EASING_BACK_WEEKS &&
    isRaceBuildWeek(nextRaceWeek);
  if (legTrim) workouts = withRaceLegTrim(workouts, true);
  /* The second week after a marathon or longer. The week before had the legs
     at half weight, then a step back, so the plan's own is a jump: they start
     at that step back again, and climb from there. With the next race
     two or three weeks after the first this week is its taper or its race
     week, whose fewer sets stay. One a week after it leaves no week after,
     so its race week takes the step. */
  const lastRace =
    raceStands(state, state.raceRun, runs) ?? raceStands(state, raced, runs);
  const legsBack =
    (state.raceWeek === "after" && stepsBackIn(lastRace?.distance)) ||
    (state.raceWeek === "race" &&
      raceWeek === "race" &&
      stepsBackIn(raced?.distance));
  if (legsBack)
    workouts = legsBackIn(
      workouts,
      state.settings?.smallPlates === true,
      state.settings?.loadUnit ?? "kg",
      { lighterWeek: applyDeloadThisWeek }
    );

  /* Lift7: an ordinary week starts from the plan's own sets, so a day its
     warm-ups outgrew is re-fitted here, to the length the plan was fitted
     to (`refitOutgrownSessions`). Not in a lighter week, a race week (a
     build week's leg trim included) or a return's weeks after a break,
     which start from fewer sets than the plan's own or from loads brought
     down to climb back: the next ordinary week re-fits. A plan built before
     plans were fitted to time has no length to keep to. */
  const ordinary =
    !applyDeloadThisWeek &&
    raceWeek === null &&
    !legTrim &&
    !legsBack &&
    easingLeft <= 0;
  if (ordinary && state.sessionMinutes !== undefined) {
    workouts = refitOutgrownSessions(
      workouts,
      experience,
      sessionMinutesFor(state.sessionMinutes),
      state.settings?.loadUnit ?? "kg"
    );
  }

  /* Lift4: the week opens with the session the last one didn't reach.
     Lifts run in order, not by weekday (ADR-0002), so the session that was
     up next when the week ended is still next. It moves to the front and the
     rest follow in their order, once each, with nothing doubled up to catch
     up. Every calendar surface puts workouts[0] on the week's first lift day,
     so the week strip opens with it too. When nothing was left to do, or the
     first session was still next, the order stays as it was. A week whose
     order a race changed has the plan's own back first (`withPlacesBack`).

     Last, after every per-day transform, so they all run on the same days
     they did before; the archive above keeps the week in the order it was
     trained in. */
  const back = withPlacesBack(workouts, nextUpIndex(state), weekWasTrained);
  workouts = back.workouts;
  const upNext = back.upNext;
  if (upNext > 0) {
    workouts = [...workouts.slice(upNext), ...workouts.slice(0, upNext)];
  }
  // Said on the Sunday, before the week's runs are known to order it by.
  const besideCarried = workouts[opensAroundCarried(workouts)];
  // Keep the opening lift the person still has to do. Even a finished
  // week can acquire a new clash as the running block introduces faster
  // sessions. Settle the ordinary order first, even when Sunday's run
  // moves to Monday. The temporary carry below must start from the same
  // order that Undo restores, including when Monday already has an upper day.
  const schedule = options.weekSchedule;
  const nextRuns = options.nextRunDays;
  if (
    schedule &&
    (upNext > 0 || nextRuns) &&
    raceWeek === null &&
    !legsBack &&
    easingLeft <= 0
  ) {
    const sunday =
      nextWeekKey &&
      localDateString(addLocalDays(parseLocalDate(nextWeekKey), -1));
    const hardRunOnSunday =
      !!sunday &&
      !!options.recentRuns?.some(
        (run) => run.date === sunday && countedHardRun(run)
      );
    // A rotation still protects the regular long-run slot in a build
    // that hasn't reached its first long run. A taken-out, swapped or
    // moved session never inherits that guess.
    const longRunDays = nextRuns
      ?.filter(isLongScheduledRun)
      .map((run) => run.dayIndex);
    const keepRegularSlot =
      upNext > 0 &&
      sessionsBeforeLongRuns(schedule, workouts.length, options.backToBacks)
        .length > 0 &&
      !!nextRuns?.length &&
      !longRunDays?.length &&
      nextRuns.every(
        (run) =>
          !run.userOverride && run.status === "planned" && !run.movedFromDate
      );
    workouts = orderForAdjacency(workouts, schedule, options.backToBacks, {
      pinFirst: upNext >= 0 || !nextRuns,
      onlyForRunClash: !keepRegularSlot,
      qualityRunDays: nextRuns
        ? plannedQualityRunDays(nextRuns)
        : options.qualityRunDays,
      longRunDays: keepRegularSlot ? undefined : longRunDays,
      hardRunOnSunday,
    });
  }
  if (raceWeek === "race") {
    workouts = raceWeekSession(
      workouts,
      state.settings?.smallPlates === true,
      state.settings?.loadUnit ?? "kg",
      state.nextWorkoutOverride === undefined && !options.carriedRunDays
    );
  }
  // The week before race week, where the race falls early in it: light legs
  // in the sessions within five days of the race.
  if (raceWeek === "taper" && nextWeekKey) {
    workouts = layBeforeRace(
      workouts,
      liftDatesOf(nextWeekKey, schedule),
      state.runPlan,
      state.settings?.smallPlates === true,
      state.settings?.loadUnit ?? "kg"
    );
  }
  // The week after a half marathon or longer: upper-body sessions on the
  // days nearest the race, light legs where a full-body one falls there, and
  // after a marathon or longer the legs a step back on the days past them.
  // The race is kept for the week the legs step back in too, but for the
  // next one's race week, whose own race it would be read as.
  const raceRun =
    raceWeek === "after"
      ? raced
      : legsBack && raceWeek !== "race"
        ? lastRace
        : null;
  const raceUnrun = raceUnrunInto(state, isRaceNotRun);
  if (raceWeek === "after" && nextWeekKey) {
    workouts = layAfterRace(
      workouts,
      liftDatesOf(nextWeekKey, schedule),
      legFreeAfter(raceRun),
      state.settings?.smallPlates === true,
      state.settings?.loadUnit ?? "kg"
    );
  }

  if (options.carriedRunDays && nextWeekKey && raceWeek !== "after") {
    workouts = withLiftsAroundCarried(
      {
        workouts,
        runDays: [...options.carriedRunDays],
        ...(raceWeek ? { raceWeek } : {}),
      },
      nextWeekKey,
      schedule ?? [],
      workouts.indexOf(besideCarried)
    ).workouts;
  }

  // The retired keys a stored plan may carry (App1 Q24: the fatigue
  // score, the adjustment rule's count, the plan's template and the
  // recovery session's muscles) go with this week, so the rollover never
  // writes one back. The return's weeks go once they are done.
  //
  // A lighter week taken from Train goes with the lift week it lightened
  // (`reductionWeek.ts`): its Undo would put this week's sets back over the
  // next week's. An easier week stays while its run week is the plan's,
  // which "Start next week" leaves where it is (H21); one stored without a
  // week, read by the number until now, goes.
  const {
    easingBack: _easing,
    raceWeek: _lastRaceWeek,
    raceRun: _lastRaceRun,
    raceUnrun: _lastRaceUnrun,
    deloadSnapshot: _lighterWeek,
    easeSnapshot,
    ...kept
  } = withoutRetiredProgramKeys(state);
  const easierWeekKept =
    !!easeSnapshot &&
    typeof easeSnapshot.weekKey === "string" &&
    easeIsThisWeeks(state);
  return {
    ...kept,
    ...(easierWeekKept ? { easeSnapshot } : {}),
    ...(easingLeft > 0 ? { easingBack: { weeksLeft: easingLeft } } : {}),
    ...(raceWeek
      ? { raceWeek }
      : legsBack
        ? { raceWeek: "back" as const }
        : legTrim
          ? { raceWeek: "build" as const }
          : {}),
    ...(raceRun ? { raceRun } : {}),
    ...(raceUnrun ? { raceUnrun } : {}),
    weekNumber: nextWeek,
    // Both of these key off the RESOLVED flag, not the raw prescription.
    // Keying the phase off `prescription.deload` would label a week "deload"
    // that carries an ordinary prescription — the UI would announce a deload
    // (and `WorkoutSession` would run in deload mode) over a plan nothing cut.
    // Two fields deciding "was this a deload?" by two different tests is how
    // the copies drift apart.
    currentPhase: applyDeloadThisWeek ? "deload" : "progression",
    workouts,
    weekHistory: history,
    ...(nextWeekKey ? { liftWeekKey: nextWeekKey } : {}),
    updatedAt: Date.now(),
    nextWorkoutOverride: undefined,
  };
}

/** A week with one set fewer on every lift, from the plan's own sets: the
 *  first week back after a break (Lift4 (11)). */
export function oneSetFewer(workouts: WorkoutDay[]): WorkoutDay[] {
  return workouts.map((day) => ({
    ...day,
    exercises: day.exercises.map((ex) => {
      const base = ex.baseSets ?? ex.sets;
      return { ...ex, baseSets: base, sets: Math.max(1, base - 1) };
    }),
  }));
}

/**
 * The second week after a marathon or longer (`stepsBackIn`): each loaded
 * leg lift starts a step back (`legBackIn`), climbs back from there
 * (`nextOnTheWayBack`), and has one set fewer this week. In a lighter week, the next
 * race's taper, it keeps that week's sets, which are as few. Sessions done
 * keep what they were.
 */
export function legsBackIn(
  workouts: WorkoutDay[],
  smallPlates: boolean,
  unit: LiftUnit,
  {
    down,
    lighterWeek = false,
  }: {
    /** The lifts this week has brought down already, on a rebuild inside it:
     *  they keep the weight they have climbed to. */
    down?: ReadonlySet<string>;
    lighterWeek?: boolean;
  } = {}
): WorkoutDay[] {
  return workouts.map((day) =>
    day.completed
      ? day
      : {
          ...day,
          exercises: day.exercises.map((ex) => {
            if (!loadsTheLegs(ex) || !(ex.weight > 0)) return ex;
            const base = ex.baseSets ?? ex.sets;
            return {
              ...(down?.has(ex.exerciseId)
                ? ex
                : legBackIn(ex, smallPlates, unit)),
              baseSets: base,
              sets: lighterWeek ? ex.sets : Math.max(1, base - 1),
            };
          }),
        }
  );
}

/** A leg lift's sets in a race build week (Lift4 (10)): a third fewer,
 *  never below two (or the one set a single-set lift has). */
export function raceLegSets(sets: number): number {
  return Math.max(Math.min(sets, 2), Math.round((sets * 2) / 3));
}

/**
 * How many leg sets a week the race build's leg trim takes off a plan's
 * week: what a yes at race setup does, said in the switch's own line. A
 * plan whose leg lifts have two sets each loses none, since a lift keeps
 * two (decisions L12), and then the switch is not offered (training deep
 * dive, hybrid week 7: a third of plans showed a switch that changed
 * nothing).
 */
export function raceLegTrimCut(workouts: readonly WorkoutDay[]): number {
  let cut = 0;
  for (const day of workouts)
    for (const ex of day.exercises) {
      if (!loadsTheLegs(ex)) continue;
      const base = ex.baseSets ?? ex.sets;
      cut += base - raceLegSets(base);
    }
  return cut;
}

/**
 * The race build's leg trim on the sessions not yet done (Lift4 (10)): on,
 * each leg lift (`loadsTheLegs`) has `raceLegSets` of its plan's sets, at
 * the same weights; off, the plan's sets again. Nothing else changes.
 */
export function withRaceLegTrim(
  workouts: WorkoutDay[],
  on: boolean
): WorkoutDay[] {
  return workouts.map((day) =>
    day.completed
      ? day
      : {
          ...day,
          exercises: day.exercises.map((ex) => {
            if (!loadsTheLegs(ex)) return ex;
            const base = ex.baseSets ?? ex.sets;
            return {
              ...ex,
              baseSets: base,
              sets: on ? raceLegSets(base) : base,
            };
          }),
        }
  );
}

/**
 * Race week's lifting (Lift4 (10)): one short session with nothing heavy
 * for the legs. Keep the first pending session unless this is a new week
 * with a lower-only opener and no explicit choice. The other pending days
 * are skipped and a day done stays done. Sets are halved (`applyDeload`), and
 * each leg lift comes down to half its weight (`withLightLegs`).
 */
export function raceWeekSession(
  workouts: WorkoutDay[],
  smallPlates: boolean,
  unit: LiftUnit,
  preferUpper = false
): WorkoutDay[] {
  const toDo = (day: WorkoutDay) => !day.completed && day.skipped !== true;
  let session = workouts.findIndex(toDo);
  // A new race week has just one short lift. Prefer upper or mixed to
  // lower-only, without changing the split order for the following week.
  // A race added midweek and the person's "Make this next" keep their pick.
  if (
    preferUpper &&
    session >= 0 &&
    ["legs", "lower"].includes(workouts[session].dayType)
  ) {
    // Within the same group take the day covering the most of the
    // major upper-body muscles. A tie keeps the first available day.
    const groups = ["Chest", "Back", "Shoulders"];
    let best = -1;
    workouts.forEach((day, index) => {
      if (!toDo(day) || !day.exercises.length) return;
      const upper = !isLowerBodyDay(day);
      if (!upper && day.dayType !== "full_body") return;
      const coverage = weeklyVolumeByMuscle([day]).filter(
        ({ muscle, sets }) => sets > 0 && groups.includes(muscle)
      ).length;
      const score = (upper ? groups.length + 1 : 0) + coverage;
      if (score > best) {
        best = score;
        session = index;
      }
    });
  }
  return workouts.map((day, index) =>
    index !== session
      ? toDo(day)
        ? { ...day, skipped: true }
        : day
      : withLightLegs(day, smallPlates, unit)
  );
}

/**
 * "Ease back in" on the Welcome back sheet (Lift4 (11)), on the person's
 * yes. Every loaded lift comes down `share` (10%, or 20% after a long
 * break; `liftLayoff.ts`) on its own steps, by at least one, and climbs
 * back a step a session to the weight it came down from (`lowered`,
 * already marked shown: the person chose this, so no line explains it, and
 * a stretched target's line goes for the same reason, Pgm7 A3).
 * A bodyweight lift with load added comes down the same way, on its belt,
 * by at least a plate, the lightest plate to none (Pgm8 L6, as two misses
 * lower it). A bodyweight lift or hold with none comes down as much in reps
 * or seconds and climbs back by the usual rules; a loaded lift with no
 * weight yet keeps it. This week has one set fewer on every lift, the miss
 * counts start again, and the return's two weeks begin (`easingBack`,
 * which `advanceWeek` counts down). A lighter week already has fewer sets
 * and wins (the precedence table in the lifting handoff), so in one the
 * sets stay as they are. A leg lift a marathon already brought down, and not
 * lifted since, isn't taken down a second time (`easedBack`).
 */
export function easeBackIn(state: ProgramState, share: number): ProgramState {
  const smallPlates = state.settings?.smallPlates === true;
  const unit = state.settings?.loadUnit ?? "kg";
  const workouts =
    state.currentPhase === "deload"
      ? state.workouts
      : oneSetFewer(state.workouts);
  return {
    ...state,
    workouts: workouts.map((day) => ({
      ...day,
      exercises: day.exercises.map((ex) =>
        easedBack(
          { ...ex, consecutiveFailures: 0 },
          share,
          smallPlates,
          unit,
          "break"
        )
      ),
    })),
    easingBack: { weeksLeft: EASING_BACK_WEEKS },
    updatedAt: Date.now(),
  };
}

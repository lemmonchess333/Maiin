import {
  calculateTDEE,
  splitMacrosForTarget,
  proteinMultiplierForGoal,
  type ActivityLevel,
  type FitnessGoal,
  type TDEEResult,
} from "./tdee";
import {
  GOAL_CALORIE_OFFSET,
  floorLearnedTarget,
  offsetFromWeeklyRate,
} from "./macroConstants";
import { profileAge } from "./age";
import { getNutritionPhase } from "./nutritionPhase";
import { hasAppliedLearnedTarget, type CapState } from "./adaptiveTarget";

/**
 * Goal-weight + rate → nutrition direction (Tier 2).
 *
 * Locked product decision: the TARGET WEIGHT owns the nutrition direction
 * (MFP / MacroFactor model), not the training `primaryGoal`. So "Build
 * muscle" with a target weight BELOW current honestly resolves to a slight
 * deficit (a real recomp / mini-cut scenario) instead of silently forcing a
 * surplus. `primaryGoal` continues to drive the LIFTING programme only.
 *
 * Direction is set by target vs current weight with a deadband, so a target
 * within ~1kg of current reads as "maintain at current weight" (recomp) — it
 * avoids a 0.2kg target nudge flipping the user into a cut/bulk.
 */

/** Targets within this many kg of current weight count as "maintain". */
export const MAINTAIN_DEADBAND_KG = 1;

/** Below this BMI (kg/m²), Tropos does not set a calorie deficit (CAP Code 13.3 / legal audit 6.4). */
export const MIN_DEFICIT_BMI = 18.5;

export type WeightDirection = "lose" | "gain" | "maintain";

function computeBmi(weightKg: number, heightCm: number): number | null {
  if (
    !Number.isFinite(weightKg) ||
    !Number.isFinite(heightCm) ||
    weightKg <= 0 ||
    heightCm <= 0
  ) {
    return null;
  }
  const heightM = heightCm / 100;
  return weightKg / (heightM * heightM);
}

/** True when height is known and either current or target weight sits below MIN_DEFICIT_BMI. */
export function isBelowDeficitBmi(args: {
  currentKg: number;
  targetKg: number;
  heightCm?: number | null;
}): boolean {
  if (args.heightCm == null) return false;
  const currentBmi = computeBmi(args.currentKg, args.heightCm);
  const targetBmi = computeBmi(args.targetKg, args.heightCm);
  if (currentBmi === null || targetBmi === null) return false;
  return currentBmi < MIN_DEFICIT_BMI || targetBmi < MIN_DEFICIT_BMI;
}

export function directionForTarget(
  currentKg: number,
  targetKg: number,
  deadbandKg: number = MAINTAIN_DEADBAND_KG
): WeightDirection {
  const delta = targetKg - currentKg;
  if (delta < -deadbandKg) return "lose";
  if (delta > deadbandKg) return "gain";
  return "maintain";
}

/** Map a weight direction to the engine's FitnessGoal (nutrition phase). */
export function fitnessGoalForDirection(dir: WeightDirection): FitnessGoal {
  if (dir === "lose") return "cut";
  if (dir === "gain") return "lean bulk";
  return "recomp";
}

export interface GoalWeightPlan {
  direction: WeightDirection;
  fitnessGoal: FitnessGoal;
  /** Per-day calorie offset (negative = deficit, positive = surplus). */
  dailyOffset: number;
  /** Signed weekly rate actually applied (kg/week), 0 when maintaining. */
  effectiveRateKgPerWeek: number;
  /** True when a weight-loss deficit was clamped to maintenance because current or target BMI is below 18.5. */
  deficitBlockedByBmi?: true;
}

/**
 * Resolve the full nutrition plan from current weight, target weight, and a
 * desired (unsigned) weekly rate. The rate's sign is taken from the
 * direction, so callers pass a positive magnitude (e.g. 0.5) regardless of
 * lose/gain. Maintain forces rate + offset to 0. When heightCm is supplied
 * and either current or target BMI is below MIN_DEFICIT_BMI, a deficit is
 * clamped to maintenance.
 */
export function resolveGoalWeightPlan(args: {
  currentKg: number;
  targetKg: number;
  rateKgPerWeek: number;
  deadbandKg?: number;
  heightCm?: number | null;
}): GoalWeightPlan {
  const direction = directionForTarget(
    args.currentKg,
    args.targetKg,
    args.deadbandKg
  );
  if (
    direction === "lose" &&
    isBelowDeficitBmi({
      currentKg: args.currentKg,
      targetKg: args.targetKg,
      heightCm: args.heightCm,
    })
  ) {
    return {
      direction: "maintain",
      fitnessGoal: "recomp",
      dailyOffset: 0,
      effectiveRateKgPerWeek: 0,
      deficitBlockedByBmi: true,
    };
  }
  const fitnessGoal = fitnessGoalForDirection(direction);
  if (direction === "maintain") {
    return {
      direction,
      fitnessGoal,
      dailyOffset: 0,
      effectiveRateKgPerWeek: 0,
    };
  }
  const magnitude = Math.abs(args.rateKgPerWeek);
  const signed = direction === "lose" ? -magnitude : magnitude;
  return {
    direction,
    fitnessGoal,
    dailyOffset: offsetFromWeeklyRate(signed),
    effectiveRateKgPerWeek: signed,
  };
}

/** Who set the activity level: worked out from the plan's training
 *  (`trainingActivityLevel.ts`), or picked by the person. */
export type ActivityLevelSource = "plan" | "chosen";

// ── Shared persist recipe + the goal-reached offer ────────────────────────

/** The slice of UserProfile the goal-weight persist recipe reads. Structural,
 *  so tests and callers pass plain objects. */
export interface GoalWeightProfileInputs {
  weightKg?: number | null;
  heightCm?: number | null;
  /** The age is worked out from this when it is set (`profileAge`). */
  birthYear?: number | null;
  /** An older account's age, read when there is no year of birth. */
  age?: number | null;
  activityLevel?: ActivityLevel | null;
  sex?: "male" | "female" | null;
  goalWeightKg?: number | null;
  weeklyRateKg?: number | null;
  customCalorieTarget?: number | null;
  program?: { goal?: string; currentPhase?: string };
  /** The learned target, which follows a change of the goal's offset
   *  (`learnedTargetForGoal`). */
  adaptiveCapState?: unknown;
}

/** What a goal change stores. The day's carbs and fat are not stored: they
 *  are worked out from the calorie target wherever they are shown
 *  (`getAdjustedTargets`), so a stored copy could only fall behind it
 *  (App1 Q21). Protein is kept because Home's recovery nudge reads it. */
export interface GoalWeightPersistPayload {
  goalWeightKg: number;
  weeklyRateKg: number;
  program: { goal: FitnessGoal; currentPhase: string };
  targetCalories: number;
  targetProtein: number;
  /** Written only when a learned target has been applied and the save
   *  changes the goal's offset (`learnedTargetForGoal`). */
  adaptiveCapState?: CapState;
}

/**
 * The goal calorie offset baked into the stored formula target (mirrors
 * `tdee.ts`): rate-derived when an explicit weekly rate is set, else the goal
 * band (cut -500 / lean bulk +300 / recomp 0). `useAdaptiveTdee` re-applies
 * it to the learned MAINTENANCE estimate so the adaptive target keeps the
 * user's deficit/surplus (C-NUTRITION) instead of drifting to bare
 * maintenance, and `learnedTargetForGoal` moves the applied target by the
 * difference when a save changes it. One reading for both, so the two
 * cannot disagree about what the offset was.
 */
export function goalCalorieOffset(
  profile:
    | {
        weeklyRateKg?: number | null;
        program?: { goal?: string } | null;
      }
    | null
    | undefined
): number {
  // Through `attestedWeeklyRateKg`, not the raw field. Pre-NUTR-M2 profiles
  // stored the rate UNSIGNED, so a legacy cutter reads +0.5 and this returned
  // a +550 SURPLUS where -550 was intended — then `applyWeeklyCap` walked the
  // target up 150/week, slow enough to look like the engine working. The
  // sibling consumer `goalReachedOffer` has defended against exactly this
  // since NUTR-M2; the rule is shared rather than restated.
  //
  // An unattested rate falls through to the goal BAND, which is
  // phase-correct by construction (cut -500) rather than merely
  // sign-corrected — and the next Settings save re-signs the field anyway.
  const rate = attestedWeeklyRateKg(profile);
  if (rate !== null) return offsetFromWeeklyRate(rate);
  const goal = getNutritionPhase(profile);
  return GOAL_CALORIE_OFFSET[goal] ?? 0;
}

/** Whether this profile is on a loss at a weight under MIN_DEFICIT_BMI. False
 *  where the height or the weight is not known. */
export function losesBelowDeficitBmi(
  profile:
    | {
        weightKg?: number | null;
        heightCm?: number | null;
        weeklyRateKg?: number | null;
        program?: { goal?: string } | null;
      }
    | null
    | undefined
): boolean {
  const weightKg = profile?.weightKg ?? 0;
  return (
    goalCalorieOffset(profile) < 0 &&
    isBelowDeficitBmi({
      currentKg: weightKg,
      targetKg: weightKg,
      heightCm: profile?.heightCm,
    })
  );
}

/** The goal's offset as the learned target takes it: no deficit below
 *  MIN_DEFICIT_BMI, as setup, Settings and a weigh-in give none. */
export function learnedGoalOffset(
  profile: Parameters<typeof losesBelowDeficitBmi>[0]
): number {
  return losesBelowDeficitBmi(profile) ? 0 : goalCalorieOffset(profile);
}

/**
 * The learned target a goal change saves, or null when it saves none.
 *
 * The learned target is learned maintenance plus the goal's offset, and the
 * engine steps from the last value applied (`applyWeeklyCap`). A save that
 * changed the offset and left that value alone left the old goal's target in
 * force: a cutter with maintenance 2500 and 1950 applied who switched to
 * maintenance climbed back 150 a week and reached 2500 four weeks later
 * (eight for a +550 bulk), while Settings showed the new goal's figure. With
 * the weigh-ins lapsed (stale-hold) or the taper on (freeze) it never moved,
 * and the maintenance the engine reads from it (`lastApplied - goalOffset`)
 * came out 550 low, a surplus that was not there on the balance chart.
 *
 * So the save moves the applied value by the change in the offset, floored
 * as the engine floors a learned target, and keeps when it was applied, so
 * the cap's week runs on: this is the same learned maintenance under a new
 * goal, not a new estimate. Kept for any account with one applied, a Free
 * one or one under a manual target included, since the state is kept for
 * when it applies again (Nutr2) and has to serve the goal it
 * will apply to.
 */
export function learnedTargetForGoal(
  before: {
    adaptiveCapState?: unknown;
    weeklyRateKg?: number | null;
    program?: { goal?: string } | null;
  },
  after: { weeklyRateKg: number; program: { goal: string } }
): CapState | null {
  const capState = before.adaptiveCapState;
  if (!hasAppliedLearnedTarget(capState)) return null;
  const cap = capState as CapState;
  const { lastApplied, lastAppliedAt } = cap;
  const fromOffset = goalCalorieOffset(before);
  const toOffset = goalCalorieOffset(after);
  if (fromOffset === toOffset) return null;
  const maintenance =
    typeof cap.maintenance === "number" &&
    Number.isFinite(cap.maintenance) &&
    cap.maintenance > 0
      ? cap.maintenance
      : lastApplied - fromOffset;
  return {
    lastApplied: floorLearnedTarget(maintenance + toOffset),
    lastAppliedAt,
    ...(typeof cap.maintenance === "number" &&
    Number.isFinite(cap.maintenance) &&
    cap.maintenance > 0
      ? { maintenance: cap.maintenance }
      : {}),
  };
}

/**
 * The ONE recipe for persisting a goal-weight resolution to the profile.
 *
 * Extracted from SettingsNutrition's reactive-save effect so the
 * goal-reached prompt cannot drift from what Settings writes — the
 * tested-copy rule: two hand-maintained copies of "what does a goal change
 * persist?" is exactly how the e1b0296 / 4db6cb7 class of bug ships. Both
 * callers now compute the payload here; SettingsNutrition additionally
 * mirrors `programState.goal` (resolveProgramGoalMirror), which the
 * prompt's apply path reuses too.
 *
 * Derivation rules preserved exactly:
 * - the SIGNED effective rate is persisted (0 when maintaining), so
 *   downstream readers (adaptive-TDEE offset, onboarding parity) see the
 *   true direction;
 * - `customCalorieTarget` survives as targetCalories (manual override wins);
 * - program.currentPhase carries forward, seeding "base" only when absent;
 * - a learned target already applied moves with the goal's offset
 *   (`learnedTargetForGoal`), in the same write.
 */
export function buildGoalWeightPersistPayload(args: {
  profile: GoalWeightProfileInputs;
  currentKg: number;
  targetKg: number;
  /** Unsigned magnitude — direction supplies the sign. */
  rateKgPerWeek: number;
}): {
  payload: GoalWeightPersistPayload;
  plan: GoalWeightPlan;
  /** The full TDEE computation, for display surfaces (bmr / deficit etc.),
   *  resolved against the target actually IN FORCE — a manual
   *  `customCalorieTarget` replaces the formula target here, and the macro
   *  split follows it. This is what `payload` persists, so a display surface
   *  reading it cannot disagree with what was stored. */
  tdee: TDEEResult;
  /** The pre-override formula result, for the rare caller that needs the
   *  baseline rather than the effective target. Identical to `tdee` when no
   *  override is set. */
  formulaTdee: TDEEResult;
} {
  const { profile, currentKg, targetKg, rateKgPerWeek } = args;
  const plan = resolveGoalWeightPlan({
    currentKg,
    targetKg,
    rateKgPerWeek,
    heightCm: profile.heightCm,
  });
  const tdee = calculateTDEE(
    currentKg,
    profile.heightCm ?? 170,
    profileAge(profile) ?? 25,
    profile.activityLevel ?? "moderate",
    plan.fitnessGoal,
    // None stored takes the midpoint (`tdee.ts`), never male.
    profile.sex,
    plan.dailyOffset
  );
  /* A manual `customCalorieTarget` replaces the formula target, and the macro
     split has to follow it. It did not: `targetCalories` took the override
     while the grams stayed the formula's, so a user who pinned 1400 kcal had
     a profile storing 1400 alongside a triple summing to 2209 — 58% over —
     and Settings rendered the formula's 2209 as "Daily target" under a line
     reading "Manual target — you set this". Three surfaces, two numbers, and
     the one the user typed was on none of them.

     `effectiveTdee` is the same result recomputed at whatever target is
     actually in force, and is `tdee` itself when there is no override. `bmr`
     and `tdee` (maintenance) stay formula facts; `deficit` is restated
     against maintenance so it keeps meaning what it says.

     The payload used to carry `tdeeBase`, the FORMULA target, which was
     written and never read: a comment here claimed "the adaptive engine
     treats it as the pre-override baseline", and it did not
     (`useAdaptiveTdee` reads `profile.targetCalories` for that role). It is
     retired with the other fields nothing read (App1 Q24); `formulaTdee`
     below is the baseline for the caller that needs one. */
  const effectiveCalories = profile.customCalorieTarget || tdee.targetCalories;
  const effectiveTdee: TDEEResult =
    effectiveCalories === tdee.targetCalories
      ? tdee
      : {
          ...tdee,
          targetCalories: effectiveCalories,
          deficit: effectiveCalories - tdee.tdee,
          ...splitMacrosForTarget(
            effectiveCalories,
            currentKg,
            proteinMultiplierForGoal(plan.fitnessGoal)
          ),
        };

  const program = {
    goal: plan.fitnessGoal,
    currentPhase: profile.program?.currentPhase ?? "base",
  };
  // The learned target moves with the goal in the same write, or Home, Food
  // and the server's adherence score keep the old goal's (Nutr2 left goal
  // changes unaddressed).
  const learned = learnedTargetForGoal(profile, {
    weeklyRateKg: plan.effectiveRateKgPerWeek,
    program,
  });

  return {
    plan,
    tdee: effectiveTdee,
    formulaTdee: tdee,
    payload: {
      goalWeightKg: targetKg,
      weeklyRateKg: plan.effectiveRateKgPerWeek,
      program,
      targetCalories: effectiveTdee.targetCalories,
      targetProtein: effectiveTdee.protein,
      ...(learned && { adaptiveCapState: learned }),
    },
  };
}

/**
 * The recipe above for a save that changes something other than the goal or
 * its pace: the activity level, a height, an age, a sex, or the target
 * brought up to today's weight.
 *
 * It reads the stored goal, with the inputs Settings → Nutrition starts from
 * (current weight `|| 70`, the stored goal weight or else today's weight, the
 * stored rate's size or else 0.5), and the plan it gives is the one the
 * person chose or maintenance, never the opposite. Direction is read from
 * today's weight against the goal, so a weight past the goal reads as a plan
 * back towards it: someone who had lost 1.2 kg more than they set out to was
 * given a 550 kcal surplus by one tap on Recalculate, and someone holding
 * their weight a deficit once they were 1.1 kg over it. Turning round is a
 * change of goal, which is theirs to make.
 */
export function buildKeptGoalPayload(
  profile: GoalWeightProfileInputs
): ReturnType<typeof buildGoalWeightPersistPayload> {
  const currentKg = profile.weightKg || 70;
  const built = buildGoalWeightPersistPayload({
    profile,
    currentKg,
    targetKg: profile.goalWeightKg ?? currentKg,
    rateKgPerWeek: Math.abs(profile.weeklyRateKg ?? 0) || 0.5,
  });
  const turnedRound =
    !!profile.program?.goal &&
    built.plan.direction !== "maintain" &&
    built.plan.fitnessGoal !== getNutritionPhase(profile);
  return turnedRound ? buildMaintenance(profile, currentKg) : built;
}

/**
 * The patch a change of activity level saves: the level, and the payload
 * above worked out at it. Settings writes the level with this same payload,
 * and the activity level offer on Food (whole-app grill Q31) writes both in
 * one patch.
 *
 * `source` says whose level it is: the plan's own training, which a change
 * of plan may offer to move (G1), or the person's, which nothing recounts.
 *
 * `keepsPhase` says the save leaves the nutrition phase where it is. When
 * the person's weight has reached their goal since the last save, the save
 * would also switch them to maintenance, which is the goal-reached prompt's
 * question to ask, not this one's.
 */
export function buildActivityLevelPersistPayload(
  profile: GoalWeightProfileInputs,
  activityLevel: ActivityLevel,
  source: ActivityLevelSource
): {
  payload: GoalWeightPersistPayload & {
    activityLevel: ActivityLevel;
    activityLevelSource: ActivityLevelSource;
  };
  targetCalories: number;
  keepsPhase: boolean;
} {
  const built = buildKeptGoalPayload({ ...profile, activityLevel });
  return {
    payload: {
      activityLevel,
      activityLevelSource: source,
      ...built.payload,
    },
    targetCalories: built.payload.targetCalories,
    keepsPhase: built.plan.fitnessGoal === getNutritionPhase(profile),
  };
}

/**
 * The stored weekly rate, but ONLY when its sign is attested by the phase.
 *
 * Pre-NUTR-M2 profiles stored `weeklyRateKg` UNSIGNED (always positive), so a
 * legacy cutter reads `+0.5`. Sign alone calls them a bulker. `program.goal`
 * carries the phase the same save wrote, so the two together are checkable:
 * when they disagree — or when the phase is recomp, which should carry no
 * rate at all — the data is ambiguous legacy state and the rate cannot be
 * trusted for direction.
 *
 * Extracted because two consumers read this field and only one defended it.
 * `goalReachedOffer` has carried this rule since NUTR-M2; `goalCalorieOffset`
 * in `useAdaptiveTdee` passed the raw value straight to
 * `offsetFromWeeklyRate`, so a legacy cutter got a +550 kcal SURPLUS where
 * -550 was intended. `applyWeeklyCap` then walks the target up 150/week from
 * the formula figure, which is slow enough to look like the adaptive engine
 * working rather than a sign error.
 *
 * Returns null for absent / zero / non-finite rates too, so callers get one
 * "can I trust this?" question instead of four.
 */
export function attestedWeeklyRateKg(
  profile:
    | {
        weeklyRateKg?: number | null;
        program?: { goal?: string } | null;
      }
    | null
    | undefined
): number | null {
  const rate = profile?.weeklyRateKg ?? 0;
  if (!Number.isFinite(rate) || rate === 0) return null;
  const phase = profile?.program?.goal;
  const phaseDirection =
    phase === "cut" ? "lose" : phase === "lean bulk" ? "gain" : null;
  if (phaseDirection === null) return null;
  const rateDirection = rate < 0 ? "lose" : "gain";
  return phaseDirection === rateDirection ? rate : null;
}

export interface GoalReachedOffer {
  /** The direction the user was travelling when they arrived. */
  storedDirection: "lose" | "gain";
  /** Their goal weight — the dismissal key, so a NEW goal re-asks. */
  goalWeightKg: number;
  /** Current (mirrored) weight the offer was computed against. */
  currentKg: number;
}

/**
 * Should Tropos offer "switch to maintenance" right now?
 *
 * The gap this closes (probe sweep, 2026-08-05, verifier-confirmed): the
 * direction was resolved ONLY inside a Settings/onboarding edit session, so
 * a cutter who reached their goal kept the full −550 offset indefinitely —
 * including through the adaptive-TDEE path, which re-applies the stale
 * signed rate to the learned maintenance estimate. MacroFactor and MFP both
 * surface a "goal reached" moment and ask; neither silently flips, and
 * neither silently keeps cutting. Asking — not auto-switching — is also
 * this repo's own standing rule (never silently rewrite a user decision).
 *
 * Fires only when:
 * - a real goal weight and a real current weight exist (the weigh-in mirror
 *   keeps `profile.weightKg` fresh, which is what makes this reliable);
 * - the STORED signed rate says they were cutting or gaining (rate 0 =
 *   already maintaining, nothing to offer);
 * - re-resolving direction at today's weight no longer agrees with the
 *   stored direction — arrived (deadband) or passed the goal.
 */
export function goalReachedOffer(
  profile: GoalWeightProfileInputs
): GoalReachedOffer | null {
  const currentKg = profile.weightKg ?? 0;
  const goalKg = profile.goalWeightKg ?? 0;
  if (currentKg <= 0 || goalKg <= 0) return null;

  // The stored direction must be attested by BOTH signals — see
  // `attestedWeeklyRateKg`, which is where this rule now lives. Ambiguous
  // legacy state means silence here: the prompt's failure direction is
  // "never nag wrongly", and the next Settings save re-signs the rate.
  const rate = attestedWeeklyRateKg(profile);
  if (rate === null) return null;
  const storedDirection: "lose" | "gain" = rate < 0 ? "lose" : "gain";

  const nowDirection = directionForTarget(currentKg, goalKg);
  if (nowDirection === storedDirection) return null; // still travelling

  return { storedDirection, goalWeightKg: goalKg, currentKg };
}

/**
 * The patch "Switch to maintenance" applies: maintain AT today's weight.
 *
 * The goal is re-anchored to the current weight — not left at the old
 * target — because the Settings surface reactively re-resolves direction
 * from (current, goal): leaving a goal 1.5 kg away would flip the user
 * straight back into a cut/surplus on their next Settings visit, silently
 * undoing the choice they just made here.
 */
export function buildMaintenancePayload(
  profile: GoalWeightProfileInputs
): GoalWeightPersistPayload | null {
  const currentKg = profile.weightKg ?? 0;
  return currentKg > 0 ? buildMaintenance(profile, currentKg).payload : null;
}

function buildMaintenance(profile: GoalWeightProfileInputs, currentKg: number) {
  const anchored = Math.round(currentKg * 10) / 10;
  return buildGoalWeightPersistPayload({
    profile,
    currentKg: anchored,
    targetKg: anchored,
    rateKgPerWeek: 0,
  });
}

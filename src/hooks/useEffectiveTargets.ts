import { useMemo } from "react";
import {
  useTrainingFuelData,
  useTrainingTimelineSessions,
} from "./useTrainingFuelData";
import { localDateString, parseLocalDate } from "@/lib/dateHelpers";
import { layoutOn } from "@/lib/plannedRunDays";
import { layoutWithRunsOff, offOn } from "@/lib/runPause";
import { useAuth } from "@/lib/auth";
import {
  getAdjustedTargets,
  programForNutrition as nutritionProgramOf,
} from "@/lib/phaseNutrition";
import {
  classifyDayIntensity,
  describeDayIntensity,
  type DayIntensity,
} from "@/lib/dayIntensity";
import { goalDeficitOffset, resolveTaper } from "@/lib/taperNutrition";
import type { CalorieMove } from "@/lib/calorieMoveWords";
import {
  applyEveFuelFloor,
  eveOfLongRun,
  resolveLongRunCutRefuel,
} from "@/lib/fueling";
import { runTemplateName } from "@/lib/runLabels";
import { resolveDistanceUnit } from "@/lib/distanceUnits";
import { trainingSignalsForNutrition } from "@/lib/trainingSignals";
import { useSubscription } from "@/lib/subscription";
import { buildCaption, type DailyTargetsCaption } from "@/lib/captionBuilder";
import { isWorkoutOnDate } from "@/lib/workoutDate";
import {
  generateSchedule,
  getWeeklyRunTarget,
  type ScheduleDay,
} from "@/lib/scheduleUtils";
import { useLocalDateKey } from "./useLocalDateKey";
import { useAdaptiveTdee } from "@/hooks/useAdaptiveTdee";
import type { TargetSource } from "@/lib/adaptiveTarget";
import type { WarmupNeed } from "@/lib/adaptiveTdee";
import type { UserProfile } from "@/lib/auth";
import type { DayType } from "@/lib/types";
import type { ProgramState } from "@/features/program/programTypes";

// Re-export so existing consumers can continue importing
// DailyTargetsCaption from this module.
export type { DailyTargetsCaption };

/**
 * Training-aware daily nutrition target.
 *
 * Single source of truth for "what is today's calorie + macro target."
 * Every surface (Home, Food, FoodHeroCard, TodayEnergy, HeroDrillDownSheet)
 * reads from here. See GLOSSARY.md → Nutrition for term definitions.
 *
 * Nutr1 (expenditure-inclusive): the daily CALORIE target is FLAT —
 * `finalTarget === baseTarget`. The stored TDEE already accounts for the
 * user's activity, so completed exercise is NEVER added back (no eat-back).
 * Day-type fuelling lives entirely in the macro split (net-neutral fat→carb
 * periodization in phaseNutrition), driven by the PLANNED day type.
 *
 * `actualBurn` / `actualLiftBurn` / `actualRunBurn` are still computed from
 * completed activity, but PURELY for informational display (the Today's
 * Energy "burned X" tiles and the Food drill-down). They do not move the
 * target.
 */
/**
 * The exact training-aware macro shift for this day, versus a same-calorie
 * REST split. Surfaced so the Food drill-down can explain WHY today's grams
 * differ (Pro shifts fat→carbs at steady calories on training days) without
 * re-deriving the formula. `applied` is only true when the final macros
 * genuinely move — a free account on an ordinary training day (even split) or
 * a safety-floored Pro day reports `eligible` but not `applied`, so copy never
 * claims an unapplied change. A carb-load or refuel day moves them on every
 * account.
 */
export interface TrainingFuelAdjustment {
  intensity: DayIntensity;
  /** A real training / race-taper context exists for this day. */
  eligible: boolean;
  /** The final macro split actually differs from the same-calorie REST split. */
  applied: boolean;
  carbDeltaG: number;
  fatDeltaG: number;
  proteinDeltaG: number;
  /** The carbs Pro's split adds to this day at the same calories, applied
   *  or not. 0 where there is no fat above the floor to move, which on a
   *  cut can be every day but the hardest. */
  proCarbDeltaG: number;
}

export interface EffectiveTargets {
  /** Stored profile target (TDEE + phase modifier, or custom override). */
  baseTarget: number;
  /** Planned day type derived from the user's weekly schedule. */
  dayType: DayType;
  /** True iff the planned dayType is `run` or `both`. */
  isRunDay: boolean;
  /** Total burned calories from completed activity — DISPLAY ONLY. */
  actualBurn: number;
  /** Lift burn alone — DISPLAY ONLY (informational tiles). */
  actualLiftBurn: number;
  /** Run burn alone — DISPLAY ONLY (informational tiles). */
  actualRunBurn: number;
  /** True if any workout or run is completed for the date. */
  hasCompletedActivity: boolean;
  /**
   * The calorie target to use. Nutr1: === baseTarget (formula). Nutr2 (#982):
   * for Pro/trial users past the data gate this becomes the learned TDEE,
   * smoothed by the ±150/7-day cap. Free / warming-up users keep baseTarget.
   * A race week or a long run on a cut then moves that day's number on every
   * account (`calorieMove`).
   */
  finalTarget: number;
  /** The target of an ordinary day: `finalTarget` before the taper and the
   *  long run's extra fuel, which are one day's or one fortnight's. What an
   *  offer to move the target compares against. */
  everydayTarget: number;
  /** Which number `finalTarget` came from: "formula" (default) or "learned". */
  adaptiveSource: TargetSource;
  /** The learned maintenance behind a learned `finalTarget`; null while the
   *  formula wins. */
  learnedMaintenance: number | null;
  /** Nutr2 #981 — render the "personalizing" warmup bar (pre-gate; free
   *  accounts too since Q87, without a manual target). */
  showWarmup: boolean;
  /** 0..1 warmup bar fill (latched). */
  warmupFraction: number;
  /** Warmup has slipped behind the rolling window → show the keep-logging nudge. */
  adaptiveStalled: boolean;
  /** What the warmup is furthest from having; null while no bar shows. */
  warmupNeed: WarmupNeed | null;
  /** The personal target a FREE account is told once its estimate is
   *  ready (whole-app grill Q49, Q87). Null before the gate clears, with a
   *  manual target, and for Pro/trial, whose `finalTarget` already moves
   *  toward it, and on a day whose calories a race or a long run has
   *  moved: the card compares the two, and a taper's number is not the
   *  person's usual one. */
  personalTarget: number | null;
  /** Macro targets for the planned day type (net-neutral carb periodization). */
  protein: number;
  carbs: number;
  fat: number;
  /** Human-readable annotation (e.g. "Hard day — carbs up, fat down"). */
  annotation: string;
  /** The day's fuel label, said on Food's hero and Home's food card (App1
   *  Q29): race week's carb load or a taper week, else, on a quiet day,
   *  the eve of a long run ("Long 20K tomorrow, fuel up today"). Null on
   *  any other day: a session's own intensity is not a fuel label. Shown
   *  to every account, since it never claims the macros moved. */
  fuelLabel: string | null;
  /** Structured caption for the Food hero card. Null on rest days. */
  caption: DailyTargetsCaption | null;
  /** The cut is too aggressive to fit bodyweight protein + essential fat —
   *  protein was capped to keep the macro sum valid. Surface a warning. */
  targetTooAggressive: boolean;
  /** The calorie target is below the essential fat floor's own cost at this
   *  bodyweight: fat alone exceeds it and the protein/carb targets read 0 g.
   *  Every surface rendering the macro targets must say so — Settings did,
   *  Home and Food showed "0g" as a goal. Copy: macroInfeasibilityMessage. */
  targetInfeasible: boolean;
  /** Essential fat kcal at this bodyweight — the smallest reconcilable target. */
  minFeasibleKcal: number;
  /** Race taper is active for this date — `finalTarget` is the tapered (or
   *  carb-load) number, and the split is recomputed off it. Drives taper /
   *  carb-load copy on the Food hero. */
  taperActive: boolean;
  /** How far the race or a long run moved this day's calories from the
   *  usual target, and why. Food's Details says it (`calorieMoveWords`).
   *  Null on every other day, and with a manual target, which wins. */
  calorieMove: CalorieMove | null;
  /** Exact training-aware shift versus a same-calorie REST split. */
  trainingFuel: TrainingFuelAdjustment;
  /** Completed lifts and runs for this date (shared from useTrainingFuelData,
   *  zero extra Firestore reads). Optional for test fixtures. */
  daySessions?: readonly import("@/lib/foodTimelineSessions").TrainingTimelineSession[];
}

interface PlannedTargets {
  baseTarget: number;
  dayType: DayType;
  isRunDay: boolean;
  protein: number;
  carbs: number;
  fat: number;
  annotation: string;
  caption: DailyTargetsCaption | null;
  finalTarget: number;
  aggressive: boolean;
  infeasible: boolean;
  minFeasibleKcal: number;
}

/**
 * Resolve the planned day type for a date from the user's weekly schedule.
 */
function getDayTypeForDate(date: Date, schedule: ScheduleDay[]): DayType {
  const dayOfWeek = date.getDay(); // 0=Sun, 6=Sat
  const entry = schedule.find((s) => s.day === dayOfWeek);
  return (entry?.type || "rest") as DayType;
}

/**
 * Compose the (flat-calorie) daily target for `date` from the planned day
 * type. Private to this module.
 *
 * Null-profile fallback returns the canonical "logged out / pre-onboarding"
 * defaults so consumers can render something coherent without branching.
 */
function computePlannedTargets(
  profile: UserProfile | null,
  date: Date,
  program: ProgramState | undefined,
  intensity: DayIntensity
): PlannedTargets {
  const schedule = layoutWithRunsOff(
    profile?.weekSchedule && profile.weekSchedule.length === 7
      ? profile.weekSchedule
      : generateSchedule(
          profile?.weeklyWorkoutsTarget || 3,
          getWeeklyRunTarget(profile) || 2
        ),
    offOn(program, localDateString(date))
  );
  // B2: a run day this week's plan leaves out is no run day to eat for.
  const planned = layoutOn(schedule, program, localDateString(date));

  const dayType = getDayTypeForDate(date, planned);
  const isRunDay = dayType === "run" || dayType === "both";
  const baseTarget =
    profile?.customCalorieTarget || profile?.targetCalories || 2200;

  if (!profile) {
    return {
      baseTarget,
      dayType,
      isRunDay,
      protein: 160,
      carbs: 250,
      fat: 60,
      annotation: "",
      caption: buildCaption(dayType, 0),
      finalTarget: baseTarget,
      aggressive: false,
      infeasible: false,
      minFeasibleKcal: 0,
    };
  }

  const adjusted = getAdjustedTargets(profile, dayType, program, intensity);

  return {
    baseTarget,
    dayType,
    isRunDay,
    protein: adjusted.protein,
    carbs: adjusted.carbs,
    fat: adjusted.fat,
    annotation: adjusted.annotation,
    // Nutr1: no calorie bonus to surface — the caption is just the day label.
    caption: buildCaption(dayType, 0),
    // Flat calories. adjusted.calories === baseTarget by construction; we use
    // baseTarget directly so the no-eat-back invariant is explicit.
    finalTarget: baseTarget,
    aggressive: adjusted.aggressive,
    infeasible: adjusted.infeasible,
    minFeasibleKcal: adjusted.minFeasibleKcal,
  };
}

export function useEffectiveTargets(date?: Date): EffectiveTargets {
  const today = useLocalDateKey();
  const { user, profile } = useAuth();

  // Nutr2 (#981 + #982) — adaptive-TDEE resolution. No reads with a manual
  // override; for Pro/trial it resolves the learned target + the warmup
  // state, and for a free account the warmup and the personal target it is
  // told (Q49, Q87) while the formula stays its target. This hook is the
  // single place the adaptive layer is consumed, so every surface stays
  // consistent.
  const {
    active: adaptiveActive,
    source: adaptiveSource,
    value: adaptiveValue,
    showWarmup,
    warmupFraction,
    stalled: adaptiveStalled,
    warmupNeed,
    maintenance: learnedMaintenance,
    personalTarget: estimatePersonalTarget,
  } = useAdaptiveTdee();
  // Applied for Pro, so only a free account is told it.
  const personalTarget = adaptiveActive ? null : estimatePersonalTarget;

  // The training-day fat↔carb shift is a Pro/trial feature, gated here the
  // same way the learned-TDEE layer is. A free account still sees the day's
  // LABEL, with an even split. The calories of a race week and of a long run
  // on a cut are NOT gated: they protect the person, so every account gets
  // them (owner's rule, App1 Q45/Q46). Trial counts as Pro.
  const { isPro } = useSubscription();

  const { program, workouts, runs, workoutsLoaded, runsLoaded } =
    useTrainingFuelData(user?.uid ?? null, today);
  const selectedDayKey = date ? localDateString(date) : today;
  const daySessions = useTrainingTimelineSessions(
    user?.uid ?? null,
    today,
    selectedDayKey
  );

  // ── Derive effective targets ──────────────────────────────────────────
  return useMemo<EffectiveTargets>(() => {
    const targetDate = date ?? parseLocalDate(today);
    const programForNutrition = nutritionProgramOf(program, profile);
    // Day-load intensity drives the macro fast-loop. Use the REAL weekSchedule
    // (not a generated fallback) so a planless user (FREE_RUN) classifies REST
    // every day instead of fabricated training. Computed once and shared by the
    // planned + learned-TDEE macro paths. runDays are joined by local date.
    const realWeekSchedule =
      profile?.weekSchedule && profile.weekSchedule.length === 7
        ? layoutWithRunsOff(
            profile.weekSchedule,
            offOn(programForNutrition, localDateString(targetDate))
          )
        : undefined;
    const intensity = classifyDayIntensity({
      date: targetDate,
      program: programForNutrition,
      weekSchedule: realWeekSchedule,
    });
    // A8: the eve of a long run fuels a day early — a REST/EASY day before
    // a ≥75-min long run floors to MODERATE (glycogen for a morning long
    // run is filled the day before; the classifier only reads the day's
    // own plan). Same Pro gate as every macro move, via macroIntensity.
    const eve = profile
      ? eveOfLongRun(
          localDateString(targetDate),
          programForNutrition ?? null,
          profile
        )
      : null;
    const fueledIntensity = applyEveFuelFloor(intensity, eve);
    // MACRO-MOVEMENT GATE: the fat↔carb shift applies only for Pro/trial. Free
    // users compute the split as REST (flat baseline) — the day's real
    // `intensity` still drives the descriptive LABEL below, just not the macros.
    const macroIntensity: DayIntensity = isPro ? fueledIntensity : "REST";
    const planned = computePlannedTargets(
      profile,
      targetDate,
      programForNutrition,
      macroIntensity
    );

    // Burn is DISPLAY ONLY (Nutr1) — it never feeds finalTarget. Compute it
    // once the windowed subscriptions have loaded; show zeros until then.
    let actualLiftBurn = 0;
    let actualRunBurn = 0;
    if (profile && workoutsLoaded && runsLoaded) {
      const targetKey = localDateString(targetDate);
      actualLiftBurn = workouts
        .filter((w) => isWorkoutOnDate(w, targetDate))
        .reduce((sum, w) => sum + w.totalCalories, 0);
      // A run burns on its day (Lift3: the day it started), the day the
      // streak and History count it on.
      actualRunBurn = runs.reduce(
        (sum, r) => (r.day === targetKey ? sum + r.calories : sum),
        0
      );
    }
    const actualBurn = actualLiftBurn + actualRunBurn;

    // Nutr2 (#982): when the learned target takes over, the calorie total
    // changes — recompute the macro split off the learned value so the
    // rendered macros still reconcile (protein*4 + carbs*4 + fat*9 === target).
    // Protein stays bodyweight-derived; carbs rebalance at the new total.
    let { finalTarget, protein, carbs, fat } = {
      finalTarget: planned.finalTarget,
      protein: planned.protein,
      carbs: planned.carbs,
      fat: planned.fat,
    };
    let aggressive = planned.aggressive;
    let infeasible = planned.infeasible;
    let minFeasibleKcal = planned.minFeasibleKcal;
    if (
      profile &&
      adaptiveSource === "learned" &&
      adaptiveValue !== finalTarget
    ) {
      finalTarget = adaptiveValue;
      const m = getAdjustedTargets(
        {
          ...profile,
          customCalorieTarget: undefined,
          targetCalories: adaptiveValue,
        },
        planned.dayType,
        programForNutrition,
        macroIntensity
      );
      protein = m.protein;
      carbs = m.carbs;
      fat = m.fat;
      aggressive = m.aggressive;
      infeasible = m.infeasible;
      minFeasibleKcal = m.minFeasibleKcal;
    }

    const everydayTarget = finalTarget;

    // TAPER — the ONLY forward-looking calorie move (the one bridge between the
    // slow calorie loop and the fast macro loop). During an active race-prep
    // taper the calorie target contracts (carb-load bumps it back up in the
    // final days) and the WHOLE split is recomputed off the tapered number as a
    // HARD day: fat floored to essential, protein anchored, carbs maximised.
    // Reconciliation still holds (getAdjustedTargets balances carbs). No-op for
    // everyone not in a taper.
    // Every account gets it, free ones too: eating for a race and refuelling
    // a long run in a deficit protect the person. The server scores a free
    // account's race week against the same numbers (`taperedScoringTarget`),
    // so change the two together.
    let taperActive = false;
    let calorieMove: CalorieMove | null = null;
    const taper = profile
      ? resolveTaper(
          targetDate,
          profile,
          finalTarget,
          adaptiveSource === "learned" ? learnedMaintenance : null
        )
      : null;
    // Nutr4: a manual override outranks the taper exactly as it outranks the
    // learned target (`resolveTargetSource`: the user pinned a number — never
    // override it). The race-week LABEL below still renders; only the calorie
    // and macro MOVE is skipped.
    const manualOverride = !!profile?.customCalorieTarget;
    const cutRefuel =
      !taper && profile
        ? resolveLongRunCutRefuel(
            localDateString(targetDate),
            profile,
            programForNutrition,
            goalDeficitOffset(profile),
            finalTarget
          )
        : null;
    const hardCalorieOverride = taper
      ? taper.taperedCalories
      : (cutRefuel?.refuelCalories ?? null);
    if (hardCalorieOverride !== null && profile && !manualOverride) {
      const usualTarget = finalTarget;
      finalTarget = hardCalorieOverride;
      if (finalTarget !== usualTarget) {
        calorieMove = {
          kcal: finalTarget - usualTarget,
          usual: usualTarget,
          reason: !taper
            ? "long_run"
            : taper.carbLoad
              ? "carb_load"
              : finalTarget > usualTarget
                ? "deficit_paused"
                : "taper",
        };
      }
      // A carb load and a refuel ARE carbs, so they take the hard split on
      // every account. A taper day keeps the account's own: even on free.
      const overrideIntensity = taper
        ? taper.carbLoad
          ? "HARD"
          : macroIntensity
        : "HARD";
      const m = getAdjustedTargets(
        {
          ...profile,
          customCalorieTarget: undefined,
          targetCalories: finalTarget,
        },
        planned.dayType,
        programForNutrition,
        overrideIntensity
      );
      protein = m.protein;
      carbs = m.carbs;
      fat = m.fat;
      aggressive = m.aggressive;
      infeasible = m.infeasible;
      minFeasibleKcal = m.minFeasibleKcal;
      taperActive = taper !== null;
    }

    // Training-aware fuel DELTA — the exact carb↔fat move the final split
    // makes versus a SAME-CALORIE REST split. Compared at `finalTarget` (not
    // baseTarget) so learned-TDEE / taper calorie changes don't fabricate a
    // fake shift: this measures macro ALLOCATION at the exact final calories,
    // nothing else. A free account computes the split as REST already, so its
    // deltas are zero (eligible-but-not-applied) except on a carb-load or
    // refuel day. Safety-floored Pro days can also be eligible-but-not-applied
    // (or fat→protein only).
    const restSplit = profile
      ? getAdjustedTargets(
          {
            ...profile,
            customCalorieTarget: undefined,
            targetCalories: finalTarget,
          },
          planned.dayType,
          programForNutrition,
          "REST"
        )
      : { protein, carbs, fat };
    const carbDeltaG = Math.max(0, carbs - restSplit.carbs);
    const proCarbs = profile
      ? getAdjustedTargets(
          {
            ...profile,
            customCalorieTarget: undefined,
            targetCalories: finalTarget,
          },
          planned.dayType,
          programForNutrition,
          fueledIntensity
        ).carbs
      : carbs;
    const fatDeltaG = Math.max(0, restSplit.fat - fat);
    const proteinDeltaG = Math.max(0, protein - restSplit.protein);
    const trainingFuel: TrainingFuelAdjustment = {
      intensity,
      eligible:
        intensity !== "REST" ||
        taper !== null ||
        eve !== null ||
        cutRefuel !== null,
      applied: carbDeltaG > 0 || fatDeltaG > 0 || proteinDeltaG > 0,
      carbDeltaG,
      fatDeltaG,
      proteinDeltaG,
      proCarbDeltaG: Math.max(carbDeltaG, proCarbs - restSplit.carbs),
    };

    const signals = trainingSignalsForNutrition(programForNutrition);
    const distanceUnit = resolveDistanceUnit(profile?.preferredDistanceUnit);
    const cutLabel = cutRefuel
      ? `${runTemplateName(cutRefuel.templateName, distanceUnit)} · long-run fuel`
      : null;
    const eveLabel =
      eve && (intensity === "REST" || intensity === "EASY")
        ? `${runTemplateName(eve.templateName, distanceUnit)} tomorrow, fuel up today`
        : null;
    const fuelLabel = taper?.annotation ?? cutLabel ?? eveLabel;
    const annotation =
      taper?.annotation ??
      cutLabel ??
      (signals.isDeload
        ? "Lighter week"
        : (eveLabel ??
          (intensity === "REST" ? "" : describeDayIntensity(intensity))));

    return {
      baseTarget: planned.baseTarget,
      dayType: planned.dayType,
      isRunDay: planned.isRunDay,
      actualBurn,
      actualLiftBurn,
      actualRunBurn,
      hasCompletedActivity: actualBurn > 0,
      finalTarget,
      everydayTarget,
      adaptiveSource,
      learnedMaintenance,
      showWarmup,
      warmupFraction,
      adaptiveStalled,
      warmupNeed,
      personalTarget: calorieMove ? null : personalTarget,
      protein,
      carbs,
      fat,
      annotation,
      fuelLabel,
      caption: planned.caption,
      targetTooAggressive: aggressive,
      targetInfeasible: infeasible,
      minFeasibleKcal,
      taperActive,
      calorieMove,
      trainingFuel,
      daySessions,
    };
  }, [
    profile,
    workoutsLoaded,
    runsLoaded,
    workouts,
    runs,
    daySessions,
    date,
    today,
    adaptiveSource,
    adaptiveValue,
    learnedMaintenance,
    showWarmup,
    warmupFraction,
    adaptiveStalled,
    warmupNeed,
    personalTarget,
    program,
    isPro,
  ]);
}

"use strict";

/**
 * Server mirror of the race taper's calorie move, `resolveTaper` in
 * `src/lib/taperNutrition.ts` (Nutr4's latest STATUS line).
 *
 * WHY THE SERVER NEEDS IT NOW. Nutr4 kept the server taper-blind on one
 * fact: the deepest taper cut (10 %) sat inside the cut tolerance (±10 %)
 * of `computeAdherenceScore`, so eating the tapered figure still scored 100
 * against the person's usual target. A cutter's taper now works from
 * maintenance, and a half marathon or longer keeps a three-day carb load,
 * which puts the race weeks 15 to 30 % above the cut target. Scored
 * against that target, eating exactly as told read 57 to 70 on calories,
 * and a carb-load day 38 to 46. Nutr4's own text named this the moment the
 * mirror is owed.
 *
 * WHAT IS MIRRORED. The window (taper weeks by distance, race day included,
 * nothing after it), the cut's depth (5 % deepening to 10 % toward the
 * race), the carb load (5 % over the anchor on the last three days, for a
 * half marathon and longer), race day at the anchor for a 5K or 10K, the
 * 1,200 kcal floor, and the anchor itself: a cutter's taper is worked from
 * maintenance, the cut target with the deficit put back.
 *
 * WHAT IS NOT, AND WHY IT IS THE SAME NUMBER. The client's `resolveTaper`
 * also takes a learned maintenance (`maintenanceCalories`) and prefers it
 * when it is higher than the target. The server has no learned
 * maintenance, and does not need one: every taper day is inside the
 * adaptive freeze (`isAdaptiveExcludedDate` opens on the taper's first day),
 * and a frozen view's maintenance is `lastApplied - goalOffset`
 * (`resolveAdaptiveTarget`), which is exactly the cut target with the
 * deficit put back. `taperScoring.cross.test.ts` pins both halves of that:
 * the client and this copy agree day by day, with and without the frozen
 * maintenance, and every day the taper names is a frozen day.
 *
 * Mirror discipline (ADR-0008): the RUNNING copy is the client's
 * `resolveTaper`; this copy is held to it by `taperScoring.cross.test.ts`.
 * Change one, change the other, or the cross test fails.
 *
 * Pure: no admin SDK, so the client's cross test can require it.
 */

const { getNutritionPhase } = require("./nutritionPhase");

/** Taper calorie contraction band (fraction of the anchor). */
const TAPER_CUT_MIN = 0.05;
const TAPER_CUT_MAX = 0.1;
/** Race day (0) and the two days before it are the carb load. */
const CARB_LOAD_DAYS = 2;
/** The carb load's calorie bump (fraction of the anchor). */
const CARB_LOAD_BUMP = 0.05;
/** Taper weeks by race distance (`TAPER_WEEKS_BY_DISTANCE`). */
const TAPER_WEEKS_BY_DISTANCE = {
  "5k": 1,
  "10k": 1,
  half: 2,
  marathon: 3,
  "50k": 3,
  "50mi": 3,
  "100k": 3,
};
/** Taper length when the race distance is not one of the above. */
const DEFAULT_TAPER_WEEKS = 2;
/** The distances long enough for a carb load (over about 90 minutes). */
const CARB_LOAD_DISTANCES = ["half", "marathon", "50k", "50mi", "100k"];
/** `MIN_TARGET_CALORIES` (macroConstants.ts, NUTR-L5). */
const MIN_TARGET_CALORIES = 1200;
/** `KCAL_PER_KG` (macroConstants.ts). */
const KCAL_PER_KG = 7700;
/** `GOAL_CALORIE_OFFSET` (macroConstants.ts). */
const GOAL_CALORIE_OFFSET = { cut: -500, "lean bulk": 300, recomp: 0 };

const DATE_KEY_RE = /^\d{4}-\d{2}-\d{2}$/;

/** "YYYY-MM-DD" to whole days since the epoch; null when not a date. */
function dayNumber(dateKey) {
  if (typeof dateKey !== "string" || !DATE_KEY_RE.test(dateKey)) return null;
  const [y, m, d] = dateKey.split("-").map(Number);
  const ms = Date.UTC(y, m - 1, d);
  return Number.isFinite(ms) ? Math.round(ms / 86400000) : null;
}

/** `floorTargetCalories` (macroConstants.ts). */
function floorTargetCalories(target, maintenance) {
  return Math.max(Math.min(maintenance, MIN_TARGET_CALORIES), target);
}

/** `offsetFromWeeklyRate` (macroConstants.ts). */
function offsetFromWeeklyRate(rateKgPerWeek) {
  const raw = (rateKgPerWeek * KCAL_PER_KG) / 7;
  return Math.round(raw / 10) * 10;
}

/** `attestedWeeklyRateKg` (goalWeightPlan.ts): a stored rate only when its
 *  sign agrees with the phase. */
function attestedWeeklyRateKg(profile) {
  const rate = (profile && profile.weeklyRateKg) || 0;
  if (!Number.isFinite(rate) || rate === 0) return null;
  const phase = profile && profile.program && profile.program.goal;
  const phaseDirection =
    phase === "cut" ? "lose" : phase === "lean bulk" ? "gain" : null;
  if (phaseDirection === null) return null;
  const rateDirection = rate < 0 ? "lose" : "gain";
  return phaseDirection === rateDirection ? rate : null;
}

/** The signed goal offset baked into the target (`goalDeficitOffset`). */
function goalDeficitOffset(profile) {
  const rate = attestedWeeklyRateKg(profile);
  if (rate !== null) return offsetFromWeeklyRate(rate);
  return GOAL_CALORIE_OFFSET[getNutritionPhase(profile)] || 0;
}

/** The race the taper counts to, for a race-prep account; null otherwise. */
function raceContext(profile) {
  if (!profile || profile.runMode !== "race_prep") return null;
  const rg = profile.raceGoal;
  if (!rg || typeof rg.targetDate !== "string" || !rg.targetDate) return null;
  const raceDay = dayNumber(rg.targetDate);
  if (raceDay === null) return null;
  const taperWeeks =
    TAPER_WEEKS_BY_DISTANCE[rg.distance] != null
      ? TAPER_WEEKS_BY_DISTANCE[rg.distance]
      : DEFAULT_TAPER_WEEKS;
  return { raceDay, taperWeeks, distance: rg.distance };
}

/**
 * The taper's calorie target for `dateKey` ("YYYY-MM-DD"), worked from
 * `baseCalories` (the target the person has: formula or learned), or null
 * outside the taper. Mirrors `resolveTaper` without its learned
 * maintenance (see the header for why the number is the same).
 *
 * @returns {{ phase: "taper"|"carb_load"|"race", taperedCalories: number,
 *   carbLoad: boolean } | null}
 */
function resolveTaper(dateKey, profile, baseCalories) {
  const ctx = raceContext(profile);
  if (!ctx) return null;
  const day = dayNumber(dateKey);
  if (day === null) return null;
  const days = ctx.raceDay - day;
  if (days < 0) return null;
  const taperWindowDays = ctx.taperWeeks * 7;
  if (days > taperWindowDays) return null;

  const deficitOffset = goalDeficitOffset(profile);
  const inCut = deficitOffset < 0 && !profile.customCalorieTarget;
  const anchorCalories = inCut ? baseCalories - deficitOffset : baseCalories;

  if (days <= CARB_LOAD_DAYS) {
    if (CARB_LOAD_DISTANCES.includes(ctx.distance)) {
      return {
        phase: days === 0 ? "race" : "carb_load",
        taperedCalories: Math.round(anchorCalories * (1 + CARB_LOAD_BUMP)),
        carbLoad: true,
      };
    }
    if (days === 0) {
      return {
        phase: "race",
        taperedCalories: Math.round(anchorCalories),
        carbLoad: false,
      };
    }
  }

  const p = Math.min(
    1,
    Math.max(0, (taperWindowDays - days) / taperWindowDays)
  );
  const cut = TAPER_CUT_MIN + (TAPER_CUT_MAX - TAPER_CUT_MIN) * p;
  return {
    phase: "taper",
    taperedCalories: floorTargetCalories(
      Math.round(anchorCalories * (1 - cut)),
      anchorCalories
    ),
    carbLoad: false,
  };
}

module.exports = {
  TAPER_CUT_MIN,
  TAPER_CUT_MAX,
  CARB_LOAD_DAYS,
  CARB_LOAD_BUMP,
  TAPER_WEEKS_BY_DISTANCE,
  DEFAULT_TAPER_WEEKS,
  CARB_LOAD_DISTANCES,
  MIN_TARGET_CALORIES,
  GOAL_CALORIE_OFFSET,
  goalDeficitOffset,
  resolveTaper,
};

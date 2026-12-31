/* ─────────────────────────────────────────────
   Which calorie target the SERVER should score adherence against.

   The problem this closes. `computeAdherenceScore` reads
   `profile.targetCalories` — the formula/override value written by the
   goal-weight persist recipe. For a Pro user whose adaptive-TDEE layer has
   engaged, that is NOT the number the app shows them: `useEffectiveTargets`
   replaces it with `adaptiveCapState.lastApplied`, and `profile.targetCalories`
   deliberately never moves (the adaptive estimator reads it as its own formula
   anchor, so writing the learned value back would feed the loop its own
   output).

   The learned value moves at most MAX_WEEKLY_STEP_KCAL (150) per 7-day
   cadence window, and nothing bounds the CUMULATIVE distance — four windows
   is 600 kcal. So a Pro user could eat exactly what the app asked of them and
   be scored against a target it stopped showing them weeks earlier. On a cut
   the calorie tolerance is ±10%, so a 400 kcal gap on a 2200 target scores 64
   instead of 100 — the same shape as the protein drift fixed in #1960, where
   complying with the plan cost adherence.

   Mirror discipline (ADR-0008): this is the RUNNING copy of the precedence in
   src/lib/adaptiveTarget.ts `resolveTargetSource`. The rules are duplicated
   because the two runtimes cannot share a module; the duplication is made
   safe by adaptiveTargetMirror.cross.test.ts, which drives BOTH copies over
   the same matrix and asserts they agree. Change one, change the other, or
   the cross-test fails.

   The one input the server cannot compute the same way is `ready` — the
   client's warmup gate counts days of intake + weigh-in data from Firestore
   reads. The server uses the marker the client's own status helper uses
   (`adaptiveStatus.ts`): a persisted, non-epoch `lastAppliedAt` means a
   learned value has actually been applied at least once. That is not a
   re-derivation of the gate, it is the record that the gate already opened.
   ───────────────────────────────────────────── */

const { resolveTaper } = require("./taperNutrition");

const EPOCH = "1970-01-01T00:00:00.000Z";

/**
 * Nutr3 — mirror of src/lib/macroConstants.ts ESSENTIAL_FAT_FLOOR_PER_KG
 * (pinned equal by adaptiveTargetMirror.cross.test.ts). A calorie target
 * below what essential fat alone costs at the user's bodyweight funds no
 * protein or carbs; the app shows no macro goals for it, and the scorer
 * must not treat it as a target either — scoring a 100 kcal typo as a
 * daily 1,700 kcal overshoot is the same "punished for complying" shape
 * this module exists to close.
 */
const ESSENTIAL_FAT_FLOOR_PER_KG = 0.6;

/** Mirror of src/lib/macroConstants.ts MIN_TARGET_CALORIES, which no learned
 *  target goes under (`floorLearnedTarget` there). */
const MIN_TARGET_CALORIES = 1200;

/** True when `targetCalories` cannot fund the essential fat floor at
 *  `weightKg`. Unknown weight → false (nothing to judge against). */
function isBelowEssentialFatCost(targetCalories, weightKg) {
  if (typeof weightKg !== "number" || !Number.isFinite(weightKg) || weightKg <= 0)
    return false;
  const essentialFatG = Math.round(ESSENTIAL_FAT_FLOOR_PER_KG * weightKg);
  return targetCalories < essentialFatG * 9;
}

/**
 * Precedence, mirroring src/lib/adaptiveTarget.ts resolveTargetSource.
 *
 * @param {object} input
 * @param {boolean} input.isPro
 * @param {boolean} input.ready
 * @param {number} input.formulaTarget
 * @param {number|null} input.learnedApplied
 * @param {boolean} input.isManualOverride
 * @returns {{ source: "formula"|"learned", value: number }}
 */
function resolveTargetSource(input) {
  const { isPro, ready, formulaTarget, learnedApplied, isManualOverride } =
    input;

  // Manual override: the user pinned a number — never override it.
  if (isManualOverride) return { source: "formula", value: formulaTarget };

  // Free users: plain formula.
  if (!isPro) return { source: "formula", value: formulaTarget };

  // Pro/trial but no applied value yet: still the formula.
  if (!ready || learnedApplied == null)
    return { source: "formula", value: formulaTarget };

  return { source: "learned", value: learnedApplied };
}

/**
 * Has a learned target actually been applied to this user?
 *
 * The client persists `adaptiveCapState` only from `applyWeeklyCap`, which
 * runs after the warmup gate clears, so a real (non-epoch) `lastAppliedAt` is
 * the record that the handoff happened. The epoch timestamp is the seed
 * anchor `applyWeeklyCap` uses on first engage and means "never applied".
 */
function hasAppliedLearnedTarget(capState) {
  if (!capState || typeof capState !== "object") return false;
  if (typeof capState.lastApplied !== "number") return false;
  if (!Number.isFinite(capState.lastApplied)) return false;
  const at = capState.lastAppliedAt;
  if (typeof at !== "string" || at === EPOCH) return false;
  return Number.isFinite(Date.parse(at));
}

/** The learned target a profile holds, never under the floor one stored
 *  before it could be; null before one has been applied. The app's
 *  `appliedLearnedTarget`, pinned to it by the cross test. */
function appliedLearnedTarget(capState) {
  return hasAppliedLearnedTarget(capState)
    ? Math.max(MIN_TARGET_CALORIES, Math.round(capState.lastApplied))
    : null;
}

/**
 * The calorie target to score this user's adherence against.
 *
 * Returns null when the profile carries no usable target at all, which is the
 * value `computeAdherenceScore` already treats as "skip the calorie factor" —
 * so an unknown target drops the factor rather than scoring against a guess.
 *
 * @param {object} userData          the user profile doc's data
 * @param {"free"|"pro"} effectiveTier  from helpers.computeEffectiveTier
 * @returns {{ source: "formula"|"learned", value: number }|null}
 */
function resolveScoringCalorieTarget(userData, effectiveTier) {
  const customTarget =
    userData &&
    typeof userData.customCalorieTarget === "number" &&
    userData.customCalorieTarget > 0
      ? userData.customCalorieTarget
      : null;
  const formulaTarget =
    customTarget ??
    (userData && typeof userData.targetCalories === "number"
      ? userData.targetCalories
      : null);
  if (formulaTarget == null) return null;

  const learned = appliedLearnedTarget(
    userData ? userData.adaptiveCapState : null
  );
  const resolved = resolveTargetSource({
    isPro: effectiveTier === "pro",
    ready: learned !== null,
    formulaTarget,
    learnedApplied: learned,
    isManualOverride: customTarget !== null,
  });
  // Nutr3: an infeasible target is no target.
  if (isBelowEssentialFatCost(resolved.value, userData.weightKg)) return null;
  return resolved;
}

/**
 * The calorie target a window of eating is scored against, once the race
 * taper is counted (Nutr4's latest STATUS line).
 *
 * In a taper the app shows every account, free or Pro, a different number
 * each day (`useEffectiveTargets`: never over a manual override).
 * `computeAdherenceScore` compares the window's average intake over
 * its food days with one target, so the target here is the average of what
 * each of those days was told: eating as told scores 100, and a window with
 * no taper day is scored against `resolved.value` exactly as before.
 *
 * @param {{ source: string, value: number }|null} resolved
 *   `resolveScoringCalorieTarget`'s answer; null stays null (no factor).
 * @param {object} userData       the user profile doc's data
 * @param {string[]} foodDayKeys  the window's food days, "YYYY-MM-DD"
 * @returns {number|null}
 */
function taperedScoringTarget(resolved, userData, foodDayKeys) {
  if (!resolved) return null;
  if (userData && userData.customCalorieTarget) return resolved.value;
  if (!Array.isArray(foodDayKeys) || foodDayKeys.length === 0)
    return resolved.value;
  let sum = 0;
  let tapered = false;
  for (const key of foodDayKeys) {
    const day = resolveTaper(key, userData, resolved.value);
    if (day) tapered = true;
    sum += day ? day.taperedCalories : resolved.value;
  }
  return tapered ? sum / foodDayKeys.length : resolved.value;
}

module.exports = {
  resolveTargetSource,
  hasAppliedLearnedTarget,
  appliedLearnedTarget,
  isBelowEssentialFatCost,
  ESSENTIAL_FAT_FLOOR_PER_KG,
  MIN_TARGET_CALORIES,
  resolveScoringCalorieTarget,
  taperedScoringTarget,
  EPOCH,
};

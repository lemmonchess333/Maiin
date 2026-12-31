/**
 * Performance Index scoring — admin-free pure mirror of the canonical client
 * engine `src/lib/performanceEngine.ts`.
 *
 * The single conceptual PI engine has two physical copies. This is the
 * server's. It is the AUTHORITATIVE copy — the weekly rollup / daily refresh
 * persist the PI users actually see (the client copy only drives previews).
 *
 * This file is PURE: no `firebase-admin`, no Firestore, no `require` of the
 * admin SDK. That is load-bearing — the cross-copy parity test
 * (`src/lib/__tests__/performanceEngineParity.cross.test.ts`) `require()`s this
 * module from the client Vitest suite, which has no admin init. Keep it pure so
 * that import can't explode.
 *
 * INVARIANT (mirror): `scorePerformance(agg, bl, profile, prevPI)` here MUST
 * return output identical to the TS `scorePerformance` for identical inputs.
 * The parity seam is the *post-baseline* scoring — each copy derives its own
 * baseline (client from priorWeeks[], server by aggregating a window) and then
 * calls this shared-shape scorer. The four goal-aware branches below
 * (recovery bodyweight thresholds, adherence calorie tolerance, lift/run load
 * weighting, default workouts target) are the ones that historically drifted
 * goal-blind on this copy — keep them in lockstep with the TS source.
 */

// ── Constants ────────────────────────────────

/**
 * A day counts as logged for food once its meals reach this many kcal. Below
 * it the day is a coffee or a forgotten dinner, not a day's eating, and
 * averaging it in scores a cutter on target as 25% under. The adaptive
 * estimator excludes the same days for the same reason
 * (`ADAPTIVE_TDEE_DEFAULTS.plausibilityFloorKcal`, src/lib/adaptiveTdee.ts),
 * and performanceEngineParity.cross.test.ts holds the two equal.
 */
const FULL_FOOD_DAY_KCAL = 800;

const PI_WEIGHTS = {
  load: 0.65,
  recovery: 0.25,
  adherence: 0.1,
  liftInLoad: 0.5,
  runInLoad: 0.5,
};

// ── Helpers ──────────────────────────────────

function clamp(v) {
  return Math.max(0, Math.min(100, Math.round(v)));
}

function safeRatio(current, baseline) {
  if (baseline <= 0) return current > 0 ? 1.0 : 0;
  return current / baseline;
}

// ── Sub-scores ───────────────────────────────

function computeLiftLoadScore(agg, bl) {
  if (agg.liftSessions === 0) return 0;
  const tonnageRatio = safeRatio(agg.liftTonnage, bl.liftTonnage);
  const hardSetRatio = safeRatio(agg.liftHardSets, bl.liftHardSets);
  const raw = tonnageRatio * 0.7 + hardSetRatio * 0.3;
  return clamp(raw * 67);
}

function computeRunLoadScore(agg, bl) {
  if (agg.runSessions === 0) return 0;
  const kmRatio = safeRatio(agg.runKm, bl.runKm);
  const longRatio = safeRatio(agg.runLongKm, bl.runLongKm);
  const qualityBonus = agg.runQualityCount > 0 ? 10 : 0;
  const raw = kmRatio * 0.6 + longRatio * 0.4;
  return clamp(raw * 67 + qualityBonus);
}

/**
 * Goal-aware recovery score. Cuts allow larger weight drops before penalising;
 * bulks allow moderate gain; recomp/unknown treat stability as the goal.
 * Mirrors src/lib/performanceEngine.ts computeRecoveryScore.
 */
function computeRecoveryScore(agg, goal) {
  let score = 60;

  if (agg.bwCurrent7dAvg != null && agg.bwPrevious7dAvg != null) {
    const rawDelta = agg.bwCurrent7dAvg - agg.bwPrevious7dAvg; // negative = loss
    const absDelta = Math.abs(rawDelta);

    if (goal === "cut") {
      if (rawDelta <= 0 && absDelta <= 1.0) score += 20;
      else if (rawDelta <= 0 && absDelta <= 2.0) score += 10;
      else if (rawDelta > 0 && absDelta <= 0.5) score += 10;
      else if (absDelta > 2.0) score -= 15;
    } else if (goal === "lean bulk") {
      if (rawDelta >= 0 && absDelta <= 0.5) score += 20;
      else if (rawDelta >= 0 && absDelta <= 1.0) score += 10;
      else if (rawDelta < 0 && absDelta <= 0.5) score += 10;
      else if (absDelta > 2.0) score -= 15;
    } else {
      if (absDelta <= 0.5) score += 20;
      else if (absDelta <= 1.0) score += 10;
      else if (absDelta > 2.0) score -= 15;
    }
  }

  if (agg.mealDaysLogged >= 5) score += 15;
  else if (agg.mealDaysLogged >= 3) score += 8;

  const totalSessions = agg.liftSessions + agg.runSessions;
  if (totalSessions > 8) score -= 10;
  else if (totalSessions >= 4 && totalSessions <= 6) score += 5;

  return clamp(score);
}

/**
 * Goal-aware adherence score. Cuts use a tighter calorie tolerance (±10%) since
 * overeating undermines the deficit; bulks/recomp are looser (±15%).
 * Mirrors src/lib/performanceEngine.ts computeAdherenceScore.
 */
function computeAdherenceScore(agg, targetWorkouts, targetCalories, targetProtein, goal) {
  let score = 0;
  let factors = 0;

  if (targetWorkouts > 0) {
    // A circuit counts as a session done (Circ1 (6)), and for nothing else
    // in the index. Absent on aggregates written before circuits.
    const totalSessions =
      agg.liftSessions + agg.runSessions + (agg.circuitSessions || 0);
    const ratio = Math.min(totalSessions / targetWorkouts, 1.2);
    score += ratio * 100;
    factors++;
  }

  if (targetCalories && agg.mealDaysLogged >= 3 && agg.avgDailyCalories > 0) {
    const calRatio = agg.avgDailyCalories / targetCalories;
    const tolerance = goal === "cut" ? 0.1 : 0.15;
    const calScore =
      calRatio >= 1 - tolerance && calRatio <= 1 + tolerance
        ? 100
        : Math.max(0, 100 - Math.abs(1 - calRatio) * 200);
    score += calScore;
    factors++;
  }

  if (targetProtein && agg.mealDaysLogged >= 3 && agg.avgDailyProtein > 0) {
    const protRatio = agg.avgDailyProtein / targetProtein;
    const protScore = protRatio >= 0.9 ? 100 : protRatio * 111;
    score += protScore;
    factors++;
  }

  return factors > 0 ? clamp(score / factors) : 50;
}

// ── Load band ────────────────────────────────

function computeLoadBand(pi) {
  if (pi >= 85) return "overreach";
  if (pi >= 70) return "high";
  if (pi >= 45) return "moderate";
  if (pi >= 25) return "low";
  return "deload";
}

// ── Deload recommendation ────────────────────

/**
 * The load figure the DELOAD question should be asked against.
 *
 * `loadScore` weights the two disciplines and treats an untrained one as
 * zero, which is right for a composite "how much did you train" score: a
 * week at half your usual breadth genuinely carries less total load.
 *
 * It is wrong for "should you back off". A marathon peak-block week with no
 * lifting caps the composite at 68 (recomp) / 58 (lean bulk), and every
 * deload trigger gates at 80 or above — so the athlete carrying the most
 * load in the app could never be offered a deload, by construction rather
 * than by circumstance. Measured in singleDisciplineWeek.test.ts: 40 km and
 * 220 km both scored under 80 with a 95 prior week.
 *
 * When exactly ONE discipline was trained, this asks the question against
 * that discipline's own load instead of the diluted composite. When both (or
 * neither) were trained it IS `loadScore`, so nothing changes for the
 * overwhelming majority of weeks.
 *
 * The PI itself is deliberately untouched — the displayed score keeps meaning
 * "load against your own baseline", which is what it has always meant.
 */
function deloadLoadScore(agg, liftLoadScore, runLoadScore, compositeLoadScore) {
  const hasLift = agg.liftSessions > 0;
  const hasRun = agg.runSessions > 0;
  if (hasLift === hasRun) return compositeLoadScore;
  return hasLift ? liftLoadScore : runLoadScore;
}


/* Two reasons, mirror of the client copy (src/lib/performanceEngine.ts):
   a high reading with poor recovery, and a second very high week in a row.
   The third, "high load with poor adherence", was removed on 28 November
   2026 (Eng1 call 7, LIFT-EV-09): food logging is no reason to deload
   (deloadTriggerReachability.test.ts has the measurements). */
function shouldRecommendDeload(
  currentPI,
  recoveryScore,
  previousWeekPI,
  weekBeforePreviousPI
) {
  if (currentPI >= 80 && recoveryScore < 45) return true;
  /* Sustained high load, fired on the TRANSITION into overreach rather than on
     the state — mirror of the client copy; see performanceEngine.ts for the
     full reasoning and deloadNagLoop.test.ts for the measurement (a 2.8%/week
     athlete drew a recommendation 25 weeks out of 26 before this).

     Absent `weekBeforePreviousPI` reads as "not yet in the band", so legacy
     callers behave exactly as before. */
  if (
    currentPI >= 85 &&
    previousWeekPI != null &&
    previousWeekPI >= 85 &&
    !(weekBeforePreviousPI != null && weekBeforePreviousPI >= 85)
  )
    return true;
  return false;
}

// ── Insights ─────────────────────────────────

function generateInsight(doc) {
  const {
    performanceIndex: pi,
    liftLoadScore: lls,
    runLoadScore: rls,
    recoveryScore: rs,
    adherenceScore: as_,
    deloadRecommended,
    liftProgression: lp,
    runVolume: rv,
  } = doc;

  let title;
  if (pi >= 75) title = "Momentum: High";
  else if (pi >= 45) title = "Momentum: Stable";
  else title = "Momentum: Low";

  const bullets = [];

  if (deloadRecommended) {
    bullets.push("Consider a deload week — sustained high load with limited recovery signals.");
  }

  if (lls >= 70 && rls >= 70) {
    bullets.push("Both lifting and running loads are strong this week — solid hybrid output.");
  } else if (lls >= 70 && rls < 40) {
    bullets.push("Lifting is on point but running volume is low. Add an easy run if schedule allows.");
  } else if (rls >= 70 && lls < 40) {
    bullets.push("Running volume is great but lifting load dropped. Prioritise your next session.");
  }

  if (rs < 50 && bullets.length < 3) {
    bullets.push("Recovery below baseline — sleep is the biggest lever.");
  }

  if (as_ < 50 && bullets.length < 3) {
    bullets.push("Consistency matters more than PRs this week.");
  }

  if (lp > 1.15 && bullets.length < 3) {
    bullets.push(`Lifting tonnage is ${Math.round((lp - 1) * 100)}% above baseline — great progression.`);
  }

  if (rv > 1.2 && bullets.length < 3) {
    bullets.push(`Running volume ${Math.round((rv - 1) * 100)}% above baseline — watch for overuse.`);
  }

  if (bullets.length === 0) {
    if (pi >= 45) bullets.push("Consistent week. Keep the rhythm going.");
    else bullets.push("Light week — a good time to focus on mobility and recovery.");
  }

  return { title, bullets: bullets.slice(0, 3) };
}

// ── Plan adjustments ─────────────────────────

/**
 * Running only (Lift4 (3): no lifting suggestion cards). Mirror of
 * `generatePlanAdjustments` in `src/lib/performanceEngine.ts`, which says why.
 */
function generatePlanAdjustments(doc) {
  const run = [];

  if (doc.deloadRecommended) {
    run.push("Cap runs at easy pace. Replace one session with active recovery.");
  } else if (doc.loadBand === "overreach") {
    run.push("Keep long run but drop one mid-week session if fatigued.");
  } else if ((doc.loadBand === "low" || doc.loadBand === "deload") && doc.runLoadScore < 30) {
    run.push("Add one easy 20-minute run to build your running back up.");
  }

  return { run };
}

// ── Post-baseline scoring (the parity seam) ──

/**
 * The sessions a week is scored against: the lift days plus the run days the
 * person planned, because adherence counts lifts and runs together. A planned
 * 0 is a real answer (a runner plans no lifts), so the goal's default stands
 * in only when nothing at all is planned. `weeklyRunDaysTarget` wins over the
 * legacy `weeklyRunsTarget`, as in `getWeeklyRunTarget` (scheduleUtils.ts)
 * and `fellBehindWeek.js`. A plan whose weeks hold fewer runs than the days
 * chosen (`runsInPlan`, lib/plannedRunDays.js) is counted at the runs it
 * holds. Mirrors src/lib/performanceEngine.ts.
 */
function weeklySessionTarget(profile) {
  const count = (v) => (typeof v === "number" && Number.isFinite(v) && v > 0 ? v : 0);
  const chosen =
    typeof profile.weeklyRunDaysTarget === "number"
      ? count(profile.weeklyRunDaysTarget)
      : count(profile.weeklyRunsTarget);
  const runs = Math.min(chosen, count(profile.runsInPlan) || chosen);
  const planned = count(profile.weeklyWorkoutsTarget) + runs;
  if (planned > 0) return planned;
  return profile.goal === "cut" ? 3 : profile.goal === "lean bulk" ? 5 : 4;
}

/**
 * Pure, deterministic scoring of a window aggregate against a normalised
 * baseline. Returns ONLY the scored fields — the caller assembles the full
 * persisted doc (weekKey, computedAt, confidence, aggregates, baseline,
 * signals). `confidence` is deliberately excluded: it is model-specific (the
 * client adds a recency check the server's rolling window doesn't need).
 *
 * @param {object} agg     window aggregate (lift/run/meal/bodyweight)
 * @param {object} bl       normalised baseline { liftTonnage, liftHardSets, runKm, runLongKm, weeksUsed }
 * @param {object} profile  { goal?, weeklyWorkoutsTarget?, weeklyRunDaysTarget?, weeklyRunsTarget?, runsInPlan?, targetCalories?, targetProtein? }
 * @param {number} [previousWeekPI]
 */
function scorePerformance(agg, bl, profile, previousWeekPI, weekBeforePreviousPI) {
  const goal = profile.goal;

  const targetWorkouts = weeklySessionTarget(profile);

  const liftLoadScore = computeLiftLoadScore(agg, bl);
  const runLoadScore = computeRunLoadScore(agg, bl);
  const recoveryScore = computeRecoveryScore(agg, goal);
  const adherenceScore = computeAdherenceScore(
    agg,
    targetWorkouts,
    profile.targetCalories != null ? profile.targetCalories : null,
    profile.targetProtein != null ? profile.targetProtein : null,
    goal
  );

  // Goal-dependent lift/run weighting within the load score.
  let liftW = PI_WEIGHTS.liftInLoad;
  let runW = PI_WEIGHTS.runInLoad;
  if (goal === "lean bulk") {
    liftW = 0.65;
    runW = 0.35;
  } else if (goal === "cut") {
    liftW = 0.6;
    runW = 0.4;
  }

  const loadScore = liftW * liftLoadScore + runW * runLoadScore;
  const pi = clamp(
    PI_WEIGHTS.load * loadScore +
      PI_WEIGHTS.recovery * recoveryScore +
      PI_WEIGHTS.adherence * adherenceScore
  );

  const deloadIndex = clamp(
    PI_WEIGHTS.load *
      deloadLoadScore(agg, liftLoadScore, runLoadScore, loadScore) +
      PI_WEIGHTS.recovery * recoveryScore +
      PI_WEIGHTS.adherence * adherenceScore
  );

  const liftProgression = safeRatio(agg.liftTonnage, bl.liftTonnage);
  const runVolume = safeRatio(agg.runKm, bl.runKm);
  const loadBand = computeLoadBand(pi);
  const deloadRecommended =
    bl.weeksUsed >= 3
      ? shouldRecommendDeload(
          deloadIndex,
          recoveryScore,
          previousWeekPI,
          weekBeforePreviousPI
        )
      : false;

  const partial = {
    performanceIndex: pi,
    deloadIndex,
    liftLoadScore,
    runLoadScore,
    recoveryScore,
    adherenceScore,
    liftProgression,
    runVolume,
    loadBand,
    deloadRecommended,
  };

  const insight = generateInsight(partial);
  const planAdjustments = generatePlanAdjustments(partial);

  return { ...partial, insight, planAdjustments };
}

module.exports = {
  FULL_FOOD_DAY_KCAL,
  PI_WEIGHTS,
  clamp,
  safeRatio,
  computeLiftLoadScore,
  deloadLoadScore,
  computeRunLoadScore,
  computeRecoveryScore,
  computeAdherenceScore,
  weeklySessionTarget,
  computeLoadBand,
  shouldRecommendDeload,
  generateInsight,
  generatePlanAdjustments,
  scorePerformance,
};

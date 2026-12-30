/* ─────────────────────────────────────────────
Performance Engine — Server-side (Cloud Functions)

PI1a rewrite: was weekly-keyed, now rolling 7-day with 28-day baseline.
The CF runs on every workout/run write (filtered by isInRollingWindow)
plus a daily cron. Each compute writes a perf doc keyed by the compute
date (YYYY-MM-DD) — old weekly-aligned IDs and new date-aligned IDs
coexist in the collection until consumers stop reading the old ones.

Spec locked in plan rows PI1 + PI5. See programme-run-followups.md.
───────────────────────────────────────────── */

const admin = require("./lib/adminSdk");

// Post-baseline scoring lives in the admin-free shared module so the client
// parity test can require it without an admin init. This file owns only the
// server-specific concerns: windowing, aggregation, confidence, signals, I/O.
const perfScoring = require("./lib/perfScoring");

// Session tonnage. The PI summed (weightKg || 0) * (reps || 0) over raw
// sets — a fifth private copy of the tonnage rule, and the last one still
// missing the timed-hold exclusion every other copy applies (a hold's
// `reps` is a DURATION; a 20 kg / 60 s weighted plank is not 1,200 kg of
// weekly load). workoutVolumeKg is the canonical rule: it prefers the
// writer's stated `totalVolume` (#2041) and derives with the hold guard
// for the history that predates it — so the PI's load figure now matches
// what challenges, lifetime volume and every display surface credit.
const workoutVolume = require("./lib/workoutVolume");

// Volume-eligibility predicate for saved-run docs. Single shared copy in
// functions/lib/runEligibility.js (already consumed by index.js). This file
// previously inlined the same isInvalid / savedAnyway / distance>=50 /
// duration>=30 rule a third time (the LOW dual-copy finding) — now routed
// through the shared helper so the rule lives in exactly one place per
// runtime. The TS source of truth is src/lib/runStatsEligibility.ts
// (isVolumeEligible); keep all three in lockstep when the rule changes.
const { isVolumeEligibleRun } = require("./lib/runEligibility");
const { isActiveMealDoc } = require("./lib/mealDocs");
const { runsThePlanHolds } = require("./lib/plannedRunDays");
const { getNutritionPhase } = require("./lib/nutritionPhase");

// Which calorie target adherence is scored against. Not always
// profile.targetCalories — see the module header: for a Pro user whose
// adaptive-TDEE layer has engaged, the app shows the learned value and
// targetCalories deliberately never moves.
const {
  resolveScoringCalorieTarget,
  taperedScoringTarget,
} = require("./lib/calorieTargetResolution");
const { computeEffectiveTier } = require("./helpers");
const { isCalendarDate, utcDateString } = require("./lib/dateUtils");
const { localDateKeyInTz } = require("./lib/streakNudge");

const db = admin.firestore();

// ── Constants ────────────────────────────────

/** Current rolling window length in days. */
const WINDOW_DAYS = 7;

/** Baseline window length in days. */
const BASELINE_DAYS = 28;

const COOLDOWN_MS = 10 * 60 * 1000; // 10 minutes

// ── Date helpers ─────────────────────────────

/**
 * Returns the compute key for a given date — the "end-of-window" date
 * in YYYY-MM-DD format. Used as the perf doc ID. No Sunday alignment.
 * Kept under the legacy `getWeekKey` export name for backwards-compat
 * with functions/index.js callers — semantics shifted from Sunday-of-
 * week to today's-compute-date per PI1a.
 */
function getComputeKey(date) {
  const d = new Date(date);
  return d.toISOString().split("T")[0];
}

/** Legacy alias — getComputeKey is the canonical name post-PI1a. */
const getWeekKey = getComputeKey;

/** Get the YYYY-MM-DD date N days before a given compute key. */
function dateKeyMinusN(computeKey, n) {
  const d = new Date(computeKey + "T00:00:00Z");
  d.setUTCDate(d.getUTCDate() - n);
  return d.toISOString().split("T")[0];
}

/**
 * Current rolling window: [computeKey - (WINDOW_DAYS - 1), computeKey],
 * inclusive on both ends. Returned as Date objects spanning the full
 * day boundaries.
 */
function currentWindow(computeKey) {
  const endStr = dateKeyMinusN(computeKey, -1); // day AFTER computeKey at 00:00 = end exclusive
  const startStr = dateKeyMinusN(computeKey, WINDOW_DAYS - 1);
  const start = new Date(startStr + "T00:00:00Z");
  const end = new Date(endStr + "T00:00:00Z");
  return { start, end };
}

/**
 * Baseline window: the BASELINE_DAYS immediately preceding the current
 * window. For computeKey=2026-05-19 with WINDOW_DAYS=7, BASELINE_DAYS=28,
 * baseline is [2026-04-15, 2026-05-12] inclusive.
 */
function baselineWindow(computeKey) {
  const baselineEndStr = dateKeyMinusN(computeKey, WINDOW_DAYS); // day BEFORE current window starts
  const baselineStartStr = dateKeyMinusN(
    computeKey,
    WINDOW_DAYS + BASELINE_DAYS - 1
  );
  const start = new Date(baselineStartStr + "T00:00:00Z");
  const end = new Date(baselineEndStr + "T00:00:00Z"); // exclusive — start of day baselineEndStr+1 minus one ms is ugly; using end-of-day below
  end.setUTCDate(end.getUTCDate() + 1);
  return { start, end };
}

/**
 * The person's today: the day in their profile `timezone`, written by the
 * app on every boot (#962), or the server's when there is none. The window
 * ends on it, so at Wednesday 20:00 in New York it is Wednesday's seven
 * days, not Thursday's.
 *
 * Without a timezone, `sessionDay` (the day of the session a trigger is
 * recomputing for) keeps `triggerComputeKey`'s east-of-UTC case: a session
 * one day ahead of the server's date is that day's.
 */
function personTodayKey(timezone, now, sessionDay) {
  const local = localDateKeyInTz(now, timezone);
  if (local) return local;
  const serverDay = getComputeKey(now);
  if (!sessionDay) return serverDay;
  return triggerComputeKey(sessionDay, serverDay) || serverDay;
}

/**
 * The day a saved run belongs to (Lift3): the day it started, `date`, as
 * the app writes it and every other reader dates it; for a run saved before
 * `date` existed, the day it finished in the person's timezone, or in UTC.
 * Mirror of `runEvidenceDate` (src/lib/runExecutionEvidence.ts) and the
 * rule `lib/activeDates.js` reads.
 */
function runDayKey(run, timezone) {
  if (isCalendarDate(run.date)) return run.date;
  const finished =
    run.completedAt && run.completedAt.toDate ? run.completedAt.toDate() : null;
  if (!finished) return null;
  return localDateKeyInTz(finished, timezone) || utcDateString(finished);
}

/**
 * Whether a trigger's session can be in the window of the person's today,
 * whatever their timezone: up to a day either side of the server's window.
 * The window itself is decided in the compute, which reads the timezone;
 * this only saves the compute for an entry far outside it.
 */
function inTriggerReach(dateStr, todayKey) {
  if (!dateStr) return false;
  return (
    dateStr >= dateKeyMinusN(todayKey, WINDOW_DAYS) &&
    dateStr <= dateKeyMinusN(todayKey, -1)
  );
}

/**
 * Trigger gate: returns true if `dateStr` (YYYY-MM-DD) falls within
 * the rolling window ending at `computeKey`. Used by onWorkoutCreated
 * / onRunCreated to skip recompute when a backdated entry is outside
 * the relevant 7-day window.
 */
function isInRollingWindow(dateStr, computeKey) {
  if (!dateStr) return false;
  const windowStartStr = dateKeyMinusN(computeKey, WINDOW_DAYS - 1);
  return dateStr >= windowStartStr && dateStr <= computeKey;
}

/**
 * The compute key a create-trigger should recompute with for a doc dated
 * `dateStr`, or null to skip the recompute.
 *
 * `todayKey` is the SERVER's UTC date; `dateStr` is the USER's local day
 * (localDateString on the client). Those disagree for real users: east of
 * UTC, any session logged before the local afternoon carries a label the
 * server has not reached yet. The old gate was `isInRollingWindow(dateStr,
 * todayKey)` alone, whose `dateStr <= computeKey` half read every such
 * session as out-of-window — so the trigger skipped the recompute, logging
 * prose written for BACKDATED entries, and the PI sat stale until the next
 * day's cron. Data was never lost; freshness was, at exactly the moment a
 * user looks (right after finishing a session).
 *
 * A label ONE day ahead is a legitimate same-day session (UTC+14 is the
 * planet's maximum — a real timezone can never lead the server's date by
 * two). For those, return the doc's OWN day: the window ending there
 * contains the doc, and `currentWindow(todayKey)` would exclude it even if
 * the gate passed, because its exclusive end IS the doc's midnight. Labels
 * further ahead are a broken clock, and keeping the skip for them is the
 * gate's protective half, unchanged.
 */
function triggerComputeKey(dateStr, todayKey) {
  if (dateStr > todayKey) {
    return dateStr === dateKeyMinusN(todayKey, -1) ? dateStr : null;
  }
  return isInRollingWindow(dateStr, todayKey) ? todayKey : null;
}

// ── Firestore data fetching ──────────────────

/** The most documents one compute reads of each kind: five weeks at more
 *  than five sessions, or twenty-five meals, a day. The scheduled jobs hold
 *  ten people's reads in memory at once, so one account with thousands of
 *  documents could end the run for everyone. Tropos heuristic. */
const WINDOW_READ_LIMITS = Object.freeze({
  workouts: 200,
  runs: 200,
  meals: 1000,
  bodyweightLogs: 200,
});

/** What the compute reads of a run. The rest of a saved run is its recorded
 *  route, which is most of its size and which nothing here looks at. */
const RUN_FIELDS = [
  "date",
  "completedAt",
  "distance",
  "duration",
  "activityType",
  "intervalData",
  "isInvalid",
  "savedAnyway",
];

/** What the compute reads of a meal: its day's totals, not its items. */
const MEAL_FIELDS = ["date", "totalCalories", "totalProtein", "deletedAt"];

/** One of the window's reads: the newest first, so a read that meets its
 *  limit keeps the current week and says that older ones were left out. */
async function readWindow(userRef, uid, name, { field, from, to, fields }) {
  let query = userRef
    .collection(name)
    .where(field, ">=", from)
    .where(field, "<=", to)
    .orderBy(field, "desc")
    .limit(WINDOW_READ_LIMITS[name]);
  if (fields) query = query.select(...fields);
  const snap = await query.get();
  if (snap.docs.length >= WINDOW_READ_LIMITS[name]) {
    console.warn("fetchWindowData: read limit reached", {
      uid,
      collection: name,
      limit: WINDOW_READ_LIMITS[name],
    });
  }
  return snap;
}

/**
 * Fetch all raw data for a user across a date window (covers both
 * current + baseline ranges in one query so we don't double-fetch).
 * Returns { workouts, runs, meals, bodyweightLogs } as arrays.
 */
async function fetchWindowData(uid, windowStart, windowEnd) {
  const userRef = db.collection("users").doc(uid);
  // A run is dated by the day it started (`runDayKey`), which can be a day
  // either side of the UTC instant it finished: read a day wider, and the
  // aggregate keeps the runs whose day is in the window.
  const DAY_MS = 86400000;
  const startTs = admin.firestore.Timestamp.fromDate(
    new Date(windowStart.getTime() - DAY_MS)
  );
  const endTs = admin.firestore.Timestamp.fromDate(
    new Date(windowEnd.getTime() + DAY_MS)
  );

  const startStr = windowStart.toISOString().split("T")[0];
  const endStr = windowEnd.toISOString().split("T")[0];

  // The four queries are independent — fan out in parallel rather
  // than four serial round-trips. Pre-fix this added 4×RTT to every
  // performance recompute (onWorkoutCreated, onRunCreated, weekly
  // rollup, daily refresh — fired thousands of times per day at the
  // target user base).
  const days = { field: "date", from: startStr, to: endStr };
  const [workoutsSnap, runsSnap, mealsResult, bwResult] = await Promise.all([
    readWindow(userRef, uid, "workouts", days),
    readWindow(userRef, uid, "runs", {
      field: "completedAt",
      from: startTs,
      to: endTs,
      fields: RUN_FIELDS,
    }),
    readWindow(userRef, uid, "meals", { ...days, fields: MEAL_FIELDS }).catch(
      () => null
    ),
    readWindow(userRef, uid, "bodyweightLogs", days).catch(() => null),
  ]);

  const workouts = workoutsSnap.docs.map((d) => ({ id: d.id, ...d.data() }));

  // Volume-eligibility filter — shared helper (functions/lib/runEligibility.js),
  // itself a mirror of src/lib/runStatsEligibility.ts. Was a third inline copy
  // of the isInvalid / savedAnyway / distance>=50 / duration>=30 rule; now
  // consolidated to the one shared predicate so it can't drift independently.
  const runs = runsSnap.docs
    .filter((d) => isVolumeEligibleRun(d.data()))
    .map((d) => ({ id: d.id, ...d.data() }));

  // Active-meal filter — shared helper (functions/lib/mealDocs.js), itself
  // a mirror of src/lib/mealTotals.ts:isActiveMealDoc. Same shape as the
  // runs filter above, and consolidated for the same reason: deletion is
  // SOFT, so without this the adherence pass scored intake the user had
  // already retracted.
  const meals = mealsResult
    ? mealsResult.docs
        .filter((d) => isActiveMealDoc(d.data()))
        .map((d) => ({ id: d.id, ...d.data() }))
    : [];
  const bodyweightLogs = bwResult
    ? bwResult.docs.map((d) => ({ id: d.id, ...d.data() }))
    : [];

  return { workouts, runs, meals, bodyweightLogs };
}

/**
 * Fetch lifetime aggregates + last-training timestamps via
 * Firestore aggregation queries. Wrapped in try/catch with
 * sensible fallbacks per PI3 amendment 1 — partial failure
 * shouldn't block the compute.
 */
async function fetchLifetimeData(uid) {
  const userRef = db.collection("users").doc(uid);
  const result = {
    lifetimeWorkoutCount: 0,
    lifetimeRunCount: 0,
    lastWorkoutDateStr: null, // "YYYY-MM-DD"
    lastRunCompletedAt: null, // Date
  };

  // Same parallelisation as fetchWindowData — four independent
  // aggregations / one-shot lookups should not be a serial 4×RTT
  // chain on every recompute. allSettled keeps partial-failure
  // semantics: each branch independently falls back to its default.
  const [workoutsCountRes, runsCountRes, lastWorkoutRes, lastRunRes] =
    await Promise.allSettled([
      userRef.collection("workouts").count().get(),
      userRef.collection("runs").count().get(),
      userRef
        .collection("workouts")
        .orderBy("date", "desc")
        .limit(1)
        .select("date")
        .get(),
      userRef
        .collection("runs")
        .orderBy("completedAt", "desc")
        .limit(1)
        .select("completedAt")
        .get(),
    ]);

  if (workoutsCountRes.status === "fulfilled") {
    result.lifetimeWorkoutCount = workoutsCountRes.value.data().count;
  } else {
    console.warn("fetchLifetimeData: workouts count failed", {
      uid,
      message: workoutsCountRes.reason && workoutsCountRes.reason.message,
    });
  }

  if (runsCountRes.status === "fulfilled") {
    result.lifetimeRunCount = runsCountRes.value.data().count;
  } else {
    console.warn("fetchLifetimeData: runs count failed", {
      uid,
      message: runsCountRes.reason && runsCountRes.reason.message,
    });
  }

  if (lastWorkoutRes.status === "fulfilled" && !lastWorkoutRes.value.empty) {
    const d = lastWorkoutRes.value.docs[0].data();
    if (typeof d.date === "string") result.lastWorkoutDateStr = d.date;
  } else if (lastWorkoutRes.status === "rejected") {
    console.warn("fetchLifetimeData: last workout query failed", {
      uid,
      message: lastWorkoutRes.reason && lastWorkoutRes.reason.message,
    });
  }

  if (lastRunRes.status === "fulfilled" && !lastRunRes.value.empty) {
    const d = lastRunRes.value.docs[0].data();
    if (d.completedAt && d.completedAt.toDate)
      result.lastRunCompletedAt = d.completedAt.toDate();
  } else if (lastRunRes.status === "rejected") {
    console.warn("fetchLifetimeData: last run query failed", {
      uid,
      message: lastRunRes.reason && lastRunRes.reason.message,
    });
  }

  return result;
}

// ── Aggregation ──────────────────────────────

/**
 * Whether a saved workout is a circuit (Circ1 (4)): the marker the client
 * writes and its `workoutCircuit` reads. Only the marker matters here; the
 * circuit's own fields are the client's to read. The match is exact: a
 * workout with no marker, or any other value, is a lift.
 *
 * Circ1 call 6's v2 ("a planned lift done as a circuit counts as that
 * lift") will save a planned lift that carries this marker, and this
 * filter will then leave it out of lift load too. Whether such a lift
 * keeps its tonnage and hard sets is for v2's own lock to decide here.
 */
function isCircuitWorkout(w) {
  return Boolean(w) && w.format === "circuit";
}

/**
 * The window's food days: each date in [start, end) whose meals reach
 * FULL_FOOD_DAY_KCAL, with its calories and protein summed. A coffee-only
 * rest day averaged in read a cutter eating 2,000 a day as 1,471, and the
 * calorie factor as 47. The averages (`aggregateWindow`) and the taper's
 * scoring target (`taperedScoringTarget`) read the same days.
 *
 * @returns {Map<string, { cal: number, prot: number }>} by "YYYY-MM-DD"
 */
function fullFoodDays(meals, start, end) {
  const totals = new Map();
  meals.forEach((m) => {
    const d = new Date((m.date || "") + "T00:00:00Z");
    if (d < start || d >= end) return;
    const day = totals.get(m.date) || { cal: 0, prot: 0 };
    day.cal += m.totalCalories || 0;
    day.prot += m.totalProtein || 0;
    totals.set(m.date, day);
  });
  const full = new Map();
  totals.forEach((day, date) => {
    if (day.cal >= perfScoring.FULL_FOOD_DAY_KCAL) full.set(date, day);
  });
  return full;
}

/**
 * Aggregate raw data within an arbitrary date window [start, end).
 * Returns same shape as the legacy weekly aggregate, plus the
 * inclusive day-count for downstream baseline normalisation.
 *
 * Every session is placed by its day, as a lift always was: a run by
 * `runDay` (the day it started, `runDayKey`), not the UTC instant it
 * finished, so a run and a lift on the same evening west of UTC share a
 * week.
 */
function aggregateWindow(
  start,
  end,
  workouts,
  runs,
  meals,
  bodyweightLogs,
  runDay = (r) => runDayKey(r, null)
) {
  // Distinct 7-day sub-periods of the window that had a lift or run session —
  // the server-side equivalent of the client's "weeks with a session" count
  // (performanceEngine.ts computeBaseline). Drives weeksUsed so a zero-activity
  // baseline window yields 0, not floor(days/7) (PERF-M).
  const activeWeeks = new Set();
  // Per-week-index longest run (km). The baseline uses the MEAN of each active
  // week's longest run (matching the client engine), not a single max over the
  // whole window — so we track the max per week bucket, not just globally.
  const weekLongKm = new Map();
  const WEEK_MS = 7 * 86400000;

  // ── Lifting ──
  let liftTonnage = 0;
  let liftHardSets = 0;
  let liftSessions = 0;
  // A circuit (Circ1 (6)) is a saved workout that counts for adherence
  // only. Its tonnage is zero and its timed intervals are not hard sets, so
  // as a lift session it would pull the load score down (70% of it is the
  // tonnage ratio); and a circuit-only week is not an active lifting week,
  // so it neither divides the baseline nor opens the deload gate.
  let circuitSessions = 0;

  workouts.forEach((w) => {
    const d = new Date(w.date + "T00:00:00Z");
    if (d < start || d >= end) return;
    if (isCircuitWorkout(w)) {
      circuitSessions++;
      return;
    }
    liftSessions++;
    activeWeeks.add(Math.floor((d.getTime() - start.getTime()) / WEEK_MS));
    liftTonnage += workoutVolume.workoutVolumeKg(w);
    (w.exercises || []).forEach((ex) => {
      const isCardio = (ex.category || "").toLowerCase() === "cardio";
      (ex.sets || []).forEach((set, idx) => {
        /* Holds stay IN the hard-set count deliberately: a completed
           hold is a completed effortful set (the same boundary the
           completion screen's SETS stat holds), and hard sets is a
           count, not a weight measure — only the tonnage above had a
           unit to corrupt. */
        if (!isCardio && idx === (ex.sets || []).length - 1) {
          liftHardSets++;
        }
      });
    });
  });

  // ── Running ──
  let runKm = 0;
  let runLongKm = 0;
  let runQualityCount = 0;
  let runSessions = 0;

  runs.forEach((r) => {
    const day = runDay(r);
    if (!day) return;
    const d = new Date(day + "T00:00:00Z");
    if (d < start || d >= end) return;
    runSessions++;
    const wk = Math.floor((d.getTime() - start.getTime()) / WEEK_MS);
    activeWeeks.add(wk);
    const km = (r.distance || 0) / 1000;
    runKm += km;
    if (km > runLongKm) runLongKm = km;
    weekLongKm.set(wk, Math.max(weekLongKm.get(wk) || 0, km));
    const at = (r.activityType || "").toLowerCase();
    // Literals here MUST be spellings the client actually writes
    // (src/types/run.ts `ActivityType`). This compared against
    // "interval" — a value no run document ever carried, because the
    // app emits "intervals" — so interval sessions without intervalData
    // scored no quality bonus. Pinned by __tests__/runQualityTypes.test.js.
    if (r.intervalData || at === "tempo" || at === "intervals") {
      runQualityCount++;
    }
  });

  // ── Meals ──
  // Summed per day first: a day counts, and enters the averages, only once
  // its food reaches FULL_FOOD_DAY_KCAL (`fullFoodDays`).
  let mealDaysLogged = 0;
  let totalCal = 0;
  let totalProt = 0;
  fullFoodDays(meals, start, end).forEach((day) => {
    mealDaysLogged++;
    totalCal += day.cal;
    totalProt += day.prot;
  });

  // ── Bodyweight ──
  // Average over current window; previous window for delta is the same-length
  // window immediately preceding [start, end).
  const windowMs = end.getTime() - start.getTime();
  const prevStart = new Date(start.getTime() - windowMs);
  const bwCurrent = [];
  const bwPrev = [];

  bodyweightLogs.forEach((l) => {
    // Guard against a malformed log (missing/non-numeric weight): an undefined
    // pushed here makes avg() return NaN (not null), which computeRecoveryScore
    // and computeConfidence both treat as a PRESENT reading (NaN != null),
    // silently corrupting the recovery delta and inflating the confidence tier.
    if (typeof l.weight !== "number" || !Number.isFinite(l.weight)) return;
    const d = new Date((l.date || "") + "T00:00:00Z");
    if (d >= start && d < end) bwCurrent.push(l.weight);
    else if (d >= prevStart && d < start) bwPrev.push(l.weight);
  });

  const avg = (arr) =>
    arr.length > 0 ? arr.reduce((a, b) => a + b, 0) / arr.length : null;

  // Day count of window — used for baseline normalisation in
  // computeBaselineFromAgg(). end is exclusive so subtract.
  const dayCount = Math.round((end.getTime() - start.getTime()) / 86400000);

  return {
    liftTonnage,
    liftHardSets,
    liftSessions,
    circuitSessions,
    runKm: Math.round(runKm * 10) / 10,
    runLongKm: Math.round(runLongKm * 10) / 10,
    // Sum of each active week's longest run — the baseline divides this by
    // activeWeeks to get the mean-of-weekly-max the client engine uses.
    runLongKmWeeklySum:
      Math.round(
        Array.from(weekLongKm.values()).reduce((a, b) => a + b, 0) * 10
      ) / 10,
    runQualityCount,
    runSessions,
    mealDaysLogged,
    avgDailyCalories:
      mealDaysLogged > 0 ? Math.round(totalCal / mealDaysLogged) : 0,
    avgDailyProtein:
      mealDaysLogged > 0 ? Math.round(totalProt / mealDaysLogged) : 0,
    bwCurrent7dAvg: avg(bwCurrent),
    bwPrevious7dAvg: avg(bwPrev),
    activeWeeks: activeWeeks.size,
    dayCount,
  };
}

// ── Scoring ──

/**
 * Normalise a baseline aggregate (BASELINE_DAYS span) to a
 * "current-window equivalent" (average weekly load) so ratios against the
 * current window aggregate are comparable.
 *
 * Divides totals by ACTIVE weeks (weeks with a session), matching the client
 * engine's computeBaseline. Dividing by CALENDAR weeks (days/7) — as this did
 * before — deflated the baseline whenever a user had gap weeks (vacation,
 * illness, returning), inflating every ratio and making the authoritative
 * server PI diverge from the client preview for exactly those segments.
 * runLongKm is the MEAN of each active week's longest run (not a single max
 * over the whole window, which was systematically larger → deflated longRatio).
 */
function computeBaselineFromAgg(baselineAgg) {
  const days = baselineAgg.dayCount || BASELINE_DAYS;
  // Active weeks drive the per-week divisor. Manually-built aggregates (tests,
  // legacy callers) without activeWeeks fall back to the calendar-week count so
  // they keep their prior magnitude; min 1 avoids divide-by-zero.
  const activeWeeks =
    typeof baselineAgg.activeWeeks === "number"
      ? baselineAgg.activeWeeks
      : Math.floor(days / WINDOW_DAYS);
  const perWeek = 1 / Math.max(1, activeWeeks);
  return {
    liftTonnage: baselineAgg.liftTonnage * perWeek,
    liftHardSets: baselineAgg.liftHardSets * perWeek,
    runKm: baselineAgg.runKm * perWeek,
    // Mean of each active week's longest run. Lift-only active weeks contribute
    // 0 to the sum but count in activeWeeks, exactly as on the client. Legacy
    // aggregates without the weekly sum fall back to the single-max field.
    runLongKm:
      typeof baselineAgg.runLongKmWeeklySum === "number"
        ? baselineAgg.runLongKmWeeklySum * perWeek
        : baselineAgg.runLongKm,
    // Mirror the client's count of weeks-with-a-session, not raw calendar
    // weeks: a zero-activity baseline window must yield 0 so the deload-
    // suppression gate (weeksUsed >= 3) stays closed for a user just back from
    // a vacation/illness gap (PERF-M).
    weeksUsed:
      typeof baselineAgg.activeWeeks === "number"
        ? baselineAgg.activeWeeks
        : Math.max(0, Math.floor(days / WINDOW_DAYS)),
  };
}

// Sub-scores (computeLiftLoadScore, computeRunLoadScore, computeRecoveryScore,
// computeAdherenceScore), computeLoadBand, shouldRecommendDeload, the goal-aware
// load weighting + workouts-target default, generateInsight, and
// generatePlanAdjustments all live in ./lib/perfScoring (shared with the client,
// pinned by performanceEngineParity.cross.test.ts). Only the model-specific
// computeConfidence stays here: the rolling-window model has no recency check.

function computeConfidence(agg, bl) {
  let signals = 0;
  if (agg.liftSessions > 0) signals++;
  if (agg.runSessions > 0) signals++;
  if (agg.mealDaysLogged >= 3) signals++;
  if (agg.bwCurrent7dAvg != null) signals++;
  if (bl.weeksUsed >= 3) signals++;
  if (signals >= 4) return "high";
  if (signals >= 2) return "medium";
  return "low";
}

// ── Signals (PI1a addition) ───────────────────

/**
 * Build the `signals` field consumed by client-side getLine.
 * All thresholds match the spec in src/lib/performanceLine.ts so
 * the client mapping has the data it needs to fire data-rich copy.
 */
function computeSignals({
  liftLoadScore,
  runLoadScore,
  liftProgression,
  runVolume,
  recoveryScore,
  adherenceScore,
  deloadRecommended,
  lifetimeData,
  baselineActiveWeeks,
  computeKey,
}) {
  const bothLoadsStrong = liftLoadScore >= 70 && runLoadScore >= 70;
  // liftProgression is a ratio (current / baseline-normalised). When > 1.0
  // the user is above baseline. We only emit ratios above a 5% threshold to
  // avoid noise — falsey 0 fall-through tells getLine to render generic.
  const liftAheadOfBaseline = liftProgression > 1.05 ? liftProgression - 1 : 0;
  const runAheadOfBaseline = runVolume > 1.05 ? runVolume - 1 : 0;

  // lifetimeWeeks: weeks of real training history in the baseline window,
  // i.e. weeks that actually had a session (activeWeeks), NOT the fixed
  // 28-day window SPAN. The span is constant (baselineAgg.dayCount is always
  // ~28), so deriving from it hardcoded lifetimeWeeks to 4 for everyone —
  // brand-new cold-start users were misclassified as established (getLine's
  // lifetimeWeeks>=4 branch + the PerformanceHeroCard delta-chip suppression).
  const lifetimeWeeks = Math.max(0, baselineActiveWeeks || 0);

  // daysSinceLastTraining: max of (today - lastWorkout, today - lastRun),
  // clamped at 0. Uses the more recent of the two.
  const today = new Date(computeKey + "T00:00:00Z");
  let daysSinceLastTraining = Infinity;
  if (lifetimeData.lastWorkoutDateStr) {
    const last = new Date(lifetimeData.lastWorkoutDateStr + "T00:00:00Z");
    const days = Math.floor((today.getTime() - last.getTime()) / 86400000);
    if (days < daysSinceLastTraining) daysSinceLastTraining = days;
  }
  if (lifetimeData.lastRunCompletedAt) {
    const days = Math.floor(
      (today.getTime() - lifetimeData.lastRunCompletedAt.getTime()) / 86400000
    );
    if (days < daysSinceLastTraining) daysSinceLastTraining = days;
  }
  if (!Number.isFinite(daysSinceLastTraining)) daysSinceLastTraining = 0;
  daysSinceLastTraining = Math.max(0, daysSinceLastTraining);

  return {
    bothLoadsStrong,
    liftAheadOfBaseline: Math.round(liftAheadOfBaseline * 1000) / 1000, // 3 decimal places
    runAheadOfBaseline: Math.round(runAheadOfBaseline * 1000) / 1000,
    recoveryWeak: recoveryScore < 50,
    adherenceWeak: adherenceScore < 50,
    deloadFlag: deloadRecommended,
    lifetimeWeeks,
    daysSinceLastTraining,
  };
}

/**
 * The prior week's reading, in the SAME units the deload trigger now asks in.
 *
 * `shouldRecommendDeload`'s sustained branch compares the current reading
 * against the two before it. The current one is now `deloadIndex` — which
 * differs from `performanceIndex` only on a single-discipline week — so the
 * priors have to be read in those units too, or the comparison silently
 * mixes a renormalised current against composite history.
 *
 * Docs written before this field exists fall back to `performanceIndex`,
 * which is exactly what they used to be compared against. So the transition
 * is behaviour-preserving for every existing user and self-corrects as new
 * docs land.
 */
function priorDeloadIndex(data) {
  if (!data) return null;
  return typeof data.deloadIndex === "number"
    ? data.deloadIndex
    : data.performanceIndex;
}

// ── Main compute + write ─────────────────────

/**
 * Core engine: compute rolling-7-day PI for one user ending at a
 * given compute key (defaulting to today) and write to Firestore.
 *
 * Doc ID and weekKey field both use the compute date YYYY-MM-DD
 * (no Sunday alignment). Old weekly-aligned IDs (Sunday dates) and
 * new daily IDs coexist in the same collection during the PI1a
 * transition window.
 *
 * @param {string} uid
 * @param {string|null} computeKeyOverride — null → today
 * @returns {{ ok, weekKey, performanceIndex, confidence, loadBand }}
 */
/**
 * `computeKeyOverride` names the window's last day; without one it is the
 * person's today (`personTodayKey`). `options.sessionDay` is the day of the
 * session a trigger recomputes for, and `options.now` the clock.
 */
async function computeAndWritePerformanceForUser(
  uid,
  computeKeyOverride,
  options = {}
) {
  try {
    const now = options.now || new Date();
    // The profile first: the window's last day is the person's today.
    const userRef = db.collection("users").doc(uid);
    const [profileSnap, lifetimeData, programSnap] = await Promise.all([
      userRef.get(),
      fetchLifetimeData(uid),
      userRef.collection("programState").doc("current").get(),
    ]);
    const profile = profileSnap.exists ? profileSnap.data() : {};
    const timezone = profile.timezone || null;
    const computeKey =
      computeKeyOverride ||
      personTodayKey(timezone, now, options.sessionDay || null);

    // Fetch combined window covering baseline + current + bodyweight prev
    const { start: baselineStart } = baselineWindow(computeKey);
    const { end: currentEnd } = currentWindow(computeKey);
    const rawData = await fetchWindowData(uid, baselineStart, currentEnd);
    const { workouts, runs, meals, bodyweightLogs } = rawData;
    const runDay = (r) => runDayKey(r, timezone);

    // Aggregate current rolling window
    const { start: cStart, end: cEnd } = currentWindow(computeKey);
    const currentAgg = aggregateWindow(
      cStart,
      cEnd,
      workouts,
      runs,
      meals,
      bodyweightLogs,
      runDay
    );

    // Aggregate baseline window
    const { start: bStart, end: bEnd } = baselineWindow(computeKey);
    const baselineAgg = aggregateWindow(
      bStart,
      bEnd,
      workouts,
      runs,
      meals,
      bodyweightLogs,
      runDay
    );

    // Normalise baseline to a 7-day-equivalent for ratio comparisons
    const bl = computeBaselineFromAgg(baselineAgg);

    // Previous compute's PI — an input to deload detection, so fetch it
    // BEFORE scoring. Sliding window: 7 days back is the "full window
    // separation" comparison; using 1 day back would compare against a window
    // that shares 6/7 days with the current one, weakening the signal.
    let previousComputePI = null;
    /* And the one before THAT. `shouldRecommendDeload`'s sustained branch fires
       on the TRANSITION into overreach rather than on the state, so it needs a
       third reading to tell "just crossed" from "has been here for weeks".
       Without it a steadily-improving athlete draws the same recommendation
       every week forever — the PI is a ratio to a rolling baseline, so growth
       HOLDS it above the line instead of crossing once (deloadNagLoop.test.ts).
       Null is safe: it reads as "not yet in the band". */
    let weekBeforePreviousPI = null;
    try {
      const prevKey = dateKeyMinusN(computeKey, WINDOW_DAYS);
      const prev2Key = dateKeyMinusN(computeKey, WINDOW_DAYS * 2);
      const perfCol = db.collection("users").doc(uid).collection("performance");
      const [prevDoc, prev2Doc] = await Promise.all([
        perfCol.doc(prevKey).get(),
        perfCol.doc(prev2Key).get(),
      ]);
      if (prevDoc.exists) previousComputePI = priorDeloadIndex(prevDoc.data());
      if (prev2Doc.exists) {
        weekBeforePreviousPI = priorDeloadIndex(prev2Doc.data());
      }
    } catch (_) {
      /* no previous doc, that's fine */
    }

    /* Score adherence against the target the USER was actually shown. A Pro
       user on the learned target is scored against `adaptiveCapState
       .lastApplied`; everyone else against `profile.targetCalories`. Null
       when the profile carries no target at all, which computeAdherenceScore
       already reads as "drop the calorie factor" rather than scoring against
       a guess. */
    const tier = computeEffectiveTier(profile);
    const resolvedTarget = resolveScoringCalorieTarget(profile, tier);
    /* Nutr4: in a race taper the app tells every account
       a different number each day (a cutter's from maintenance, and a carb
       load before a half marathon or longer), so the week is scored
       against what it was told on the days it logged. */
    const scoringCalories = taperedScoringTarget(resolvedTarget, profile, [
      ...fullFoodDays(meals, cStart, cEnd).keys(),
    ]);

    // Score — delegate to the shared, goal-aware post-baseline scorer (the
    // parity seam, pinned to the client copy). The goal drives five
    // behaviours inside it (recovery bodyweight thresholds, adherence calorie
    // tolerance, the default workouts target, and the lift/run load
    // weighting); the <3-week baseline-sufficiency deload gate lives inside
    // scorePerformance too.
    //
    // Read through getNutritionPhase, NOT `profile.goal`. This line passed
    // the top-level field for its whole life, and nothing has ever written
    // it — the phase lives on `profile.program.goal` (Onboarding and
    // buildGoalWeightPersistPayload both write it there). So every user was
    // scored on the unknown branch, on the only copy that runs in production.
    // See lib/nutritionPhase.js for why the parity cross-test could not
    // catch this.
    const scored = perfScoring.scorePerformance(
      currentAgg,
      bl,
      {
        goal: getNutritionPhase(profile),
        weeklyWorkoutsTarget: profile.weeklyWorkoutsTarget,
        weeklyRunDaysTarget: profile.weeklyRunDaysTarget,
        weeklyRunsTarget: profile.weeklyRunsTarget,
        runsInPlan: runsThePlanHolds(
          programSnap.exists ? programSnap.data() : null,
          computeKey
        ),
        targetCalories: scoringCalories,
        targetProtein: profile.targetProtein,
      },
      previousComputePI,
      weekBeforePreviousPI
    );

    const {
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
      insight,
      planAdjustments,
    } = scored;

    // confidence is model-specific (rolling window, no recency check) — local.
    const confidence = computeConfidence(currentAgg, bl);

    // PI1a signals — fed into client getLine() via the perf doc
    const signals = computeSignals({
      liftLoadScore,
      runLoadScore,
      liftProgression,
      runVolume,
      recoveryScore,
      adherenceScore,
      deloadRecommended,
      lifetimeData,
      baselineActiveWeeks: baselineAgg.activeWeeks,
      computeKey,
    });

    const perfDoc = {
      weekKey: computeKey, // semantics shifted PI1a — "compute date" not "week-start"
      computedAt: new Date().toISOString(),
      performanceIndex: pi,
      // Same units the deload trigger asks in, so next week's sustained-branch
      // comparison is like-for-like rather than renormalised-vs-composite.
      deloadIndex,
      liftLoadScore,
      runLoadScore,
      recoveryScore,
      adherenceScore,
      liftProgression,
      runVolume,
      runPaceAdjustmentPct: 0,
      confidence,
      loadBand,
      deloadRecommended,
      insight,
      planAdjustments,
      aggregates: currentAgg,
      baseline: bl,
      signals,
      updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    };

    await db
      .collection("users")
      .doc(uid)
      .collection("performance")
      .doc(computeKey)
      .set(perfDoc, { merge: true });

    return {
      ok: true,
      weekKey: computeKey,
      performanceIndex: pi,
      confidence,
      loadBand,
    };
  } catch (error) {
    console.error("computeAndWritePerformanceForUser error:", {
      uid,
      computeKeyOverride,
      message: error.message,
      stack: error.stack,
    });
    throw error;
  }
}

// ── Cooldown lock ────────────────────────────

/**
 * Check and acquire a cooldown lock atomically via a transaction. Returns true
 * if compute should proceed.
 */
async function acquireCooldownLock(uid) {
  try {
    const lockRef = db
      .collection("users")
      .doc(uid)
      .collection("_engine")
      .doc("performanceLock");

    return await db.runTransaction(async (tx) => {
      const lockSnap = await tx.get(lockRef);
      const now = Date.now();
      if (lockSnap.exists) {
        const data = lockSnap.data() || {};
        const nextAllowed =
          data.nextAllowedAt && data.nextAllowedAt.toDate
            ? data.nextAllowedAt.toDate()
            : new Date(0);
        if (now < nextAllowed.getTime()) {
          return false;
        }
      }

      tx.set(
        lockRef,
        {
          inProgress: true,
          nextAllowedAt: admin.firestore.Timestamp.fromDate(
            new Date(now + COOLDOWN_MS)
          ),
          lastRunAt: admin.firestore.FieldValue.serverTimestamp(),
        },
        { merge: true }
      );
      return true;
    });
  } catch (error) {
    console.error("acquireCooldownLock error:", {
      uid,
      message: error.message,
      stack: error.stack,
    });
    throw error;
  }
}

async function releaseLock(uid, ok, error) {
  const lockRef = db
    .collection("users")
    .doc(uid)
    .collection("_engine")
    .doc("performanceLock");
  const update = {
    inProgress: false,
    lastRunOk: ok,
    lastError: error || null,
  };
  // Clear cooldown on failure so a transient error doesn't block retries for 10 min.
  if (!ok) {
    update.nextAllowedAt = admin.firestore.Timestamp.fromMillis(0);
  }
  await lockRef.set(update, { merge: true });
}

// ── Exports ──────────────────────────────────

module.exports = {
  computeAndWritePerformanceForUser,
  acquireCooldownLock,
  releaseLock,
  getComputeKey,
  getWeekKey, // legacy alias
  isInRollingWindow,
  triggerComputeKey,
  inTriggerReach,
  runDayKey,
  COOLDOWN_MS,
  // Pure helpers exposed for unit testing. The scoring helpers are re-exported
  // from ./lib/perfScoring (the shared, goal-aware copy) so existing tests that
  // destructure them from _internal keep working against the canonical source.
  _internal: {
    // server-specific
    WINDOW_READ_LIMITS,
    dateKeyMinusN,
    personTodayKey,
    currentWindow,
    baselineWindow,
    aggregateWindow,
    fullFoodDays,
    isCircuitWorkout,
    computeBaselineFromAgg,
    computeConfidence,
    computeSignals,
    WINDOW_DAYS,
    BASELINE_DAYS,
    // shared scoring (perfScoring)
    computeLiftLoadScore: perfScoring.computeLiftLoadScore,
    computeRunLoadScore: perfScoring.computeRunLoadScore,
    computeRecoveryScore: perfScoring.computeRecoveryScore,
    computeAdherenceScore: perfScoring.computeAdherenceScore,
    computeLoadBand: perfScoring.computeLoadBand,
    shouldRecommendDeload: perfScoring.shouldRecommendDeload,
    scorePerformance: perfScoring.scorePerformance,
    clamp: perfScoring.clamp,
    safeRatio: perfScoring.safeRatio,
  },
};

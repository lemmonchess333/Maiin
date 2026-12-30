/**
 * Race-day completion — the SERVER rule, extracted from index.js.
 *
 * ─────────────────────────────────────────────────────────────────────
 * THIS IS A DELIBERATE NON-MIRROR. Do not pin it against
 * `src/lib/scheduledRunCompletion.ts` with an equality cross-test.
 * ─────────────────────────────────────────────────────────────────────
 *
 * The client and the server answer DIFFERENT questions about the same
 * race day, over DIFFERENT data shapes:
 *
 *   client — "is this plan slot complete?" It runs over a *normalised*
 *     `SavedRunLike` (produced by the `useClaimMap` adapter, which maps
 *     each Firestore row into `{ templateId, ... }`) and resolves the
 *     slot through a CLAIM MAP: the run that this runDay claimed.
 *
 *   server (here) — "was this race actually run?" It runs over RAW
 *     Firestore docs, which carry `actualTemplateId` (what RunSummary
 *     writes — there is no plain `templateId` field on the doc), and
 *     asks a date-scoped ANY question: did any race-templated run on
 *     the race date clear the distance bar?
 *
 * They disagree by construction on real cases — e.g. two race-templated
 * runs on the same date: the client resolves whichever the slot claimed,
 * the server accepts either. An equality pin between them would be
 * WRONG in the same way an equality pin on `dateUtils.js` (UTC server /
 * local client) would be wrong.
 *
 * History (`/improve-codebase-architecture`, 2026-07-11): a
 * `functions/lib/scheduledRunCompletion.js` port of the CLIENT rule was
 * written and cross-tested, but never `require`d by anything — because
 * it reads `templateId`, which raw docs don't have, so wiring it in
 * would have matched nothing and read every race as a no-show. Two
 * copies were pinned to each other and NEITHER was the running copy;
 * the rule below (third implementation, inline and unpinned) was what
 * actually ran. That port and its cross-test are deleted; this module
 * is the running rule, pinned by golden fixtures in
 * `functions/__tests__/raceDayCompletion.test.js`.
 *
 * Pure — no Firestore handle, no admin SDK. Callers pass plain data.
 */

const { isRaceTemplateId } = require("./raceTemplateIds");
const { isTreadmillRun } = require("./runEligibility");

/** Q1 P4: a race counts as run at ≥95% of the planned distance. */
const RACE_STRICT_DISTANCE_RATIO = 0.95;

/** Planned race distance in metres, by race-goal distance key. */
const PLANNED_RACE_DISTANCE_METERS = Object.freeze({
  "5k": 5000,
  "10k": 10000,
  half: 21097,
  marathon: 42195,
  // Run26 (2): the ultras. 50 miles is 80,467 m.
  "50k": 50000,
  "50mi": 80467,
  "100k": 100000,
});

/** Post-race easy weeks, by race-goal distance key. Mirrors the
 *  scheduler's `recoveryWeeksForDistance` VALUES by intent — but the
 *  server derives `recoveryEndDate` from it AND uses that date as the
 *  identity check for "which race did recovery come from", so a drift
 *  here mis-identifies the completed race. Pinned by fixtures below. */
const RECOVERY_WEEKS_BY_DISTANCE = Object.freeze({
  "5k": 1,
  "10k": 2,
  half: 3,
  marathon: 4,
  // Run26 (2): the scheduler's `recoveryWeeksForDistance`, Tropos
  // heuristics anchored on Millet et al. 2011 (PLoS ONE 6:e17059): after a
  // 166 km mountain race the legs' strength came back by sixteen days.
  "50k": 4,
  "50mi": 5,
  "100k": 5,
});

/** Planned distance for a race-goal key, or 0 when unknown/unset.
 *  0 is the documented "unconfigured goal accepts any distance"
 *  fallback (Q1 P29), NOT an error. */
function plannedDistanceFor(distanceKey) {
  return PLANNED_RACE_DISTANCE_METERS[distanceKey] || 0;
}

/** Post-race recovery weeks for a race-goal key, or 0 when unknown. */
function recoveryWeeksFor(distanceKey) {
  return RECOVERY_WEEKS_BY_DISTANCE[distanceKey] || 0;
}

/**
 * Does ONE raw saved-run doc count as running this race?
 *
 * Gate ORDER is load-bearing and preserved verbatim from the inline
 * original — a numeric `distance` is required BEFORE the zero-planned
 * fallback, so a race-templated run with no distance does NOT count
 * even when the goal is unconfigured. (Reordering these two would
 * change production behaviour; this module is an extraction, not a
 * rewrite.)
 *
 *   1. not `isInvalid` / `savedAnyway` — a "Save anyway" on a borked
 *      GPS trace the user explicitly flagged must never clear a no-show;
 *   1b. not on a treadmill (`isTreadmillRun`): a treadmill's distance is
 *      typed in and its run stays indoors, so a treadmill run on race day
 *      is a run, not the race. A manual entry, from someone who raced
 *      without their phone, still counts;
 *   2. `distance` is a number;
 *   3. `plannedDistanceMeters <= 0` → nothing to measure against, so the
 *      race-type `actualTemplateId` is the only evidence left and IS
 *      required (Q1 P29 fallback). Resolved through the pinned
 *      `raceTemplateIds` mirror — it compared against the literal "race"
 *      until 2026-07-26, which no doc satisfies; see that module;
 *   4. otherwise distance ≥ ratio × planned.
 *
 * EVIDENCE, NOT CEREMONY (2026-08-12). Gates 2 and 4 used to be `AND`ed:
 * a run had to be race-templated *and* clear the distance bar. But
 * `actualTemplateId` is only written when the run was launched from the
 * scheduled slot — `freeformPlanMetadata` writes null — so a user who
 * tapped Start Run on the start line saved their marathon untemplated,
 * `isStrictRaceRun` returned false, and `dailyRaceReconciliationSweep`
 * recorded a `race_no_show` for a race they had just run. No recovery
 * entry, and at `NO_SHOW_EXIT_GRACE_DAYS = 14` the L4 auto-exit strips
 * `raceGoal` outright — the race goal is lost for having opened the app
 * the wrong way.
 *
 * The tag and the distance are two forms of the same evidence, and
 * requiring both meant requiring the one that is absent exactly when it
 * matters. ≥95% of the planned distance ON the race date is the stronger
 * of the two, so it now stands alone. The tag still carries the
 * zero-planned branch, where there is no distance to reason from.
 *
 * This is the server counterpart of the client fix in
 * `src/lib/scheduledRunCompletion.ts`; the two remain a deliberate
 * non-mirror in shape (a date-scoped ANY here, a claim map there), but
 * they share the share of the race: the client ticked race day at 70%,
 * so a race measured at 70 to 95% showed done while this rule recorded
 * it not run (engine audit, 30 November 2026, C4). The client's
 * `RACE_DISTANCE_RATIO` is pinned to this one by
 * `src/lib/__tests__/raceDayRatio.cross.test.ts`.
 *
 * UNIFICATION NOTE: the two inline copies this replaces disagreed on
 * exactly one input — race-templated run with a NON-numeric `distance`
 * and a zero planned distance. The sweep's copy required a numeric
 * distance (rejected); the recovery-entry copy skipped the type check
 * when planned was 0 (accepted). This module takes the sweep's stricter
 * reading. The divergence is unreachable in production: `plannedDistanceFor`
 * returns 0 only for a distance key outside the race goal's, and
 * `raceGoal.distance` is a closed enum, so planned is always > 0 on a
 * real doc. Recorded rather than silently resolved.
 */
function isStrictRaceRun(savedRun, plannedDistanceMeters) {
  if (!savedRun) return false;
  if (savedRun.isInvalid === true || savedRun.savedAnyway === true) {
    return false;
  }
  if (isTreadmillRun(savedRun)) return false;
  if (typeof savedRun.distance !== "number") return false;
  if (!plannedDistanceMeters || plannedDistanceMeters <= 0) {
    // No planned distance to measure against, so the template tag is the
    // only evidence this was a race at all. By TYPE, via the pinned id
    // mirror — NOT `=== "race"`, which no doc ever satisfies (real ids
    // are `5k_race` … `marathon_race`). That comparison made this
    // predicate always false, so every completed race read as a no-show
    // and the recovery entry never fired.
    return isRaceTemplateId(savedRun.actualTemplateId);
  }
  return savedRun.distance / plannedDistanceMeters >= RACE_STRICT_DISTANCE_RATIO;
}

/** What the rule reads of a saved run, with the day it is looked up by, and
 *  what the nightly sweep keeps of each (lib/boundedReads.js). */
const RACE_RUN_FIELDS = Object.freeze([
  "date",
  "distance",
  "isInvalid",
  "savedAnyway",
  "place",
  "activityType",
  "actualTemplateId",
]);
function takeRaceRun(data) {
  if (data.isInvalid === true || data.savedAnyway === true) return null;
  return {
    distance: typeof data.distance === "number" ? data.distance : undefined,
    place: isTreadmillRun(data) ? "treadmill" : undefined,
    actualTemplateId: isRaceTemplateId(data.actualTemplateId)
      ? data.actualTemplateId
      : undefined,
  };
}

/**
 * Did ANY run in a date-scoped, bounded list count as running this race?
 * `savedRunsForDate` is filtered to the race date by the caller.
 */
function hasStrictRaceMatch(savedRunsForDate, plannedDistanceMeters) {
  if (!Array.isArray(savedRunsForDate) || savedRunsForDate.length === 0) {
    return false;
  }
  for (const run of savedRunsForDate) {
    if (isStrictRaceRun(run, plannedDistanceMeters)) return true;
  }
  return false;
}

module.exports = {
  RACE_STRICT_DISTANCE_RATIO,
  PLANNED_RACE_DISTANCE_METERS,
  RECOVERY_WEEKS_BY_DISTANCE,
  plannedDistanceFor,
  recoveryWeeksFor,
  isTreadmillRun,
  isStrictRaceRun,
  RACE_RUN_FIELDS,
  takeRaceRun,
  hasStrictRaceMatch,
};

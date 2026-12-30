"use strict";

/**
 * Challenge crediting increments — the ONE mapping from a source activity
 * doc to the challenge increments it produces, shared by the live
 * onWorkoutCreated / onRunCreated triggers AND the join-time backfill
 * (onChallengeParticipantCreated).
 *
 * Why shared: the backfill replays historical sources through the same
 * transactional apply path the live triggers use, so the VALUES must come
 * from one place — two copies of "a workout's hybrid term is
 * round(volume × 0.1)" is exactly the tested-copy-vs-running-copy drift
 * this repo keeps refixing. A source-reachability test pins that the live
 * triggers actually consume these helpers (ADR-0008: reachability over
 * prose).
 *
 * The join-time backfill itself (probe sweep 2026-08-05, third unverified
 * finding — verified 2026-08-08): joining a challenge mid-period credited
 * NOTHING retroactively. onChallengeParticipantCreated only recomputed
 * participantCount, and the sync functions fire only on activity creation,
 * so a user who joined Fastest 5K on day 20 got zero credit for their
 * day-5 run, permanently — while the reference apps (Strava) credit all
 * in-window activity on join. The idempotency markers
 * (participants/{uid}/applied/{sourceId}) make replay safe against both
 * live-sync races and trigger redelivery.
 */

const { instantToDateKey } = require("./challengeActivityWindow");
const { workoutVolumeKg } = require("./workoutVolume");
const { runMetersFor } = require("./lifetimeAccrual");
const { MAX_RUN_SPEED_MPS, creditableVolumeKg } = require("./sharedCreditBounds");

/** Metrics fed by workout docs / run docs. hybrid_score draws from both. */
const WORKOUT_METRICS = ["workout_count", "total_volume", "hybrid_score"];
const RUN_METRICS = ["total_km", "hybrid_score", "fastest_effort"];

function metricNeedsWorkouts(metric) {
  return WORKOUT_METRICS.includes(metric);
}

function metricNeedsRuns(metric) {
  return RUN_METRICS.includes(metric);
}

/**
 * The challenge's [startKey, endKey) day-key window for the backfill's
 * bounded source query. Fail closed (null) on missing/invalid/reversed
 * dates — same posture as challengeContainsActivityDate, which remains
 * the per-source authority; this is only the query bound.
 */
function backfillQueryWindow(challenge) {
  const startKey = instantToDateKey(challenge && challenge.startDate);
  const endKey = instantToDateKey(challenge && challenge.endDate);
  if (!startKey || !endKey || startKey >= endKey) return null;
  return { startKey, endKey };
}

/**
 * How long after its stored UTC end a challenge still takes joins. The app
 * ends a challenge at local midnight of its UTC end day, which falls up to
 * twelve hours after that instant (UTC-12); firestore.rules refuses a join
 * from the same moment.
 */
const JOIN_CLOSE_GRACE_MS = 12 * 3_600_000;

/**
 * Whether a join at `atMs` comes after the challenge closed. A challenge
 * whose end cannot be read is not called closed here; the backfill's own
 * window check fails closed on it.
 */
function challengeJoinClosed(challenge, atMs) {
  const endKey = instantToDateKey(challenge && challenge.endDate);
  if (!endKey || !Number.isFinite(atMs)) return false;
  return atMs >= Date.parse(`${endKey}T00:00:00Z`) + JOIN_CLOSE_GRACE_MS;
}

/**
 * SUM-metric increments a workout doc produces. Mirrors (and is consumed
 * by) the onWorkoutCreated trigger: every workout counts once toward
 * workout_count; volume-bearing workouts add their tonnage to
 * total_volume and their kg×0.1 term to hybrid_score.
 */
function workoutChallengeIncrements(data) {
  const out = [{ metric: "workout_count", value: 1 }];
  /* Was `data.totalVolume` directly, which no workout doc carried — so
     this branch never ran and lifts credited nothing to total_volume or
     the hybrid score. `workoutVolumeKg` reads the field when present and
     derives it from the sets when not, which also credits the history
     the join-time backfill replays. */
  // Past the shared-credit bound a session still counts as a workout but
  // adds no volume (sharedCreditBounds).
  const volume = creditableVolumeKg(workoutVolumeKg(data));
  if (volume) {
    out.push({ metric: "total_volume", value: volume });
    out.push({ metric: "hybrid_score", value: Math.round(volume * 0.1) });
  }
  return out;
}

/**
 * Increments an ELIGIBLE run doc produces (caller must have applied
 * isSharedEligibleRun — the same gate the live trigger uses, so
 * isInvalid / savedAnyway / sub-threshold runs, and a run added from Apple
 * Health that no device recorded (Run31), never credit, live or
 * backfilled). SUM entries carry {metric, value}; the fastest_effort
 * entry carries {metric, meters, seconds} and the run's saved best efforts
 * where it has them, because its apply path is MIN-based with a
 * target-distance gate, not a sum: `fastestEffortSeconds` reads it.
 */
function runChallengeIncrements(data) {
  const out = [];
  /* One figure for every run metric, and the lifetime total's: metres as
     runMetersFor reads them, `distance` (the field isVolumeEligibleRun
     checks) before the legacy `distanceKm`, and zero past the shared-credit
     bounds. Read the other way round, a run that passed the gate on a 50 m
     `distance` would credit whatever `distanceKm` it carried. */
  const meters = runMetersFor(data);
  if (meters > 0) {
    const km = meters / 1000;
    out.push({ metric: "total_km", value: Math.round(km * 100) / 100 });
    out.push({ metric: "hybrid_score", value: Math.round(km * 100) });
  }
  const seconds = (data && data.duration) || 0;
  if (meters > 0 && seconds > 0) {
    const efforts = Array.isArray(data.bestEfforts) ? data.bestEfforts : [];
    out.push({
      metric: "fastest_effort",
      meters,
      seconds,
      ...(efforts.length > 0 ? { efforts } : {}),
    });
  }
  return out;
}

/**
 * The run's time over `target` metres, in whole seconds, or null when it
 * did not reach them: its saved best effort at that distance, which is the
 * figure the finish screen and Bests show for the same run, else the whole
 * run's time, since a treadmill or typed-in run keeps no efforts.
 *
 * Runs are client-written, so an effort is believed only when it is no
 * longer than the run it is part of and no faster than any run on foot
 * (sharedCreditBounds). The one place this is worked out: a run as it is
 * saved, a join part way through and a crop or a delete all ask here.
 *
 * @param {{ meters: number, seconds: number, efforts?: unknown[] }} run a
 *   fastest_effort entry of `runChallengeIncrements`
 */
function fastestEffortSeconds(run, target) {
  if (!run || !(target > 0) || !(run.meters >= target)) return null;
  const whole = Math.round(run.seconds);
  if (!(whole > 0)) return null;
  const saved = (run.efforts || []).find(
    (effort) => effort && effort.distance === target
  );
  const seconds = saved ? Math.round(Number(saved.time)) : 0;
  return seconds > 0 &&
    seconds <= whole &&
    target / seconds <= MAX_RUN_SPEED_MPS
    ? seconds
    : whole;
}

module.exports = {
  metricNeedsWorkouts,
  metricNeedsRuns,
  backfillQueryWindow,
  JOIN_CLOSE_GRACE_MS,
  challengeJoinClosed,
  workoutChallengeIncrements,
  runChallengeIncrements,
  fastestEffortSeconds,
};

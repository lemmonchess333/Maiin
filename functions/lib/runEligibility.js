/**
 * Shared volume-eligibility predicate for saved-run documents.
 *
 * Previously inlined as `_isVolumeEligibleRun` in `index.js` and
 * also duplicated inline inside `onRunCreated`'s challenge/PR sync
 * branch. Mirror of `src/lib/runStatsEligibility.ts:isVolumeEligible`
 * — the client-side source-of-truth that History filtering, PR
 * computation and weekly stats share.
 *
 * Defends against:
 *   - `isInvalid` runs that the user explicitly flagged as broken
 *   - `savedAnyway` runs (a "Save anyway" on a sub-threshold record)
 *   - Distance-too-short (<50m) or duration-too-short (<30s) saves
 *
 * `functions/` is plain CommonJS so we can't import the TS module
 * directly. Keep this file in lockstep with the TS source — any
 * eligibility rule added there must be added here.
 */

function isVolumeEligibleRun(data) {
  if (!data) return false;
  if (data.isInvalid === true) return false;
  if (data.savedAnyway === true) return false;
  if (!(Number(data.distance) || 0) || Number(data.distance) < 50) return false;
  if (!(Number(data.duration) || 0) || Number(data.duration) < 30) return false;
  return true;
}

/**
 * Does this run count in a figure other people see: a league standing, a
 * challenge, the community goal, a Space's week, the pulse (Run31 call 3)?
 *
 * Every run that counts for its owner counts there too, except a run added
 * from Apple Health that no device recorded. Such a run carries
 * `healthImport`, written by the app when it adds the run, and
 * `healthImport.recordedByDevice` is true only when HealthKit's own record
 * says a watch or a phone recorded the workout. A run typed into Health by
 * hand, and one whose source cannot be told, is the person's own record
 * (history, the plan's day, the streak, badges, lifetime distance) and
 * nothing another person is ranked against. A `healthImport` that is not
 * the shape the app writes reads as typed by hand.
 *
 * The client's copy is `isSharedEligible` in
 * `src/lib/runStatsEligibility.ts`, pinned by `runEligibility.cross.test.ts`.
 */
function isSharedEligibleRun(data) {
  if (!isVolumeEligibleRun(data)) return false;
  const added = data.healthImport;
  if (added === undefined || added === null) return true;
  return typeof added === "object" && added.recordedByDevice === true;
}

/**
 * Was this run on a treadmill? Its place says so, or, for a run saved
 * before the treadmill became a place (Pgm8), its type. The server's one
 * copy of `isTreadmillRun` in `src/lib/runGuards.ts`, read by the race-day
 * rule (`raceDayCompletion.js`) and the segment matcher (`segments.js`),
 * and pinned to the client's by `src/lib/__tests__/racePrediction.cross.
 * test.ts`.
 */
function isTreadmillRun(data) {
  return (
    !!data &&
    (data.place === "treadmill" || data.activityType === "treadmill")
  );
}

module.exports = { isVolumeEligibleRun, isSharedEligibleRun, isTreadmillRun };

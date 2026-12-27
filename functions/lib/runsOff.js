/**
 * The stretches the plan held no runs (`programState.runsOff`), as the app
 * records them: a copy of `withOffRecorded` (`src/lib/runPause.ts`), pinned by
 * `src/features/streaks/__tests__/pauseEndsWithPlan.test.ts`.
 *
 * The app writes a stretch when the person says they are better or worse. The
 * server ends a pause too, with the plan it was said of, and the days it held
 * have to be written with it: the streak reads them from `runsOff` once the
 * pause is gone, and without them someone ill through their race lost their
 * streak the night the plan ended.
 *
 * Pure.
 */
const { localDateKeyInTz } = require("./streakNudge");
const { utcDateString } = require("./dateUtils");

/** The most stretches kept (`SPELLS_KEPT`, `src/lib/runPause.ts`). */
const SPELLS_KEPT = 12;

/** `programState.runsOff` with the days a pause has had the runs off until
 *  `today`; as it stands where there is none, or it began today. */
function offRecorded(programState, today) {
  const { runPlan, runsOff } = programState || {};
  const pause = (runPlan && runPlan.pause) || {};
  const areOff = pause.kind === "stopped" || pause.kind === "ill";
  if (!areOff || typeof pause.since !== "string" || pause.since >= today)
    return runsOff;
  return [
    ...(Array.isArray(runsOff) ? runsOff : []),
    {
      from: pause.since,
      until: today,
      ...(pause.kind === "ill" ? { lifts: true } : {}),
    },
  ].slice(-SPELLS_KEPT);
}

/** The person's own day at `nowMs`, by the zone their profile last saved. */
function todayFor(profile, nowMs) {
  const now = new Date(nowMs);
  return (
    localDateKeyInTz(now, profile && profile.timezone) || utcDateString(now)
  );
}

module.exports = { offRecorded, todayFor };

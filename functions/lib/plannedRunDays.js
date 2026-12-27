"use strict";

const { parseUtcDate, utcDateString } = require("./dateUtils");

const DAY_MS = 86400000;

const addDays = (dayKey, n) =>
  utcDateString(new Date(parseUtcDate(dayKey).getTime() + n * DAY_MS));

/** The Monday of the week holding `dayKey` (dateHelpers.localWeekKey). */
const mondayOf = (dayKey) =>
  addDays(dayKey, -((parseUtcDate(dayKey).getUTCDay() + 6) % 7));

/**
 * How many runs the plan gave the seven days up to `day` ("YYYY-MM-DD"), for
 * the score that divides by it: the most of the two weeks they fall in, null
 * where neither holds one. A week whose minutes don't fill the days chosen
 * holds fewer runs than they are, and someone who did every one was scored
 * 40. Mirrors `runsThePlanHolds` in src/lib/plannedRunDays.ts, pinned by
 * plannedRunDays.cross.test.ts.
 */
function runsThePlanHolds(programState, day) {
  const list = (v) => (Array.isArray(v) ? v : []);
  const weekKey = mondayOf(day);
  const inWeek = (key) =>
    Math.max(
      list(programState && programState.runDays).filter(
        (run) => run && typeof run.date === "string" && mondayOf(run.date) === key
      ).length,
      ...list(programState && programState.runWeekHistory)
        .filter((week) => week && week.weekKey === key)
        .map((week) => list(week.runDays).length)
    );
  return Math.max(inWeek(weekKey), inWeek(addDays(weekKey, -7))) || null;
}

module.exports = { runsThePlanHolds };

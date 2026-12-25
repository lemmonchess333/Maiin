/**
 * Fell-behind week decision helpers (audit batch 6, extraction 2a).
 *
 * PURE module — no Firestore, no firebase-functions. Moved verbatim
 * from index.js, where the same helpers were shared by TWO transports
 * that must never drift:
 *   - weeklyFellBehindCheck (05:00 on each person's own Monday)
 *   - maybeSendWeeklyRecap  (09:00 on each person's own Monday)
 * Both grade the person's own last Monday to Sunday (K4, engine audit
 * 2026-11): the UTC week ended at 21:00 on Sunday in Los Angeles and
 * at 10:00 on Monday in Sydney.
 * index.js keeps thin `_`-prefixed aliases + test-surface exports, so
 * every existing call site and test import is unchanged.
 */
const { parseUtcDate, utcDateString } = require("./dateUtils");
const { isVolumeEligibleRun } = require("./runEligibility");
const { localDateKeyInTz } = require("./streakNudge");
const { localHourInTz, localWeekdayInTz } = require("./pushSchedule");

const _utcDateString = utcDateString;
const _isVolumeEligibleRun = isVolumeEligibleRun;

const FELL_BEHIND_THRESHOLD = 0.5;

/** The hour of a person's own Monday at which the weekly check grades the
 *  week that ended the night before: late enough for a Sunday-night run to
 *  have saved, and before most people open the app. */
const FELL_BEHIND_LOCAL_HOUR = 5;

/** The Mon..Sun week before the one holding `todayKey` ("YYYY-MM-DD"), so
 *  on a Monday the week that ended the evening before. Monday-anchored per
 *  RunWk2. It bucketed Sun..Sat until then, which put the verdict and the
 *  `weekKey` it stamps on `pendingFellBehindPrompt` a day out of step with
 *  every week the user sees. */
function _priorWeekOf(todayKey) {
  const today = parseUtcDate(todayKey);
  // Distance back to this week's Monday: Mon→0, Tue→1 … Sun→6. The
  // +6 %7 shift is what turns getUTCDay's Sunday-first numbering into
  // a Monday-first offset; subtracting the raw day number would send
  // Sunday back a whole week.
  const backToMonday = (today.getUTCDay() + 6) % 7;
  const thisMonday = new Date(today.getTime());
  thisMonday.setUTCDate(thisMonday.getUTCDate() - backToMonday);
  const priorMonday = new Date(thisMonday.getTime());
  priorMonday.setUTCDate(priorMonday.getUTCDate() - 7);
  const priorSunday = new Date(thisMonday.getTime());
  priorSunday.setUTCDate(priorSunday.getUTCDate() - 1);
  return {
    weekStart: _utcDateString(priorMonday),
    weekEnd: _utcDateString(priorSunday),
    weekKey: _utcDateString(priorMonday),
  };
}

/** The week before the UTC day of `nowMs`. Dates compare as the saved
 *  runs' `date` field does, a local-date string. */
function _priorWeekUtcRange(nowMs) {
  return _priorWeekOf(_utcDateString(new Date(nowMs)));
}

/** A person's clock at `nowMs`: their date, weekday (0 Sunday) and hour in
 *  their timezone, or UTC's when they have none or it is not one. */
function _localClock(nowMs, timezone) {
  const now = new Date(nowMs);
  const today = localDateKeyInTz(now, timezone);
  const weekday = localWeekdayInTz(now, timezone);
  const hour = localHourInTz(now, timezone);
  if (today && weekday != null && hour != null) return { today, weekday, hour };
  return {
    today: _utcDateString(now),
    weekday: now.getUTCDay(),
    hour: now.getUTCHours(),
  };
}

/** The Mon..Sun week before a person's own today: what their Monday's
 *  recap grades, whatever the UTC day is. */
function _priorLocalWeekRange(nowMs, timezone) {
  return _priorWeekOf(_localClock(nowMs, timezone).today);
}

/** The week the weekly check grades for a person in the hour of `nowMs`:
 *  their own last Mon..Sun, in the hour of their Monday that is
 *  FELL_BEHIND_LOCAL_HOUR, and null in every other hour. The check runs at
 *  the top of every UTC hour of Sunday and Monday, which holds that hour of
 *  Monday for every zone from UTC+14 to UTC-12, once. */
function _weekDueForGrading(nowMs, timezone) {
  const clock = _localClock(nowMs, timezone);
  if (clock.weekday !== 1 || clock.hour !== FELL_BEHIND_LOCAL_HOUR) return null;
  return _priorWeekOf(clock.today);
}

/** The day an account began, as its owner's local date key (UTC when no
 *  timezone is stored), or null when `createdAt` isn't a timestamp. */
function _accountStartKey(profile) {
  const createdAt = profile && profile.createdAt;
  if (!createdAt || typeof createdAt.toMillis !== "function") return null;
  const began = new Date(createdAt.toMillis());
  if (!Number.isFinite(began.getTime())) return null;
  return localDateKeyInTz(began, profile.timezone) || utcDateString(began);
}

/** A run the person took off the week themselves (D3): skipped on the day,
 *  or taken out of a crowded week (D1). Neither is a run missed. */
function _setAside(rd) {
  return rd.status === "skipped";
}

/** Pure: the runs a week planned, counted from the day the account began
 *  when it began that week (F16b). A plan made partway through a week plans
 *  no run before that day (Run19), so the full weekly target read a
 *  Thursday start as behind on its first Monday. The week's run days, from
 *  the plan while it holds them, or from the week as the rollover kept it
 *  (`runWeekHistory`), which the app has already written for anyone who
 *  opened it on their Monday before this runs; for an account that began
 *  that week, the schedule's run days from then if not; null otherwise, and
 *  the weekly target stands. A run the person took off the week (D3) is not
 *  one it planned, whether they skipped it on the day or cut a crowded week
 *  (D1): someone ill who skipped all four runs by hand was told on Monday
 *  "0 of 4 runs", and someone who cut a week to two runs and did both was
 *  told that it didn't go to plan. A week whose every run was set aside
 *  planned none, and is not graded. */
function _plannedRunsInWeek(profile, programState, weekKey) {
  if (typeof weekKey !== "string") return null;
  const weekStart = parseUtcDate(weekKey);
  const dayOf = (i) => {
    const d = new Date(weekStart.getTime());
    d.setUTCDate(d.getUTCDate() + i);
    return d;
  };
  const weekEnd = utcDateString(dayOf(6));
  const start = _accountStartKey(profile);
  const from = start && start > weekKey && start <= weekEnd ? start : weekKey;
  const inWeek = (runDays) =>
    (Array.isArray(runDays) ? runDays : []).filter(
      (rd) =>
        rd &&
        typeof rd.date === "string" &&
        rd.date >= weekKey &&
        rd.date <= weekEnd
    );
  const live = inWeek(programState && programState.runDays);
  const kept = programState && programState.runWeekHistory;
  const ended = Array.isArray(kept)
    ? kept.find((week) => week && week.weekKey === weekKey)
    : null;
  const planned = live.length > 0 ? live : inWeek(ended && ended.runDays);
  // D4: the week's one run was Sunday's, put on Monday. It is this week's
  // now, still to do, and the week it left planned nothing to be behind on.
  const carriedOut = (programState && programState.runDays) || [];
  if (
    planned.length === 0 &&
    Array.isArray(carriedOut) &&
    carriedOut.some(
      (rd) =>
        rd &&
        rd.carried &&
        rd.carried.from >= weekKey &&
        rd.carried.from <= weekEnd
    )
  ) {
    return 0;
  }
  if (planned.length > 0) {
    return planned.filter((rd) => rd.date >= from && !_setAside(rd))
      .length;
  }
  if (from === weekKey) return null;
  const schedule = Array.isArray(profile && profile.weekSchedule)
    ? profile.weekSchedule
    : [];
  let count = 0;
  for (let i = 0; i < 7; i++) {
    const day = dayOf(i);
    const slot = schedule.find((s) => s && s.day === day.getUTCDay());
    const runs = slot && (slot.type === "run" || slot.type === "both");
    if (runs && utcDateString(day) >= from) count += 1;
  }
  return count;
}

/** Pure: the Monday key of a race plan's first week, counted back from
 *  race week's by its weeks (`runPlan.totalWeeks`, race week the last), or
 *  null for a plan without them. */
function _racePlanFirstWeek(runPlan, raceDate) {
  if (
    !runPlan ||
    runPlan.mode !== "race_prep" ||
    typeof raceDate !== "string" ||
    !Number.isInteger(runPlan.totalWeeks) ||
    runPlan.totalWeeks < 1
  ) {
    return null;
  }
  const race = parseUtcDate(raceDate);
  if (!race || !Number.isFinite(race.getTime())) return null;
  const monday = new Date(race.getTime());
  monday.setUTCDate(
    monday.getUTCDate() - ((race.getUTCDay() + 6) % 7) - 7 * (runPlan.totalWeeks - 1)
  );
  return utcDateString(monday);
}

/** The races whose next two whole weeks a race plan keeps easy, whatever is
 *  booked after them. */
const LONG_RACES = new Set(["marathon", "50k", "50mi", "100k"]);
const EASY_WEEKS_AFTER = 2;

/** Pure: whether the week `weekKey` starts is one a race plan keeps easy
 *  after the marathon or ultra behind it (`runPlan.recoveryRace`), the
 *  race's own week included. Client copy: `easingBackFrom` in
 *  `src/features/program/recoveryRace.ts`, pinned by
 *  `easyWeeksAfterRace.cross.test.ts`. */
function _easyWeekAfterRace(runPlan, weekKey) {
  const race =
    runPlan && runPlan.mode === "race_prep" ? runPlan.recoveryRace : null;
  if (
    !race ||
    !LONG_RACES.has(race.distance) ||
    typeof race.targetDate !== "string" ||
    typeof weekKey !== "string"
  ) {
    return false;
  }
  const day = parseUtcDate(race.targetDate);
  if (!day || !Number.isFinite(day.getTime())) return false;
  const monday = new Date(day.getTime());
  monday.setUTCDate(monday.getUTCDate() - ((day.getUTCDay() + 6) % 7));
  const until = new Date(monday.getTime());
  until.setUTCDate(until.getUTCDate() + 7 * (EASY_WEEKS_AFTER + 1));
  return weekKey >= utcDateString(monday) && weekKey < utcDateString(until);
}

/** Pure: the prior-week run-completion status against the user's
 *  weekly target, or `null` when the user has no prescriptive target
 *  (freeform / active recovery / a week kept easy after a marathon / a race plan graded on a week after its
 *  race / target < 1). Single source of truth
 *  for "who's behind", shared by both `_decideFellBehindFlag` (the
 *  weekly check, at 05:00 on the person's Monday) and `maybeSendWeeklyRecap`
 *  (the recap push at 09:00 on it) so the two can't drift. */
function _fellBehindRatio(profile, programState, priorWeekRuns, priorWeekKey) {
  // Gate 1 — a race plan is graded here. Free running has no prescriptive
  // target, the starter goal repeats a missed week rather than falling
  // behind one, and a plan of a kind this check does not know is not
  // "behind" anything either: the retired structured week (App1 Q25) among
  // them, which a profile written before then may still carry.
  const runMode = profile && profile.runMode;
  if (runMode !== "race_prep") {
    return null;
  }

  // Gate 2 — users in active recovery phase aren't falling behind
  // on training; they're recovering by design. The "prescription"
  // for the recovery weeks is easy_30s at the same frequency, but
  // missing those isn't fell-behind territory.
  const runPlan = (programState && programState.runPlan) || null;
  if (runPlan && runPlan.phase === "recovery") {
    return null;
  }

  // Gate 2a — something hurts, or the person is ill, and said so (D2,
  // `runPlan.pause`): the plan eased the runs or took them off, so there is
  // nothing to have fallen behind on, whichever week it was said in. Nor in
  // a week it was still so (`comingBack.pausedFrom`, a return from a pause, on
  // its day `back`). The reason is a health detail: it is read here as
  // "paused" and goes no further.
  if (runPlan && runPlan.pause) {
    return null;
  }
  const back = (runPlan && runPlan.comingBack) || null;
  if (
    back &&
    back.pausedFrom &&
    typeof back.back === "string" &&
    typeof priorWeekKey === "string" &&
    back.back >= priorWeekKey
  ) {
    return null;
  }

  // Gate 2a — nor in the weeks a race plan keeps easy after a marathon or
  // longer. The first of them has no runs at all, and without its run days
  // it was graded against the weekly target: 0 of 5, fell behind.
  if (_easyWeekAfterRace(runPlan, priorWeekKey)) {
    return null;
  }

  // Gate 2b — a race plan graded on a week that began after its race holds
  // nothing to fall behind on. Race prep waits for the race's own ending
  // (the no-show, the recovery exit and the return to free running), and
  // until then the weekly check said "fell behind" every Monday.
  const raceDate =
    (runPlan && runPlan.raceGoal && runPlan.raceGoal.targetDate) ||
    (profile && profile.raceGoal && profile.raceGoal.targetDate) ||
    null;
  if (
    typeof priorWeekKey === "string" &&
    typeof raceDate === "string" &&
    raceDate < priorWeekKey
  ) {
    return null;
  }

  // Gate 2c — a week before a race plan's first week holds nothing of the
  // plan to fall behind on: the lead-in a plan made from a Thursday starts
  // with, or a week before the plan was made. The client's rollover can
  // have moved the plan past its lead-in by the time this runs (a
  // timezone ahead of UTC opens the app on its Monday first), so the first
  // week is counted back from race week by the plan's own weeks.
  const firstWeek = _racePlanFirstWeek(runPlan, raceDate);
  if (
    firstWeek &&
    typeof priorWeekKey === "string" &&
    priorWeekKey < firstWeek
  ) {
    return null;
  }

  // Gate 3 — read the user's weekly run target. Use `??` (not `||`)
  // to mirror `getWeeklyRunTarget` in src/lib/scheduleUtils.ts — a
  // user with an explicit `weeklyRunDaysTarget: 0` (e.g. a zeroed
  // taper week) should treat the new field as authoritative rather
  // than falling back to the legacy `weeklyRunsTarget`. After
  // resolution, 0 still falls through to the `< 1` guard below.
  const weeklyTarget =
    (profile && profile.weeklyRunDaysTarget) ??
    (profile && profile.weeklyRunsTarget) ??
    0;
  if (weeklyTarget < 1) {
    return null;
  }

  // Gate 3b — a week is graded against what it planned (F16b): a first week
  // begun partway through has fewer runs than the weekly target, and one
  // begun after its last run day has none to fall behind on.
  const plannedTarget = _plannedRunsInWeek(profile, programState, priorWeekKey);
  const target = plannedTarget ?? weeklyTarget;
  if (target < 1) {
    return null;
  }

  // Count volume-eligible runs in the prior week.
  const realRunCount = (priorWeekRuns || []).filter(
    _isVolumeEligibleRun
  ).length;
  const completedRatio = realRunCount / target;
  return {
    realRunCount,
    weeklyTarget: target,
    completedRatio,
    fellBehind: completedRatio < FELL_BEHIND_THRESHOLD,
  };
}

/** Pure decision function for the fell-behind flag. Returns
 *  `{ payload, action }` where `action` is one of:
 *    - "set": the week graded fell behind → write the flag
 *    - "clear": it did not, or there was nothing to grade, and a flag for
 *      it or an older week still stands → delete it
 *    - "noop": nothing to do this week
 *  The app owns the answer to a flag while its week is the one just ended,
 *  and this check owns its end (D3): closing the sheet without choosing left
 *  the flag for the app to clear, so "Last week didn't go to plan" showed
 *  four weeks later, after three full weeks done.
 *  Easy to test exhaustively without Firestore. */
function _decideFellBehindFlag(
  profile,
  programState,
  priorWeekRuns,
  priorWeekKey
) {
  const status = _fellBehindRatio(
    profile,
    programState,
    priorWeekRuns,
    priorWeekKey
  );
  const existingFlag =
    (programState && programState.pendingFellBehindPrompt) || null;
  // A flag for this week or one before it is over; one for a later week (a
  // timezone changed between two checks) is not this check's to end.
  const flagIsOver =
    !!existingFlag &&
    !(
      typeof existingFlag.weekKey === "string" &&
      typeof priorWeekKey === "string" &&
      existingFlag.weekKey > priorWeekKey
    );
  const settled = flagIsOver
    ? { action: "clear", payload: { pendingFellBehindPrompt: null } }
    : { action: "noop" };
  // Nothing to grade: free running, recovery, a pause, every run set aside.
  if (!status) return settled;
  const { completedRatio, realRunCount, weeklyTarget, fellBehind } = status;

  if (fellBehind) {
    // Idempotent: if the same flag is already present (re-firing on
    // the same week), no-op so we don't generate spurious writes.
    if (
      existingFlag &&
      existingFlag.weekKey === priorWeekKey &&
      existingFlag.completedRatio === completedRatio
    ) {
      return { action: "noop" };
    }
    return {
      action: "set",
      payload: {
        pendingFellBehindPrompt: {
          weekKey: priorWeekKey,
          completedRatio,
          realRunCount,
          weeklyTarget,
        },
      },
    };
  }

  return settled;
}

module.exports = {
  FELL_BEHIND_THRESHOLD,
  FELL_BEHIND_LOCAL_HOUR,
  priorWeekUtcRange: _priorWeekUtcRange,
  priorLocalWeekRange: _priorLocalWeekRange,
  weekDueForGrading: _weekDueForGrading,
  plannedRunsInWeek: _plannedRunsInWeek,
  easyWeekAfterRace: _easyWeekAfterRace,
  fellBehindRatio: _fellBehindRatio,
  decideFellBehindFlag: _decideFellBehindFlag,
};

"use strict";

/**
 * Sunday's long run, done on the Monday after (D4): the server's half, which
 * decides what is stored. `src/features/program/carriedRun.ts` says what the
 * feature is and holds the rules that need the runs and the templates; this
 * one holds the run to its two days, its status and the race.
 *
 * On Sunday the row waits in its own week's run days, dated Monday, for the
 * app's rollover. On Monday it comes out of the week the rollover kept
 * (`runWeekHistory`) and takes the place of Monday's own run, which waits on
 * it (`carried.inPlaceOf`) for Undo. The week's lifts then open with a
 * session that has no leg lifts, where there is one (the app's
 * `carriedLifts.ts`).
 *
 * Pinned to the app's copy by
 * `src/features/program/__tests__/carriedRun.cross.test.ts`.
 */

const { DATE_KEY_RE, parseUtcDate, utcDateString } = require("./dateUtils");
const {
  isRaceTemplateId,
  isSwappableRunTemplateId,
} = require("./raceTemplateIds");
const { runWeekKeyOf } = require("./reductionWeek");
const { HARD_RUN_TYPES } = require("./runReschedule");
const { FELL_BEHIND_THRESHOLD } = require("./fellBehindWeek");

const isPlainObject = (value) =>
  !!value && typeof value === "object" && !Array.isArray(value);
const rows = (value) => (Array.isArray(value) ? value : []);

function dayAfter(day, days = 1) {
  const d = parseUtcDate(day);
  d.setUTCDate(d.getUTCDate() + days);
  return utcDateString(d);
}
const dayOfWeek = (day) => parseUtcDate(day).getUTCDay();
const weekOf = (day) => dayAfter(day, -((dayOfWeek(day) + 6) % 7));
const isDay = (value) => typeof value === "string" && DATE_KEY_RE.test(value);

const statusOf = (rd) =>
  rd.status || (rd.completed ? "completed_exact" : "planned");
const isRace = (rd) => rd.type === "race" || isRaceTemplateId(rd.templateId);

function byDate(a, b) {
  const x = a.date || "";
  const y = b.date || "";
  return x < y ? -1 : x > y ? 1 : a.dayIndex - b.dayIndex;
}

/** Whether a row is still in the week it came from, before the rollover. */
function awaitsRollover(rd) {
  return isPlainObject(rd.carried) && rd.weekKey === weekOf(rd.carried.from);
}

/** Whether a carried run has the Monday a run of `today` would go on. */
const takesTheMonday = (rd, today) =>
  isPlainObject(rd) &&
  !!rd.carried &&
  (awaitsRollover(rd) || rd.date === today);

const isPlannedAfter = (rd, monday) =>
  isPlainObject(rd) &&
  !!rd.id &&
  !rd.carried &&
  (rd.date || "") > monday &&
  !isRace(rd) &&
  statusOf(rd) === "planned";

/** The week with the runs the app made lighter for it, and how each was on
 *  the carried run for Undo. Which, and what they become, is the app's
 *  (`lighterAfterCarry`): it needs the templates. */
function madeLighter(runDays, monday, runs) {
  const to = new Map(
    rows(runs)
      .filter((run) => isSwappableRunTemplateId(run.templateId))
      .map((run) => [run.runDayId, run.templateId])
  );
  const changed = runDays.filter(
    (rd) => isPlannedAfter(rd, monday) && to.has(rd.id)
  );
  if (changed.length === 0) return runDays;
  return runDays.map((rd) => {
    if (rd.carried)
      return { ...rd, carried: { ...rd.carried, lighter: changed } };
    if (!changed.includes(rd)) return rd;
    const templateId = to.get(rd.id);
    return { ...rd, templateId, userOverride: templateId };
  });
}

/** The week with the runs made lighter as they were, but one done, moved on
 *  or changed since. */
function notLighter(runDays, lighter) {
  return runDays.map((rd) => {
    const was = rows(lighter).find((run) => run.id === rd.id);
    if (
      !was ||
      statusOf(rd) !== "planned" ||
      rd.userOverride !== rd.templateId
    )
      return rd;
    const { userOverride: _eased, ...rest } = rd;
    return {
      ...rest,
      templateId: was.templateId,
      ...(was.userOverride !== undefined
        ? { userOverride: was.userOverride }
        : {}),
    };
  });
}

/** Whether a run is a hard one on a lift day (`computeRunMove`). */
function clashes(run, day, weekSchedule) {
  const slot = rows(weekSchedule).find((d) => d && d.day === day);
  const dayType = slot && slot.type;
  return (
    HARD_RUN_TYPES.includes(run.type) &&
    (dayType === "lift" || dayType === "both")
  );
}

function onMonday(run, weekSchedule) {
  const from = run.date;
  const monday = dayAfter(from);
  return {
    ...run,
    date: monday,
    dayIndex: 1,
    movedFromDate: run.movedFromDate || from,
    movedToDate: monday,
    clashesWithLift: clashes(run, 1, weekSchedule),
    carried: { from },
  };
}

function backOnSunday(run, weekSchedule) {
  const { carried, movedToDate: _to, movedFromDate, ...rest } = run;
  const { from } = carried;
  return {
    ...rest,
    date: from,
    dayIndex: dayOfWeek(from),
    weekKey: weekOf(from),
    clashesWithLift: clashes(run, dayOfWeek(from), weekSchedule),
    ...(movedFromDate && movedFromDate !== from
      ? { movedFromDate, movedToDate: from }
      : {}),
  };
}

/** The live run on this week's Monday, if any. */
function mondaysRun(runDays, monday) {
  return runDays.find(
    (rd) =>
      isPlainObject(rd) &&
      (rd.date
        ? rd.date === monday
        : (!rd.weekKey || rd.weekKey === monday) && rd.dayIndex === 1)
  );
}

/** Last week's flag without the run that left it. */
function withFlag(state, flag) {
  const { pendingFellBehindPrompt: _flag, ...rest } = state;
  return flag ? { ...rest, pendingFellBehindPrompt: flag } : rest;
}

function flagWithoutRun(flag, weekKey) {
  if (!isPlainObject(flag) || flag.weekKey !== weekKey) return flag;
  const weeklyTarget = flag.weeklyTarget - 1;
  const completedRatio =
    weeklyTarget < 1 ? 1 : flag.realRunCount / weeklyTarget;
  return completedRatio < FELL_BEHIND_THRESHOLD
    ? { ...flag, weeklyTarget, completedRatio }
    : undefined;
}

/** The flag once the run is back in its week: the one `flagWithoutRun` took
 *  away or changed, unless it has been answered since. */
function flagWithRun(now, carried) {
  const { flag, from } = carried;
  if (!isPlainObject(flag)) return now;
  const left = flagWithoutRun(flag, weekOf(from));
  const isAsLeft = left
    ? isPlainObject(now) && now.weekKey === left.weekKey
    : !now;
  return isAsLeft ? flag : now;
}

// ── The week's lifts (`src/features/program/carriedLifts.ts`) ─────────

const LEG_LIFTS = ["knee_dominant", "hip_dominant"];
const hasLegLifts = (day) =>
  rows(day.exercises).some(
    (ex) => isPlainObject(ex) && LEG_LIFTS.includes(ex.movementCategory)
  );
const isToDo = (day) =>
  isPlainObject(day) && !day.completed && day.skipped !== true;

/** The days, in the week of `monday`, before a long run of its own. */
function longRunEves(runDays, monday) {
  return rows(runDays)
    .filter(
      (run) =>
        isPlainObject(run) &&
        run.type === "long" &&
        !run.carried &&
        isDay(run.date)
    )
    .map((run) => dayAfter(run.date, -1))
    .filter((eve) => eve > monday);
}

/** The app's `orderAroundCarried`: no leg session on the Monday where another
 *  can go there, the fewest on a long run's eve or on two days running, then
 *  as few places changed as can be. */
function orderAroundCarried(workouts, monday, weekSchedule, runDays) {
  const n = workouts.length;
  const dates = Array.from({ length: 7 }, (_, i) => dayAfter(monday, i))
    .filter((date) => {
      const slot = rows(weekSchedule).find((d) => d.day === dayOfWeek(date));
      return !!slot && (slot.type === "lift" || slot.type === "both");
    })
    .slice(0, n);
  if (dates[0] !== monday) return null;
  const eves = longRunEves(runDays, monday);
  const isEve = dates.map((date) => eves.includes(date));
  const isNextDay = dates.map(
    (date, k) => k > 0 && dayAfter(dates[k - 1]) === date
  );
  const wasLegs = workouts.map(hasLegLifts);
  const legs = workouts.flatMap((_, i) => (wasLegs[i] ? [i] : []));
  const others = workouts.flatMap((_, i) => (wasLegs[i] ? [] : [i]));
  let best = null;
  for (let mask = 0; mask < 1 << n; mask++) {
    const slots = workouts.map((_, k) => (mask & (1 << k)) !== 0);
    if (slots.filter(Boolean).length !== legs.length) continue;
    const count = (test) => slots.filter((leg, k) => leg && test(k)).length;
    const cost = [
      slots[0] ? 1 : 0,
      count((k) => isEve[k]) + count((k) => isNextDay[k] && slots[k - 1]),
      slots.filter((leg, k) => leg !== wasLegs[k]).length,
    ];
    const at = best ? cost.findIndex((c, k) => c !== best.cost[k]) : 0;
    if (!best || (at >= 0 && cost[at] < best.cost[at])) best = { slots, cost };
  }
  let leg = 0;
  let other = 0;
  const order = best.slots.map((takesLegs) =>
    takesLegs ? legs[leg++] : others[other++]
  );
  return order.some((from, at) => from !== at) ? order : null;
}

/** The plan with a session without leg lifts on the long run's Monday, each
 *  session remembering its place. A week with one done, skipped or chosen
 *  to be next stays in its order. */
function withLiftsAroundCarried(state, monday, weekSchedule) {
  const workouts = rows(state.workouts);
  const isWhole =
    workouts.length > 0 &&
    workouts.length <= 7 &&
    workouts.every((day) => isToDo(day) && day.placeBeforeRace === undefined) &&
    typeof state.nextWorkoutOverride !== "number" &&
    state.raceWeek !== "race" &&
    state.raceWeek !== "after" &&
    !(state.liftWeekKey && state.liftWeekKey > monday);
  const order = isWhole
    ? orderAroundCarried(workouts, monday, weekSchedule, state.runDays)
    : null;
  if (!order) return state;
  return {
    ...state,
    workouts: order.map((from) => ({
      ...workouts[from],
      placeBeforeRace: from,
    })),
  };
}

/** The plan's own order again; as it is where a session has been done,
 *  skipped or chosen since. */
function withLiftsBack(state) {
  const workouts = rows(state.workouts);
  if (
    workouts.length === 0 ||
    state.raceWeek === "after" ||
    typeof state.nextWorkoutOverride === "number" ||
    !workouts.every((day) => isToDo(day) && day.placeBeforeRace !== undefined)
  )
    return state;
  return {
    ...state,
    workouts: [...workouts]
      .sort((a, b) => a.placeBeforeRace - b.placeBeforeRace)
      .map(({ placeBeforeRace: _place, ...day }) => day),
  };
}

/** The plan with a run of Sunday's on the Monday after, or null when it
 *  can't be. */
function carriedToMonday(
  state,
  runDayId,
  today,
  weekSchedule,
  lighter,
  movesLifts
) {
  // D2: no long run onto a Monday while something hurts, or ill.
  if (state.runPlan && state.runPlan.pause) return null;
  const marks = isPlainObject(state.manualCompletions)
    ? state.manualCompletions
    : {};
  const race =
    state.runPlan && state.runPlan.raceGoal && state.runPlan.raceGoal.targetDate;
  const movable = (run) =>
    isPlainObject(run) &&
    isDay(run.date) &&
    !run.carried &&
    dayOfWeek(run.date) === 0 &&
    (today === run.date || today === dayAfter(run.date)) &&
    !isRace(run) &&
    statusOf(run) === "planned" &&
    !marks[runDayId] &&
    !(isDay(race) && weekOf(race) === dayAfter(run.date));

  const live = rows(state.runDays);
  if (live.some((rd) => takesTheMonday(rd, today))) return null;
  const waiting = live.find((rd) => isPlainObject(rd) && rd.id === runDayId);
  if (waiting) {
    return movable(waiting)
      ? {
          ...state,
          runDays: live.map((rd) =>
            rd === waiting ? onMonday(waiting, weekSchedule) : rd
          ),
        }
      : null;
  }

  const weeks = rows(state.runWeekHistory);
  let ended;
  let run;
  for (const week of weeks) {
    run = rows(week && week.runDays).find((rd) => rd && rd.id === runDayId);
    if (run) {
      ended = week;
      break;
    }
  }
  if (!ended || !movable(run)) return null;
  if (ended.manualCompletions && ended.manualCompletions[runDayId]) return null;
  const weekKey = weekOf(today);
  if (today !== dayAfter(run.date) || runWeekKeyOf(state) !== weekKey)
    return null;
  const monday = mondaysRun(live, today);
  if (
    monday &&
    (isRace(monday) ||
      statusOf(monday).startsWith("completed") ||
      (monday.id && marks[monday.id]))
  )
    return null;
  const placed = onMonday(run, weekSchedule);
  const flag = state.pendingFellBehindPrompt;
  return withFlag(
    {
      ...(movesLifts
        ? withLiftsAroundCarried(state, today, weekSchedule)
        : state),
      runDays: madeLighter(
        [
          ...live.filter((rd) => rd !== monday),
          {
            ...placed,
            weekKey,
            carried: {
              from: run.date,
              ...(monday ? { inPlaceOf: monday } : {}),
              ...(isPlainObject(flag) && flag.weekKey === ended.weekKey
                ? { flag }
                : {}),
            },
          },
        ].sort(byDate),
        today,
        lighter
      ),
      runWeekHistory: weeks.map((week) =>
        week === ended
          ? { ...week, runDays: week.runDays.filter((rd) => rd !== run) }
          : week
      ),
    },
    flagWithoutRun(flag, ended.weekKey)
  );
}

/** The plan with a carried run back on its Sunday, and Monday's own run back
 *  on Monday; null when there is none, or its Monday has gone. */
function carryUndone(state, runDayId, today, weekSchedule, movesLifts) {
  const live = rows(state.runDays);
  const run = live.find((rd) => isPlainObject(rd) && rd.id === runDayId);
  if (
    !run ||
    !isPlainObject(run.carried) ||
    statusOf(run) !== "planned" ||
    (state.manualCompletions && state.manualCompletions[runDayId]) ||
    today > run.date ||
    // Monday's own run would come back as the plan had it (D2).
    (state.runPlan && state.runPlan.pause)
  )
    return null;
  const back = backOnSunday(run, weekSchedule);
  if (awaitsRollover(run))
    return { ...state, runDays: live.map((rd) => (rd === run ? back : rd)) };
  const { inPlaceOf } = run.carried;
  const weeks = rows(state.runWeekHistory);
  return withFlag(
    {
      ...(movesLifts ? withLiftsBack(state) : state),
      runDays: [
        ...notLighter(
          live.filter((rd) => rd !== run),
          run.carried.lighter
        ),
        ...(inPlaceOf ? [inPlaceOf] : []),
      ].sort(byDate),
      runWeekHistory: weeks.some(
        (week) => week && week.weekKey === back.weekKey
      )
        ? weeks.map((week) =>
            week && week.weekKey === back.weekKey
              ? { ...week, runDays: [...rows(week.runDays), back].sort(byDate) }
              : week
          )
        : [...weeks, { weekKey: back.weekKey, runDays: [back] }].sort((a, b) =>
            a.weekKey < b.weekKey ? -1 : 1
          ),
    },
    flagWithRun(state.pendingFellBehindPrompt, run.carried)
  );
}

module.exports = { carriedToMonday, carryUndone };

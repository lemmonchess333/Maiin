"use strict";

/**
 * The calendar week an easier week's or a lighter week's snapshot belongs
 * to (`easeSnapshot`, `deloadSnapshot`), and whether a snapshot is this
 * week's: what the server's Undo, its refusal of a second easier week and
 * the commands' week cursor read (`programCommands.js`).
 *
 * Both snapshots were scoped by the lift week NUMBER, which is not a
 * calendar week. A week with no lift trained holds the number, so a
 * snapshot outlived its week: after a quiet week the easier week was still
 * "already made easier" and an Undo stayed on offer, and a run-only plan,
 * whose number never moves, could ease one week and never again. "Start
 * next week" moves the number mid-week without the runs (H21), so an
 * easier week taken earlier in the week lost its Undo and could be taken
 * a second time. Each snapshot now carries the week it was taken in:
 *
 *   easier week   the run week's first day (`runWeekKeyOf`). It changes
 *                 runs only, runs are pinned to dates (ADR-0002), and the
 *                 command refuses a plan with no runs, so it always has one.
 *   lighter week  the lift week's key (`liftWeekKey`), or the run week for
 *                 a plan stored without one. Its Undo puts back `workouts`
 *                 and its phase is the lift side's, so it is the lift
 *                 week's: after "Start next week" the lifts are next week's,
 *                 and an Undo keyed to the run week would put last week's
 *                 sets over them. Every rollover moves the lift key with
 *                 the runs, so a run-only plan's follows its runs too.
 *
 * A snapshot stored before snapshots carried their week has no `weekKey`
 * and is read by the week number, as it was then. The client's rollover
 * drops it (`advanceWeek`, `rollRunWeek`), so it is read that way for the
 * rest of its week only.
 *
 * Client copy: `src/features/program/reductionWeek.ts`, pinned by
 * `programCommands.cross.test.ts`.
 */

function isPlainObject(value) {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

/** The week a plan's runs are in: a starter plan's or a plan with no race
 *  date's own week, else its run days' week (client `runWeekKeyOf`). */
function runWeekKeyOf(state) {
  const plan = isPlainObject(state.runPlan) ? state.runPlan : undefined;
  if (plan && plan.mode === "starter" && plan.stageWeekKey)
    return plan.stageWeekKey;
  if (plan && plan.mode === "rolling" && plan.rollingWeekKey)
    return plan.rollingWeekKey;
  const first = Array.isArray(state.runDays) ? state.runDays[0] : undefined;
  return (
    (isPlainObject(first) ? first.weekKey : undefined) ??
    (plan ? plan.emptyRunWeekKey : undefined)
  );
}

/** The week an easier week taken now belongs to. */
function easeWeekKey(state) {
  return runWeekKeyOf(state);
}

/** The week a lighter week taken now belongs to. */
function deloadWeekKey(state) {
  return state.liftWeekKey ?? runWeekKeyOf(state);
}

/** Whether `snapshot` was taken in the week `week` names: by its week key,
 *  or, for one stored without a key, by the week number. */
function isSnapshotOfWeek(snapshot, week) {
  if (!isPlainObject(snapshot)) return false;
  if (typeof snapshot.weekKey === "string") return snapshot.weekKey === week.key;
  return snapshot.weekNumber === week.number;
}

function easeIsThisWeeks(state) {
  return isSnapshotOfWeek(state.easeSnapshot, {
    key: easeWeekKey(state),
    number: state.weekNumber,
  });
}

function deloadIsThisWeeks(state) {
  return isSnapshotOfWeek(state.deloadSnapshot, {
    key: deloadWeekKey(state),
    number: state.weekNumber,
  });
}

/** The week a snapshot taken now is held to: `{ weekKey }`, or, for a plan
 *  stored with no week key to give it, `{ weekNumber }`, which
 *  `isSnapshotOfWeek` reads in its place. Only one: the number beside a key
 *  was for app builds from before snapshots carried their week (Compat1,
 *  19 December 2026). */
function snapshotWeek(key, weekNumber) {
  return typeof key === "string" && key.length > 0
    ? { weekKey: key }
    : { weekNumber };
}

module.exports = {
  runWeekKeyOf,
  easeWeekKey,
  deloadWeekKey,
  isSnapshotOfWeek,
  easeIsThisWeeks,
  deloadIsThisWeeks,
  snapshotWeek,
};

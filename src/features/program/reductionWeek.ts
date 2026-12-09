/**
 * The calendar week an easier week's or a lighter week's snapshot belongs
 * to (`easeSnapshot`, `deloadSnapshot`), whether a snapshot is this week's,
 * and the rollovers' dropping of one whose week has passed.
 *
 * Both snapshots were scoped by the lift week NUMBER, which is not a
 * calendar week (audit H19). A week with no lift trained holds the number
 * (`advanceWeek`), so a snapshot outlived its week: after a quiet week the
 * easier week was still "already made easier" and its Undo stayed on
 * offer, and a run-only plan, whose number never moves, could ease one week
 * and never again. "Start next week" moves the number mid-week and leaves
 * the runs (H21), so an easier week taken earlier that week lost its Undo
 * and could be taken twice. Each snapshot now carries the week it was taken
 * in (`weekKey`):
 *
 *   easier week   the run week's first day (`runWeekKeyOf`). It changes
 *                 runs only, runs are pinned to dates (ADR-0002), and the
 *                 server refuses one on a plan with no runs.
 *   lighter week  the lift week's key (`liftWeekKey`), or the run week for
 *                 a plan stored without one. Its Undo puts back `workouts`
 *                 and its phase is the lift side's, which `advanceWeek`
 *                 reads when that lift week ends: after "Start next week"
 *                 the lifts are next week's, and an Undo held to the run
 *                 week would put last week's sets over them. Every rollover
 *                 moves the lift key with the runs, so a run-only plan's
 *                 follows its runs too.
 *
 * A snapshot stored before they carried a week has no `weekKey` and is
 * read by the week number, as it was then, until the next rollover drops
 * it.
 *
 * The server's copy is `functions/lib/reductionWeek.js`, which the Undo,
 * the refusal of a second easier week and the commands' week cursor read;
 * `programCommands.cross.test.ts` pins the two.
 */
import type { ProgramState } from "./programTypes";

type WeekFields = Pick<
  ProgramState,
  "runDays" | "runPlan" | "liftWeekKey" | "weekNumber"
>;

/**
 * The week a plan's runs are in: its run days' week, or a starter plan's
 * own week, which it keeps when the schedule gives it no run day.
 */
export function runWeekKeyOf(
  state: Pick<ProgramState, "runDays" | "runPlan">
): string | undefined {
  if (state.runPlan?.mode === "starter" && state.runPlan.stageWeekKey)
    return state.runPlan.stageWeekKey;
  if (state.runPlan?.mode === "rolling" && state.runPlan.rollingWeekKey)
    return state.runPlan.rollingWeekKey;
  return state.runDays?.[0]?.weekKey ?? state.runPlan?.emptyRunWeekKey;
}

/** The week an easier week taken now belongs to: the run week. */
export function easeWeekKey(
  state: Pick<ProgramState, "runDays" | "runPlan">
): string | undefined {
  return runWeekKeyOf(state);
}

/** The week a lighter week taken now belongs to: the lift week. */
export function deloadWeekKey(
  state: Pick<ProgramState, "runDays" | "runPlan" | "liftWeekKey">
): string | undefined {
  return state.liftWeekKey ?? runWeekKeyOf(state);
}

/** Whether `snapshot` was taken in the week `week` names: by its week
 *  key, or, for one stored without a key, by the week number. */
export function isSnapshotOfWeek(
  snapshot: { weekKey?: string; weekNumber?: number } | null | undefined,
  week: { key: string | undefined; number: number }
): boolean {
  if (!snapshot) return false;
  if (typeof snapshot.weekKey === "string") return snapshot.weekKey === week.key;
  return snapshot.weekNumber === week.number;
}

/** Whether the plan's easier week was taken this week, so its Undo works
 *  and another is refused. */
export function easeIsThisWeeks(
  state: WeekFields & Pick<ProgramState, "easeSnapshot">
): boolean {
  return isSnapshotOfWeek(state.easeSnapshot, {
    key: easeWeekKey(state),
    number: state.weekNumber,
  });
}

/** Whether the plan's lighter week was taken this week, so its Undo works
 *  and the rollover counts it as the person's own. */
export function deloadIsThisWeeks(
  state: WeekFields & Pick<ProgramState, "deloadSnapshot">
): boolean {
  return isSnapshotOfWeek(state.deloadSnapshot, {
    key: deloadWeekKey(state),
    number: state.weekNumber,
  });
}

/**
 * The plan with each snapshot whose week has passed taken off, as a
 * rollover moves it into the week starting `weekStart`: one taken in an
 * earlier week, and one stored without a week, which is read by the week
 * number until here. A lighter week taken after "Start next week" is the
 * lift week's ahead of the runs, and stays.
 */
export function withoutPassedReductions(
  state: ProgramState,
  weekStart: string
): ProgramState {
  const passed = (snapshot: { weekKey?: string } | undefined) =>
    !!snapshot &&
    (typeof snapshot.weekKey !== "string" || snapshot.weekKey < weekStart);
  const dropDeload = passed(state.deloadSnapshot);
  const dropEase = passed(state.easeSnapshot);
  if (!dropDeload && !dropEase) return state;
  const {
    deloadSnapshot: _deload,
    easeSnapshot: _ease,
    ...rest
  } = state;
  return {
    ...rest,
    ...(!dropDeload && state.deloadSnapshot
      ? { deloadSnapshot: state.deloadSnapshot }
      : {}),
    ...(!dropEase && state.easeSnapshot
      ? { easeSnapshot: state.easeSnapshot }
      : {}),
  };
}

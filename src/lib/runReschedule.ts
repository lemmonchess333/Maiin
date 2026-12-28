import { HARD_RUN_TYPES } from "@/features/program/programTypes";
import type { ScheduledRunDay } from "@/features/program/programTypes";
import { dateForDayOfWeek } from "@/lib/dateHelpers";
import { isScheduledRaceRunDay } from "@/lib/workoutTemplates";
import {
  adjacentDemandingRuns,
  isDemandingScheduledRun,
  runOccupiesDate,
} from "./runSpacing";
import {
  getScheduledRunStatus,
  isScheduledRunEditable,
} from "@/lib/scheduledRunStatus";
import type { SavedRun } from "@/lib/savedRuns";
import { isRunDateKey } from "@/lib/runExecutionEvidence";

/** The exact source and saved-run evidence the person reviewed. Optional on
 * the existing command for older clients; the workspace always supplies it. */
export interface RunMovePrecondition {
  sourceSignature: string;
  todayKey: string;
  completionEvidence: string;
}

/** Canonical tuple, mirrored by functions/lib/runReschedule.js. This guards
 * the actual prescription as well as its date without authoring a patch. */
export function runMoveSourceSignature(source: ScheduledRunDay): string {
  return JSON.stringify([
    source.id ?? "",
    source.weekKey ?? "",
    source.date ?? "",
    source.dayIndex,
    source.templateId,
    source.type,
    getScheduledRunStatus(source),
    source.completed === true,
    source.userOverride ?? "",
    source.timeLimit?.minutes ?? null,
    source.timeLimit?.originalTemplateId ?? "",
    source.trainingBasis?.originalTemplateId ?? "",
    source.trainingBasis?.confirmedAt ?? "",
    source.trainingBasis?.reason ?? "",
    source.movedFromDate ?? "",
    source.movedToDate ?? "",
    source.clashesWithLift === true,
  ]);
}

type CompletionEvidenceRun = Pick<
  SavedRun,
  | "id"
  | "day"
  | "distance"
  | "duration"
  | "avgPace"
  | "templateId"
  | "type"
  | "activityType"
  | "savedAtSeconds"
  | "isInvalid"
  | "savedAnyway"
>;

/** Snapshot of the saved rows that could change the source's soft claim.
 * This is freshness evidence, not a second implementation of claim rules. */
export function runMoveCompletionEvidence(
  runDays: readonly ScheduledRunDay[],
  runs: readonly CompletionEvidenceRun[]
): string {
  const dates = runDays
    .flatMap((run) => (isRunDateKey(run.date) ? [run.date] : []))
    .sort();
  if (!dates.length) return JSON.stringify([[], []]);
  const [y, m, d] = dates[dates.length - 1].split("-").map(Number);
  const next = new Date(Date.UTC(y, m - 1, d + 1)).toISOString().slice(0, 10);
  return JSON.stringify([
    runDays.map(runMoveSourceSignature).sort(),
    runs
      .filter((run) => run.day >= dates[0] && run.day <= next)
      .map((run) => [
        run.id,
        run.day,
        run.distance,
        run.duration,
        run.avgPace,
        run.templateId ?? "",
        run.type ?? "",
        run.activityType,
        run.savedAtSeconds,
        run.isInvalid === true,
        run.savedAnyway === true,
      ])
      .sort((a, b) =>
        String(a[0]) < String(b[0]) ? -1 : String(a[0]) > String(b[0]) ? 1 : 0
      ),
  ]);
}

/**
 * RUN-RESCHEDULE-01 — pure logic for the one-off "move a scheduled run to
 * another day within the same generated Monday-start week" feature.
 *
 * Locked invariants (from the audit): the stable `id`, `templateId`,
 * `userOverride`, `status`, completion truth, race identity (`type`), the
 * `manualCompletions` map, and the ORIGINAL first-scheduled date all survive
 * a move. Only the instance `date` + `dayIndex` and the truthful clash
 * metadata change; returning to the origin clears the move markers. This
 * module owns the "which days are legal targets" decision and the field
 * patch; the writer (`moveRunDay`) just applies it. Nothing here mutates the
 * recurring `weekSchedule` or regenerates the plan.
 */

type WeekScheduleDay = { day: number; type: "lift" | "run" | "both" | "rest" };

/** Why a candidate destination day can't accept the move. */
export type MoveBlockReason =
  | "same" // the run's current day — a no-op
  | "past" // earlier than today — you can't reschedule into the past
  | "occupied" // a run already done, or Sunday's on Monday, sits on this day
  | "race" // a race is anchored on this day — its date is immutable
  | "post_race" // after the week's race — can't train past the event
  | "malformed"; // can't resolve a date for this day

/** A selectable-but-flagged destination (the move is allowed with a trade-off). */
export type MoveWarning =
  | "clashes_lift" // a hard run onto a lift day
  | "beside_hard"; // a hard run immediately next to another hard run

export interface RunMoveOption {
  dayIndex: number;
  /** Local YYYY-MM-DD of this day in the run's week ("" when malformed). */
  date: string;
  available: boolean;
  blockReason?: MoveBlockReason;
  /** D4: the run already on this day, which takes the moved run's day in the
   *  same move. Read `swapsPlannedRun` before saying "Swap": a run off the
   *  week (skipped, or "Not this week") only keeps its day's place. */
  swapWith?: ScheduledRunDay;
  /** Present on an available day that carries a coaching trade-off. */
  warning?: MoveWarning;
}

export interface RunMovePatch {
  date: string;
  dayIndex: number;
  /** The original first-scheduled date; omitted when snapping back to origin. */
  movedFromDate?: string;
  /** The new instance date; omitted when snapping back to origin. */
  movedToDate?: string;
  clashesWithLift: boolean;
}

/** Only a planned, non-race slot can be moved. Terminal (completed_* /
 *  skipped / race_no_show) and race slots are immovable. */
export function canRescheduleRun(source: ScheduledRunDay): boolean {
  if (isScheduledRaceRunDay(source)) return false;
  // D4: Sunday's long run on Monday stays there or goes back (`carriedRun`):
  // Tuesday is a new week's.
  if (source.carried) return false;
  if (source.completed === true) return false;
  return isScheduledRunEditable(getScheduledRunStatus(source));
}

/** Whether the run on a day can give it up: planned and movable itself, or
 *  off the week, whose row only holds its place. */
function givesUpItsDay(run: ScheduledRunDay): boolean {
  if (run.carried || isScheduledRaceRunDay(run)) return false;
  return getScheduledRunStatus(run) === "skipped" || canRescheduleRun(run);
}

/** Whether a move is a swap to the person: the other run is still to do. */
export function swapsPlannedRun(option: RunMoveOption): boolean {
  return (
    !!option.swapWith && getScheduledRunStatus(option.swapWith) === "planned"
  );
}

/** The date a run snaps back to — its original first-scheduled date. Once
 *  moved, `movedFromDate` holds that origin; before any move it's `date`. */
export function runOriginDate(source: ScheduledRunDay): string {
  return source.movedFromDate ?? source.date ?? "";
}

function dateForDay(weekKey: string, dayIndex: number): string | null {
  try {
    // A weekKey is the week's first day and a dayIndex is a day-of-week
    // (0 = Sunday). Adding the index straight onto the key is right only
    // while those coincide; the shared helper carries the offset.
    return dateForDayOfWeek(weekKey, dayIndex);
  } catch {
    return null;
  }
}

/** What a hard run on `date` trades off: a lift that day, or another hard
 *  run the day before or after. Nothing for an easy one. */
function moveWarning(
  run: ScheduledRunDay,
  date: string,
  dayIndex: number,
  runDays: readonly ScheduledRunDay[],
  typeForDay: (dayIndex: number) => WeekScheduleDay["type"]
): MoveWarning | undefined {
  if (!isDemandingScheduledRun(run)) return undefined;
  const dayType = typeForDay(dayIndex);
  if (dayType === "lift" || dayType === "both") return "clashes_lift";
  return adjacentDemandingRuns(run, runDays, date).length > 0
    ? "beside_hard"
    : undefined;
}

/**
 * Classify every day of the run's week as a move target. `todayKey` is
 * passed in (not read from the clock) so this stays pure/testable.
 */
export function resolveRunMoveOptions(args: {
  source: ScheduledRunDay;
  runDays: ScheduledRunDay[];
  weekSchedule: WeekScheduleDay[];
  todayKey: string;
  /** The planned runs already done, by a saved run or by hand (the claim
   *  map): a run done is not swapped away. The plan's own rows don't say. */
  doneIds?: ReadonlySet<string>;
  /** The weeks just ended (`runWeekHistory`): Sunday's long run is beside
   *  this Monday, and nothing said so when a hard run went there. */
  lastWeeks?: readonly { runDays: readonly ScheduledRunDay[] }[];
}): RunMoveOption[] {
  const { source, runDays, weekSchedule, todayKey, doneIds } = args;
  const before = (args.lastWeeks ?? []).flatMap((week) => week.runDays);
  const weekKey = source.weekKey;

  // Earliest race date in this week, if any — you can't schedule past it.
  const weekDates = new Set(
    Array.from({ length: 7 }, (_, day) =>
      weekKey ? dateForDay(weekKey, day) : null
    )
  );
  const raceDate = runDays
    .filter(
      (rd) =>
        isScheduledRaceRunDay(rd) &&
        typeof rd.date === "string" &&
        weekDates.has(rd.date)
    )
    .map((rd) => rd.date)
    .sort()[0];

  const typeForDay = (dayIndex: number) =>
    weekSchedule.find((d) => d.day === dayIndex)?.type ?? "rest";

  return Array.from({ length: 7 }, (_, dayIndex): RunMoveOption => {
    if (!weekKey) {
      return { dayIndex, date: "", available: false, blockReason: "malformed" };
    }
    const date = dateForDay(weekKey, dayIndex);
    if (date === null) {
      return { dayIndex, date: "", available: false, blockReason: "malformed" };
    }
    if (dayIndex === source.dayIndex) {
      return { dayIndex, date, available: false, blockReason: "same" };
    }
    if (date < todayKey) {
      return { dayIndex, date, available: false, blockReason: "past" };
    }
    // Another run already on this day — a race takes precedence in the reason
    // (its date is immutable). D4: any other still to do swaps with this one,
    // as long as the day it would take has not passed.
    const other = runDays.find(
      (rd) =>
        rd !== source &&
        (!source.id || rd.id !== source.id) &&
        runOccupiesDate(rd, date, dayIndex, weekKey)
    );
    const swaps =
      !!other?.id &&
      !!source.date &&
      !doneIds?.has(other.id) &&
      givesUpItsDay(other) &&
      (source.date >= todayKey || getScheduledRunStatus(other) === "skipped");
    if (other && !swaps) {
      return {
        dayIndex,
        date,
        available: false,
        blockReason: isScheduledRaceRunDay(other) ? "race" : "occupied",
      };
    }
    if (raceDate && date > raceDate) {
      return { dayIndex, date, available: false, blockReason: "post_race" };
    }

    // Available — but a hard run may carry a coaching trade-off, and in a
    // swap either of the two can be it.
    const after = [
      ...before,
      ...(other
        ? runDays.map((rd) =>
            rd === other ? { ...rd, date: source.date } : rd
          )
        : runDays),
    ];
    const warning =
      moveWarning(source, date, dayIndex, after, typeForDay) ??
      (other
        ? moveWarning(
            { ...other, date: source.date },
            source.date!,
            source.dayIndex,
            after.map((rd) => (rd.id === source.id ? { ...rd, date } : rd)),
            typeForDay
          )
        : undefined);
    return {
      dayIndex,
      date,
      available: true,
      warning,
      ...(other ? { swapWith: other } : {}),
    };
  });
}

/**
 * The field patch for moving `source` to `targetDayIndex` within its week.
 * Returns null when the date can't be resolved. Preserves the original
 * first-scheduled date across repeated moves, and clears the move markers
 * when snapping back to origin. Recomputes `clashesWithLift` so the
 * consumers that count clashes (raceGoalPlanner, dayIntensity) stay correct.
 */
export function computeRunMove(
  source: ScheduledRunDay,
  targetDayIndex: number,
  weekSchedule: WeekScheduleDay[]
): RunMovePatch | null {
  const weekKey = source.weekKey;
  if (!weekKey) return null;
  const date = dateForDay(weekKey, targetDayIndex);
  if (date === null) return null;

  const origin = runOriginDate(source);
  const returnToOrigin = date === origin;
  const dayType =
    weekSchedule.find((d) => d.day === targetDayIndex)?.type ?? "rest";
  const clashesWithLift =
    HARD_RUN_TYPES.has(source.type) &&
    (dayType === "both" || dayType === "lift");

  return {
    date,
    dayIndex: targetDayIndex,
    movedFromDate: returnToOrigin ? undefined : origin,
    movedToDate: returnToOrigin ? undefined : date,
    clashesWithLift,
  };
}

/** A run's row with a move laid on it: rebuilt, so going back to the origin
 *  DROPS the move markers rather than leaving stale ones. */
function withMove(rd: ScheduledRunDay, patch: RunMovePatch): ScheduledRunDay {
  const { movedFromDate: _from, movedToDate: _to, ...rest } = rd;
  return {
    ...rest,
    date: patch.date,
    dayIndex: patch.dayIndex,
    clashesWithLift: patch.clashesWithLift,
    ...(patch.movedFromDate ? { movedFromDate: patch.movedFromDate } : {}),
    ...(patch.movedToDate ? { movedToDate: patch.movedToDate } : {}),
  };
}

/**
 * The week with `source` moved to a day of it, and `swapWith` (D4) on the day
 * it left: two moves at once, each keeping its run's id, status, swap and
 * first date. Null when either date can't be resolved.
 */
export function runDaysAfterMove(
  runDays: readonly ScheduledRunDay[],
  source: ScheduledRunDay,
  targetDayIndex: number,
  weekSchedule: WeekScheduleDay[],
  swapWith?: ScheduledRunDay
): ScheduledRunDay[] | null {
  const patch = computeRunMove(source, targetDayIndex, weekSchedule);
  const back = swapWith
    ? computeRunMove(swapWith, source.dayIndex, weekSchedule)
    : null;
  if (!patch || (swapWith && !back)) return null;
  return runDays.map((rd) =>
    rd.id === source.id
      ? withMove(rd, patch)
      : back && rd.id === swapWith?.id
        ? withMove(rd, back)
        : rd
  );
}

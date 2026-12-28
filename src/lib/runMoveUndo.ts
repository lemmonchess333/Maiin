import type { ScheduledRunDay } from "@/features/program/programTypes";
import type { SavedRun } from "./savedRuns";
import type { ScheduleDay } from "./scheduleUtils";
import {
  canRescheduleRun,
  computeRunMove,
  resolveRunMoveOptions,
  runDaysAfterMove,
  runMoveCompletionEvidence,
  runMoveSourceSignature,
} from "./runReschedule";

export type MoveSnapshot = {
  todayKey: string;
  runs: ScheduledRunDay[];
  logged: readonly SavedRun[];
  layout: ScheduleDay[];
  /** The planned runs already done: one done since a swap stays put. */
  doneIds?: ReadonlySet<string>;
};
export function planUndo(
  snapshot: MoveSnapshot,
  id: string,
  target: number,
  /** The run it changed places with (D4), which goes back with it. */
  swapWith?: ScheduledRunDay
) {
  const { todayKey, runs, logged, layout } = snapshot;
  const source = runs.find((r) => r.id === id);
  if (!source?.date || source.date < todayKey) return null;
  const patch = computeRunMove(source, target, layout);
  if (!patch || patch.date === source.date) return null;
  const after = runDaysAfterMove(runs, source, target, layout, swapWith);
  const moved = after?.find((r) => r.id === id);
  if (!after || !moved) return null;
  return {
    id,
    day: source.dayIndex,
    from: source.date,
    original: source,
    originalEvidence: runMoveCompletionEvidence([source], logged),
    layout: JSON.stringify(layout),
    expected: {
      todayKey,
      sourceSignature: runMoveSourceSignature(moved),
      completionEvidence: runMoveCompletionEvidence(after, logged),
    },
  };
}
export type UndoRunMove = NonNullable<ReturnType<typeof planUndo>>;
export function canUndoMove(receipt: UndoRunMove, snapshot: MoveSnapshot) {
  const { todayKey, runs, logged, layout, doneIds } = snapshot;
  const source = runs.find((r) => r.id === receipt.id);
  if (
    !source ||
    !canRescheduleRun(source) ||
    todayKey !== receipt.expected.todayKey ||
    JSON.stringify(layout) !== receipt.layout ||
    runMoveCompletionEvidence([receipt.original], logged) !==
      receipt.originalEvidence ||
    runMoveSourceSignature(source) !== receipt.expected.sourceSignature ||
    runMoveCompletionEvidence(runs, logged) !==
      receipt.expected.completionEvidence
  )
    return false;
  return resolveRunMoveOptions({
    source,
    runDays: runs,
    weekSchedule: layout,
    todayKey,
    doneIds,
  }).some(
    (o) => o.available && o.dayIndex === receipt.day && o.date === receipt.from
  );
}

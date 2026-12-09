/**
 * 12-week hybrid consistency calendar model.
 *
 * Builds a Monday-anchored 12-week (84-day) matrix covering both lifting and
 * running sessions from the same 84-day window already loaded on Progress
 * (`TRAINING_LOAD_DAYS`). Pure module: no React, no Firestore, no clock reads.
 */
import {
  addLocalDays,
  localDateString,
  parseLocalDate,
  startOfLocalWeek,
} from "./dateHelpers";
import type { DistanceUnit } from "./distanceUnits";
import { liftUnitLabel, liftVolumeIn, type LiftUnit } from "./liftLoad";
import { distanceLabel, finishTimeLabel, runTitle } from "./runLabels";
import { runEvidenceDate } from "./runExecutionEvidence";
import { isVolumeEligible } from "./runStatsEligibility";
import type { SavedRun } from "./savedRuns";
import { workoutTonnageKg, type Workout } from "./savedWorkouts";
import { workoutTitle } from "./workoutLabels";
import { circuitHistorySummary } from "@/features/circuit/circuitCopy";
import { workoutCircuit } from "@/features/circuit/savedCircuit";

export const CONSISTENCY_WEEKS = 12;

export type ConsistencyDayKind = "rest" | "lift" | "run" | "hybrid";

export interface ConsistencySessionItem {
  key: string;
  kind: "lift" | "run";
  title: string;
  detail: string;
  href: string;
}

export interface ConsistencyDayCell {
  /** Local calendar day, "YYYY-MM-DD". */
  dateKey: string;
  /** 0 = Monday .. 6 = Sunday. */
  weekdayIndex: number;
  /** 0 = oldest week .. 11 = current week. */
  weekIndex: number;
  isToday: boolean;
  inFuture: boolean;
  kind: ConsistencyDayKind;
  liftCount: number;
  runCount: number;
  sessions: ConsistencySessionItem[];
}

export interface ConsistencyMonthLabel {
  weekIndex: number;
  label: string;
}

export interface ConsistencyCalendarModel {
  /** 12 columns (oldest -> current week), each 7 days (Mon -> Sun). */
  weeks: ConsistencyDayCell[][];
  /** Flat list in column-major order (84 cells). */
  days: ConsistencyDayCell[];
  monthLabels: ConsistencyMonthLabel[];
  activeDays: number;
  liftDays: number;
  runDays: number;
  hybridDays: number;
  activeWeeks: number;
  totalWeeks: number;
  /** Most recent active day in the window, or `todayKey` when none exist. */
  defaultSelectedKey: string;
}

export interface ConsistencyCalendarInput {
  workouts: readonly Workout[];
  runs: readonly SavedRun[];
  /** Local "YYYY-MM-DD" for today. */
  todayKey: string;
  distanceUnit: DistanceUnit;
  liftUnit: LiftUnit;
}

function liftDetail(workout: Workout, liftUnit: LiftUnit): string {
  const circuit = workoutCircuit(workout);
  if (circuit) {
    return circuitHistorySummary(circuit).join(" · ");
  }
  const volumeKg = workoutTonnageKg(workout);
  if (volumeKg > 0) {
    return `${Math.round(liftVolumeIn(volumeKg, liftUnit)).toLocaleString("en-GB")} ${liftUnitLabel(liftUnit)}`;
  }
  if (Number.isFinite(workout.durationMinutes) && workout.durationMinutes > 0) {
    return `${Math.max(1, Math.round(workout.durationMinutes))} min`;
  }
  const count = workout.exercises?.length ?? 0;
  return `${count} ${count === 1 ? "exercise" : "exercises"}`;
}

function runDetail(run: SavedRun, distanceUnit: DistanceUnit): string {
  const parts = [distanceLabel(run.distance, distanceUnit)];
  if (Number.isFinite(run.duration) && run.duration > 0) {
    parts.push(finishTimeLabel(run.duration));
  }
  return parts.join(" · ");
}

function shortMonth(date: Date): string {
  return date.toLocaleDateString("en-GB", { month: "short" });
}

export function buildConsistencyCalendar({
  workouts,
  runs,
  todayKey,
  distanceUnit,
  liftUnit,
}: ConsistencyCalendarInput): ConsistencyCalendarModel {
  const today = parseLocalDate(todayKey);
  const currentWeekStart = startOfLocalWeek(today);
  const gridStart = addLocalDays(
    currentWeekStart,
    -(CONSISTENCY_WEEKS - 1) * 7
  );
  const firstKey = localDateString(gridStart);

  const byDate = new Map<
    string,
    { liftCount: number; runCount: number; sessions: ConsistencySessionItem[] }
  >();

  const ensureSlot = (dateKey: string) => {
    let entry = byDate.get(dateKey);
    if (!entry) {
      entry = { liftCount: 0, runCount: 0, sessions: [] };
      byDate.set(dateKey, entry);
    }
    return entry;
  };

  const seenWorkouts = new Set<string>();
  for (const workout of workouts) {
    if (!workout.date || workout.date < firstKey || workout.date > todayKey) {
      continue;
    }
    if (seenWorkouts.has(workout.id)) continue;
    seenWorkouts.add(workout.id);
    const entry = ensureSlot(workout.date);
    entry.liftCount += 1;
    entry.sessions.push({
      key: `lift:${workout.id}`,
      kind: "lift",
      title: workoutTitle(workout),
      detail: liftDetail(workout, liftUnit),
      href: `/workout/${encodeURIComponent(workout.id)}`,
    });
  }

  const seenRuns = new Set<string>();
  for (const run of runs) {
    if (!isVolumeEligible(run)) continue;
    if (seenRuns.has(run.id)) continue;
    const day = runEvidenceDate(run);
    if (!day || day < firstKey || day > todayKey) continue;
    seenRuns.add(run.id);
    const entry = ensureSlot(day);
    entry.runCount += 1;
    entry.sessions.push({
      key: `run:${run.id}`,
      kind: "run",
      title: runTitle(run),
      detail: runDetail(run, distanceUnit),
      href: `/run/${encodeURIComponent(run.id)}`,
    });
  }

  const weeks: ConsistencyDayCell[][] = [];
  const days: ConsistencyDayCell[] = [];
  const rawMonthLabels: ConsistencyMonthLabel[] = [];

  let activeDays = 0;
  let liftDays = 0;
  let runDays = 0;
  let hybridDays = 0;
  let activeWeeks = 0;
  let lastActiveKey: string | null = null;
  let prevMonth = -1;

  for (let w = 0; w < CONSISTENCY_WEEKS; w += 1) {
    const weekCells: ConsistencyDayCell[] = [];
    let weekHasActivity = false;

    const weekMonday = addLocalDays(gridStart, w * 7);
    const month = weekMonday.getMonth();
    if (month !== prevMonth) {
      rawMonthLabels.push({ weekIndex: w, label: shortMonth(weekMonday) });
      prevMonth = month;
    }

    for (let d = 0; d < 7; d += 1) {
      const date = addLocalDays(gridStart, w * 7 + d);
      const dateKey = localDateString(date);
      const inFuture = dateKey > todayKey;
      const isToday = dateKey === todayKey;
      const slot = inFuture ? undefined : byDate.get(dateKey);
      const liftCount = slot?.liftCount ?? 0;
      const runCount = slot?.runCount ?? 0;

      let kind: ConsistencyDayKind = "rest";
      if (liftCount > 0 && runCount > 0) {
        kind = "hybrid";
        hybridDays += 1;
      } else if (liftCount > 0) {
        kind = "lift";
      } else if (runCount > 0) {
        kind = "run";
      }

      if (liftCount > 0) liftDays += 1;
      if (runCount > 0) runDays += 1;
      if (kind !== "rest") {
        activeDays += 1;
        weekHasActivity = true;
        lastActiveKey = dateKey;
      }

      const cell: ConsistencyDayCell = {
        dateKey,
        weekdayIndex: d,
        weekIndex: w,
        isToday,
        inFuture,
        kind,
        liftCount,
        runCount,
        sessions: slot?.sessions ?? [],
      };
      weekCells.push(cell);
      days.push(cell);
    }

    if (weekHasActivity) activeWeeks += 1;
    weeks.push(weekCells);
  }

  // Drop the first month label if the second column already starts a new month,
  // so two month abbreviations never crowd together on narrow screens.
  const monthLabels =
    rawMonthLabels.length >= 2 &&
    rawMonthLabels[0].weekIndex === 0 &&
    rawMonthLabels[1].weekIndex <= 1
      ? rawMonthLabels.slice(1)
      : rawMonthLabels;

  return {
    weeks,
    days,
    monthLabels,
    activeDays,
    liftDays,
    runDays,
    hybridDays,
    activeWeeks,
    totalWeeks: CONSISTENCY_WEEKS,
    defaultSelectedKey: lastActiveKey ?? todayKey,
  };
}

/** A month's name placed in the calendar's row of week columns. */
export interface ConsistencyMonthLabelColumns extends ConsistencyMonthLabel {
  /** First column of the name's box, 0-based. */
  start: number;
  /** Column after the box's last (exclusive). */
  end: number;
  /** The box was widened back into the month before, so the name sits at
   *  its end, over this month's own weeks. */
  alignEnd: boolean;
}

/** The fewest week columns the last month's name is given. */
export const LAST_MONTH_LABEL_MIN_WEEKS = 2;

/**
 * Where each month's name sits: from its own week to the next name's, so
 * a name has its whole month to fit in rather than two columns. The last
 * month, which starts in the window's final week or two, is given
 * LAST_MONTH_LABEL_MIN_WEEKS by taking them from the month before it, and
 * set at the end. Without that it had one column, 19 px on a 320 px phone,
 * and "Dec" ran past it even at ordinary text.
 */
export function monthLabelColumns(
  labels: readonly ConsistencyMonthLabel[],
  weeks: number = CONSISTENCY_WEEKS
): ConsistencyMonthLabelColumns[] {
  const starts = labels.map((m) => m.weekIndex);
  const last = labels.length - 1;
  if (last >= 0) {
    const floor = last > 0 ? starts[last - 1] + 1 : 0;
    starts[last] = Math.max(
      floor,
      Math.min(starts[last], weeks - LAST_MONTH_LABEL_MIN_WEEKS)
    );
  }
  return labels.map((m, i) => ({
    ...m,
    start: starts[i],
    end: i < last ? starts[i + 1] : weeks,
    alignEnd: starts[i] < m.weekIndex,
  }));
}

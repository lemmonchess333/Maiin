import {
  addLocalDays,
  localDateString,
  localWeekKey,
  parseLocalDate,
} from "./dateHelpers";
import { workoutTitle } from "./workoutLabels";
import { workoutTonnageKg, type Workout } from "./savedWorkouts";
import { liftUnitLabel, liftVolumeIn, type LiftUnit } from "./liftLoad";
import type { SavedRun } from "./savedRuns";
import {
  distanceValue,
  finishTimeLabel,
  paceLabel,
  runTitle,
} from "./runLabels";
import { distanceUnitLabel, type DistanceUnit } from "./distanceUnits";
import { isVolumeEligible } from "./runStatsEligibility";
import { formatDayMonthYear } from "@/utils/formatters";
import { circuitHistorySummary } from "@/features/circuit/circuitCopy";
import { workoutCircuit } from "@/features/circuit/savedCircuit";

export const HISTORY_PAGE_SIZE = 30;
export type HistorySport = "all" | "lifts" | "runs";
export interface HistoryDates {
  from: string;
  to: string;
}
export interface TrainingHistoryFilters extends HistoryDates {
  sport: HistorySport;
  search: string;
}

/** Date keys are local calendar days, including across DST and year boundaries. */
export function validHistoryDate(value: string): boolean {
  return (
    /^\d{4}-\d{2}-\d{2}$/.test(value) &&
    localDateString(parseLocalDate(value)) === value
  );
}

export function historyDatePresets(
  today: string
): { label: string; dates: HistoryDates }[] {
  return [
    {
      label: "This week",
      dates: { from: localWeekKey(parseLocalDate(today)), to: today },
    },
    {
      label: "Last 30 days",
      dates: {
        from: localDateString(addLocalDays(parseLocalDate(today), -29)),
        to: today,
      },
    },
    {
      label: "This month",
      dates: { from: `${today.slice(0, 7)}-01`, to: today },
    },
  ];
}

/** Move to the 30 calendar days immediately before the visible period. */
export function previousHistoryWindow(dates: HistoryDates): HistoryDates {
  const firstDay = parseLocalDate(dates.from);
  return {
    from: localDateString(addLocalDays(firstDay, -30)),
    to: localDateString(addLocalDays(firstDay, -1)),
  };
}

export function trainingHistoryFilters(
  params: URLSearchParams,
  today: string
): TrainingHistoryFilters {
  const defaults = historyDatePresets(today)[1].dates;
  const from = params.get("from") ?? defaults.from;
  const to = params.get("to") ?? defaults.to;
  const dates =
    validHistoryDate(from) && validHistoryDate(to) && from <= to
      ? { from, to }
      : defaults;
  const sport = params.get("sport");
  return {
    ...dates,
    sport: sport === "lifts" || sport === "runs" ? sport : "all",
    search: (params.get("q") ?? "").slice(0, 120),
  };
}

export function historyDateLabel(dates: HistoryDates, today: string): string {
  return (
    historyDatePresets(today).find(
      ({ dates: preset }) =>
        preset.from === dates.from && preset.to === dates.to
    )?.label ??
    `${formatDayMonthYear(parseLocalDate(dates.from))} – ${formatDayMonthYear(parseLocalDate(dates.to))}`
  );
}

export function trainingHistorySearch(filters: TrainingHistoryFilters): string {
  const params = new URLSearchParams({ from: filters.from, to: filters.to });
  if (filters.sport !== "all") params.set("sport", filters.sport);
  if (filters.search) params.set("q", filters.search);
  return `?${params}`;
}

export interface HistorySession {
  key: string;
  id: string;
  kind: "lift" | "run";
  day: string;
  /** When the session was saved, in ms; 0 when an old record has no time. */
  savedAtMs: number;
  title: string;
  /** The session's one number, at the end of its row: what was lifted, or
   *  how far it went. Null for a circuit and for a lift with no weight. */
  figure: { value: string; unit: string } | null;
  /** What stands under the figure: the exercises, or the pace. */
  note: string | null;
  /** Said after the date: how long it took, and what is left to say of a
   *  session with no figure. */
  summary: string[];
  href: string;
  notCounted: boolean;
}

/** A day's sessions run newest first by when each was saved; a record with
 * no saved time, and a tie, fall back to its stable identity. */
export function trainingHistorySessions(
  workouts: readonly Workout[],
  runs: readonly SavedRun[],
  filters: TrainingHistoryFilters,
  unit: DistanceUnit,
  liftUnit: LiftUnit = "kg"
): HistorySession[] {
  const sessions: HistorySession[] = [];
  // What a search matches beyond the title: a lift's exercises, so "bench"
  // finds the session it was done in.
  const alsoMatches = new Map<string, string[]>();
  if (filters.sport !== "runs") {
    for (const workout of workouts) {
      const exercises = workout.exercises.length;
      const minutes = workout.durationMinutes;
      const volume = workoutTonnageKg(workout);
      // A circuit (Circ1) is a lift whose moves are in `circuit`, with no
      // exercises: it reads as its minutes, rounds and moves.
      const circuit = workoutCircuit(workout);
      alsoMatches.set(
        `lift:${workout.id}`,
        circuit
          ? circuit.moves.map((move) => move.name)
          : workout.exercises.map((exercise) => exercise.exerciseName ?? "")
      );
      sessions.push({
        key: `lift:${workout.id}`,
        id: workout.id,
        kind: "lift",
        day: workout.date,
        savedAtMs: workout.createdAt?.toMillis?.() ?? 0,
        title: workoutTitle(workout),
        figure:
          !circuit && volume > 0
            ? {
                value: Math.round(
                  liftVolumeIn(volume, liftUnit)
                ).toLocaleString(),
                unit: liftUnitLabel(liftUnit),
              }
            : null,
        note: circuit
          ? null
          : `${exercises} ${exercises === 1 ? "exercise" : "exercises"}`,
        summary: circuit
          ? circuitHistorySummary(circuit)
          : Number.isFinite(minutes) && minutes > 0
            ? [`${Math.max(1, Math.round(minutes))} min`]
            : [],
        href: `/workout/${encodeURIComponent(workout.id)}`,
        notCounted: false,
      });
    }
  }
  if (filters.sport !== "lifts") {
    for (const run of runs) {
      sessions.push({
        key: `run:${run.id}`,
        id: run.id,
        kind: "run",
        day: run.day,
        // An invalid date's NaN reads as no time.
        savedAtMs: run.completedAt?.getTime() || 0,
        title: runTitle(run),
        figure:
          run.distance > 0
            ? {
                value: distanceValue(run.distance, unit),
                unit: distanceUnitLabel(unit),
              }
            : null,
        note:
          run.distance > 0 && run.duration > 0
            ? paceLabel((run.duration / run.distance) * 1000, unit)
            : null,
        summary: [finishTimeLabel(run.duration)],
        href: `/run/${encodeURIComponent(run.id)}`,
        notCounted: !isVolumeEligible(run),
      });
    }
  }
  const search = filters.search.trim().toLocaleLowerCase();
  return sessions
    .filter(
      (session) =>
        session.day >= filters.from &&
        session.day <= filters.to &&
        (!search ||
          [session.title, ...(alsoMatches.get(session.key) ?? [])].some(
            (text) => text.toLocaleLowerCase().includes(search)
          ))
    )
    .sort(
      (a, b) =>
        b.day.localeCompare(a.day) ||
        b.savedAtMs - a.savedAtMs ||
        a.key.localeCompare(b.key)
    );
}

/** Only the history route is accepted from a saved detail's router state. */
export function trainingHistoryReturnTo(state: unknown): string | null {
  const returnTo = (state as { trainingHistoryReturnTo?: unknown } | null)
    ?.trainingHistoryReturnTo;
  return typeof returnTo === "string" &&
    /^\/history\/sessions(?:\?[^#]*)?$/.test(returnTo)
    ? returnTo
    : null;
}

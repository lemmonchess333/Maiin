import {
  liftCover,
  orderedReviewCovers,
  runCover,
  type ReviewCover,
} from "@/lib/reviewCovers";
import { JUDGEMENT_MUSCLE_LABEL } from "@/features/program/volumeModel";
import {
  addLocalDays,
  localDateString,
  parseLocalDate,
} from "@/lib/dateHelpers";
import { formArtCutoutUrl, sessionLeadArt } from "@/lib/formArtCutouts";
import { runPoseFor, runPoseUrl } from "@/lib/runPoses";
import { runTitle } from "@/lib/runLabels";
import type { SavedRun } from "@/lib/savedRuns";
import type { PrintSession } from "@/lib/shareCard/weekPrint";
import { workoutTonnageKg, type Workout } from "@/lib/savedWorkouts";
import type { SessionMuscleRow } from "@/lib/sessionMuscleMap";
import type { RunTemplate } from "@/lib/workoutTemplates";
import { workoutTitle } from "@/lib/workoutLabels";
import { countedSessions } from "@/lib/trainingWeek";

/** One session of the reviewed week, as its tile shows it. */
export interface ReviewSession extends ReviewCover {
  /** Kilograms for lifts or metres for runs, as they are stored. */
  total: number;
  title: string;
  /** Its lead lift's drawing or the runner's; null when it has neither. */
  art: string | null;
  /** The session's own page. */
  to: string;
}

/**
 * The reviewed week's sessions, Monday first: the ones its counts count
 * (`countedSessions`), so the tiles and the figure over them agree. On a day
 * with both, the lift comes first, as in "2 lifts and 1 run". A planned run
 * marked done by hand has no session behind it to open, so no tile.
 */
export function reviewSessions(
  workouts: readonly Workout[],
  runs: readonly SavedRun[]
): ReviewSession[] {
  const counted = countedSessions(workouts, runs);
  const lifts = counted.lifts.map((workout): ReviewSession => {
    const lead = sessionLeadArt(
      workout.exercises.map((e) => ({
        exerciseId: e.exerciseId,
        name: e.exerciseName,
      }))
    );
    return {
      ...liftCover(workout),
      total: workoutTonnageKg(workout),
      title: workoutTitle(workout),
      art: lead && formArtCutoutUrl(lead.cutout),
      to: `/workout/${workout.id}`,
    };
  });
  const ran = counted.runs.map((run): ReviewSession => ({
    ...runCover(run),
    total: run.distance,
    title: runTitle(run),
    art: runPoseUrl(runPoseFor(run.activityType as RunTemplate["type"])),
    to: `/run/${run.id}`,
  }));
  return orderedReviewCovers([...lifts, ...ran]);
}

/**
 * The reviewed week's sessions for its print, Monday first and a lift before
 * a run on a day with both: the ones its count counts (`countedSessions`,
 * and the planned runs marked done by hand), so the peaks and the figure
 * under them agree.
 */
export function weekPrintSessions(
  weekKey: string,
  workouts: readonly { date: string; durationMinutes?: number }[],
  runs: Parameters<typeof countedSessions>[1] &
    readonly { day: string; duration?: number }[],
  markedRunDays: readonly string[] = []
): PrintSession[] {
  const monday = parseLocalDate(weekKey);
  const dayOf = new Map(
    Array.from({ length: 7 }, (_, i) => [
      localDateString(addLocalDays(monday, i)),
      i,
    ])
  );
  const minutes = (value: number | undefined) => {
    const whole = Math.round(value ?? 0);
    return Number.isFinite(whole) && whole > 0 ? whole : null;
  };
  const counted = countedSessions(workouts, runs);
  const all = [
    ...counted.lifts.map((w) => ({
      date: w.date,
      sport: "lift" as const,
      minutes: minutes(w.durationMinutes),
    })),
    ...counted.runs.map((run) => ({
      date: run.day,
      sport: "run" as const,
      minutes: minutes((run.duration ?? 0) / 60),
    })),
    ...markedRunDays.map((date) => ({
      date,
      sport: "run" as const,
      minutes: null,
    })),
  ];
  return all
    .flatMap(({ date, ...session }) => {
      const day = dayOf.get(date);
      return day === undefined ? [] : [{ day, ...session }];
    })
    .sort((a, b) => a.day - b.day);
}

/** How many muscle groups the app counts. */
export const MUSCLE_GROUPS = Object.keys(JUDGEMENT_MUSCLE_LABEL).length;

/** The most muscles the line names: more tied at the top than this, and it
 *  says nothing rather than read out a list. */
const MOST_NAMED = 3;

function list(names: readonly string[]): string {
  return names.length < 2
    ? names.join("")
    : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
}

const sets = (n: number) => `${n} ${n === 1 ? "set" : "sets"}`;

/**
 * Which muscles the week's lifts worked hardest: "Lats did the most, with 6
 * sets.", or "Chest and lats did the most, with 6 sets each." when they
 * tie. Null when nothing was main work, or too many tie to name.
 */
export function mostWorkedLine(
  rows: readonly SessionMuscleRow[]
): string | null {
  const most = Math.max(0, ...rows.map((row) => row.main));
  const top = rows.filter((row) => row.main === most);
  if (most === 0 || top.length > MOST_NAMED) return null;
  const names = top.map(({ muscle }, i) => {
    const label = JUDGEMENT_MUSCLE_LABEL[muscle];
    return i === 0 ? label : label.toLowerCase();
  });
  return `${list(names)} did the most, with ${sets(most)}${top.length > 1 ? " each" : ""}.`;
}

/** The figures in words, for a screen reader. */
export function workedWords(rows: readonly SessionMuscleRow[]): string {
  const named = (pick: (row: SessionMuscleRow) => boolean) =>
    list(
      rows
        .filter(pick)
        .map(({ muscle }) => JUDGEMENT_MUSCLE_LABEL[muscle].toLowerCase())
    );
  const main = named((row) => row.main > 0);
  const helping = named((row) => row.main === 0 && row.helping > 0);
  return [main && `Main work: ${main}.`, helping && `Helping: ${helping}.`]
    .filter(Boolean)
    .join(" ");
}

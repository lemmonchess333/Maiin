import {
  addLocalDays,
  localDateString,
  localWeekKey,
  startOfLocalWeek,
} from "@/lib/dateHelpers";
import type { ScheduleDay } from "@/lib/scheduleUtils";
import type {
  RaceDistance,
  ScheduledRunDay,
  WorkoutDay,
} from "@/features/program/programTypes";
import { isRaceRestDay } from "@/features/program/raceRest";
import { nextUpIndex } from "@/features/program/nextUpCursor";
import { RUN_TEMPLATES } from "@/lib/workoutTemplates";

export interface BuildWeekPlanIcsOptions {
  schedule: readonly ScheduleDay[];
  workouts?: readonly WorkoutDay[];
  nextWorkoutOverride?: number | null;
  /** Actual dated run slots for the week (reflects moves, skips, templates). */
  runDays?: readonly ScheduledRunDay[];
  /** Optional race goal so race rest days keep lifts off the calendar. */
  raceGoal?: { distance?: RaceDistance; targetDate?: string | null } | null;
  /** Current local YYYY-MM-DD so uncompleted lifts slide onto today/future days. */
  todayKey?: string;
  /** Any local date inside the target week (defaults to today). */
  referenceDate?: Date;
}

/** RFC 5545 TEXT escaping: backslash, semicolon, comma, and newlines. */
function escapeIcsText(value: string): string {
  return value
    .replace(/\\/g, "\\\\")
    .replace(/;/g, "\\;")
    .replace(/,/g, "\\,")
    .replace(/\r?\n/g, "\\n");
}

function icsDate(date: Date): string {
  return localDateString(date).replace(/-/g, "");
}

function icsUtcStamp(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return (
    `${date.getUTCFullYear()}${pad(date.getUTCMonth() + 1)}${pad(date.getUTCDate())}` +
    `T${pad(date.getUTCHours())}${pad(date.getUTCMinutes())}${pad(date.getUTCSeconds())}Z`
  );
}

function orderedPendingWorkouts(
  workouts: readonly WorkoutDay[],
  nextWorkoutOverride?: number | null
): WorkoutDay[] {
  const mutable = [...workouts];
  const start = nextUpIndex({
    workouts: mutable,
    nextWorkoutOverride: nextWorkoutOverride ?? undefined,
  });
  if (start < 0) return [];
  const ordered: WorkoutDay[] = [];
  for (let offset = 0; offset < workouts.length; offset += 1) {
    const w = workouts[(start + offset) % workouts.length];
    if (!w.completed && !w.skipped) ordered.push(w);
  }
  return ordered;
}

function resolveRunForDate(
  dateKey: string,
  dayOfWeek: number,
  weekKey: string,
  runDays: readonly ScheduledRunDay[]
): ScheduledRunDay | null {
  const match =
    runDays.find((rd) => rd.date === dateKey) ??
    runDays.find(
      (rd) =>
        !rd.date &&
        rd.dayIndex === dayOfWeek &&
        (!rd.weekKey || rd.weekKey === weekKey)
    ) ??
    null;
  if (!match) return null;
  if (match.status === "skipped" || match.status === "race_no_show") {
    return null;
  }
  return match;
}

/**
 * Generates an RFC 5545 `.ics` calendar string containing all-day `VEVENT`s
 * for every active training day (Lift, Run, or Lift + Run) in the local
 * Monday–Sunday week containing `referenceDate`. Rest days, skipped sessions,
 * and race rest days are omitted; when `runDays` / `todayKey` are supplied,
 * moved runs and slid lifts match the live Train week.
 */
export function buildWeekPlanIcs({
  schedule,
  workouts = [],
  nextWorkoutOverride,
  runDays,
  raceGoal,
  todayKey,
  referenceDate = new Date(),
}: BuildWeekPlanIcsOptions): string {
  const weekStart = startOfLocalWeek(referenceDate);
  const weekKey = localWeekKey(weekStart);
  const weekEndKey = localDateString(addLocalDays(weekStart, 6));
  const byDay = new Map<number, ScheduleDay>();
  for (const entry of schedule) {
    byDay.set(entry.day, entry);
  }

  const slideToToday =
    typeof todayKey === "string" &&
    todayKey >= weekKey &&
    todayKey <= weekEndKey;
  const activeWorkouts = slideToToday
    ? orderedPendingWorkouts(workouts, nextWorkoutOverride)
    : workouts.filter((w) => !w.skipped);
  const completedWorkouts = slideToToday
    ? workouts.filter((w) => w.completed && !w.skipped)
    : [];
  const racePlanForRest = raceGoal?.targetDate
    ? {
        mode: "race_prep" as const,
        raceGoal: {
          distance: raceGoal.distance ?? ("10k" as const),
          targetDate: raceGoal.targetDate,
        },
      }
    : null;

  const stamp = icsUtcStamp(referenceDate);
  const lines: string[] = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Tropos//Training Plan//EN",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
  ];

  let liftIdx = 0;
  let doneIdx = 0;
  for (let offset = 0; offset < 7; offset += 1) {
    const date = addLocalDays(weekStart, offset);
    const dateKey = localDateString(date);
    const entry = byDay.get(date.getDay());
    const entryLifts = entry?.type === "lift" || entry?.type === "both";
    const raceRest = isRaceRestDay(racePlanForRest, dateKey);

    let workout: WorkoutDay | undefined;
    if (entryLifts && !raceRest) {
      if (slideToToday && dateKey < todayKey!) {
        if (doneIdx < completedWorkouts.length) {
          workout = completedWorkouts[doneIdx];
          doneIdx += 1;
        }
      } else if (workouts.length === 0 && !slideToToday) {
        workout = undefined;
      } else if (liftIdx < activeWorkouts.length) {
        workout = activeWorkouts[liftIdx];
        liftIdx += 1;
      }
    }
    const hasLift =
      workout !== undefined ||
      (entryLifts && !raceRest && workouts.length === 0 && !slideToToday);

    const scheduledRun =
      runDays !== undefined
        ? resolveRunForDate(dateKey, date.getDay(), weekKey, runDays)
        : null;
    const hasRun =
      runDays !== undefined
        ? scheduledRun !== null
        : entry?.type === "run" || entry?.type === "both";

    if (!hasLift && !hasRun) continue;

    const liftName = workout?.dayName || "Lift session";
    const runTemplate = scheduledRun
      ? RUN_TEMPLATES.find((t) => t.id === scheduledRun.templateId)
      : undefined;
    const runTitle = runTemplate?.name || "Run session";
    const eventType = hasLift && hasRun ? "both" : hasLift ? "lift" : "run";
    const summary =
      eventType === "lift"
        ? liftName
        : eventType === "run"
          ? runTitle
          : `${liftName} + ${scheduledRun ? runTitle : "Run"}`;

    const descriptionParts: string[] = [];
    if (workout && workout.exercises.length > 0) {
      const exerciseList = workout.exercises
        .map((ex) => `${ex.name} (${ex.sets}×${ex.reps})`)
        .join(", ");
      descriptionParts.push(`Lift: ${exerciseList}`);
    }
    if (hasRun) {
      descriptionParts.push(
        runTemplate
          ? `Run: ${runTemplate.name}`
          : "Scheduled run session in Tropos"
      );
    }

    const nextDate = addLocalDays(date, 1);

    lines.push("BEGIN:VEVENT");
    lines.push(`UID:tropos-${dateKey}-${eventType}@troposfit.com`);
    lines.push(`DTSTAMP:${stamp}`);
    lines.push(`DTSTART;VALUE=DATE:${icsDate(date)}`);
    lines.push(`DTEND;VALUE=DATE:${icsDate(nextDate)}`);
    lines.push(`SUMMARY:${escapeIcsText(summary)}`);
    if (descriptionParts.length > 0) {
      lines.push(`DESCRIPTION:${escapeIcsText(descriptionParts.join("\n"))}`);
    }
    lines.push("END:VEVENT");
  }

  lines.push("END:VCALENDAR");
  return `${lines.join("\r\n")}\r\n`;
}

/** Wraps an `.ics` string as a calendar File for `shareFile`. */
export function icsFile(content: string, filename: string): File {
  return new File([content], filename, {
    type: "text/calendar;charset=utf-8",
  });
}

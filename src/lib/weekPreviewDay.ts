import { liftIndexForDayOfWeek, type ScheduleDay } from "@/lib/scheduleUtils";
import { parseLocalDate, weekPosition } from "@/lib/dateHelpers";
import type {
  ScheduledRunDay,
  WorkoutDay,
} from "@/features/program/programTypes";

/**
 * The day setup's week card opens on: the first from Monday with a session
 * it can show. The plan reveal reads it too, so a first lift or run the
 * open day already lists is not listed again under it. Null when no day has
 * a session to show.
 */
export function openingDay(
  schedule: readonly ScheduleDay[],
  workouts: readonly WorkoutDay[],
  runDays: readonly ScheduledRunDay[]
): number | null {
  const week = [...schedule];
  return (
    [...week]
      .sort((a, b) => weekPosition(a.day) - weekPosition(b.day))
      .find(
        ({ day, type }) =>
          ((type === "lift" || type === "both") &&
            workouts[liftIndexForDayOfWeek(week, day)]) ||
          ((type === "run" || type === "both") &&
            runDays.some(
              (run) => run.date && parseLocalDate(run.date).getDay() === day
            ))
      )?.day ?? null
  );
}

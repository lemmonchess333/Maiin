/**
 * The next reminder this phone holds, in words: "Next: dinner at 18:30".
 *
 * Read from what the phone has scheduled and never worked out from the
 * settings: a meal already logged has today's reminder taken off, and a
 * line that promised it would be wrong an hour later. Null where the phone
 * can say nothing (the web), or holds none of these.
 */
import { STREAK_NOTIFICATION_ID } from "@/hooks/streakNotificationId";
import { addLocalDays, localDateString } from "@/lib/dateHelpers";
import { MEAL_NOTIFICATION_IDS } from "@/lib/mealReminderIds";
import type { PendingNotification } from "@/lib/notifications";
import { REVIEW_NOTIFICATION_ID } from "@/lib/reviewReminder";
import { WORKOUT_REMINDER_IDS } from "@/lib/workoutReminderCopy";
import { formatTimeOfDay, formatWeekday } from "@/utils/formatters";

const NAMES = new Map<number, string>([
  [MEAL_NOTIFICATION_IDS.breakfast, "breakfast"],
  [MEAL_NOTIFICATION_IDS.lunch, "lunch"],
  [MEAL_NOTIFICATION_IDS.dinner, "dinner"],
  ...WORKOUT_REMINDER_IDS.map((id): [number, string] => [id, "your workout"]),
  [STREAK_NOTIFICATION_ID, "your streak"],
  [REVIEW_NOTIFICATION_ID, "your weekly review"],
]);

export function nextReminderLine(
  pending: readonly PendingNotification[],
  now: Date = new Date()
): string | null {
  let next: { name: string; at: Date } | null = null;
  for (const { id, scheduleAt } of pending) {
    const name = NAMES.get(id);
    const at = scheduleAt ? new Date(scheduleAt) : null;
    if (!name || !at || Number.isNaN(at.getTime()) || at <= now) continue;
    if (!next || at < next.at) next = { name, at };
  }
  if (!next) return null;
  const day = localDateString(next.at);
  const when =
    day === localDateString(now)
      ? ""
      : day === localDateString(addLocalDays(now, 1))
        ? "tomorrow "
        : `${formatWeekday(next.at)} `;
  return `Next: ${next.name} ${when}at ${formatTimeOfDay(next.at)}`;
}

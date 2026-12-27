/**
 * The dates of a year of Pro bought today, for the checkout to name before
 * the payment: the last day for a refund, the two emails before it renews
 * and the renewal. Whole days in the visitor's own calendar.
 */
import { WEB_REFUND_DAYS } from "@/lib/webPlanInformation";

/** The first reminder goes this many days before a renewal, and the second
 *  at least this many: `EARLY_REMINDER_DAYS`, and the end of the window
 *  `LATE_REMINDER_DAYS` falls in (functions/lib/webSubscription.js). */
export const FIRST_REMINDER_DAYS = 30;
export const SECOND_REMINDER_BY_DAYS = 7;

export interface YearOfPro {
  refundUntil: Date;
  firstReminder: Date;
  secondReminderBy: Date;
  renewal: Date;
}

function addDays(day: Date, days: number): Date {
  return new Date(day.getFullYear(), day.getMonth(), day.getDate() + days);
}

/** The same day next year; 28 February for a year started on 29 February,
 *  as the payment provider keeps a yearly date inside its month. */
function yearAfter(day: Date): Date {
  const next = new Date(day.getFullYear() + 1, day.getMonth(), day.getDate());
  return next.getMonth() === day.getMonth() ? next : addDays(next, -1);
}

export function yearOfPro(today: Date): YearOfPro {
  const renewal = yearAfter(today);
  return {
    refundUntil: addDays(today, WEB_REFUND_DAYS),
    firstReminder: addDays(renewal, -FIRST_REMINDER_DAYS),
    secondReminderBy: addDays(renewal, -SECOND_REMINDER_BY_DAYS),
    renewal,
  };
}

/** Whether a subscription that ends at `until` was bought today, a year
 *  long: what "Paid today" may stand beside. A day either side, for a
 *  payment close to midnight. */
export function isTodaysYear(until: Date, today: Date): boolean {
  const { renewal } = yearOfPro(today);
  return Math.abs(until.getTime() - renewal.getTime()) < 2 * 86_400_000;
}

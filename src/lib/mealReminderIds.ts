/**
 * The phone's own id for each meal's reminder, stable so a changed time
 * replaces the one it had. Across every notification Tropos schedules,
 * 1000 to 1999 are meals, 2000 to 2999 workouts (`WORKOUT_REMINDER_IDS`),
 * and 3000 up the rest.
 */
export const MEAL_NOTIFICATION_IDS = {
  breakfast: 1001,
  lunch: 1002,
  dinner: 1003,
} as const;

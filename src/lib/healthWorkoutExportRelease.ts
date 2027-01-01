/**
 * Phone-recorded runs can be written to Apple Health independently of the
 * Watch companion. Standard builds leave this on. Set
 * VITE_HEALTH_WORKOUT_EXPORT_ENABLED=false to close new writes; deletions of
 * workouts already written still run.
 */
export const HEALTH_WORKOUT_EXPORT_RELEASED =
  import.meta.env.VITE_HEALTH_WORKOUT_EXPORT_ENABLED !== "false";

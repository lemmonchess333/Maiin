/**
 * Keep the Watch run path closed until the paired-device command and signing
 * gates pass. Workout export has its own gate (`healthWorkoutExportRelease.ts`).
 * A release build must explicitly set VITE_CONNECTED_TRAINING_ENABLED=true.
 */
export const CONNECTED_TRAINING_RELEASED =
  import.meta.env.VITE_CONNECTED_TRAINING_ENABLED === "true";

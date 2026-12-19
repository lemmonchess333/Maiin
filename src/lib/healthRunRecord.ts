/**
 * What a run added from Apple Health keeps about the workout it came from
 * (Run31), and the id it is saved under. No imports, so the saved-run
 * reader (`savedRuns.ts`) can read it without pulling in the import.
 *
 * The rules for which workouts are added are in `healthRunImport.ts`; the
 * contract is in `docs/data-model.md`.
 */

/** How far back a read of Health looks: a month, so a first yes brings in
 *  the recent runs, and a phone left closed for weeks misses none. */
export const HEALTH_RUN_LOOK_BACK_DAYS = 30;

const RUN_ID_PREFIX = "health-";
/** A HealthKit id is a UUID. Anything else is not used as a document id. */
const WORKOUT_ID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

/** What the app keeps on a run about the Health workout it came from. */
export interface HealthImport {
  /** The workout's HealthKit id, lower case. */
  workoutId: string;
  /** The app or device Health names as its source ("Apple Watch"). */
  sourceName: string;
  /** That source's bundle id. */
  sourceId: string;
  /** True only when an Apple Watch or iPhone recorded it
   *  (`recordedByDevice` in healthRunImport.ts). The server reads it: a
   *  run without it counts in nothing other people see. */
  recordedByDevice: boolean;
  /** When the app added it, in ms. */
  addedAt: number;
}

/** A Health workout the app can add as a run. */
export interface HealthRunCandidate {
  runId: string;
  workoutId: string;
  /** ms */
  startedAt: number;
  /** ms */
  finishedAt: number;
  /** Metres. */
  distance: number;
  /** Seconds moving, pauses out. */
  duration: number;
  sourceName: string;
  sourceId: string;
  recordedByDevice: boolean;
  /** HealthKit marks it as entered by hand. */
  typedByHand: boolean;
  /** HealthKit marks it as an indoor run. */
  indoor: boolean;
}

/** True for a HealthKit id as the app stores one: a lower-case UUID. */
export function isHealthWorkoutId(value: string): boolean {
  return WORKOUT_ID.test(value);
}

/** The id of the run a Health workout is saved as. */
export function healthRunId(workoutId: string): string {
  return `${RUN_ID_PREFIX}${workoutId.trim().toLowerCase()}`;
}

/** The HealthKit id a run was added from, or null for any other run. */
export function healthWorkoutIdOf(runId: string): string | null {
  if (!runId.startsWith(RUN_ID_PREFIX)) return null;
  const id = runId.slice(RUN_ID_PREFIX.length);
  return WORKOUT_ID.test(id) ? id : null;
}

/** True for a run the app added from Apple Health. */
export function isHealthRunId(runId: string): boolean {
  return healthWorkoutIdOf(runId) !== null;
}

/**
 * A stored run's `healthImport`, or null for a run that was not added from
 * Health. A value that is there and is not the shape the app writes still
 * reads as added from Health, by no device: the server counts such a run
 * for its owner only (`isSharedEligibleRun`), and the app must say the
 * same of it.
 */
export function healthImportOf(value: unknown): HealthImport | null {
  if (value === undefined || value === null) return null;
  const v =
    typeof value === "object" && !Array.isArray(value)
      ? (value as Record<string, unknown>)
      : {};
  return {
    workoutId: typeof v.workoutId === "string" ? v.workoutId : "",
    sourceName: typeof v.sourceName === "string" ? v.sourceName : "",
    sourceId: typeof v.sourceId === "string" ? v.sourceId : "",
    recordedByDevice: v.recordedByDevice === true,
    addedAt:
      typeof v.addedAt === "number" && Number.isFinite(v.addedAt)
        ? v.addedAt
        : 0,
  };
}

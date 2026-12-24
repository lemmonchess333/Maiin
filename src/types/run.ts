/**
 * Shared run-flow types. Lifted out of `src/components/run/RunSetupModal.tsx`
 * so non-component modules (the upcoming `runGuards.ts` in particular)
 * can import the type without pulling in a UI component.
 *
 * `RunSetupModal.tsx` continues to re-export `ActivityType` for any
 * existing import sites that referenced it from there.
 *
 * `'manual'` is set programmatically when the user taps "Track without
 * GPS" on the run-acquiring screen — it routes through TreadmillMode's
 * manual-distance entry but is semantically distinct: the user was
 * outdoors and intended a real run, GPS just didn't lock. Keeping it
 * separate from the treadmill lets History / RunDetail label the run
 * honestly instead of saying "Treadmill" for an outdoor recording.
 * The modal's ACTIVITY_TYPES list deliberately omits `'manual'` —
 * users don't pick it directly.
 *
 * The treadmill is not a type (Pgm8): it is where a run happened
 * (`RunPlace`), so a planned run done on one keeps the plan's type.
 * Runs saved before that carry `activityType: "treadmill"`, which
 * `isTreadmillRun` (`runGuards.ts`) still reads as a treadmill run.
 */
export type ActivityType =
  | "easy"
  | "tempo"
  | "intervals"
  | "long"
  | "race"
  | "manual"
  | "freerun"
  | "guided";

/**
 * Where a run happened, when it was not out on the GPS: on a treadmill,
 * with the distance typed in from the machine at the end (Pgm8). Set by
 * the setup's "On a treadmill" switch on the run's config, and saved on
 * the run as `place` (null for a run that was not on one).
 */
export type RunPlace = "treadmill";

/**
 * The runner's answer to "Did you run all of it?", asked after a run-walk or
 * non-stop session: "Yes", "Walked some" or "Stopped early". Saved on the
 * run as `ranAll` (null when skipped) and on a run marked done by hand
 * (`ManualCompletion.ranAll`). The run-walk ladder reads it
 * (`ranAllOfIt.ts`).
 */
export type RanAll = "all" | "some" | "short";

/** What a person was running before a break, read from their runs. */
export interface RunningBefore {
  /** The longest run of the 30 days up to the break. */
  longestKm: number;
  longestMinutes: number;
  /** The most one of the four weeks before it ran besides its longest run,
   *  in minutes. */
  otherMinutes: number;
  /** They had run a tempo, intervals or a race. */
  ranHard: boolean;
  /** They had run a back-to-back weekend. */
  backToBack: boolean;
}

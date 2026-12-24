import type { DatedRun } from "@/features/program/layoffDetection";

/** A run-walk session saved on each of these days whose runner said "Yes"
 *  to "Did you run all of it?": the run the run-walk ladder counts. */
export const ranAllOn = (...days: string[]): DatedRun[] =>
  days.map((date) => ({
    date,
    distance: 3000,
    duration: 29 * 60,
    isInvalid: false,
    savedAnyway: false,
    templateId: "run_walk_1",
    ranAll: "all",
  }));

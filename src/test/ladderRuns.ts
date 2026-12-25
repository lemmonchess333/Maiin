import type { DatedRun } from "@/features/program/layoffDetection";

/** A ladder session saved on each of these days whose runner said "Yes" to
 *  "Did you run all of it?": a run the run-walk ladder counts at any stage.
 *  It is the ladder's last, since an earlier stage's session does not count
 *  for a later one. */
export const ranAllOn = (...days: string[]): DatedRun[] =>
  days.map((date) => ({
    date,
    distance: 3000,
    duration: 29 * 60,
    isInvalid: false,
    savedAnyway: false,
    templateId: "run_nonstop_30",
    ranAll: "all",
  }));

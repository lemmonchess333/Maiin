/**
 * Several run files imported one after another, each with its own answer
 * (owner, 26 December 2026, DESIGN_DECISIONS §14ba). The app said
 * "Imported 8 runs (2 skipped)" and never which two, or why.
 *
 * A file's name is on this phone and goes nowhere: it is shown beside its
 * reason, and never logged or counted.
 */
import { logger } from "@/lib/logger";
import type { ParseGpxOptions } from "@/lib/gpxImport";

export const MAX_RUN_FILE_BYTES = 15 * 1024 * 1024;

export type RunFileOutcome =
  /** `date`: the day it was run, so the history can open where it is. */
  | { state: "added"; date: string }
  /** The run was in the history already: nothing went wrong. */
  | { state: "have"; why: string }
  /** `again`: the reason can pass, so the same file is worth another go. A
   *  bike ride stays a bike ride. */
  | { state: "skipped"; why: string; again: boolean };

export interface RunFileResult {
  file: File;
  /** Null until this file has been read. */
  outcome: RunFileOutcome | null;
}

const NOT_READ = "Couldn’t read this file.";
const NOT_IMPORTED = "Couldn’t import this file.";

/** One file. It answers and never throws: one bad file is a line in the
 *  list, not the end of the others. */
export async function importOneRunFile(
  uid: string,
  file: File,
  options: ParseGpxOptions
): Promise<RunFileOutcome> {
  if (file.size > MAX_RUN_FILE_BYTES)
    return {
      state: "skipped",
      why: "This file is too large to import.",
      again: false,
    };
  let xml: string;
  try {
    xml = await file.text();
  } catch (err) {
    logger.error(err);
    return { state: "skipped", why: NOT_READ, again: true };
  }
  try {
    const { GpxImportError, importRunFile } = await import("@/lib/gpxImport");
    try {
      const { date } = await importRunFile(uid, xml, options);
      return { state: "added", date };
    } catch (err) {
      if (!(err instanceof GpxImportError)) throw err;
      if (err.code === "GPX_ALREADY_SAVED")
        return { state: "have", why: err.message };
      return {
        state: "skipped",
        why:
          err.code === "GPX_PRIVACY_ZONES_UNAVAILABLE"
            ? "Couldn’t check your privacy zones. Check your connection."
            : err.message,
        again: err.code === "GPX_PRIVACY_ZONES_UNAVAILABLE",
      };
    }
  } catch (err) {
    logger.error(err);
    return { state: "skipped", why: NOT_IMPORTED, again: true };
  }
}

/** The runs that went in, in the history: the days they cover, since a run
 *  imported today may be from years ago and the list opens on thirty days.
 *  Null when none did. */
export function importedRunsPath(
  results: readonly RunFileResult[]
): string | null {
  const days = results
    .flatMap(({ outcome }) => (outcome?.state === "added" ? outcome.date : []))
    .sort();
  if (days.length === 0) return null;
  const params = new URLSearchParams({
    from: days[0],
    to: days[days.length - 1],
    sport: "runs",
  });
  return `/history/sessions?${params}`;
}

export interface RunFileTally {
  total: number;
  read: number;
  added: number;
  /** Read and not added, in the order they were chosen. */
  left: { file: File; outcome: Exclude<RunFileOutcome, { state: "added" }> }[];
  /** The files worth another go. */
  again: number;
}

export function tallyRunFiles(results: readonly RunFileResult[]): RunFileTally {
  const tally: RunFileTally = {
    total: results.length,
    read: 0,
    added: 0,
    left: [],
    again: 0,
  };
  for (const { file, outcome } of results) {
    if (!outcome) continue;
    tally.read += 1;
    if (outcome.state === "added") tally.added += 1;
    else {
      tally.left.push({ file, outcome });
      if (outcome.state === "skipped" && outcome.again) tally.again += 1;
    }
  }
  return tally;
}

/**
 * Run9 phase-3 (Slice DE) — copy for the Realign result toast.
 *
 * Realign re-anchors a race plan to today (keeping the race date) and the
 * generator returns a `RaceTiming` (healthy / compressible / below-floor). Both
 * call sites — the Home `FellBehindSheet` and the in-tab Realign banner — show
 * the same toast, so the copy lives here as one pure, tested function.
 *
 * The below-floor (finish-safely) message is a FIXED honest line (locked
 * 2026-05-29: no fitness-signal branching — cold-start runners, the most common
 * below-floor case, have no signal anyway). It names the risk plainly rather
 * than presenting a doomed compressed plan as normal.
 */

import type { RaceDistance } from "@/features/program/programTypes";
import type { RaceTiming } from "@/features/program/runPlanTiming";

const DISTANCE_LABEL: Record<RaceDistance, string> = {
  "5k": "5K",
  "10k": "10K",
  half: "half marathon",
  marathon: "marathon",
  "50k": "50K",
  "50mi": "50-mile race",
  "100k": "100K",
};

export function realignResultMessage(input: {
  timing: RaceTiming;
  distance: RaceDistance;
  /** The weeks to the race from today's, race week included
   *  (`raceTrainingWeeks`), never the length of the block: in week 9 of 16
   *  the message said "16 weeks to your half marathon" (D1). */
  weeksLeft: number;
}): string {
  const dist = DISTANCE_LABEL[input.distance];
  const planned = `Re-planned from today. ${input.weeksLeft} ${
    input.weeksLeft === 1 ? "week" : "weeks"
  } to your ${dist}.`;
  switch (input.timing) {
    case "below-floor":
      // Fixed honest below-floor message (locked 2026-05-29; label renamed
      // "mostly-easy" per RUN-EV-05 owner decision 2026-08-09 — the old
      // "finish-safely"/"train safely" phrasing implied a safety promise).
      // "No quality sessions", not "no hard sessions": hard is the effort
      // word only (Run21 (4)).
      return `Not enough weeks for a full ${dist} build, so your plan is now mostly-easy: all easy runs, no quality sessions. Aim to finish strong, not to PR.`;
    case "compressible":
      return `${planned} It’s a tighter build, so expect fewer easy weeks.`;
    case "healthy":
    default:
      return planned;
  }
}

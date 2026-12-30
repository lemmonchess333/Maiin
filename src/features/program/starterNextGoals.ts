import {
  ROLLING_GOAL_NAMES,
  rollingGoalLine,
} from "@/features/program/rollingPlan";
import type { DistanceUnit } from "@/lib/distanceUnits";
import { formatClock } from "@/utils/formatters";

/**
 * What comes after the starter goal, each a tap into Run plan with it
 * chosen, as the recovery banner's Choose a plan opens it (Run24 (3), deep
 * dive D7): two plans with no race date, which keep going and are free on
 * every account, and the 5K Run9 call 6 offered, at a race or on the
 * runner's own date.
 */
export const NEXT_GOALS: ReadonlyArray<{
  name: string;
  line: (unit: DistanceUnit) => string;
  path: string;
}> = [
  {
    name: ROLLING_GOAL_NAMES.build_5k,
    line: (unit) => rollingGoalLine("build_5k", unit),
    path: "/settings/run-plan?goal=build_5k",
  },
  {
    name: ROLLING_GOAL_NAMES.keep_fit,
    line: (unit) => rollingGoalLine("keep_fit", unit),
    path: "/settings/run-plan?goal=keep_fit",
  },
  {
    name: "Train for a 5K",
    line: () => "At a race or on your own, on a date you pick.",
    path: "/settings/run-plan?goal=5k",
  },
];

/** The 5K's line, with today's predicted time before it when the race
 *  predictor has one for this runner (owner's mockup, 29 November 2026:
 *  "About 25:40 today"). */
export function fiveKLine(line: string, fiveKSeconds?: number | null): string {
  return fiveKSeconds && fiveKSeconds > 0
    ? `About ${formatClock(fiveKSeconds)} today. ${line}`
    : line;
}

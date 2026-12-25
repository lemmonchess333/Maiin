/**
 * Setup's end reveals the plan (DS12 call 3, owner 30 November 2026): one
 * layout whose hero follows the plan. With a race date the hero is the
 * countdown over the season (`planShape`'s weeks); without one it is the
 * week. Under it, the same for everyone: the week, the first session, the
 * lifting and Tune. The words here are the hero's and the lines under it;
 * nothing here is estimated that the engine does not plan.
 *
 * No projected working weights: the engine's progression is double
 * progression (a lift's weight rises when every set makes its target, a
 * range's reps climbing to its top first), so no week can be dated. The
 * one outcome figure is a race time, and only from a recent race the
 * person gave, worded as today's fitness (`predictedRaceTimesFromFitness`,
 * the time the plan trains to and `racePrediction.ts` keeps).
 */
import type { WorkoutDay } from "@/features/program/programTypes";
import { formatDayMonthYear } from "@/utils/formatters";
import { parseLocalDate } from "@/lib/dateHelpers";
import { raceDistanceLabel } from "@/lib/runProgrammeViewModel";

export type RevealHero =
  | { kind: "race"; title: string; detail: string }
  | { kind: "week"; title: string; detail: string };

/** A race as setup holds it, when the plan is built to its date. */
export interface RevealRace {
  /** Weeks from this week to the race's, as Run plan's card counts them
   *  (`getRaceGoalPlannerState`'s `weeksOut`). */
  weeksOut: number;
  /** The plan's distance key: "5k", "10k", "half", "marathon" or an ultra. */
  distance: string;
  /** The race chosen from the list, when one was. */
  name?: string;
  /** Local "YYYY-MM-DD". */
  date: string;
}

/** The distance as the hero says it after "your": a road race by its
 *  short name, anything else as the race. */
export function raceWord(distance: string): string {
  switch (distance) {
    case "5k":
      return "5K";
    case "10k":
      return "10K";
    case "half":
      return "half";
    case "marathon":
      return "marathon";
    default:
      return "race";
  }
}

/** "4 lifts and 3 runs", "3 lifts", "3 runs"; empty with neither. */
function weekCounts(lifts: number, runs: number): string {
  const parts = [
    lifts > 0 ? `${lifts} ${lifts === 1 ? "lift" : "lifts"}` : null,
    runs > 0 ? `${runs} ${runs === 1 ? "run" : "runs"}` : null,
  ].filter((part): part is string => part !== null);
  return parts.join(" and ");
}

/**
 * The reveal's hero: the step's heading and the line under it. A race
 * plan counts down to its race; every other plan opens on its first week.
 */
export function revealHero(input: {
  race: RevealRace | null;
  /** Lift days, and the runs the plan's first whole week holds (B2). */
  lifts: number;
  runs: number;
  /** The most runs a week the plan comes to; `runs` where not given. */
  runsLater?: number;
  /** Running with no planned runs: free running. */
  freeRunning: boolean;
}): RevealHero {
  const { race, lifts, runs, runsLater = runs, freeRunning } = input;
  if (race && race.weeksOut > 0) {
    const counts = weekCounts(lifts, runs);
    return {
      kind: "race",
      title: `${race.weeksOut} ${race.weeksOut === 1 ? "week" : "weeks"} to your ${raceWord(race.distance)}`,
      detail: [
        race.name || raceDistanceLabel(race.distance),
        formatDayMonthYear(parseLocalDate(race.date)),
        counts
          ? `${counts} a week${runs > 0 && runsLater > runs ? `, building to ${runsLater}${lifts > 0 ? " runs" : ""}` : ""}`
          : null,
      ]
        .filter(Boolean)
        .join(" · "),
    };
  }
  const counts = weekCounts(lifts, runs);
  return {
    kind: "week",
    title: "Your first week",
    detail:
      lifts > 0 && freeRunning
        ? `${weekCounts(lifts, 0)}, and your runs whenever you like.`
        : counts
          ? `${counts}, built from your answers.`
          : "No planned runs. Run when you like, at your own pace.",
  };
}

/**
 * The lifts the plan starts heaviest on, for the reveal's lifting card:
 * the first loaded lift of each lift day, each once, up to `count`.
 * Bodyweight lifts (no weight) are left out: their figure is reps.
 */
export function startingLifts(
  workouts: readonly WorkoutDay[],
  count = 3
): { name: string; kg: number }[] {
  const out: { name: string; kg: number }[] = [];
  for (const day of workouts) {
    const lift = day.exercises.find(
      (exercise) => typeof exercise.weight === "number" && exercise.weight > 0
    );
    if (!lift || out.some((entry) => entry.name === lift.name)) continue;
    out.push({ name: lift.name, kg: lift.weight as number });
    if (out.length === count) break;
  }
  return out;
}

/** The race build's leg trim, said with its count (`raceLegTrimCut`);
 *  null when it takes nothing off. */
export function legTrimLine(cut: number): string | null {
  return cut > 0
    ? `${cut} fewer leg ${cut === 1 ? "set" : "sets"} a week while your runs build.`
    : null;
}

/** The race time a recent race implies, as today's fitness: "Your recent
 *  10K puts your half at about 1:52:30 today." A race over three months old
 *  says nothing about today (C2). Only a road race has one. */
export function predictionLine(input: {
  /** The recent race's distance as setup asks it: "5k" or "10k". */
  recentDistance: string;
  raceDistance: string;
  /** The predicted time, seconds; null where none can be made. */
  predictedS: number | null;
  /** "1:52:30", from `finishTimeLabel`. */
  label: (seconds: number) => string;
  /** The race was over three months ago. */
  old?: boolean;
}): string | null {
  const { recentDistance, raceDistance, predictedS, label } = input;
  if (predictedS === null || !Number.isFinite(predictedS) || predictedS <= 0)
    return null;
  if (raceWord(raceDistance) === "race") return null;
  if (input.old)
    return `Your ${raceWord(recentDistance)} time points to a ${raceWord(raceDistance)} of about ${label(predictedS)}, if you’re as fit as you were then.`;
  return `Your recent ${raceWord(recentDistance)} puts your ${raceWord(raceDistance)} at about ${label(predictedS)} today.`;
}

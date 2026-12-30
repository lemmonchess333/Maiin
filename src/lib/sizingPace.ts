/**
 * The pace a planned run's size is worked out at (C1). A long run is set in
 * kilometres and its card says about how long that takes, so both need the
 * person's own pace. It sizes a run and is never a training pace: what a
 * run is asked to be run at keeps the confirmed benchmark (RUN-EV-08).
 */
import type { RunPlan } from "@/features/program/programTypes";
import { distanceIn, KM_PER_MILE, type DistanceUnit } from "./distanceUnits";
import { planningEasyPaceSPerKm, type RunFitnessInput } from "./runPaces";

/** The paces a longest run typed with its distance may give, seconds a km:
 *  3:00 to 15:00. Outside them the time or the distance is a slip. A Tropos
 *  heuristic; the server's copy is `runningBaseline` in
 *  `functions/profileSanitizer.js`. */
const FASTEST_STATED_S_PER_KM = 180;
const SLOWEST_STATED_S_PER_KM = 900;

/** The part of a starting point (`RunningBaseline`) a pace is read from,
 *  spelled out because that module imports this one. */
interface LongestRun {
  longestRunMinutes: number;
  longestRunKm?: number;
}

/** Whether a longest run's distance is one its minutes can go with: a
 *  distance to one decimal, at a pace between 3:00 and 15:00 a km. */
export function isLongestRunKm(km: unknown, minutes: number): km is number {
  if (typeof km !== "number" || !Number.isFinite(km) || km <= 0) return false;
  if (Math.round(km * 10) / 10 !== km) return false;
  const pace = (minutes * 60) / km;
  return pace >= FASTEST_STATED_S_PER_KM && pace <= SLOWEST_STATED_S_PER_KM;
}

/** The pace of the longest run the person gave, seconds a km, or null where
 *  they gave its minutes alone. */
export function statedPaceSPerKm(
  baseline: LongestRun | null | undefined
): number | null {
  return baseline &&
    isLongestRunKm(baseline.longestRunKm, baseline.longestRunMinutes)
    ? Math.round((baseline.longestRunMinutes * 60) / baseline.longestRunKm)
    : null;
}

/**
 * The pace a long run's card times it at: the confirmed easy pace, else the
 * recent runs' the plan is sized at, else the longest run's the person gave.
 * Null when none is known, and the card gives the distance alone.
 */
export function longRunPaceSPerKm(
  profile:
    | {
        runFitness?: RunFitnessInput | null;
        runningBaseline?: LongestRun | null;
      }
    | null
    | undefined,
  runPlan: Pick<RunPlan, "blockInputs" | "runsPaceSPerKm"> | null | undefined
): number | null {
  return (
    planningEasyPaceSPerKm(profile?.runFitness) ??
    runPlan?.blockInputs?.runsPaceSPerKm ??
    runPlan?.runsPaceSPerKm ??
    statedPaceSPerKm(profile?.runningBaseline)
  );
}

/** A longest run's distance as typed in the person's unit, in km to one
 *  decimal: undefined for an empty box, and 0, which no plan takes, for one
 *  that isn't a distance. */
export function longestRunKmFromText(
  text: string,
  unit: DistanceUnit
): number | undefined {
  const typed = text.trim().replace(",", ".");
  if (typed === "") return undefined;
  if (!/^\d*\.?\d*$/.test(typed) || !(Number(typed) > 0)) return 0;
  const km = Number(typed) * (unit === "mi" ? KM_PER_MILE : 1);
  return Math.round(km * 10) / 10;
}

/** A longest run's distance as its box shows it, in the person's unit. */
export function longestRunKmText(
  km: number | null | undefined,
  unit: DistanceUnit
): string {
  return km ? String(Math.round(distanceIn(km * 1000, unit) * 10) / 10) : "";
}

/** The two boxes the longest run is typed into, side by side in setup and in
 *  Run plan. In words: "min" beside "mi" was one letter apart. */
export const LONGEST_RUN_MINUTES_LABEL = "Longest run, minutes";
export const longestRunDistanceLabel = (unit: DistanceUnit) =>
  `Longest run, ${unit === "mi" ? "miles" : "km"}`;

/** Setup's and the run plan editor's lines under the longest run's distance. */
export const LONGEST_RUN_KM_HELP =
  "Add the distance and your first long run won’t go past it.";
export const LONGEST_RUN_KM_OFF =
  "Check the time and distance, or leave the distance empty. That pace isn’t one we can use.";

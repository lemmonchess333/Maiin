import type { RaceDistanceKey } from "@/lib/runPaces";

/**
 * Which predicted race times a free account sees on Progress (owner, 31
 * December 2026): its 5K, so it has a real time of its own to judge the rest
 * by, and Pro adds the 10K, the half marathon and the marathon.
 *
 * It covers Progress alone. The time a race plan is built on stays with the
 * plan (setup's reveal, race week's pacing card), and so does "Tropos
 * predicted" after the race: a free 10K plan that hid its own race's time
 * would be half a plan.
 */
export const FREE_PREDICTION = "5k" satisfies RaceDistanceKey;

/** Whether this distance's predicted time is open to this account. */
export function isPredictionOpen(
  distance: RaceDistanceKey,
  isPro: boolean
): boolean {
  return isPro || distance === FREE_PREDICTION;
}

/** The one prediction Progress's own page has room for: the 10K, or the 5K
 *  where the 10K is Pro. */
export function overviewPrediction(isPro: boolean): "5k" | "10k" {
  return isPro ? "10k" : FREE_PREDICTION;
}

/** Where the locked times lead: the offer opens on them. */
export const RACE_TIMES_UPGRADE_PATH = "/upgrade?from=race_times";

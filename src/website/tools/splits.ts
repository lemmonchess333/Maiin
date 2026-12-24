/** The splits for a race ahead, by the app's race-day sums
 *  (`raceStrategy.ts`). */
import type { DistanceUnit } from "@/lib/distanceUnits";
import {
  buildRaceStrategy,
  type PacingStrategy,
  type RaceStrategyPlan,
} from "@/lib/raceStrategy";
import type { RaceDistanceKey } from "@/lib/runPaces";
import { presetFor } from "@/website/tools/pace";

/** The splits for a finish time, or null when it is not one the race-day
 *  sums cover. */
export function splitsFor(
  race: RaceDistanceKey,
  finishS: number | null,
  pacing: PacingStrategy,
  unit: DistanceUnit
): RaceStrategyPlan | null {
  const { minTimeS, maxTimeS } = presetFor(race);
  if (finishS === null || finishS < minTimeS || finishS > maxTimeS) return null;
  return buildRaceStrategy({
    distance: race,
    targetTimeS: finishS,
    strategy: pacing,
    unit,
  });
}

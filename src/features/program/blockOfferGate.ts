import { getRaceFloorWeeks } from "./runPlanTiming";
import type { RaceDistance } from "./programTypes";

function localMidnight(date: string): number {
  const [y, m, d] = date.split("-").map(Number);
  return new Date(y, (m ?? 1) - 1, d ?? 1).getTime();
}

/**
 * Whether starting a lifting training block is suppressed by an upcoming
 * race taper or race week. Kept in a standalone module so lightweight
 * surfaces (`TrainingPlan`) can gate the block entry without pulling in
 * the full represcription engine.
 */
export function blockOfferBlockedByRace(input: {
  runMode?: string;
  raceDistance?: RaceDistance;
  raceTargetDate?: string;
  today: string;
}): boolean {
  const { runMode, raceDistance, raceTargetDate, today } = input;
  if (runMode !== "race_prep" || !raceDistance || !raceTargetDate) return false;
  const days = Math.round(
    (localMidnight(raceTargetDate) - localMidnight(today)) / 86_400_000
  );
  if (Number.isNaN(days) || days < 0) return false; // race passed → recovery
  return days <= getRaceFloorWeeks(raceDistance) * 7;
}

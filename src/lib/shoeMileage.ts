/**
 * How far a run moves its shoe, and what the shoe's document then says. The
 * one rule for the three places that take a saved run's distance off a pair
 * or put it on one: the shoe picker (`runShoe.ts`), a crop
 * (`runCropSave.ts`) and a delete (`sessionDelete.ts`). Only a run that
 * counts toward distance moves a shoe, and only an active one: a retired
 * pair keeps the total it was retired with.
 */
import { isVolumeEligible } from "@/lib/runStatsEligibility";

const roundTenth = (value: number): number =>
  Math.round(Math.max(0, value) * 10) / 10;

const finite = (value: unknown): number =>
  typeof value === "number" && Number.isFinite(value) ? value : 0;

/** The run as it counts toward distance, from a stored document. */
export function countedMetres(run: Record<string, unknown>): number {
  const counted = isVolumeEligible({
    distance: finite(run.distance),
    duration: finite(run.duration),
    isInvalid: run.isInvalid === true,
    savedAnyway: run.savedAnyway === true,
  });
  return counted ? finite(run.distance) : 0;
}

/**
 * The change to a stored shoe that moves it by `deltaKm`, or null when it
 * does not move. Below a line again, the warning may come back when it is
 * crossed; a pair that gains distance keeps the flags it has, and whoever
 * adds the distance says which line it crossed.
 */
export function shoeMovedBy(
  shoe: Record<string, unknown>,
  deltaKm: number
): {
  totalKm: number;
  alert85Shown?: boolean;
  alert100Shown?: boolean;
} | null {
  if (shoe.retired === true || !Number.isFinite(deltaKm) || deltaKm === 0)
    return null;
  const totalKm = roundTenth(finite(shoe.totalKm) + deltaKm);
  if (deltaKm > 0) return { totalKm };
  const maxKm = finite(shoe.maxKm);
  const used = maxKm > 0 ? totalKm / maxKm : 0;
  return { totalKm, alert85Shown: used >= 0.85, alert100Shown: used >= 1 };
}

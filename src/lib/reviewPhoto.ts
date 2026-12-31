import { wholeWeeksBetween } from "@/lib/dateHelpers";
import { HOME_PHOTOS } from "@/lib/homePhotos";

/** Any Monday: what the weeks' turn is counted from. */
const FIRST_MONDAY = "2026-01-05";

/** The photograph a week's review opens on, on Home's row and on the page:
 *  the sport most of its sessions were, and a different one from week to
 *  week, as a month's recap picks its own (`recapPhoto`). */
export function reviewPhoto(
  weekKey: string,
  { lifts, runs }: { lifts: number; runs: number }
): string {
  const set =
    runs > lifts
      ? [...HOME_PHOTOS.easy, ...HOME_PHOTOS.tempo, ...HOME_PHOTOS.long]
      : [
          ...HOME_PHOTOS.legs,
          ...HOME_PHOTOS.push,
          ...HOME_PHOTOS.pull,
          ...HOME_PHOTOS.lower.slice(0, 1),
        ];
  const turn = wholeWeeksBetween(FIRST_MONDAY, weekKey);
  return set[((turn % set.length) + set.length) % set.length];
}

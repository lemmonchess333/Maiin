/**
 * Race plans for the half and the full marathon are Pro after their first
 * week (whole-app grill Q85, owner, 13 November 2026: "Race plans (half and
 * full marathon) are Pro after their first week, as Runna sells them;
 * general training and the 5K starter stay free"). It overturns Q7, "all
 * training stays free". Since Run27 (18) the ultras (50K, 50 miles, 100K)
 * are Pro after their first week exactly as the half and the marathon are,
 * sharing the one free week.
 *
 * What stays free, always: recording any run, general training, the 5K
 * starter, a 5K or 10K race plan, the plan's first week (and the lead-in
 * days before it, which are week 0 too), the taper, the race itself, and
 * the recovery weeks after it (anything that protects a person stays free,
 * Q46; a plan cut off two or three weeks before its race is the one way
 * this lock could hurt someone). The
 * plan keeps moving week by week for a free account, so taking Pro lands
 * on the week the race needs.
 *
 * The free week is once per account. A new race goal makes a new plan that
 * starts at week 0 again, so the first time a free account's plan passes
 * its free week the app records it on the profile
 * (`racePlanFreeWeekUsed`, written by `useRacePlanLocked`), and from then
 * on a later half, marathon or ultra plan's first week is past it too. The
 * profile, not the programme document, holds it: a new race goal and setup
 * both replace the programme document whole, and neither touches that field.
 * A plan so short that it starts in its taper is free throughout and uses up
 * no free week.
 */

import type { RaceDistance } from "@/features/program/programTypes";
import { TAPER_WEEKS_BY_DISTANCE } from "@/features/program/runPlanTiming";

/** The race distances whose plans are Pro after week 1: the half and the
 *  marathon (Q85), and the ultras (Run27 (18)). */
const PRO_RACE_DISTANCES = ["half", "marathon", "50k", "50mi", "100k"] as const;
export type ProRaceDistance = (typeof PRO_RACE_DISTANCES)[number] &
  RaceDistance;

/** Whether a race distance's plan is Pro after its first week. */
export function isProRaceDistance(
  distance: string | null | undefined
): distance is ProRaceDistance {
  return (PRO_RACE_DISTANCES as readonly string[]).includes(distance ?? "");
}

/** A Pro race plan's race inside a sentence ("Your 50K plan continues with
 *  Pro"), as the Realign toast names them. */
const PRO_RACE_IN_A_SENTENCE: Record<ProRaceDistance, string> = {
  half: "half marathon",
  marathon: "marathon",
  "50k": "50K",
  "50mi": "50-mile race",
  "100k": "100K",
};

/** The race a locked plan is for, inside a sentence; "race" for a distance
 *  that has none. */
export function proRaceName(distance: string | null | undefined): string {
  return isProRaceDistance(distance)
    ? PRO_RACE_IN_A_SENTENCE[distance]
    : "race";
}

/** Where a locked plan session leads. */
export const RACE_PLAN_UPGRADE_PATH = "/upgrade?from=race_plan";

export interface RacePlanLockInput {
  isPro: boolean;
  /** `programState.runPlan`, as stored. */
  runPlan:
    | {
        mode?: string;
        currentWeek?: number;
        totalWeeks?: number;
        phase?: string;
        raceGoal?: { distance?: string } | null;
      }
    | null
    | undefined;
  /** `profile.raceGoal.distance`, the canonical copy; the plan's own copy
   *  stands in when the profile has none. */
  raceDistance?: string | null;
  /** `profile.racePlanFreeWeekUsed`: the account has had its free week of a
   *  half, full marathon or ultra plan, so this plan's first week is past
   *  it. */
  freeWeekUsed?: boolean;
}

/** The distance of a half, marathon or ultra plan before its race; null for
 *  any other plan, and for one in recovery. */
function proPlanDistance(
  plan: RacePlanLockInput["runPlan"],
  raceDistance: string | null | undefined
): ProRaceDistance | null {
  if (!plan || plan.mode !== "race_prep") return null;
  if (plan.phase === "recovery") return null;
  const distance = raceDistance ?? plan.raceGoal?.distance ?? null;
  return isProRaceDistance(distance) ? distance : null;
}

/** The first week of a plan's taper, from 0, as `getPhaseForWeek` counts it;
 *  null for a plan whose length is not known. */
function taperStartWeek(
  totalWeeks: number | undefined,
  distance: ProRaceDistance
): number | null {
  if (typeof totalWeeks !== "number" || !(totalWeeks > 0)) return null;
  return Math.max(0, totalWeeks - 1 - TAPER_WEEKS_BY_DISTANCE[distance]);
}

/** Whether this account's race plan waits on Pro: past the week it may use
 *  free, and not yet in its taper, which is free up to the race. */
export function racePlanLocked(input: RacePlanLockInput): boolean {
  if (input.isPro) return false;
  const plan = input.runPlan;
  const distance = proPlanDistance(plan, input.raceDistance);
  if (!plan || !distance) return false;
  const week = plan.currentWeek ?? 0;
  const taper = taperStartWeek(plan.totalWeeks, distance);
  if (taper !== null && week >= taper) return false;
  return input.freeWeekUsed === true || week >= 1;
}

/** Whether a half, marathon or ultra plan is past its first week, whoever
 *  holds it. Its taper counts: the Pro month tells a Pro account about the
 *  plan it is on, not about what a free one could open. */
export function racePlanPastFirstWeek(
  runPlan: RacePlanLockInput["runPlan"],
  raceDistance: string | null | undefined
): boolean {
  return (
    proPlanDistance(runPlan, raceDistance) !== null &&
    (runPlan?.currentWeek ?? 0) >= 1
  );
}

/** Whether the account's free week is used up now and not yet recorded: a
 *  free account's plan is past its first week. A plan that started inside
 *  its taper never had a free week to use, so it records nothing. */
export function racePlanFreeWeekToRecord(input: RacePlanLockInput): boolean {
  if (input.isPro || input.freeWeekUsed) return false;
  const plan = input.runPlan;
  const distance = proPlanDistance(plan, input.raceDistance);
  if (!distance || taperStartWeek(plan?.totalWeeks, distance) === 0)
    return false;
  return racePlanPastFirstWeek(plan, input.raceDistance);
}

/** Whether Pro adds any week to a plan of this length: one between its free
 *  week and its taper. A plan whose length is not known is read as having
 *  them. */
export function racePlanHasProWeeks(
  distance: string | null | undefined,
  totalWeeks: number | undefined,
  freeWeekUsed = false
): boolean {
  if (!isProRaceDistance(distance)) return false;
  const taper = taperStartWeek(totalWeeks, distance);
  return taper === null || taper > (freeWeekUsed ? 0 : 1);
}

/** Whether a planned run on a locked plan still starts: the race itself
 *  does, whatever the plan. */
export function lockedPlanRunStarts(templateType: string | null | undefined) {
  return templateType === "race";
}

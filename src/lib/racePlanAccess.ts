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
 * days before it, which are week 0 too), the race itself, and the recovery
 * weeks after it (anything that protects a person stays free, Q46). The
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
 *
 * One quiet exception (owner, 24 December 2026), `keepsTaperAfterPro`: a
 * runner who trained on the plan with Pro, and whose Pro ended as the race
 * came near, keeps the weeks that ease off before it. It is there so a
 * lapsed payment does not take away the rest someone needs, and it is never
 * a reason to buy or not to: no screen, website or store line names it.
 */

import type { RaceDistance } from "@/features/program/programTypes";
import { TAPER_WEEKS_BY_DISTANCE } from "@/features/program/runPlanTiming";
import {
  addLocalDays,
  localDateString,
  parseLocalDate,
  startOfLocalWeek,
} from "@/lib/dateHelpers";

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
        startedOn?: string;
        raceGoal?: { distance?: string; targetDate?: string } | null;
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
  /** When this account's Pro ended (`proEndedAt`), null for one that never
   *  had Pro or whose end is not known. */
  proEndedAt?: Date | null;
}

/**
 * When an account's last Pro ended, trial or paid. The server writes
 * `subscriptionExpiresAt` from the store's own expiry and leaves it on the
 * account when it takes Pro away (`planEntitlementWrite` in
 * functions/lib/revenueCatEntitlement.js; a refund brings the expiry
 * forward), and the rules let no client write it, so the day needs no field
 * of its own. Null while Pro is on, and where the server has no date: an
 * account that never had Pro, and one whose purchase the store no longer
 * knows.
 */
export function proEndedAt(
  profile: { subscriptionExpiresAt?: string | null } | null | undefined,
  now: Date = new Date()
): Date | null {
  const ms = Date.parse(profile?.subscriptionExpiresAt ?? "");
  return Number.isFinite(ms) && ms <= now.getTime() ? new Date(ms) : null;
}

/** How long before the taper Pro may have ended for the taper to stay open:
 *  four weeks. A Tropos heuristic, not a source rule: long enough that the
 *  runner's last hard weeks were built with Pro, short enough that a plan
 *  dropped in the autumn does not come back in the spring. */
export const TAPER_KEPT_WEEKS_BEFORE = 4;

/**
 * Whether this runner keeps the taper though their Pro has ended: the plan
 * is in its taper or its race week, and Pro ended on a day after the plan
 * was made (`startedOn`) and no earlier than `TAPER_KEPT_WEEKS_BEFORE` weeks
 * before the taper began. An account that never trained on this plan with
 * Pro, or a plan that does not say when it was made, how long it is or when
 * its race is, is not one.
 */
function keepsTaperAfterPro(
  plan: NonNullable<RacePlanLockInput["runPlan"]>,
  distance: ProRaceDistance,
  endedAt: Date | null | undefined
): boolean {
  const { totalWeeks, startedOn, currentWeek = 0 } = plan;
  const targetDate = plan.raceGoal?.targetDate;
  if (!endedAt || !totalWeeks || !targetDate || !startedOn) return false;
  const taperWeeks = TAPER_WEEKS_BY_DISTANCE[distance];
  if (currentWeek < totalWeeks - 1 - taperWeeks) return false;
  const raceWeek = startOfLocalWeek(parseLocalDate(targetDate));
  const keptFrom = addLocalDays(
    raceWeek,
    -7 * (taperWeeks + TAPER_KEPT_WEEKS_BEFORE)
  );
  return localDateString(endedAt) > startedOn && endedAt >= keptFrom;
}

/** Whether this account's race plan waits on Pro: past the week it may use
 *  free, and not a taper it keeps after its Pro ended. */
export function racePlanLocked(input: RacePlanLockInput): boolean {
  if (input.isPro) return false;
  const plan = input.runPlan;
  if (!plan || plan.mode !== "race_prep") return false;
  if (plan.phase === "recovery") return false;
  const distance = input.raceDistance ?? plan.raceGoal?.distance ?? null;
  if (!isProRaceDistance(distance)) return false;
  if (!input.freeWeekUsed && (plan.currentWeek ?? 0) < 1) return false;
  return !keepsTaperAfterPro(plan, distance, input.proEndedAt);
}

/** What the end of Pro did to a race plan, for the one message that says
 *  so: it waits on Pro now, or it will once its free first week is over.
 *  Null for a plan nothing changes for. */
export type RacePlanAfterPro = {
  state: "locked" | "first_week";
  /** "marathon", for "your marathon plan". */
  race: string;
} | null;

export function racePlanAfterPro(
  input: Omit<RacePlanLockInput, "isPro">
): RacePlanAfterPro {
  const now = { ...input, isPro: false };
  const race = proRaceName(
    input.raceDistance ?? input.runPlan?.raceGoal?.distance
  );
  if (racePlanLocked(now)) return { state: "locked", race };
  // Open today, and locked if the free week were over: the first week, or
  // the days before it.
  return (input.runPlan?.currentWeek ?? 0) < 1 &&
    racePlanLocked({ ...now, freeWeekUsed: true })
    ? { state: "first_week", race }
    : null;
}

/** Whether the account's free week is used up now and not yet recorded: the
 *  plan is past its free week, the moment `racePlanLocked` is first true for
 *  it. A taper kept after Pro ended is past it all the same. */
export function racePlanFreeWeekToRecord(input: RacePlanLockInput): boolean {
  return !input.freeWeekUsed && racePlanLocked({ ...input, proEndedAt: null });
}

/** Whether a planned run on a locked plan still starts: the race itself
 *  does, whatever the plan. */
export function lockedPlanRunStarts(templateType: string | null | undefined) {
  return templateType === "race";
}

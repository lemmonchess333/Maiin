/**
 * Which of Pro's jobs leads the offer, for the person looking at it (owner,
 * 24 December 2026).
 *
 * The offer opened on a meal photo for everybody. A lifter who types their
 * food and has never used AI met a page about somebody else, and a runner
 * whose plan had stopped at week 1 read about dinner. So the first job is
 * the one this person came for, or the one that carries on what they
 * already do here, and the rest follow.
 *
 * Read from the profile alone, so the order is known as the page opens and
 * nothing moves when a slower read lands (`useProExamples` fills in each
 * job's picture later, in place).
 */
import { addLocalDays, localDateString } from "@/lib/dateHelpers";
import { isProRaceDistance } from "@/lib/racePlanAccess";
import {
  FREE_CHART_DAYS,
  macrosCouldShift,
  trainingDayMacros,
} from "@/lib/proExamples";
import { startDayKey } from "@/lib/startDay";
import { trainingKind } from "@/lib/trainingKind";
import type { UserProfile } from "@/lib/auth";
import type { ProJob } from "@/components/paywall/proIncludesCopy";

export interface ProLooker {
  /** The job whose lock brought them here, if one did. */
  asked?: ProJob | null;
  /** Their plan is for a half marathon or longer, which is Pro after its
   *  first week. */
  proRace: boolean;
  /** They run, on a plan or not. */
  runs: boolean;
  /** They have said yes to meals being read by AI. */
  readsMeals: boolean;
  /** They were asked and said no. */
  refusedAi: boolean;
  /** They set their calorie target by hand, which Pro never moves. */
  pinnedTarget: boolean;
  /** They lift or run, and have been here longer than the free charts
   *  reach. */
  longHistory: boolean;
  /** Pro would move their macros on a training day. For many people losing
   *  weight there is no fat to move, so the job is not offered to them, not
   *  even when they asked. Asked from Food, which offers it on a day that
   *  would move, their hardest day counts (`macrosCouldShift`). */
  macrosShift: boolean;
}

/** What the profile says of the person looking. */
export function proLooker(
  profile: UserProfile | null | undefined,
  asked: ProJob | null = null,
  now: Date = new Date()
): ProLooker {
  const { lifts, runs } = trainingKind(profile, null);
  const startDay = startDayKey(profile?.createdAt);
  return {
    asked,
    proRace: isProRaceDistance(profile?.raceGoal?.distance),
    runs,
    readsMeals: profile?.aiAnalysisEnabled === true,
    refusedAi: profile?.aiAnalysisEnabled === false,
    pinnedTarget: !!profile?.customCalorieTarget,
    longHistory:
      (lifts || runs) &&
      startDay !== null &&
      startDay < localDateString(addLocalDays(now, -FREE_CHART_DAYS)),
    macrosShift:
      trainingDayMacros(profile) !== null ||
      (asked === "training_macros" && macrosCouldShift(profile)),
  };
}

/** Pro's jobs for this person, strongest first. Every job is here, each
 *  once, except macros that would not move. Meals read by AI come last for
 *  someone who said no to it, unless its own lock brought them. */
export function orderProJobs(looker: ProLooker): ProJob[] {
  const order: (ProJob | false | null | undefined)[] = [
    (looker.asked !== "training_macros" || looker.macrosShift) && looker.asked,
    looker.proRace && "race_plan",
    looker.readsMeals && "ai_meals",
    !looker.pinnedTarget && "adaptive_target",
    looker.longHistory && "long_charts",
    looker.runs && "race_times",
    looker.runs && "live_ghost",
    !looker.refusedAi && "ai_meals",
    looker.macrosShift && "training_macros",
    "long_charts",
    "readiness",
    "race_times",
    "live_ghost",
    "race_plan",
    "adaptive_target",
    "ai_meals",
  ];
  return [...new Set(order.filter((job): job is ProJob => !!job))];
}

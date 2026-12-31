import type { UserProfile } from "./auth";
import { profileAge } from "./age";
import { MIN_TARGET_CALORIES } from "./macroConstants";
import { isBelowDeficitBmi } from "./goalWeightPlan";
import { getNutritionPhase } from "./nutritionPhase";
import { targetLeavesLittle } from "./foodAfterTraining";
import type { TrainingTimelineSession } from "./foodTimelineSessions";
import {
  higherLevel,
  levelCoversPlan,
  type PlannedTraining,
} from "./trainingActivityLevel";
import {
  activityLevelForSteps,
  lastFullStepWeek,
  stepsAgreeWith,
  weekStepAverage,
} from "./stepActivity";
import type { DailyValue } from "./bodySignals";
import type { ActivityLevel } from "./tdee";
import { currentWeightRate, STEADY_RATE_KG } from "@/utils/weightTrend";

/** Last full week, in the same units as the plan. A double session counts
 *  every minute but only one lift day. Never add this week to the plan or
 *  add steps to runs: they often describe the same work. */
export function loggedTrainingWeek(
  sessions: readonly TrainingTimelineSession[] | undefined,
  today: string
): PlannedTraining | null {
  if (!sessions?.length) return null;
  const days = new Set(lastFullStepWeek(today).dayKeys);
  const lifts = new Set<string>();
  let minutes = 0;
  let runs = 0;
  let metres = 0;
  for (const session of sessions) {
    if (!days.has(session.date)) continue;
    if (session.kind === "run") {
      if (
        session.distanceM &&
        Number.isFinite(session.distanceM) &&
        session.distanceM > 0
      ) {
        metres += session.distanceM;
        runs++;
      }
    } else if (
      session.durationMinutes &&
      Number.isFinite(session.durationMinutes) &&
      session.durationMinutes > 0
    ) {
      lifts.add(session.date);
      minutes += session.durationMinutes;
    }
  }
  if (!runs && !lifts.size) return null;
  return {
    runs,
    runKm: metres / 1000,
    liftDays: lifts.size,
    sessionMinutes: lifts.size ? minutes / lifts.size : null,
  };
}

/** The plan may omit the runs a lifter logs freely. Compare each sport
 *  independently and take the larger workload as a veto only. The target
 *  itself always comes from one activity level, never this envelope. */
function workloadForCheck(
  planned: PlannedTraining | null,
  logged: PlannedTraining
): PlannedTraining {
  if (!planned) return logged;
  const liftDays = Math.max(planned.liftDays, logged.liftDays);
  const minutes = (week: PlannedTraining) =>
    week.liftDays * (week.sessionMinutes || 60);
  return {
    liftDays,
    sessionMinutes: liftDays
      ? Math.max(minutes(planned), minutes(logged)) / liftDays
      : null,
    runs: Math.max(planned.runs, logged.runs),
    runKm: Math.max(planned.runKm, logged.runKm),
  };
}

/** A lower formula target is optional, only for adults maintaining weight.
 *  The formula cannot see a physical job. Recent activity and a reliable
 *  scale trend can veto a decrease, never cause one. */
export function supportsLowerTarget(input: {
  profile: UserProfile;
  level: ActivityLevel;
  target: number;
  planned: PlannedTraining | null;
  logged: PlannedTraining | null;
  today: string;
  steps: readonly DailyValue[] | null;
  weights: readonly { date: string; trend: number }[];
}): boolean {
  const { profile, level, target, planned, logged, today, steps, weights } =
    input;
  const { weightKg, heightCm } = profile;
  const age = profileAge(profile, today);
  if (
    !weightKg ||
    !heightCm ||
    !age ||
    age < 18 ||
    ![weightKg, heightCm, age, target].every(
      (n) => Number.isFinite(n) && n > 0
    ) ||
    isBelowDeficitBmi({ currentKg: weightKg, targetKg: weightKg, heightCm }) ||
    profile.customCalorieTarget ||
    profile.activityLevelSource === "chosen" ||
    getNutritionPhase(profile) !== "recomp" ||
    (profile.weeklyRateKg ?? 0) !== 0 ||
    target <= MIN_TARGET_CALORIES ||
    targetLeavesLittle(profile, target, planned, logged) ||
    (logged &&
      !levelCoversPlan(level, profile, workloadForCheck(planned, logged)))
  )
    return false;

  const week = lastFullStepWeek(today);
  const average = steps && weekStepAverage(steps, week.dayKeys);
  if (
    average &&
    (stepsAgreeWith(profile.activityLevel ?? "moderate", average.average) ||
      higherLevel(level, activityLevelForSteps(average.average)) !== level)
  )
    return false;

  // Same month and weigh-in confidence gate as Progress, and the latest
  // reading must still be current. One isolated weigh-in proves nothing.
  const rate = currentWeightRate(weights.filter((w) => w.date <= today));
  return !rate || rate.toDate < week.weekKey || rate.kgPerWeek > STEADY_RATE_KG;
}

/**
 * The activity level setup saves, from the plan setup just built (G1), and
 * the line that says what it was set for. Setup's About you step and its
 * last step both show the target this sets, and the save sends it.
 */
import type { UserProfile } from "@/lib/auth";
import { parseLocalDate } from "@/lib/dateHelpers";
import type { DistanceUnit } from "@/lib/distanceUnits";
import type { RunFitnessInput } from "@/lib/runPaces";
import type { ActivityLevel } from "@/lib/tdee";
import {
  activityLevelForLiftDays,
  activityLevelForPlan,
  plannedTrainingPhrase,
  type PlannedTraining,
  type PlanLevelProfile,
} from "@/lib/trainingActivityLevel";
import type { PlanBuilderOutput } from "./planBuilder";
import { plannedTraining } from "./plannedTraining";

export interface SetupActivityLevel {
  activityLevel: ActivityLevel;
  /** "Set for 5 runs a week, about 45 km."; null with nothing planned. */
  line: string | null;
  /** The same for a plan that builds to more runs a week, which has no one
   *  week: "Set for a typical week of your plan: 3 runs, about 15 km." */
  typicalLine: string | null;
}

/** The last plan's week, by what it was read from: the numbers step works
 *  the target out again on each digit typed, and a body does not change
 *  how far the plan runs. */
let last: { key: string; planned: PlannedTraining | null } | null = null;

function plannedOnce(
  profile: UserProfile,
  programState: PlanBuilderOutput["programState"],
  today: string
): PlannedTraining | null {
  const key = JSON.stringify([
    today,
    profile,
    programState.runPlan ?? null,
    programState.runDays ?? null,
    programState.sessionMinutes ?? null,
  ]);
  if (last?.key !== key)
    last = { key, planned: plannedTraining({ profile, programState, today }) };
  return last.planned;
}

/**
 * The one call setup makes. `null` for `plan` until the person is on a step
 * that shows the target: the lift days' level stands in, since nobody sees
 * it and working out the running costs about 50 ms.
 */
export function setupActivityLevel(input: {
  plan: Pick<PlanBuilderOutput, "programState" | "profileUpdates"> | null;
  liftDays: number;
  /** The body the target is worked out for. */
  body: PlanLevelProfile;
  /** The answers the later weeks read that `profileUpdates` leaves out. */
  runFrequency: UserProfile["runFrequency"];
  runFitness: RunFitnessInput | null | undefined;
  today: string;
  unit: DistanceUnit;
}): SetupActivityLevel {
  const { plan, body, today, unit } = input;
  const planned = plan
    ? plannedOnce(
        {
          ...plan.profileUpdates,
          runFrequency: input.runFrequency,
          ...(input.runFitness ? { runFitness: input.runFitness } : {}),
          // Setup finishes today, as the server will stamp it: a new
          // runner's first weeks count from it.
          onboardingCompletedAt: {
            toMillis: () => parseLocalDate(today).getTime(),
          },
        } as unknown as UserProfile,
        plan.programState,
        today
      )
    : null;
  if (!planned)
    return {
      activityLevel: activityLevelForLiftDays(input.liftDays),
      line: null,
      typicalLine: null,
    };
  const phrase = plannedTrainingPhrase(planned, unit);
  return {
    activityLevel: activityLevelForPlan(body, planned),
    line: phrase && `Set for ${phrase}.`,
    typicalLine:
      phrase &&
      `Set for a typical week of your plan: ${phrase.replace(" a week", "")}.`,
  };
}

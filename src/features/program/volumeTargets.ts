import type { UserProfile } from "@/lib/auth";
import { profileAge } from "@/lib/age";
import { toExperience } from "./experienceModel";
import { freshLiftWeek, type FreshLiftAnswers } from "./planBuilder";
import { sessionMinutesFor } from "./sessionFit";
import {
  judgementLandmark,
  weeklyVolumeByJudgementMuscle,
  JUDGEMENT_MUSCLE_ORDER,
  type JudgementMuscle,
  type VolumeDay,
  type VolumeLandmark,
} from "./volumeModel";
import type { Experience, PrimaryGoal, ProgramState } from "./programTypes";

/**
 * What the Weekly volume card judges each muscle against (Lift4 (5): "the
 * Weekly volume card judges against what the days and time can fit").
 *
 * Time decides a plan's volume, so the weekly floor is only a target where
 * the days and session length can hold it. The target is the floor, or,
 * where less fits, what fits: the sets a first plan built from the same
 * answers gives the muscle (`freshLiftWeek`), on the person's kit,
 * injuries and bodyweight as well as their days, focus, level and session
 * length, so their own plan, untouched, never reads below it. When the
 * person's active plan workouts are supplied (`planWorkouts`), the floor
 * also respects what that active plan actually prescribes so following the
 * app's own plan never flags muscles as "Below". The ceiling is the band's,
 * or what the plan holds where it holds more (Lift21).
 */
export function weeklyVolumeTargets(input: {
  goal: PrimaryGoal | undefined;
  experience: Experience | undefined;
  days: number;
  sessionMinutes: number | undefined;
  /** What the person trains with and around: the week that fits is built
   *  on them, as their own plan was. Absent: a full gym, no injuries. */
  equipment?: FreshLiftAnswers["equipment"];
  injuries?: readonly string[];
  barbellAtHome?: boolean;
  pullUpBar?: boolean;
  pullUps?: FreshLiftAnswers["pullUps"];
  bodyweightKg?: number;
  sex?: string;
  age?: number;
  /** The person's active plan days when available, so History calibrates
   *  against the plan they are actually following rather than a hypothetical
   *  fresh week that may differ in days, budget, or swapped exercises. */
  planWorkouts?: readonly VolumeDay[];
}): Map<JudgementMuscle, VolumeLandmark> {
  const experience = toExperience(input.experience);
  const reference = freshLiftWeek({
    primaryGoal: input.goal ?? "general",
    experience,
    liftDays: input.days,
    sessionMinutes: input.sessionMinutes,
    equipment: input.equipment ?? "full_gym",
    injuries: [...(input.injuries ?? [])],
    barbellAtHome: input.barbellAtHome,
    pullUpBar: input.pullUpBar,
    pullUps: input.pullUps,
    bodyweightKg: input.bodyweightKg,
    sex: input.sex,
    age: input.age,
  });
  const fits = new Map(
    weeklyVolumeByJudgementMuscle(reference).map((v) => [v.muscle, v.sets])
  );
  const activePlanSets =
    input.planWorkouts && input.planWorkouts.length > 0
      ? new Map(
          weeklyVolumeByJudgementMuscle(input.planWorkouts).map((v) => [
            v.muscle,
            v.sets,
          ])
        )
      : null;
  return new Map(
    JUDGEMENT_MUSCLE_ORDER.map((muscle) => {
      const band = judgementLandmark(input.goal, muscle, experience);
      const fitted = fits.get(muscle) ?? 0;
      const planVol = activePlanSets ? (activePlanSets.get(muscle) ?? 0) : null;
      const hasPlanVol = planVol !== null && planVol > 0;
      const low = hasPlanVol
        ? Math.min(band.low, fitted, planVol)
        : Math.min(band.low, fitted);
      const high = hasPlanVol
        ? Math.max(band.high, fitted, planVol)
        : Math.max(band.high, fitted);
      // The minimum below the floor comes down with it: a floor lowered to
      // what fits under a higher minimum still read the fitted week as low.
      return [
        muscle,
        {
          ...band,
          mv: Math.min(band.mv, low),
          low,
          high,
        },
      ];
    })
  );
}

/** What a profile says about the kit and body a person's week that fits is
 *  built on. */
export type TargetKit = Pick<
  UserProfile,
  | "equipment"
  | "injuries"
  | "barbellAtHome"
  | "pullUpBar"
  | "pullUps"
  | "weightKg"
  | "sex"
  | "birthYear"
  | "age"
>;

/** A profile's kit as `weeklyVolumeTargets` takes it. */
export function targetKit(profile: Partial<TargetKit> | null | undefined) {
  return {
    equipment: profile?.equipment,
    injuries: profile?.injuries,
    barbellAtHome: profile?.barbellAtHome,
    pullUpBar: profile?.pullUpBar,
    pullUps: profile?.pullUps,
    bodyweightKg: profile?.weightKg,
    sex: profile?.sex,
    age: profileAge(profile),
  };
}

/**
 * A person's targets for History's sets per muscle. When the user's active
 * lifting plan is loaded, calibrates against its actual days, goal, time
 * budget, and prescribed sets; otherwise falls back to the profile's
 * answers so History matches Train's volume card.
 */
export function volumeTargetsFor(
  profile: TargetKit &
    Pick<
      UserProfile,
      | "primaryGoal"
      | "experience"
      | "weeklyWorkoutsTarget"
      | "liftTimeBudgetMinutes"
    >,
  activePlan?: Pick<
    ProgramState,
    "workouts" | "primaryGoal" | "sessionMinutes"
  > | null
): Map<JudgementMuscle, VolumeLandmark> {
  const workouts = activePlan?.workouts;
  return weeklyVolumeTargets({
    goal:
      activePlan?.primaryGoal ??
      (profile.primaryGoal as PrimaryGoal | undefined),
    experience: profile.experience,
    days:
      workouts && workouts.length > 0
        ? workouts.length
        : profile.weeklyWorkoutsTarget,
    sessionMinutes:
      activePlan?.sessionMinutes ??
      sessionMinutesFor(profile.liftTimeBudgetMinutes),
    ...targetKit(profile),
    planWorkouts: workouts,
  });
}

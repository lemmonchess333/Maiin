/**
 * A lift plan's setup as the profile stores it, and the builder's input for
 * a save of someone's own plan (slice 4 of
 * `docs/training-deep-dive-2026-11/build-plan.md`). Pure: no Firebase, so
 * the sport change rules (`src/lib/sportChange.ts`) and the editors read the
 * same assembly. `liftPlanRebuild.ts` saves what this builds.
 */

import type { LastSetsMap } from "./carriedLoads";
import { rollingGoalOf } from "./programMaintenance";
import type { UserProfile } from "@/lib/auth";
import { profileAge } from "@/lib/age";
import { getNutritionPhase } from "@/lib/nutritionPhase";
import { getWeeklyRunTarget } from "@/lib/scheduleUtils";
import { localDateString } from "@/lib/dateHelpers";
import { toExperience } from "./experienceModel";
import type { DatedRun, LayoffClass } from "./layoffDetection";
import { cameThroughStarter, profileNewRunnerUntil } from "./newRunner";
import type { PlanBuilderInput } from "./planBuilder";
import type {
  Equipment,
  Experience,
  Goal,
  PrimaryGoal,
  ProgramState,
  RaceDistance,
} from "./programTypes";
import { runTuningFromProfile } from "./runScheduler";
import { sessionLengthOption } from "./sessionFit";
import { hasPullUpBar, takesPullUpBar, type PullUps } from "./programLabels";

/** The split choices a stored profile may hold. The split is derived from
 *  the lift days (Pgm5 Q1); the list only normalises a legacy value, such
 *  as "bro_split", before it is threaded inertly through the builder. */
export const VALID_SPLIT_CHOICES = [
  "auto",
  "full_body",
  "upper_lower",
  "ppl",
] as const;
export type SplitChoice = (typeof VALID_SPLIT_CHOICES)[number];

/** A lift plan's setup as the profile stores it. */
export interface SavedLiftPlan {
  primaryGoal: PrimaryGoal;
  nutritionPhase: Goal;
  experience: Experience;
  liftDays: number;
  sessionMinutes: number;
  preferredSplit: SplitChoice;
  equipment: Equipment;
  barbellAtHome: boolean;
  /** Lift4 (11): the pull-up bar answer the plan follows (`hasPullUpBar`). */
  pullUpBar: boolean;
  /** How many pull-ups they can do (H5); absent until they say. */
  pullUps?: PullUps;
  injuries: string[];
  runMode: NonNullable<UserProfile["runMode"]>;
  weeklyRunDays: number;
  raceDistance: RaceDistance;
  raceTargetDate: string;
  raceEventName?: string;
  /** Run26 (2): a trail race's climb in metres, which makes its plan a
   *  trail plan (`isTrailRace`). */
  raceClimbM?: number;
  /** A2: the goal finish time in seconds. */
  raceTargetTimeS?: number;
  /** Lift4 (10): lighter legs while the runs build, as the race was set up;
   *  absent for a race set up before the question, which reads as no. */
  raceLegTrim?: boolean;
  runVolume: ReturnType<typeof runTuningFromProfile>["volume"];
  runDifficulty: ReturnType<typeof runTuningFromProfile>["difficulty"];
}

export function savedLiftPlan(profile: UserProfile): SavedLiftPlan {
  return {
    primaryGoal: (profile.primaryGoal as PrimaryGoal) ?? "hypertrophy",
    nutritionPhase: getNutritionPhase(profile),
    experience: toExperience(profile.experience),
    liftDays: profile.weeklyWorkoutsTarget ?? 4,
    // Lift4 (5): how long a session is; the plan is fitted to it.
    sessionMinutes: sessionLengthOption(profile.liftTimeBudgetMinutes),
    preferredSplit: (VALID_SPLIT_CHOICES as readonly string[]).includes(
      profile.preferredSplit ?? ""
    )
      ? (profile.preferredSplit as SplitChoice)
      : "auto",
    equipment: (profile.equipment as Equipment) ?? "full_gym",
    // Lift4 (11): "what do you have?" beside a home gym's kit.
    barbellAtHome: profile.barbellAtHome === true,
    // The answer the plan follows: unanswered, an older home or minimal
    // plan has its pull-ups (`hasPullUpBar`).
    pullUpBar: hasPullUpBar(profile.equipment ?? "full_gym", profile.pullUpBar),
    ...(profile.pullUps !== undefined ? { pullUps: profile.pullUps } : {}),
    injuries: profile.injuries ?? [],
    runMode: profile.runMode ?? "freeform",
    weeklyRunDays: getWeeklyRunTarget(profile) || 2,
    raceDistance: (profile.raceGoal?.distance as RaceDistance) ?? "10k",
    raceTargetDate: profile.raceGoal?.targetDate ?? "",
    // Optional event name, carried through the rebuild so a lifting-only
    // edit (configurePlan) can never wipe it off the stored raceGoal.
    raceEventName: profile.raceGoal?.eventName,
    // The same for the rest of the race the run plan is built for: without
    // them a lifting save rebuilt a trail race's week as a road week, and
    // gave a race build week back the leg sets its trim had taken off
    // (engine audit, 30 November 2026, F1 and F2).
    ...(profile.raceGoal?.climbM !== undefined
      ? { raceClimbM: profile.raceGoal.climbM }
      : {}),
    ...(profile.raceGoal?.targetTimeS !== undefined
      ? { raceTargetTimeS: profile.raceGoal.targetTimeS }
      : {}),
    ...(profile.raceLegTrim !== undefined
      ? { raceLegTrim: profile.raceLegTrim }
      : {}),
    // Pgm6 knobs: missing means standard, the engine's own lazy default.
    runVolume: runTuningFromProfile(profile).volume,
    runDifficulty: runTuningFromProfile(profile).difficulty,
  };
}

/** What the lift plan editor lets a person change before a save. */
export type LiftPlanDraft = Pick<
  SavedLiftPlan,
  | "primaryGoal"
  | "experience"
  | "liftDays"
  | "sessionMinutes"
  | "equipment"
  | "barbellAtHome"
  | "pullUpBar"
  | "pullUps"
  | "injuries"
>;

/**
 * The builder's input for a save of someone's own plan: the draft over the
 * saved setup, the run plan threaded through from the saved values (D14:
 * lifting edits never disturb it), and the week kept.
 *
 * `rebuildLiftDays` builds the lift days again from the setup even when
 * their number has not changed, keeping each lift's weight where the new
 * day holds it (slice 4). Without it, a save that keeps the number of days
 * keeps the days, as Pgm5 (Q3) decided.
 */
export function liftPlanInput({
  profile,
  programState,
  saved,
  draft,
  recentLayoff,
  recentRuns,
  rebuildLiftDays = false,
  lastSets,
}: {
  profile: UserProfile;
  programState: ProgramState | null;
  saved: SavedLiftPlan;
  draft: LiftPlanDraft;
  recentLayoff: LayoffClass;
  recentRuns: readonly DatedRun[] | null;
  rebuildLiftDays?: boolean;
  /** The person's last session of each lift (`fetchLastSets`): a lift the
   *  save builds with no history starts from it (owner, 29 Nov 2026). */
  lastSets?: LastSetsMap;
}): PlanBuilderInput {
  // Free running has no run days, unless it holds a plan with no race date
  // (Run24 (3)), which buildPlan keeps through a lifting save.
  const effectiveRunDays =
    saved.runMode === "freeform" && !rollingGoalOf(programState, profile)
      ? 0
      : saved.weeklyRunDays;
  return {
    ...(lastSets ? { lastSets } : {}),
    // Blk2 / H2: the STANDING focus, never a block's; `buildPlan` pins
    // `programState.primaryGoal` from a carried block itself.
    primaryGoal: draft.primaryGoal,
    nutritionPhase: saved.nutritionPhase,
    experience: draft.experience,
    // A save of someone's own plan: the experience gate leaves its
    // exercises alone, and a level change keeps the week (Lift4).
    previousExperience: saved.experience,
    // D-LIFT-5: bodyweight-relative first loads on a rebuild.
    bodyweightKg: profile.weightKg,
    sex: profile.sex,
    age: profileAge(profile),
    liftDays: draft.liftDays,
    // Lift4 (5): a new plan is fitted to the session length; a changed one
    // re-fits the plan the person has, sets only.
    sessionMinutes: draft.sessionMinutes,
    previousSessionMinutes: saved.sessionMinutes,
    previousWeekSchedule: profile.weekSchedule,
    previousLimits: {
      injuries: saved.injuries,
      equipment: saved.equipment,
      barbellAtHome: saved.barbellAtHome,
      pullUpBar: saved.pullUpBar,
      pullUps: saved.pullUps,
    },
    // Pgm5 (Q1): the split is not chosen here; the stored value is threaded
    // inertly so the profile updates stay consistent.
    preferredSplit:
      saved.preferredSplit === "auto" ? "full_body" : saved.preferredSplit,
    runMode: saved.runMode,
    weeklyRunDays: effectiveRunDays,
    runTuning: { volume: saved.runVolume, difficulty: saved.runDifficulty },
    // Run17: the long-run ceiling is measured at the confirmed easy pace.
    runFitness: profile.runFitness ?? null,
    runningBaseline: profile.runningBaseline ?? null,
    runTimeLimits: profile.runTimeLimits ?? null,
    recentLayoff,
    recentRuns,
    newRunnerUntil: profileNewRunnerUntil(profile),
    cameThroughStarter: cameThroughStarter(profile),
    weekSchedule: profile.weekSchedule,
    ...(saved.runMode === "race_prep" && saved.raceTargetDate
      ? {
          raceGoal: {
            distance: saved.raceDistance,
            targetDate: saved.raceTargetDate,
            ...(saved.raceEventName ? { eventName: saved.raceEventName } : {}),
            ...(saved.raceClimbM ? { climbM: saved.raceClimbM } : {}),
            ...(saved.raceTargetTimeS
              ? { targetTimeS: saved.raceTargetTimeS }
              : {}),
          },
          ...(saved.raceLegTrim !== undefined
            ? { raceLegTrim: saved.raceLegTrim }
            : {}),
        }
      : {}),
    equipment: draft.equipment,
    barbellAtHome: draft.barbellAtHome,
    // Written only where the setup asks it, so a full gym never stores one.
    ...(takesPullUpBar(draft.equipment) ? { pullUpBar: draft.pullUpBar } : {}),
    pullUps: draft.pullUps,
    previousPullUps: saved.pullUps,
    injuries: draft.injuries,
    currentDate: localDateString(new Date()),
    existingState: programState ?? undefined,
    preserveHistory: true,
    ...(rebuildLiftDays ? { rebuildLiftDays: true } : {}),
  } as PlanBuilderInput;
}

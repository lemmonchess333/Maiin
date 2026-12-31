import type { RunTimeLimits } from "@/features/program/runTimeLimits";
import { parseBirthYear, profileAge } from "@/lib/age";
import { weekScheduleOnDays } from "@/lib/scheduleUtils";
import type { RunFitnessInput } from "./runPaces";
import { buildPlan } from "@/features/program/planBuilder";
import { newRunnerUntil } from "@/features/program/newRunner";
import { rollingGoalForRace } from "@/features/program/rollingPlan";
import type { Goal } from "@/features/program/programTypes";
import {
  HEALTH_CONSENT_STEP,
  RUN_PLAN_STEP,
  SPORT_STEP,
  type OnboardingDraft,
  type OnboardingActivity,
} from "./onboardingDraft";
import { resolveOnboardingRunMode } from "./onboardingRunMode";
import { MIN_RACE_RUN_DAYS } from "./raceGoalPlanner";
import {
  newRunnerRunDays,
  STARTER_MOST_RUNS_A_WEEK,
} from "@/features/program/starterPlan";
import { liftUnitForBodyWeight } from "./liftLoad";
import { sexFromAnswer } from "./sex";

/**
 * The review and the commit consume this SAME result. Every new plan comes
 * from the one generator (Lift4 (5)); the hand-written templates, the
 * once-a-week Bro Split among them, no longer start plans, and plans they
 * started stay as they are.
 */
export function buildOnboardingPlan(
  draft: Pick<
    OnboardingDraft,
    | "primaryGoal"
    | "daysPerWeek"
    | "equipment"
    | "gender"
    | "birthYearText"
    | "experience"
    | "runFrequency"
    | "runMode"
    | "weeklyRunDays"
    | "raceDistance"
    | "raceTargetDate"
    | "raceEventName"
    | "raceClimbM"
    | "rollingGoal"
    | "injuries"
    | "weightKg"
    | "sessionMinutes"
    | "barbellAtHome"
    | "pullUpBar"
    | "pullUps"
    | "smallPlates"
    | "raceLegTrim"
    | "trainingDays"
    | "weightDisplayUnit"
  >,
  nutritionPhase: Goal,
  currentDate: string,
  runningPreferences?: {
    runningBaseline?:
      import("@/features/program/runningBaseline").RunningBaseline | null;
    runTimeLimits?: RunTimeLimits | null;
    runFitness?: RunFitnessInput | null;
  }
) {
  const runMode = resolveOnboardingRunMode({
    runFrequency: draft.runFrequency,
    runMode: draft.runMode,
    hasRaceDate: Boolean(
      draft.raceTargetDate && draft.raceTargetDate >= currentDate
    ),
  });
  // Run24 (3): free running may hold a plan with no race date; someone who
  // does not run has none. Eng1 call 18: a race picked with no date (or
  // one already past) gets its distance's, until a date is set.
  const rollingGoal =
    runMode === "freeform" && draft.runFrequency !== "none"
      ? draft.runMode === "race_prep"
        ? rollingGoalForRace(draft.raceDistance)
        : (draft.rollingGoal ?? null)
      : null;
  // A race plan, and a plan with no race date, need at least two run days
  // a week (Pgm7 A7); the starter goal takes two or three (Run9).
  const chosenRunDays =
    runMode === "freeform" && !rollingGoal
      ? 0
      : runMode === "starter"
        ? Math.min(STARTER_MOST_RUNS_A_WEEK, Math.max(2, draft.weeklyRunDays))
        : Math.max(MIN_RACE_RUN_DAYS, draft.weeklyRunDays);
  // C3: someone new to running may pick as few days as their first plan
  // runs (`newRunnerRunDays`), and the days picked are then their run days.
  const weeklyRunDays =
    draft.trainingDays?.length &&
    newRunnerUntil(draft.runFrequency, currentDate)
      ? Math.min(
          chosenRunDays,
          Math.max(newRunnerRunDays(chosenRunDays), draft.trainingDays.length)
        )
      : chosenRunDays;
  // Eng1 call 2: the days that usually suit them, when they picked some;
  // "Lay it out for me" leaves the default week. Days that cannot hold the
  // week leave it too (setup asks for enough before it moves on).
  const onTheirDays =
    draft.trainingDays?.length && (draft.daysPerWeek > 0 || weeklyRunDays > 0)
      ? weekScheduleOnDays(draft.daysPerWeek, weeklyRunDays, draft.trainingDays)
      : null;
  return buildPlan({
    primaryGoal: draft.primaryGoal,
    nutritionPhase,
    experience: draft.experience,
    bodyweightKg: draft.weightKg,
    // Prefer not to say gives no sex: the first weights take the midpoint.
    sex: sexFromAnswer(draft.gender),
    age: profileAge(
      { birthYear: parseBirthYear(draft.birthYearText ?? "") },
      currentDate
    ),
    liftDays: draft.daysPerWeek,
    sessionMinutes: draft.sessionMinutes,
    barbellAtHome: draft.barbellAtHome,
    pullUpBar: draft.pullUpBar,
    pullUps: draft.pullUps,
    smallPlates: draft.smallPlates,
    // Lift18: the kit the loads round to, from the body-weight unit.
    loadUnit: liftUnitForBodyWeight(draft.weightDisplayUnit),
    // Eng1 call 4 (replacing Lift4 (10)'s yes for Support my running only):
    // leg work steps down through a race build for everyone with a race who
    // lifts; setup's switch is there to turn it off.
    ...(runMode === "race_prep" && draft.daysPerWeek > 0
      ? { raceLegTrim: draft.raceLegTrim ?? true }
      : {}),
    preferredSplit: "auto",
    runMode,
    rollingGoal,
    weeklyRunDays,
    runningBaseline: runningPreferences?.runningBaseline,
    runTimeLimits: runningPreferences?.runTimeLimits,
    runFitness: runningPreferences?.runFitness,
    // Run20 (5): someone new to running begins today, the day the server
    // stamps as `onboardingCompletedAt` for the plans made after this one.
    newRunnerUntil: newRunnerUntil(draft.runFrequency, currentDate),
    ...(runMode === "race_prep"
      ? {
          raceGoal: {
            distance: draft.raceDistance,
            targetDate: draft.raceTargetDate,
            // A race picked from the list keeps its name, as the run-plan
            // editor's does.
            ...(draft.raceEventName ? { eventName: draft.raceEventName } : {}),
            // Run26 (2): the race's climb, which makes a trail plan.
            // Whole metres, as the rules hold it.
            ...(draft.raceClimbM
              ? { climbM: Math.round(draft.raceClimbM) }
              : {}),
          },
        }
      : {}),
    equipment: draft.equipment,
    injuries: draft.injuries,
    currentDate,
    preserveHistory: false,
    ...(onTheirDays ? { weekSchedule: onTheirDays } : {}),
  });
}

/** Additive draft metadata: older drafts keep the week they already chose. */
export function onboardingActivity(
  draft: OnboardingDraft | null
): OnboardingActivity {
  if (draft?.trainingActivity) return draft.trainingActivity;
  if (draft?.daysPerWeek === 0) return "running";
  if (draft && draft.runFrequency !== "none") return "both";
  return "lifting";
}

/** Every stored step in the order setup reaches them, the longest flow's
 *  order with the retired preview (6) before the review. Step numbers are
 *  ids, not places: the sport (9) comes first, and the agreement to store
 *  health details (8) before the limitations (4) and About you (5). */
const SETUP_ORDER = [
  SPORT_STEP,
  0,
  1,
  3,
  RUN_PLAN_STEP,
  2,
  HEALTH_CONSENT_STEP,
  4,
  5,
  6,
  7,
];

/** Whether a draft saved on `saved` had got past `step`, where both are
 *  steps about the body or after them (5 onwards): the agreement is not
 *  past About you, though its number is higher. */
export function savedPastStep(saved: number, step: number): boolean {
  return SETUP_ORDER.indexOf(saved) > SETUP_ORDER.indexOf(step);
}

/** Stored IDs stay stable even when irrelevant lifting/running chapters are
 *  omitted. The sport is asked first (9, DS12 call 2), and Running first
 *  skips the inline lifting goal (formerly 0) and the lifting week (1). The agreement to
 *  store health details (8, Priv1 call 1) comes before the first body
 *  question: a lifter's limitations (4), or About you's numbers (5).
 *  `runPlan` is a race or an ongoing plan chosen on the running step (3): it
 *  has its own screen straight after (10). */
export function onboardingFlow(
  activity: OnboardingActivity,
  runPlan = false
): number[] {
  return [
    SPORT_STEP,
    ...(activity !== "running" ? [1] : []),
    ...(activity !== "lifting" ? [3] : []),
    ...(activity !== "lifting" && runPlan ? [RUN_PLAN_STEP] : []),
    ...(activity !== "running" ? [2] : []),
    HEALTH_CONSENT_STEP,
    ...(activity !== "running" ? [4] : []),
    5,
    7,
  ];
}

/** Where a draft saved on `saved` opens in `flow`: that step, or the last
 *  step of this flow before it when it is not in this flow (a lifting step
 *  saved before the sport became Running first), or the flow's first. */
export function resumeStepIn(flow: number[], saved: number): number {
  if (flow.includes(saved)) return saved;
  const at = SETUP_ORDER.indexOf(saved);
  const before = SETUP_ORDER.slice(0, Math.max(0, at)).filter((id) =>
    flow.includes(id)
  );
  return before.length ? before[before.length - 1] : flow[0];
}

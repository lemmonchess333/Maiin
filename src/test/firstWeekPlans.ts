/**
 * Plans as setup makes them, for the tests of Progress's first-week
 * picture: a profile and a plan built on a chosen day of this week by the
 * app's own builder, and the Monday rollover the picture moves it on with.
 *
 * Dates come from the clock, never a literal a window has to contain.
 */
import type { UserProfile } from "@/lib/auth";
import {
  addLocalDays,
  localDateString,
  localWeekKey,
  parseLocalDate,
} from "@/lib/dateHelpers";
import type { FirstWeekInput, RollToWeek } from "@/lib/firstWeekPicture";
import type { OnboardingDraft } from "@/lib/onboardingDraft";
import { buildOnboardingPlan } from "@/lib/onboardingPlan";
import { migrateProgramState } from "@/features/program/migrations";
import { normalizeProgramState } from "@/features/program/programTypes";
import { rollLiftWeeks, rollRunWeeks } from "@/features/program/weekRollover";

/** This week's Monday, "yyyy-MM-dd". */
export const THIS_MONDAY = localWeekKey(
  parseLocalDate(localDateString(new Date()))
);

/** A day of this week: 0 is Monday, 6 Sunday; 7 is next Monday. */
export const weekdayKey = (n: number) =>
  localDateString(addLocalDays(parseLocalDate(THIS_MONDAY), n));

const BASE: OnboardingDraft = {
  step: 7,
  primaryGoal: "general",
  daysPerWeek: 3,
  equipment: "full_gym",
  runFrequency: "none",
  runMode: "freeform",
  weeklyRunDays: 0,
  raceDistance: "10k",
  raceTargetDate: "",
  injuries: ["none"],
  gender: "male",
  ageRange: "25-34",
  heightCm: 178,
  weightKg: 80,
  heightUnit: "cm",
  weightUnit: "kg",
  trainingWhy: "",
  experience: "intermediate",
};

/** Three lifts, and three runs towards a goal with no race date. */
export const HYBRID: Partial<OnboardingDraft> = {
  trainingActivity: "both",
  runFrequency: "regular",
  runMode: "freeform",
  rollingGoal: "build_10k",
  weeklyRunDays: 3,
};

/** Runs when they like, and does not lift: no plan dates a session. */
export const FREE_RUNNER: Partial<OnboardingDraft> = {
  trainingActivity: "running",
  primaryGoal: "running",
  daysPerWeek: 0,
  runFrequency: "occasional",
  runMode: "freeform",
  weeklyRunDays: 2,
};

/** The account and plan setup makes on `today`, read that same day. */
export function setUpOn(
  today: string,
  answers: Partial<OnboardingDraft> = {}
): FirstWeekInput {
  const draft = { ...BASE, ...answers };
  const plan = buildOnboardingPlan(draft, "recomp", today);
  const began = { toMillis: () => parseLocalDate(today).getTime() };
  const profile = {
    uid: "first-week",
    onboardingComplete: true,
    createdAt: began,
    onboardingCompletedAt: began,
    ...plan.profileUpdates,
    experience: draft.experience,
    weightKg: draft.weightKg,
    runFrequency: draft.runFrequency,
  } as unknown as UserProfile;
  return {
    today,
    profile,
    programState: migrateProgramState(
      normalizeProgramState(plan.programState),
      today
    ),
  };
}

/** The Monday rollover as the app runs it: the runs' week, then the
 *  lifts'. */
export const roll: RollToWeek = (state, profile, weekKey) =>
  rollLiftWeeks(
    rollRunWeeks(state, profile, weekKey, "none").state,
    profile,
    weekKey
  ).state;

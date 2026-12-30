import type { ChoiceRadioOption } from "./ChoiceRadioGroup";
import type { PrimaryGoal } from "@/features/program/programTypes";
import type { OnboardingActivity } from "@/lib/onboardingDraft";
import { goalLabel } from "@/features/program/programLabels";
import { HEALTH_CONSENT_COPY } from "@/lib/healthConsent";
import {
  LIFT_KIT_QUESTION,
  LIFT_LIMITS_QUESTION,
} from "@/lib/liftingQuestions";

export const STEP_META = [
  [
    "What would you like to work towards?",
    "Choose the focus for your training plan.",
  ],
  ["How often?", "Choose how often you lift, and for how long."],
  [LIFT_KIT_QUESTION.title, LIFT_KIT_QUESTION.hint],
  [
    "How does running fit in?",
    "Follow a plan, train for a race, or just log runs.",
  ],
  [LIFT_LIMITS_QUESTION.title, LIFT_LIMITS_QUESTION.hint],
  [
    "Start with your numbers",
    "Your name, then what sets your food targets and starting weights.",
  ],
  ["Review your plan", "Check your answers before creating your plan."],
  ["Your plan", "Your first week, built from your answers."],
  [HEALTH_CONSENT_COPY.title, HEALTH_CONSENT_COPY.stored],
  // DS12 call 2: the sport, setup's first question.
  ["How do you train?", "You can change this any time."],
  // The plan chosen on the running step; a race says its own (`Your race`).
  ["Your running plan", "What you want from it, and where you start from."],
];
/* The goal pills retain descriptions for assistive technology. */
export const GOALS: ChoiceRadioOption<PrimaryGoal>[] = [
  {
    value: "hypertrophy",
    label: goalLabel("hypertrophy"),
    desc: "Higher reps, more volume",
  },
  {
    value: "strength",
    label: goalLabel("strength"),
    desc: "Heavier lifts, lower reps",
  },
  {
    value: "fat_loss",
    label: goalLabel("fat_loss"),
    desc: "Keeps muscle as you lose fat",
  },
  {
    value: "general",
    label: goalLabel("general"),
    desc: "Balanced training",
  },
  {
    value: "running",
    label: goalLabel("running"),
    desc: "Lifting that suits your runs",
  },
];

/* Setup's first question, both sports first as the flow leads with hybrid.
   "First" means the other can be added any time, which each line says, so
   Strength first promises no runs it does not plan. */
export const ACTIVITIES: ChoiceRadioOption<OnboardingActivity>[] = [
  {
    value: "both",
    label: "Run + strength",
    desc: "Lifts and runs in one week",
    art: { kind: "hybrid" },
  },
  {
    value: "running",
    label: "Running first",
    desc: "Runs only. Add lifting any time",
    art: { kind: "run", pose: "run-easy" },
  },
  {
    value: "lifting",
    label: "Strength first",
    desc: "Lifts only. Add runs any time",
    art: { kind: "exercise", id: "bench-press" },
  },
];

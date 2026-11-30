import noRace from "@/assets/plan/plan-no-race.webp";
import starter from "@/assets/plan/plan-starter.webp";
import race from "@/assets/plan/plan-race.webp";
import fiveK from "@/assets/plan/plan-5k.webp";
import tenK from "@/assets/plan/plan-10k.webp";
import half from "@/assets/plan/plan-half.webp";
import marathon from "@/assets/plan/plan-marathon.webp";
import buildMuscle from "@/assets/plan/lift-build-muscle.webp";
import getStronger from "@/assets/plan/lift-get-stronger.webp";
import loseFat from "@/assets/plan/lift-lose-fat.webp";
import generalFitness from "@/assets/plan/lift-general-fitness.webp";
import supportRunning from "@/assets/plan/lift-support-running.webp";
import sportLifting from "@/assets/plan/sport-lifting.webp";
import sportRunning from "@/assets/plan/sport-running.webp";
import sportBoth from "@/assets/plan/sport-both.webp";
import type {
  PrimaryGoal,
  RoadRaceDistance,
} from "@/features/program/programTypes";
import type { OnboardingActivity } from "@/lib/onboardingDraft";

/**
 * The photographs on Run plan's goal and distance cards (DESIGN_GUIDE §14m
 * rule 26), cut small for a card (640 x 356). Where each comes from is
 * in `src/assets/plan/README.md` and its manifest. "Training for a race"
 * shows the race's own place when the goal is bound to one; this is its
 * picture otherwise.
 */
export const PLAN_GOAL_PHOTOS = {
  freeform: noRace,
  starter,
  race_prep: race,
  // Run24 (3): a plan with no race date, built towards 5K and 10K.
  rolling: tenK,
} as const;

/** The road races' photographs; the ultras have none yet (Run26 (2)). */
export const PLAN_DISTANCE_PHOTOS: Record<RoadRaceDistance, string> = {
  "5k": fiveK,
  "10k": tenK,
  half,
  marathon,
};

/** The training goal's photographs: setup's first question and Lift plan's
 *  Training focus (owner, 30 November 2026), cut as the run cards are. */
export const GOAL_PHOTOS: Record<PrimaryGoal, string> = {
  hypertrophy: buildMuscle,
  strength: getStronger,
  fat_loss: loseFat,
  general: generalFitness,
  running: supportRunning,
};

/** Setup's Lifting, Running or Both, each a photograph (owner, 30 November
 *  2026). */
export const ACTIVITY_PHOTOS: Record<OnboardingActivity, string> = {
  lifting: sportLifting,
  running: sportRunning,
  both: sportBoth,
};

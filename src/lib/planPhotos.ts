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
  Equipment,
  PrimaryGoal,
  RaceDistance,
  RoadRaceDistance,
} from "@/features/program/programTypes";
import type { RollingGoal } from "@/features/program/rollingPlan";
import type { OnboardingActivity } from "@/lib/onboardingDraft";
import type { RunLevel } from "@/lib/sportChange";

/**
 * Centralized editorial photography registry across Setup, Plan Reveal,
 * Home session covers, and Train plan headers.
 *
 * Swapping any photograph later is a single import change in this file
 * (plus updating `focus` if the new crop frames its subject higher/lower).
 * Only `import type` references cross into feature modules so signed-out
 * and eager chunks stay lightweight (`eagerGraph.test.ts`).
 */
export interface CoverPhoto {
  src: string;
  /** CSS `object-position` keeping faces/barbells clear of the bottom scrim. */
  focus?: string;
}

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

/** The road races' photographs; ultras fall back to `PLAN_GOAL_PHOTOS.race_prep`. */
export const PLAN_DISTANCE_PHOTOS: Record<RoadRaceDistance, string> = {
  "5k": fiveK,
  "10k": tenK,
  half,
  marathon,
};

/** Rolling non-race run goals (Keep fit, Build to 5K, Faster 5K, Build to 10K). */
export const ROLLING_GOAL_PHOTOS: Record<RollingGoal, string> = {
  keep_fit: noRace,
  build_5k: fiveK,
  faster_5k: fiveK,
  build_10k: tenK,
};

export const ROLLING_GOAL_PHOTO_FOCUS: Partial<Record<RollingGoal, string>> = {
  keep_fit: "50% 30%",
  build_5k: "50% 28%",
  faster_5k: "50% 28%",
  build_10k: "50% 28%",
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

/** Where a goal's photograph keeps its subject on a card that cuts it
 *  further (CSS object-position): Support my running is the odd card out
 *  of five, a band the whole row wide, so its jumper's head is near the
 *  top. */
export const GOAL_PHOTO_FOCUS: Partial<Record<PrimaryGoal, string>> = {
  hypertrophy: "50% 22%",
  strength: "50% 24%",
  fat_loss: "50% 30%",
  general: "50% 32%",
  running: "50% 8%",
};

/** Setup's Lifting, Running or Both, each a photograph (owner, 30 November
 *  2026). */
export const ACTIVITY_PHOTOS: Record<OnboardingActivity, string> = {
  lifting: sportLifting,
  running: sportRunning,
  both: sportBoth,
};

/** As `GOAL_PHOTO_FOCUS`, for setup's first question's wide cards (DS12),
 *  each a 100 px band the row wide (about 3.6:1): Strength first keeps the
 *  plate and the lifter's eyes above her name, Running first keeps the
 *  runner's head and shoulders, and Run + strength keeps the face. */
export const ACTIVITY_PHOTO_FOCUS: Record<OnboardingActivity, string> = {
  lifting: "50% 55%",
  running: "50% 18%",
  both: "50% 25%",
};

/** Mid-setup Equipment access (`LiftKitQuestion`): Full gym, Home gym,
 *  Minimal, and No equipment. Swap individual imports here as custom
 *  equipment shots are added. */
export const EQUIPMENT_PHOTOS: Record<Equipment, string> = {
  full_gym: getStronger,
  home_gym: buildMuscle,
  minimal: loseFat,
  no_equipment: generalFitness,
};

export const EQUIPMENT_PHOTO_FOCUS: Partial<Record<Equipment, string>> = {
  full_gym: "50% 24%",
  home_gym: "50% 22%",
  minimal: "50% 30%",
  no_equipment: "50% 35%",
};

/** Mid-setup Running level (`RunLevelQuestion`): New to running,
 *  Occasional runner, and Regular runner. */
export const RUN_LEVEL_PHOTOS: Record<RunLevel, string> = {
  new: starter,
  occasional: noRace,
  regular: sportRunning,
};

export const RUN_LEVEL_PHOTO_FOCUS: Partial<Record<RunLevel, string>> = {
  new: "50% 28%",
  occasional: "50% 30%",
  regular: "50% 25%",
};

function isRoadRaceDistance(
  d: RaceDistance | string | null | undefined
): d is RoadRaceDistance {
  return d === "5k" || d === "10k" || d === "half" || d === "marathon";
}

/** Resolves a race's photograph from its road distance or readable label,
 *  falling back to the general race-prep photograph for ultras. */
export function resolveRaceDistancePhoto(
  distanceOrLabel?: RaceDistance | string | null
): CoverPhoto {
  if (isRoadRaceDistance(distanceOrLabel)) {
    return { src: PLAN_DISTANCE_PHOTOS[distanceOrLabel], focus: "50% 28%" };
  }
  const norm = (distanceOrLabel ?? "").trim().toLowerCase();
  if (norm === "5k") return { src: fiveK, focus: "50% 28%" };
  if (norm === "10k") return { src: tenK, focus: "50% 28%" };
  if (norm.includes("half")) return { src: half, focus: "50% 28%" };
  if (norm === "marathon" || norm === "full marathon") {
    return { src: marathon, focus: "50% 28%" };
  }
  return { src: race, focus: "50% 28%" };
}

/** Cover photo for a lifting session or lifting plan header. */
export function resolveLiftCoverPhoto(
  goal?: PrimaryGoal | null
): CoverPhoto {
  const key: PrimaryGoal = goal && goal in GOAL_PHOTOS ? goal : "general";
  return {
    src: GOAL_PHOTOS[key],
    focus: GOAL_PHOTO_FOCUS[key] ?? "50% 25%",
  };
}

/** Cover photo for a running session or running plan header. Prefers a
 *  bound race Space's real city image when present. */
export function resolveRunCoverPhoto(opts: {
  raceSpacePhoto?: string | null;
  runMode?: string | null;
  raceDistance?: RaceDistance | string | null;
  rollingGoal?: RollingGoal | null;
  starterActive?: boolean;
}): CoverPhoto {
  if (opts.raceSpacePhoto) {
    return { src: opts.raceSpacePhoto, focus: "center" };
  }
  if (opts.runMode === "race_prep") {
    return resolveRaceDistancePhoto(opts.raceDistance);
  }
  if (opts.starterActive || opts.runMode === "starter") {
    return { src: starter, focus: "50% 28%" };
  }
  if (opts.rollingGoal && opts.rollingGoal in ROLLING_GOAL_PHOTOS) {
    return {
      src: ROLLING_GOAL_PHOTOS[opts.rollingGoal],
      focus: ROLLING_GOAL_PHOTO_FOCUS[opts.rollingGoal] ?? "50% 28%",
    };
  }
  return { src: noRace, focus: "50% 30%" };
}

/** Cover photo for Setup's final Plan Reveal step (`Onboarding` step 7). */
export function resolvePlanRevealCover(opts: {
  activity: OnboardingActivity;
  primaryGoal: PrimaryGoal;
  runMode: string;
  rollingGoal?: RollingGoal | null;
  raceDistance?: RaceDistance | null;
  raceSpacePhoto?: string | null;
}): CoverPhoto {
  if (opts.raceSpacePhoto) {
    return { src: opts.raceSpacePhoto, focus: "center" };
  }
  if (opts.runMode === "race_prep") {
    return resolveRaceDistancePhoto(opts.raceDistance);
  }
  if (opts.activity === "running") {
    return resolveRunCoverPhoto({
      runMode: opts.runMode,
      rollingGoal: opts.rollingGoal,
    });
  }
  return resolveLiftCoverPhoto(opts.primaryGoal);
}

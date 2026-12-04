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
import keepFit from "@/assets/plan/goal-keep-fit.webp";
import fasterFiveK from "@/assets/plan/goal-faster-5k.webp";
import kitFullGym from "@/assets/plan/kit-full-gym.webp";
import kitHomeGym from "@/assets/plan/kit-home-gym.webp";
import kitMinimal from "@/assets/plan/kit-minimal.webp";
import kitNoEquipment from "@/assets/plan/kit-no-equipment.webp";
import runLevelNew from "@/assets/plan/run-level-new.webp";
import runLevelOccasional from "@/assets/plan/run-level-occasional.webp";
import runLevelRegular from "@/assets/plan/run-level-regular.webp";
import noRaceCover from "@/assets/plan/plan-no-race-cover.webp";
import starterCover from "@/assets/plan/plan-starter-cover.webp";
import raceCover from "@/assets/plan/plan-race-cover.webp";
import fiveKCover from "@/assets/plan/plan-5k-cover.webp";
import tenKCover from "@/assets/plan/plan-10k-cover.webp";
import halfCover from "@/assets/plan/plan-half-cover.webp";
import marathonCover from "@/assets/plan/plan-marathon-cover.webp";
import keepFitCover from "@/assets/plan/goal-keep-fit-cover.webp";
import fasterFiveKCover from "@/assets/plan/goal-faster-5k-cover.webp";
import buildMuscleCover from "@/assets/plan/lift-build-muscle-cover.webp";
import getStrongerCover from "@/assets/plan/lift-get-stronger-cover.webp";
import loseFatCover from "@/assets/plan/lift-lose-fat-cover.webp";
import generalFitnessCover from "@/assets/plan/lift-general-fitness-cover.webp";
import supportRunningCover from "@/assets/plan/lift-support-running-cover.webp";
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

/*
 * Two cuts of each photograph. A choice card is about 176 pt wide, so its
 * photograph is cut small (640 x 356). A cover (Home's session hero, Train's
 * session card and plan bands, setup's plan reveal) is the screen's full
 * width, about 1,100 device pixels on a phone, so the resolvers below
 * return a 1200 x 667 cut of the same 1.8:1 band, and every focus here holds
 * for both cuts.
 */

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
  keep_fit: keepFit,
  build_5k: fiveK,
  faster_5k: fasterFiveK,
  build_10k: tenK,
};

/** Where each goal's runner sits once a band cuts the photograph further
 *  (Train's plan band is about 3.7:1): Keep fit's and Faster 5K's runners
 *  fill the band's height, so their heads are near its top. */
export const ROLLING_GOAL_PHOTO_FOCUS: Partial<Record<RollingGoal, string>> = {
  keep_fit: "50% 5%",
  build_5k: "50% 28%",
  faster_5k: "50% 5%",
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

/** Setup's Equipment access (`LiftKitQuestion`), a photograph of each kit:
 *  a cable row in a gym, a dumbbell row on a bench at home, light
 *  dumbbells in a living room, and a push-up outdoors. */
export const EQUIPMENT_PHOTOS: Record<Equipment, string> = {
  full_gym: kitFullGym,
  home_gym: kitHomeGym,
  minimal: kitMinimal,
  no_equipment: kitNoEquipment,
};

/** Each kit photograph's focus once larger text puts the cards one to a
 *  row and the band cuts it to about 2.6:1: the face and what is lifted
 *  stay in. */
export const EQUIPMENT_PHOTO_FOCUS: Partial<Record<Equipment, string>> = {
  full_gym: "50% 20%",
  home_gym: "50% 15%",
  minimal: "50% 20%",
  no_equipment: "50% 10%",
};

/** Setup's Running level (`RunLevelQuestion`): an easy park run, a steady
 *  city run and a stride along a ridge. */
export const RUN_LEVEL_PHOTOS: Record<RunLevel, string> = {
  new: runLevelNew,
  occasional: runLevelOccasional,
  regular: runLevelRegular,
};

/** Regular runner is the odd third card, a band the row wide (about
 *  2.6:1), which can hold her stride only from the middle: her hair and
 *  her trailing shoe each lose a little. */
export const RUN_LEVEL_PHOTO_FOCUS: Partial<Record<RunLevel, string>> = {
  new: "50% 25%",
  occasional: "50% 15%",
  regular: "50% 50%",
};

/** The covers' cuts of `PLAN_GOAL_PHOTOS` (a plan with no race date takes
 *  its goal's, `ROLLING_GOAL_COVERS`). */
export const PLAN_GOAL_COVERS = {
  freeform: noRaceCover,
  starter: starterCover,
  race_prep: raceCover,
} as const;

/** The covers' cuts of `PLAN_DISTANCE_PHOTOS`. */
export const PLAN_DISTANCE_COVERS: Record<RoadRaceDistance, string> = {
  "5k": fiveKCover,
  "10k": tenKCover,
  half: halfCover,
  marathon: marathonCover,
};

/** The covers' cuts of `ROLLING_GOAL_PHOTOS`. */
export const ROLLING_GOAL_COVERS: Record<RollingGoal, string> = {
  keep_fit: keepFitCover,
  build_5k: fiveKCover,
  faster_5k: fasterFiveKCover,
  build_10k: tenKCover,
};

/** The covers' cuts of `GOAL_PHOTOS`. */
export const GOAL_COVERS: Record<PrimaryGoal, string> = {
  hypertrophy: buildMuscleCover,
  strength: getStrongerCover,
  fat_loss: loseFatCover,
  general: generalFitnessCover,
  running: supportRunningCover,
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
    return { src: PLAN_DISTANCE_COVERS[distanceOrLabel], focus: "50% 28%" };
  }
  const norm = (distanceOrLabel ?? "").trim().toLowerCase();
  if (norm === "5k") return { src: fiveKCover, focus: "50% 28%" };
  if (norm === "10k") return { src: tenKCover, focus: "50% 28%" };
  if (norm.includes("half")) return { src: halfCover, focus: "50% 28%" };
  if (norm === "marathon" || norm === "full marathon") {
    return { src: marathonCover, focus: "50% 28%" };
  }
  return { src: PLAN_GOAL_COVERS.race_prep, focus: "50% 28%" };
}

/** Cover photo for a lifting session or lifting plan header. */
export function resolveLiftCoverPhoto(goal?: PrimaryGoal | null): CoverPhoto {
  const key: PrimaryGoal = goal && goal in GOAL_COVERS ? goal : "general";
  return {
    src: GOAL_COVERS[key],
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
    return { src: PLAN_GOAL_COVERS.starter, focus: "50% 28%" };
  }
  if (opts.rollingGoal && opts.rollingGoal in ROLLING_GOAL_COVERS) {
    return {
      src: ROLLING_GOAL_COVERS[opts.rollingGoal],
      focus: ROLLING_GOAL_PHOTO_FOCUS[opts.rollingGoal] ?? "50% 28%",
    };
  }
  return { src: PLAN_GOAL_COVERS.freeform, focus: "50% 30%" };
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

import noRace from "@/assets/plan/plan-no-race.webp";
import starter from "@/assets/plan/plan-starter.webp";
import race from "@/assets/plan/plan-race.webp";
import fiveK from "@/assets/plan/plan-5k.webp";
import tenK from "@/assets/plan/plan-10k.webp";
import half from "@/assets/plan/plan-half.webp";
import marathon from "@/assets/plan/plan-marathon.webp";
import keepFit from "@/assets/plan/goal-keep-fit.webp";
import fasterFiveK from "@/assets/plan/goal-faster-5k.webp";
import noRaceCover from "@/assets/plan/plan-no-race-cover.webp";
import starterCover from "@/assets/plan/plan-starter-cover.webp";
import raceCover from "@/assets/plan/plan-race-cover.webp";
import fiveKCover from "@/assets/plan/plan-5k-cover.webp";
import tenKCover from "@/assets/plan/plan-10k-cover.webp";
import halfCover from "@/assets/plan/plan-half-cover.webp";
import marathonCover from "@/assets/plan/plan-marathon-cover.webp";
import keepFitCover from "@/assets/plan/goal-keep-fit-cover.webp";
import fasterFiveKCover from "@/assets/plan/goal-faster-5k-cover.webp";
import liftCover from "@/assets/plan/lift-get-stronger-cover.webp";
import type {
  PrimaryGoal,
  RaceDistance,
  RoadRaceDistance,
} from "@/features/program/programTypes";
import type { RollingGoal } from "@/features/program/rollingPlan";
import type { OnboardingActivity } from "@/lib/onboardingDraft";

/**
 * Centralized editorial photography registry across Run plan cards,
 * Plan Reveal, and Run plan banners.
 *
 * Onboarding's sport, goal, kit, and running-experience choice cards use
 * Tropos's drawn `ChoiceArt` rather than stock photography; this module
 * owns only the curated editorial race/run cards and full-width covers.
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
 * photograph is cut small (640 x 356). A cover (Train's run plan bands,
 * setup's plan reveal) is the screen's full width, about 1,100 device
 * pixels on a phone, so the resolvers below return a 1200 x 667 cut of
 * the same 1.8:1 band, and every focus here holds for both cuts.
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

/** Single cohesive dark-lit barbell editorial cover for lifting plan reveals. */
export const LIFT_COVER = liftCover;
export const LIFT_COVER_FOCUS = "50% 24%";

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

/** Cover photo for a lifting plan reveal header. */
export function resolveLiftCoverPhoto(_goal?: PrimaryGoal | null): CoverPhoto {
  return {
    src: LIFT_COVER,
    focus: LIFT_COVER_FOCUS,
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

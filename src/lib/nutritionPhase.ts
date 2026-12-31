import type { Goal } from "./types";

/** The phase values that drive nutrition (calorie offset + macro split). */
const VALID_PHASES: readonly Goal[] = ["cut", "lean bulk", "recomp"];

/** Minimal structural shape — accepts any profile-like object so callers don't
 *  couple to the full `UserProfile` import. */
interface ProfileWithProgram {
  program?: { goal?: string | null } | null;
}

/**
 * The SINGLE sanctioned reader of the user's nutrition phase.
 *
 * The phase lives on `profile.program.goal` and nowhere else. The lifting
 * plan held a copy until 31 December 2026, and the two kept coming apart: an
 * editor wrote the plan's while every macro/calorie consumer read the
 * profile's (`e1b0296`), three savers never copied it, and a reset wrote the
 * plan's old one back over the profile. Before this accessor, ~10 sites inlined `profile?.program?.goal` with *inconsistent*
 * fallbacks (`?? "recomp"`, `?? ""`, `as Goal`, `as FitnessGoal`) — so the
 * canonical field, the default, and the enum-narrowing lived in 10 places that
 * could each drift.
 *
 * Every calorie/macro/phase consumer MUST read the phase through here. The
 * "recomp" default (maintain — 0 kcal offset) matches the dominant convention
 * and is equivalent to the old `?? ""` branch (`GOAL_CALORIE_OFFSET.recomp === 0`).
 */
export function getNutritionPhase(
  profile: ProfileWithProgram | null | undefined
): Goal {
  const g = profile?.program?.goal;
  return typeof g === "string" &&
    (VALID_PHASES as readonly string[]).includes(g)
    ? (g as Goal)
    : "recomp";
}

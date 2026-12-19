"use strict";

/**
 * The smallest plan setup sends that `completeOnboarding`'s plan gate
 * (lib/validatePlanPayload.js) takes: a week of rest days, no runs, and
 * the two schema versions. Every setup carries a week schedule since v7,
 * and since Compat1 (19 December 2026) the callable refuses one without.
 *
 * `profileData` is setup's own answers: the body, the year of birth and
 * the activity level the callable requires, with the schedule's version.
 * Spread a test's own fields over it.
 */
function setupPlan() {
  return {
    weekSchedule: Array.from({ length: 7 }, (_, day) => ({
      day,
      type: "rest",
    })),
    programState: { programSchemaVersion: 1, runDays: [] },
  };
}

function setupProfile(overrides = {}) {
  return {
    weightKg: 70,
    heightCm: 175,
    birthYear: 1990,
    activityLevel: "moderate",
    weekScheduleVersion: 1,
    ...overrides,
  };
}

module.exports = { setupPlan, setupProfile };

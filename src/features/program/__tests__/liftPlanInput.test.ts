/**
 * A lifting save carries the race the run plan is built for as it is
 * stored: a trail race's climb, its goal time and the leg-trim answer.
 * Without them a lift-plan save in a race block rebuilt a trail race's week
 * as a road week, and gave a build week back the leg sets its trim had
 * taken off (engine audit, 30 November 2026, its plan-change findings F1
 * and F2, in docs/training-engine-2026-11).
 */
import { describe, it, expect } from "vitest";
import { buildPlan, type PlanBuilderInput } from "../planBuilder";
import { liftPlanInput, savedLiftPlan } from "../liftPlanInput";
import { loadsTheLegs } from "../easierToday";
import { generateRacePlanV2 } from "../runScheduler";
import type { UserProfile } from "@/lib/auth";

const day = "2026-04-15"; // a Wednesday

function setUp(race: NonNullable<PlanBuilderInput["raceGoal"]>) {
  const input: PlanBuilderInput = {
    primaryGoal: "general",
    nutritionPhase: "recomp",
    experience: "intermediate",
    liftDays: 3,
    preferredSplit: "full_body",
    runMode: "race_prep",
    weeklyRunDays: 4,
    equipment: "full_gym",
    injuries: [],
    bodyweightKg: 80,
    sex: "male",
    raceGoal: race,
    raceLegTrim: true,
    currentDate: day,
  };
  // Made eight weeks before, and carried to the day as the weekly rollover
  // carries it: this week's runs, the block's place, the lift week.
  const first = buildPlan({ ...input, currentDate: "2026-02-18" });
  const runPlan = first.programState.runPlan!;
  const week = generateRacePlanV2({
    weekSchedule: first.weekSchedule,
    raceGoal: race,
    currentDate: day,
    weekStart: "2026-04-13",
    weeklyRunDays: 4,
    recentLayoff: "none",
    planTotalWeeks: runPlan.totalWeeks,
    blockInputs: runPlan.blockInputs,
  });
  const made = buildPlan({
    ...input,
    preserveHistory: true,
    existingState: {
      ...first.programState,
      runDays: week.weeks[0],
      runPlan: {
        ...runPlan,
        currentWeek: runPlan.totalWeeks! - week.totalWeeks,
      },
      liftWeekKey: "2026-04-13",
    },
  });
  const profile = {
    uid: "u",
    weightKg: 80,
    sex: "male",
    ...made.profileUpdates,
    raceGoal: race,
    raceLegTrim: true,
  } as unknown as UserProfile;
  return { made, profile };
}

/** A lift-plan save with nothing changed, on the day the plan was made. */
function saveUnchanged(
  profile: UserProfile,
  programState: ReturnType<typeof buildPlan>["programState"]
) {
  const saved = savedLiftPlan(profile);
  const input = liftPlanInput({
    profile,
    programState,
    saved,
    draft: saved,
    recentLayoff: "none",
    recentRuns: null,
  });
  return { input, built: buildPlan({ ...input, currentDate: day }) };
}

const runWeek = (state: ReturnType<typeof buildPlan>["programState"]) =>
  (state.runDays ?? []).map((run) => `${run.date}:${run.templateId}`);
const legSets = (state: ReturnType<typeof buildPlan>["programState"]) =>
  state.workouts
    .flatMap((d) => d.exercises)
    .filter((e) => loadsTheLegs(e))
    .reduce((n, e) => n + e.sets, 0);

describe("a lifting save keeps the race the run plan is built for", () => {
  it("a trail race's climb and goal time, and its week", () => {
    const race = {
      distance: "50k" as const,
      targetDate: "2026-08-09",
      climbM: 2000,
      targetTimeS: 6 * 3600,
    };
    const { made, profile } = setUp(race);
    const { input, built } = saveUnchanged(profile, made.programState);
    expect(input.raceGoal).toMatchObject({ climbM: 2000, targetTimeS: 21600 });
    expect(built.programState.runPlan?.raceGoal?.climbM).toBe(2000);
    expect(runWeek(built.programState)).toEqual(runWeek(made.programState));
  });

  it("the leg trim of a race build week", () => {
    const race = { distance: "marathon" as const, targetDate: "2026-06-28" };
    const { made, profile } = setUp(race);
    // The trim is on this week: without it the legs hold more sets.
    const untrimmed = buildPlan({
      ...saveUnchanged(profile, made.programState).input,
      raceLegTrim: false,
      currentDate: day,
    });
    expect(made.programState.raceWeek).toBe("build");
    expect(legSets(untrimmed.programState)).toBeGreaterThan(
      legSets(made.programState)
    );
    const { input, built } = saveUnchanged(profile, made.programState);
    expect(input.raceLegTrim).toBe(true);
    expect(legSets(built.programState)).toBe(legSets(made.programState));
  });

  it("a race set up before the trim question stays untrimmed", () => {
    const race = { distance: "half" as const, targetDate: "2026-06-07" };
    const { made, profile } = setUp(race);
    const { raceLegTrim: _asked, ...before } = profile;
    const { input } = saveUnchanged(before as UserProfile, made.programState);
    expect(input.raceLegTrim).toBeUndefined();
  });
});

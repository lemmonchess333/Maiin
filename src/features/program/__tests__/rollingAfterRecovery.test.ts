/**
 * Eng3 call 3 (L1): a goal with no race date chosen during a race's
 * recovery waits for it. The recovery weeks finish as planned and the goal
 * starts the Monday after, at its own opening.
 */
import { describe, expect, it } from "vitest";
import { generateSchedule } from "@/lib/scheduleUtils";
import type { UserProfile } from "@/lib/auth";
import { isInRecoveryOn } from "@/lib/runPlanResolver";
import { buildPlan, type PlanBuilderInput } from "../planBuilder";
import { scheduleRecoveryWeekV2 } from "../runScheduler";
import { nextRunWeek } from "../weekRollover";
import type { ProgramState } from "../programTypes";
import {
  recoveryHoldsWeek,
  rollingStartAfterRecovery,
  rollingStartLine,
} from "../rollingAfterRecovery";
import { rollingWeeksAhead } from "../rollingWeeksAhead";
import { runHeaderLine } from "@/lib/runHeaderLine";

/** Sunday 6 September 2026: a marathon, four weeks of recovery. */
const RACE = { distance: "marathon", targetDate: "2026-09-06" };
const RECOVERY_ENDS = "2026-10-04";
/** Tuesday of the second week after it. */
const TODAY = "2026-09-15";
const SCHEDULE = generateSchedule(0, 4);

const recoveryWeek = (weekStart: string) =>
  scheduleRecoveryWeekV2({ weekSchedule: SCHEDULE, weekStart, race: RACE });

const recovering: ProgramState = {
  workouts: [],
  runDays: recoveryWeek("2026-09-14"),
  runPlan: {
    mode: "race_prep",
    raceGoal: RACE,
    currentWeek: 16,
    totalWeeks: 16,
    phase: "recovery",
    recoveryEndDate: RECOVERY_ENDS,
    completedRaces: ["race-day"],
  },
} as unknown as ProgramState;

const profile = {
  uid: "u",
  runMode: "freeform",
  weeklyRunDaysTarget: 4,
  weekSchedule: SCHEDULE,
} as UserProfile;

function makeInput(over: Partial<PlanBuilderInput> = {}): PlanBuilderInput {
  return {
    primaryGoal: "general",
    nutritionPhase: "recomp",
    experience: "intermediate",
    liftDays: 0,
    preferredSplit: "full_body",
    runMode: "freeform",
    weeklyRunDays: 4,
    equipment: "full_gym",
    injuries: [],
    weekSchedule: SCHEDULE,
    currentDate: TODAY,
    ...over,
  };
}

const chosen = () =>
  buildPlan(
    makeInput({
      rollingGoal: "build_10k",
      existingState: recovering,
      preserveHistory: true,
    })
  );

describe("a goal with no race date chosen during a race's recovery (Eng3 call 3)", () => {
  it("starts the Monday after the recovery ends", () => {
    expect(rollingStartAfterRecovery(RECOVERY_ENDS)).toBe("2026-10-05");
    // A recovery that ends on a Monday: that Monday.
    expect(rollingStartAfterRecovery("2026-10-05")).toBe("2026-10-05");
  });

  it("keeps the recovery's runs and its window, with the goal waiting at its opening", () => {
    const { programState, profileUpdates } = chosen();
    expect(programState.runDays).toEqual(recovering.runDays);
    expect(programState.runPlan).toMatchObject({
      mode: "rolling",
      rollingGoal: "build_10k",
      currentWeek: 0,
      rollingWeekKey: "2026-09-14",
      phase: "recovery",
      recoveryEndDate: RECOVERY_ENDS,
      recoveryRace: RACE,
    });
    // Never the race goal of a plan with no race date.
    expect(programState.runPlan?.raceGoal).toBeUndefined();
    expect(isInRecoveryOn(programState.runPlan, TODAY)).toBe(true);
    expect(profileUpdates.runMode).toBe("freeform");
  });

  it("rolls on through the recovery's weeks, then starts the goal at its opening", () => {
    let state = chosen().programState;
    const weeks: { weekStart: string; week?: number; recovery: boolean }[] = [];
    for (const weekStart of [
      "2026-09-21",
      "2026-09-28",
      "2026-10-05",
      "2026-10-12",
    ]) {
      const moved = nextRunWeek(
        state,
        { weekStart, date: weekStart },
        profile,
        "none"
      );
      state = { ...state, runDays: moved.runDays, runPlan: moved.runPlan };
      const recovery = recoveryHoldsWeek(moved.runPlan, weekStart);
      if (recovery) expect(moved.runDays).toEqual(recoveryWeek(weekStart));
      weeks.push({
        weekStart,
        week: recovery ? undefined : moved.runPlan?.currentWeek,
        recovery,
      });
    }
    expect(weeks).toEqual([
      { weekStart: "2026-09-21", week: undefined, recovery: true },
      { weekStart: "2026-09-28", week: undefined, recovery: true },
      { weekStart: "2026-10-05", week: 0, recovery: false },
      { weekStart: "2026-10-12", week: 1, recovery: false },
    ]);
    // Begun: the recovery is behind it.
    expect(state.runPlan).toMatchObject({
      mode: "rolling",
      rollingGoal: "build_10k",
    });
    expect(state.runPlan?.phase).toBeUndefined();
    expect(state.runPlan?.recoveryRace).toBeUndefined();
  });

  it("is kept waiting by a save that says nothing of running", () => {
    const waiting = chosen().programState;
    const kept = buildPlan(
      makeInput({
        rollingGoal: "build_10k",
        existingState: waiting,
        preserveHistory: true,
        currentDate: "2026-09-17",
      })
    );
    expect(kept.programState.runDays).toEqual(waiting.runDays);
    expect(kept.programState.runPlan).toEqual(waiting.runPlan);
  });

  it("leaves a goal chosen after the recovery to start at once, as before", () => {
    const after = buildPlan(
      makeInput({
        rollingGoal: "build_10k",
        existingState: recovering,
        preserveHistory: true,
        currentDate: "2026-10-06",
      })
    );
    expect(after.programState.runPlan?.phase).toBeUndefined();
    expect(after.programState.runPlan?.rollingWeekKey).toBe("2026-10-05");
  });
});

describe("what a goal waiting on a recovery says (Eng3 call 3)", () => {
  it("says on Run plan when it starts, during the recovery only", () => {
    expect(rollingStartLine("build_10k", recovering.runPlan, TODAY)).toBe(
      "Build to 10K starts on Monday 5 October, after your recovery."
    );
    const waiting = chosen().programState.runPlan;
    expect(rollingStartLine("keep_fit", waiting, TODAY)).toBe(
      "Keep fit starts on Monday 5 October, after your recovery."
    );
    // The days after it ends, before the Monday: still waiting.
    expect(rollingStartLine("build_10k", waiting, "2026-10-04")).toMatch(
      /Monday 5 October/
    );
    expect(rollingStartLine("build_10k", waiting, "2026-10-05")).toBeNull();
    expect(
      rollingStartLine("build_10k", { mode: "rolling" }, TODAY)
    ).toBeNull();
  });

  it("names its start on Train, not a week it has not begun", () => {
    const plan = chosen().programState.runPlan!;
    const line = (todayKey: string) =>
      runHeaderLine({
        runMode: "freeform",
        raceGoal: null,
        currentWeek: plan.currentWeek,
        totalWeeks: plan.totalWeeks,
        phase: plan.phase,
        recoveryEndDate: plan.recoveryEndDate,
        todayKey,
        rollingGoal: "build_10k",
      });
    expect(line(TODAY)).toBe("Build to 10K · Starts Mon 5 Oct");
    expect(line("2026-10-05")).toBe("Build to 10K · Week 1");
  });

  it("lays no weeks of its own over the recovery", () => {
    const { programState } = chosen();
    expect(
      rollingWeeksAhead({
        profile,
        programState,
        recentLayoff: "none",
        recentRuns: null,
        today: TODAY,
      }).weeks
    ).toEqual([]);
  });
});

import { describe, it, expect } from "vitest";
import { buildPlan, type PlanBuilderInput } from "../planBuilder";
import { generateRacePlanV2 } from "../runScheduler";
import { dateForDayOfWeek } from "@/lib/dateHelpers";
import { getRaceGoalPlannerState } from "@/lib/raceGoalPlanner";
import { RUN_TEMPLATES } from "@/lib/workoutTemplates";
import {
  continuedBlockWeeks,
  continuingRacePlan,
  rebuiltWeekFromToday,
  keptInFirstWeek,
} from "../racePlanContinuation";
import type { RunPlan, ScheduledRunDay } from "../programTypes";

const goal = { distance: "marathon" as const, targetDate: "2026-11-29" };
const base: PlanBuilderInput = {
  primaryGoal: "general",
  nutritionPhase: "recomp",
  experience: "intermediate",
  liftDays: 2,
  preferredSplit: "full_body",
  runMode: "race_prep",
  weeklyRunDays: 4,
  equipment: "full_gym",
  injuries: [],
  currentDate: "2026-06-01",
  raceGoal: goal,
};
const today = "2026-10-12";
function midBlock() {
  const original = buildPlan(base);
  const week = generateRacePlanV2({
    weekSchedule: original.weekSchedule,
    raceGoal: goal,
    currentDate: today,
    weekStart: today,
    weeklyRunDays: 4,
    recentLayoff: "none",
    planTotalWeeks: original.programState.runPlan!.totalWeeks,
    // Carried as the rollover carries it (Run24 (1), (2), (8)).
    blockInputs: original.programState.runPlan!.blockInputs,
  });
  return {
    ...original.programState,
    runDays: week.weeks[0],
    runPlan: {
      ...original.programState.runPlan!,
      currentWeek: original.programState.runPlan!.totalWeeks! - week.totalWeeks,
    },
  };
}

/* Engine audit, 30 November 2026 (docs/training-engine-2026-11, item 5):
   moving the race's date started the plan again from a lead-in week, its
   long run from 28 km to 14 with no faster session, under "Race plan
   saved". The same race, moved while it is ahead, keeps its block. */
describe("a race moved to another date", () => {
  const longRunMinutes = (runs: readonly ScheduledRunDay[] | undefined) =>
    Math.max(
      0,
      ...(runs ?? [])
        .filter((run) => run.type === "long")
        .map(
          (run) =>
            RUN_TEMPLATES.find((template) => template.id === run.templateId)
              ?.estimatedDuration ?? 0
        )
    );
  const quality = (runs: readonly ScheduledRunDay[] | undefined) =>
    (runs ?? []).some((run) => ["tempo", "intervals"].includes(run.type));
  const moved = (targetDate: string) => {
    const existing = midBlock();
    const saved = buildPlan({
      ...base,
      raceGoal: { ...goal, targetDate },
      currentDate: today,
      preserveHistory: true,
      existingState: existing,
    });
    return { existing, saved: saved.programState };
  };

  it("a week later keeps the block, a week back in it", () => {
    const { existing, saved } = moved("2026-12-06");
    expect(saved.runPlan?.raceGoal?.targetDate).toBe("2026-12-06");
    expect(saved.runPlan?.totalWeeks).toBe(existing.runPlan.totalWeeks);
    expect(saved.runPlan?.currentWeek).toBe(existing.runPlan.currentWeek! - 1);
    expect(saved.runPlan?.leadInWeek ?? null).toBe(
      existing.runPlan.leadInWeek ?? null
    );
    expect(quality(saved.runDays)).toBe(true);
    expect(longRunMinutes(existing.runDays)).toBeGreaterThan(0);
    expect(longRunMinutes(saved.runDays)).toBeGreaterThan(
      longRunMinutes(existing.runDays) * 0.75
    );
  });

  it("a week sooner keeps the block, a week on in it", () => {
    const { existing, saved } = moved("2026-11-22");
    expect(saved.runPlan?.totalWeeks).toBe(existing.runPlan.totalWeeks);
    expect(saved.runPlan?.currentWeek).toBe(existing.runPlan.currentWeek! + 1);
  });

  it("matches what Settings' planner shows before the save", () => {
    const { existing, saved } = moved("2026-12-06");
    const preview = getRaceGoalPlannerState({
      distance: goal.distance,
      targetDate: "2026-12-06",
      currentDate: today,
      liftDays: 2,
      weeklyRunDays: 4,
      existingState: existing,
    });
    expect(preview.firstWeekMinutes).toBe(
      saved.runDays!.reduce(
        (sum, run) =>
          sum +
          RUN_TEMPLATES.find((template) => template.id === run.templateId)!
            .estimatedDuration,
        0
      )
    );
  });

  it("carries a move of up to four weeks either way, and no further", () => {
    const plan = midBlock().runPlan;
    expect(
      continuingRacePlan(plan, { ...goal, targetDate: "2026-12-27" }, today)
    ).toBe(plan);
    expect(
      continuingRacePlan(plan, { ...goal, targetDate: "2026-11-01" }, today)
    ).toBe(plan);
    expect(
      continuingRacePlan(plan, { ...goal, targetDate: "2027-01-03" }, today)
    ).toBeUndefined();
  });

  it("starts a new plan for another distance, a race already run, or a plan in recovery", () => {
    const plan = midBlock().runPlan;
    expect(
      continuingRacePlan(
        plan,
        { distance: "half", targetDate: "2026-12-06" },
        today
      )
    ).toBeUndefined();
    expect(
      continuingRacePlan(
        plan,
        { ...goal, targetDate: "2026-12-20" },
        "2026-12-01"
      )
    ).toBeUndefined();
    expect(
      continuingRacePlan(
        { ...plan, phase: "recovery" },
        { ...goal, targetDate: "2026-12-20" },
        today
      )
    ).toBeUndefined();
    // With no day given, only the same date carries on, as before.
    expect(
      continuingRacePlan(plan, { ...goal, targetDate: "2026-12-06" })
    ).toBeUndefined();
    expect(continuingRacePlan(plan, goal)).toBe(plan);
  });
});

describe("same-race plan edits", () => {
  it("keeps chosen weekdays and the returning-runner guard in preview and save", () => {
    const existing = midBlock();
    const customWeek = [0, 1, 2, 3, 4, 5, 6].map((day) => ({
      day,
      type: ([0, 1, 3, 5].includes(day)
        ? "run"
        : day === 2 || day === 4
          ? "lift"
          : "rest") as "run" | "lift" | "rest",
    }));
    const limits = { sessionMinutes: 30, longRunMinutes: 45 };
    const saved = buildPlan({
      ...base,
      currentDate: today,
      preserveHistory: true,
      existingState: existing,
      weekSchedule: customWeek,
      recentLayoff: "detrained",
      runTimeLimits: limits,
    });
    expect(saved.weekSchedule).toEqual(customWeek);
    expect(
      saved.programState.runDays!.map((run) => run.dayIndex).sort()
    ).toEqual([0, 1, 3, 5]);
    expect(
      saved.programState.runDays!.some((run) =>
        ["tempo", "intervals"].includes(run.type)
      )
    ).toBe(false);
    const preview = getRaceGoalPlannerState({
      distance: goal.distance,
      targetDate: goal.targetDate,
      currentDate: today,
      liftDays: 2,
      weeklyRunDays: 4,
      existingState: existing,
      weekSchedule: customWeek,
      recentLayoff: "detrained",
      runTimeLimits: limits,
    });
    expect(preview.firstWeekMinutes).toBe(
      saved.programState.runDays!.reduce(
        (sum, run) =>
          sum +
          RUN_TEMPLATES.find((template) => template.id === run.templateId)!
            .estimatedDuration,
        0
      )
    );
    const changed = buildPlan({
      ...base,
      currentDate: today,
      weeklyRunDays: 3,
      weekSchedule: customWeek,
    });
    expect(
      changed.weekSchedule.filter(
        (day) => day.type === "run" || day.type === "both"
      )
    ).toHaveLength(3);
  });

  it("keeps block position and matches the actual preview and saved prescription", () => {
    const existing = midBlock();
    const limits = { sessionMinutes: 30, longRunMinutes: 45 };
    const saved = buildPlan({
      ...base,
      currentDate: today,
      preserveHistory: true,
      existingState: existing,
      runTimeLimits: limits,
    });
    expect(saved.programState.runPlan?.currentWeek).toBe(
      existing.runPlan.currentWeek
    );
    expect(saved.programState.runPlan?.totalWeeks).toBe(
      existing.runPlan.totalWeeks
    );
    expect(
      saved.programState.runDays?.some((run) =>
        ["tempo", "intervals"].includes(run.type)
      )
    ).toBe(true);
    const preview = getRaceGoalPlannerState({
      distance: goal.distance,
      targetDate: goal.targetDate,
      currentDate: today,
      liftDays: 2,
      weeklyRunDays: 4,
      runTimeLimits: limits,
      existingState: existing,
    });
    expect(preview.firstWeekPhase).toMatch(/build/i);
    const minutes = saved.programState.runDays!.reduce(
      (total, run) =>
        total +
        RUN_TEMPLATES.find((template) => template.id === run.templateId)!
          .estimatedDuration,
      0
    );
    expect(preview.firstWeekMinutes).toBe(minutes);
    const restored = buildPlan({
      ...base,
      currentDate: today,
      preserveHistory: true,
      existingState: saved.programState,
      runTimeLimits: { sessionMinutes: null, longRunMinutes: null },
    });
    expect(restored.programState.runDays).toEqual(existing.runDays);
  });

  it("gives a new runner's save and preview no tempo or intervals in their first weeks", () => {
    // Run20 (5): the same mid-block save holds quality for anyone else
    // (above).
    const existing = midBlock();
    const newRunnerUntil = "2026-11-02";
    const saved = buildPlan({
      ...base,
      currentDate: today,
      preserveHistory: true,
      existingState: existing,
      newRunnerUntil,
    });
    expect(
      saved.programState.runDays!.some((run) =>
        ["tempo", "intervals"].includes(run.type)
      )
    ).toBe(false);
    const preview = getRaceGoalPlannerState({
      distance: goal.distance,
      targetDate: goal.targetDate,
      currentDate: today,
      liftDays: 2,
      weeklyRunDays: 4,
      existingState: existing,
      newRunnerUntil,
    });
    expect(preview.firstWeekMinutes).toBe(
      saved.programState.runDays!.reduce(
        (sum, run) =>
          sum +
          RUN_TEMPLATES.find((template) => template.id === run.templateId)!
            .estimatedDuration,
        0
      )
    );
  });

  it("retains completed and manually completed runs, swaps and move identity", () => {
    const existing = midBlock();
    const [completed, manual, moved, swapped] = existing.runDays!;
    completed.completed = true;
    completed.status = "completed_exact";
    const freeDay = [0, 1, 2, 3, 4, 5, 6].find(
      (day) => !existing.runDays!.some((run) => run.dayIndex === day)
    )!;
    moved.movedFromDate = moved.date;
    moved.date = dateForDayOfWeek(today, freeDay);
    moved.movedToDate = moved.date;
    moved.dayIndex = freeDay;
    swapped.userOverride = "easy_30";
    const map = { [manual.id!]: { completedAt: 100 } };
    const saved = buildPlan({
      ...base,
      currentDate: today,
      preserveHistory: true,
      existingState: { ...existing, manualCompletions: map },
      runTimeLimits: { sessionMinutes: 30, longRunMinutes: 30 },
    });
    for (const run of existing.runDays!)
      expect(saved.programState.runDays).toContainEqual(run);
    expect(saved.programState.runDays).toHaveLength(existing.runDays!.length);
    expect(saved.programState.manualCompletions).toEqual(map);
  });

  it("keeps recovery while editing other programme settings", () => {
    const existing = midBlock();
    existing.runPlan = {
      ...existing.runPlan,
      phase: "recovery",
      recoveryEndDate: "2026-12-27",
      completedRaces: ["race-completed"],
    };
    const saved = buildPlan({
      ...base,
      currentDate: today,
      preserveHistory: true,
      existingState: existing,
      runTimeLimits: { sessionMinutes: 30, longRunMinutes: 45 },
    });
    expect(saved.programState.runPlan).toEqual(existing.runPlan);
    expect(saved.programState.runDays).toEqual(existing.runDays);
  });

  it("starts a different race as a new block and rejects non-finite block carry", () => {
    const saved = buildPlan({
      ...base,
      currentDate: today,
      raceGoal: { ...goal, targetDate: "2027-04-04" },
      preserveHistory: true,
      existingState: midBlock(),
    });
    expect(saved.programState.runPlan?.currentWeek).toBe(0);
    expect(continuedBlockWeeks(8, { mode: "race_prep", totalWeeks: NaN })).toBe(
      8
    );
  });
});

describe("a week rebuilt by a change to its layout (Run19)", () => {
  const monday = "2026-10-05";
  const saturday = "2026-10-10";
  const day = (
    date: string,
    id: string,
    extra: Partial<ScheduledRunDay> = {}
  ): ScheduledRunDay => ({
    id,
    dayIndex: 0,
    templateId: "easy_30",
    type: "easy",
    completed: false,
    status: "planned",
    date,
    weekKey: monday,
    ...extra,
  });

  it("keeps the days already gone as they were, and the rebuilt week from today", () => {
    const done = day("2026-10-05", "done", { status: "completed_exact" });
    const skipped = day("2026-10-07", "skipped", { status: "skipped" });
    const missed = day("2026-10-09", "missed", { templateId: "tempo_20" });
    const sundayBefore = day("2026-10-11", "sunday-before");
    const rebuilt = [
      day("2026-10-06", "tuesday-new"),
      day("2026-10-10", "saturday-new"),
      day("2026-10-11", "sunday-new"),
    ];
    expect(
      rebuiltWeekFromToday(
        [done, skipped, missed, sundayBefore],
        rebuilt,
        saturday,
        monday
      )
    ).toEqual([done, skipped, missed, rebuilt[1], rebuilt[2]]);
  });

  it("keeps no day from an earlier week", () => {
    const lastWeek = day("2026-10-01", "last-week", { weekKey: "2026-09-28" });
    const rebuilt = [day("2026-10-11", "sunday-new")];
    expect(rebuiltWeekFromToday([lastWeek], rebuilt, saturday, monday)).toEqual(
      rebuilt
    );
  });
});

/* K2 (engine audit, 30 November 2026): a plan saved before its week rolled
   (a session still on the phone holds the rollover) kept last week's runs
   beside this week's, and the plan's week was read from the first of
   them, so the count stayed a week ahead for good and the lifts went into
   taper or race week weeks early. */
describe("a race plan saved before its week has rolled", () => {
  const shift = (date: string | undefined, days: number) => {
    const d = new Date(`${date}T12:00:00`);
    d.setDate(d.getDate() + days);
    return d.toLocaleDateString("sv-SE");
  };

  it("keeps none of last week's runs, and leaves the lift week for the rollover", () => {
    const current = midBlock();
    const stale = {
      ...current,
      liftWeekKey: "2026-10-05",
      runDays: (current.runDays ?? []).map((run) => ({
        ...run,
        date: shift(run.date, -7),
        weekKey: "2026-10-05",
      })),
    };
    const saved = buildPlan({
      ...base,
      currentDate: today,
      existingState: stale,
      preserveHistory: true,
    }).programState;
    expect(saved.runDays?.every((run) => !run.date || run.date >= today)).toBe(
      true
    );
    expect(saved.liftWeekKey).toBe("2026-10-05");
  });
});

describe("keptInFirstWeek", () => {
  it("says whether the plan the days come from goes on", () => {
    const [planned, out, skipped] = [
      { status: "planned" },
      { status: "skipped", skipReason: "crowded" },
      { status: "skipped" },
    ] as unknown as ScheduledRunDay[];
    const manualCompletions = {};
    const existing = {
      runDays: [planned, out, skipped],
      manualCompletions,
    };
    expect(keptInFirstWeek(existing, {} as RunPlan)).toEqual(existing);
    expect(keptInFirstWeek(existing, undefined)).toEqual({
      ...existing,
      isNewPlan: true,
    });
    expect(keptInFirstWeek(null, undefined)).toEqual({
      runDays: [],
      isNewPlan: true,
    });
  });
});

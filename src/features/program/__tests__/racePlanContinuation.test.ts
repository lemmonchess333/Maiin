import { describe, it, expect, vi } from "vitest";

vi.mock("firebase/firestore");
vi.mock("@/lib/firebase", () => ({ db: {}, auth: { currentUser: null } }));

import { buildPlan, type PlanBuilderInput } from "../planBuilder";
import { generateRacePlanV2 } from "../runScheduler";
import { dateForDayOfWeek } from "@/lib/dateHelpers";
import { getRaceGoalPlannerState } from "@/lib/raceGoalPlanner";
import { RUN_TEMPLATES } from "@/lib/workoutTemplates";
import {
  continuedBlockWeeks,
  continuingRacePlan,
  preserveEditedRunDays,
  rebuiltWeekFromToday,
  keptInFirstWeek,
} from "../racePlanContinuation";
import type { RaceDistance, RunPlan, ScheduledRunDay } from "../programTypes";
import {
  firstWeekOf,
  newBlockLine,
  newBlockStart,
  newOngoingStart,
  usualRunningSource,
} from "../runningStartDraft";
import { RACE_CONFIGS } from "../runPlanTiming";
import { plannedMinutes } from "../sessionDose";
import type { RunningBaseline } from "../runningBaseline";
import { usualRunning } from "../usualRunning";
import { layoffFromRuns, type DatedRun } from "../layoffDetection";
import {
  addDays,
  follow,
  longKmOf,
  idsOf,
  marathonRunner,
  minutesOf,
  mondayOf,
  openOn,
  plannedFrom,
  runsRead,
  seasonDay,
  startSeason,
  type SeasonAt,
} from "@/test/runReturns";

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

  const days = {
    weekSchedule: [2, 6, 0].map((day) => ({ day, type: "run" as const })),
  };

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
        {
          runDays: [done, skipped, missed, sundayBefore],
          recentRuns: null,
        },
        rebuilt,
        saturday,
        monday,
        days
      )
    ).toEqual([done, skipped, missed, rebuilt[1], rebuilt[2]]);
  });

  it("keeps no day from an earlier week", () => {
    const lastWeek = day("2026-10-01", "last-week", { weekKey: "2026-09-28" });
    const rebuilt = [day("2026-10-11", "sunday-new")];
    expect(
      rebuiltWeekFromToday(
        { runDays: [lastWeek], recentRuns: null },
        rebuilt,
        saturday,
        monday,
        days
      )
    ).toEqual(rebuilt);
  });
});

describe("a long run the new layout puts on a day already run", () => {
  const monday = "2026-10-05";
  const tuesday = "2026-10-06";
  const row = (
    date: string,
    templateId: string,
    extra: Partial<ScheduledRunDay> = {}
  ): ScheduledRunDay => ({
    id: `${date}-${templateId}`,
    dayIndex: new Date(`${date}T12:00:00`).getDay(),
    templateId,
    type: templateId.startsWith("long") ? "long_run" : "easy",
    completed: false,
    status: "planned",
    date,
    weekKey: monday,
    ...extra,
  });
  /** Tuesday's run done and Saturday's long run to do, then Tuesday,
   *  Thursday and Saturday, its long run on the Tuesday. */
  const laid = (over: {
    lifts?: number[];
    raceDate?: string;
  }): ScheduledRunDay[] =>
    preserveEditedRunDays(
      {
        runDays: [
          row(tuesday, "easy_30", { status: "completed_exact" }),
          row("2026-10-09", "easy_40"),
          row("2026-10-10", "long_12k"),
        ],
        recentRuns: null,
        days: {
          weekSchedule: [2, 4, 6].map((day) => ({
            day,
            type: over.lifts?.includes(day) ? "both" : "run",
          })),
          raceDate: over.raceDate,
        },
      },
      [
        row(tuesday, "long_12k"),
        row("2026-10-08", "easy_30"),
        row("2026-10-10", "easy_40"),
      ],
      tuesday
    );
  const long = (runs: ScheduledRunDay[]) =>
    runs.find((run) => run.templateId === "long_12k");

  it("goes to the free day nearest the one it was on, in place of its easy run", () => {
    const runs = laid({});
    expect(runs.map((run) => `${run.date} ${run.templateId}`)).toEqual([
      "2026-10-06 easy_30",
      "2026-10-08 easy_30",
      "2026-10-10 long_12k",
    ]);
    expect(long(runs)).toMatchObject({ dayIndex: 6, weekKey: monday });
    expect(long(runs)).not.toHaveProperty("clashesWithLift");
  });

  it("goes to a day with no lifting first, and says so when both have some", () => {
    expect(long(laid({ lifts: [6] }))?.date).toBe("2026-10-08");
    expect(long(laid({ lifts: [4, 6] }))).toMatchObject({
      date: "2026-10-10",
      clashesWithLift: true,
    });
  });

  it("never the day before a race", () => {
    expect(long(laid({ raceDate: "2026-10-11" }))?.date).toBe("2026-10-08");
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

/* C2 (23 December 2026): a new race started again from the numbers given at
   setup. A marathon runner ten weeks in, at a 22 km long run, opened a half
   on 10 km; the same marathon moved 29 days opened on 14 where 28 days kept
   20. A runner on four days who told setup 180 minutes a week and an hour's
   longest run, through ten weeks of the real engine. */
describe("a new plan starts from the running done", () => {
  const day = seasonDay(10);
  const given = (at: SeasonAt) => at.profile.runningBaseline as RunningBaseline;
  function tenWeeksIn(): SeasonAt {
    const who = marathonRunner(18, 4);
    const at = startSeason({
      ...who,
      before: { ...who.before!, weeklyMinutes: 180, longestMinutes: 60 },
    });
    return openOn(follow(at, seasonDay(1), day), day);
  }
  const at = tenWeeksIn();
  const usual = usualRunning(at.runs, day, at.state.runPlan);
  /** The first week of the plan saved today for `goal`, as the run plan
   *  editor saves it. */
  function firstWeek(raceGoal: { distance: RaceDistance; targetDate: string }) {
    const start =
      continuingRacePlan(at.state.runPlan, raceGoal, day) !== undefined
        ? given(at)
        : newBlockStart({
            usual,
            given: given(at),
            peakKm: RACE_CONFIGS[raceGoal.distance].peakLongKm,
            today: day,
          })!;
    const plan = buildPlan({
      primaryGoal: "general",
      nutritionPhase: "recomp",
      experience: "intermediate",
      liftDays: 0,
      preferredSplit: "full_body",
      runMode: "race_prep",
      weeklyRunDays: 4,
      equipment: "full_gym",
      injuries: [],
      weekSchedule: at.profile.weekSchedule,
      currentDate: day,
      raceGoal,
      recentLayoff: layoffFromRuns(runsRead(at), day),
      recentRuns: at.runs.filter((run) => run.date! > addDays(day, -30)),
      runFitness: at.profile.runFitness,
      runningBaseline: start,
      existingState: at.state,
      preserveHistory: true,
    });
    const runs = plannedFrom({ ...at, state: plan.programState }, day);
    return {
      start,
      runDays: plan.programState.runDays,
      longKm: longKmOf(idsOf(runs)),
      minutes: runs.reduce(
        (sum, run) => sum + minutesOf(run.templateId, at.easyPace),
        0
      ),
    };
  }
  const longestDoneKm = Math.max(
    ...at.runs
      .filter((run) => run.date! > addDays(day, -30))
      .map((run) => run.distance! / 1000)
  );
  const doneLastWeek = at.runs
    .filter((run) => mondayOf(run.date!) === seasonDay(9))
    .reduce((sum, run) => sum + run.duration! / 60, 0);

  it("opens within a rung of each other on day 28 and day 29", () => {
    const moved = (days: number) =>
      firstWeek({
        distance: "marathon",
        targetDate: addDays(at.state.runPlan!.raceGoal!.targetDate, days),
      });
    const kept = moved(28);
    const fresh = moved(29);
    // Day 28 is the same block; day 29 is a new one, from what was run.
    expect(kept.start).toBe(given(at));
    expect(fresh.start.source).toBe("recorded");
    expect(Math.abs(fresh.longKm - kept.longKm)).toBeLessThanOrEqual(2);
    expect(Math.abs(fresh.minutes - kept.minutes)).toBeLessThanOrEqual(20);
  });

  it("opens a half where the marathon runner's long run is, never over what they ran", () => {
    const half = firstWeek({ distance: "half", targetDate: seasonDay(16, 6) });
    expect(longestDoneKm).toBeGreaterThan(20);
    expect(half.longKm).toBeGreaterThanOrEqual(12);
    expect(half.longKm).toBeLessThanOrEqual(longestDoneKm);
    expect(half.minutes).toBeLessThanOrEqual(doneLastWeek);
    // No longer than a half's own plan builds to.
    expect(half.start.longestRunKm).toBeLessThanOrEqual(20);
  });

  /* It named the figures the plan is sized from: a 20.3 km long run and 320
     minutes, over a first week of 18 km and 304. */
  it("says the first week the plan holds, for a half and a 10K after a marathon block", () => {
    for (const [distance, week] of [
      ["half", 16],
      ["10k", 15],
    ] as const) {
      const opened = firstWeek({ distance, targetDate: seasonDay(week, 6) });
      expect(
        newBlockLine(firstWeekOf(opened.runDays, at.easyPace)!, "km"),
        distance
      ).toBe(
        `Starts from your last block: first long run ${opened.longKm} km, about ${Math.round(opened.minutes)} min in the first week.`
      );
      // The long run is held under theirs, and the reason holds for both.
      expect(usualRunningSource(usual, opened.start)).toContain(
        "Shorter than your last block’s long runs, because this plan needs less."
      );
    }
    expect(
      newBlockLine({ minutes: 140, longKm: null, shortRuns: false }, "km")
    ).toBe("Starts from your last block: about 140 min in the first week.");
  });

  /* A switch to Keep fit started again from the numbers typed at setup, and
     halved the week of someone who had built past them. */
  it("an ongoing goal newly chosen starts from the running done too", () => {
    for (const goal of ["keep_fit", "build_10k"] as const) {
      const start = newOngoingStart({
        usual,
        given: given(at),
        goal,
        today: day,
      })!;
      expect(start.source, goal).toBe("recorded");
      expect(start.confirmedAt).toBe(day);
      expect(start.weeklyMinutes, goal).toBeGreaterThan(
        given(at).weeklyMinutes
      );
      expect(start.longestRunKm, goal).toBeLessThanOrEqual(16);
      const weekOf = (runningBaseline: RunningBaseline) =>
        plannedMinutes(
          buildPlan({
            primaryGoal: "general",
            nutritionPhase: "recomp",
            experience: "intermediate",
            liftDays: 0,
            preferredSplit: "full_body",
            runMode: "freeform",
            rollingGoal: goal,
            weeklyRunDays: 4,
            equipment: "full_gym",
            injuries: [],
            weekSchedule: at.profile.weekSchedule,
            currentDate: day,
            recentLayoff: "none",
            recentRuns: at.runs.filter((run) => run.date! > addDays(day, -30)),
            runFitness: at.profile.runFitness,
            runningBaseline,
            existingState: at.state,
            preserveHistory: true,
          }).programState.runDays ?? [],
          at.easyPace
        );
      expect(weekOf(start), goal).toBeGreaterThan(start.weeklyMinutes * 0.75);
      expect(weekOf(start), goal).toBeGreaterThan(weekOf(given(at)));
    }
  });

  it("keeps the numbers given with under two weeks of running recorded", () => {
    const week = usualRunning(
      at.runs.filter((run) => run.date! >= addDays(day, -6)),
      day
    );
    expect(week.weeks).toBe(1);
    const input = { given: given(at), peakKm: 22, today: day };
    expect(newBlockStart({ ...input, usual: week })).toBeNull();
    expect(
      newBlockStart({ ...input, usual: usualRunning([], day) })
    ).toBeNull();
  });

  it("takes the larger of the two within four weeks of the answer", () => {
    const lately = { ...given(at), confirmedAt: addDays(day, -10) };
    const input = { usual, peakKm: 32, today: day };
    // More than was recorded, and fresh: theirs stands.
    expect(
      newBlockStart({
        ...input,
        given: { ...lately, weeklyMinutes: 400, longestRunMinutes: 200 },
      })
    ).toBeNull();
    // Less of a week, and a longer long run than was recorded.
    const mixed = newBlockStart({
      ...input,
      given: {
        ...lately,
        weeklyMinutes: 180,
        longestRunMinutes: 170,
        longestRunKm: 28,
      },
    })!;
    expect(mixed.weeklyMinutes).toBeGreaterThan(200);
    expect(mixed).toMatchObject({ longestRunMinutes: 170, longestRunKm: 28 });
    // The same answer a month old gives way to the running done.
    expect(
      newBlockStart({
        ...input,
        given: { ...given(at), weeklyMinutes: 400, longestRunMinutes: 200 },
      })!.weeklyMinutes
    ).toBeLessThan(300);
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
    const recentRuns: DatedRun[] = [];
    const days = { weekSchedule: [] };
    const existing = {
      runDays: [planned, out, skipped],
      manualCompletions,
    };
    expect(keptInFirstWeek(existing, {} as RunPlan, recentRuns, days)).toEqual({
      ...existing,
      recentRuns,
      days,
    });
    expect(keptInFirstWeek(existing, undefined, recentRuns, days)).toEqual({
      ...existing,
      recentRuns,
      days,
      isNewPlan: true,
    });
    expect(keptInFirstWeek(null, undefined, null, days)).toEqual({
      runDays: [],
      recentRuns: null,
      days,
      isNewPlan: true,
    });
  });
});

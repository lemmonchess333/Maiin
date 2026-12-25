/**
 * Which race the plan for the next one eases back from: one the app holds as
 * run, whatever has been saved since, and never one by its date alone. A
 * marathon missed through illness cost the next plan two weeks of its build,
 * and booking a race, deleting it and booking another put fartlek three days
 * after a marathon.
 */
import { describe, expect, it } from "vitest";
import {
  addLocalDays,
  localDateString,
  parseLocalDate,
} from "@/lib/dateHelpers";
import type { UserProfile } from "@/lib/auth";
import { getRaceGoalPlannerState } from "@/lib/raceGoalPlanner";
import { RUN_TEMPLATES } from "@/lib/workoutTemplates";
import { buildPlan, type PlanBuilderInput } from "../planBuilder";
import { raceWeekNeedsBuilding } from "../programMaintenance";
import type { ProgramState, ScheduledRunDay } from "../programTypes";
import type { RanRun } from "../recoveryRace";
import { DEFAULT_RUN_TUNING } from "../runScheduler";

/** Sunday 11 April 2027. */
const RACE = { distance: "marathon" as const, targetDate: "2027-04-11" };
const plus = (days: number, from = RACE.targetDate) =>
  localDateString(addLocalDays(parseLocalDate(from), days));

const BASE = {
  primaryGoal: "running",
  experience: "intermediate",
  nutritionPhase: "recomp",
  bodyweightKg: 70,
  liftDays: 0,
  equipment: "full_gym",
  sessionMinutes: 45,
  runMode: "race_prep",
  weeklyRunDays: 4,
  raceGoal: RACE,
  injuries: [],
  preferredSplit: "auto",
  currentDate: "2027-01-04",
  preserveHistory: false,
} as unknown as PlanBuilderInput;

const raceDay = (over: Partial<ScheduledRunDay> = {}): ScheduledRunDay =>
  ({
    dayIndex: 0,
    date: RACE.targetDate,
    weekKey: "2027-04-05",
    id: "race-day",
    type: "race",
    templateId: "race_marathon",
    status: "planned",
    ...over,
  }) as ScheduledRunDay;

/** The marathon plan in its race week, its race day as `day` says. */
function afterRace(
  day: Partial<ScheduledRunDay>,
  over: Partial<ProgramState> = {}
): ProgramState {
  const state = buildPlan(BASE).programState;
  return {
    ...state,
    runDays: [raceDay(day)],
    runPlan: { ...state.runPlan!, currentWeek: state.runPlan!.totalWeeks! - 1 },
    ...over,
  };
}
const RUN_IT = { status: "completed_running", completed: true } as const;

const saveOn = (
  state: ProgramState,
  currentDate: string,
  raceGoal: PlanBuilderInput["raceGoal"] | null,
  over: Partial<PlanBuilderInput> = {}
) =>
  buildPlan({
    ...BASE,
    runMode: raceGoal ? "race_prep" : "freeform",
    raceGoal,
    currentDate,
    preserveHistory: true,
    existingState: state,
    ...over,
  } as unknown as PlanBuilderInput);

const TEN_K = { distance: "10k" as const, targetDate: "2027-06-20" };
const HALF = { distance: "half" as const, targetDate: "2027-07-18" };
const typesOf = (state: ProgramState) =>
  (state.runDays ?? []).map(
    (run) => RUN_TEMPLATES.find((t) => t.id === run.templateId)?.type
  );
const ranOnTheDay = (over: Partial<RanRun> = {}): RanRun[] => [
  { date: RACE.targetDate, distance: 42_400, ...over },
];
const booked = (state: ProgramState, recentRuns: RanRun[] | null = null) =>
  saveOn(state, plus(3), TEN_K, {
    recentRuns: recentRuns as PlanBuilderInput["recentRuns"],
  }).programState.runPlan?.recoveryRace;

describe("the race a new plan eases back from", () => {
  it("is one marked done, by a run or by hand, or a run of its distance", () => {
    expect(booked(afterRace(RUN_IT))).toEqual(RACE);
    expect(
      booked(
        afterRace(
          {},
          {
            manualCompletions: {
              "race-day": { completedAt: "x" },
            } as unknown as ProgramState["manualCompletions"],
          }
        )
      )
    ).toEqual(RACE);
    expect(booked(afterRace({}), ranOnTheDay())).toEqual(RACE);
    // A race measured a little short is still the race.
    expect(booked(afterRace({}), ranOnTheDay({ distance: 40_100 }))).toEqual(
      RACE
    );
  });

  it("is never one by its date alone", () => {
    for (const day of [
      { status: "race_no_show" },
      { status: "skipped" },
      {},
    ] as Partial<ScheduledRunDay>[])
      expect(booked(afterRace(day)), JSON.stringify(day)).toBeUndefined();
    // Dropped out at half way, a flagged run, a treadmill, another day.
    for (const run of [
      { distance: 21_000 },
      { isInvalid: true },
      { savedAnyway: true },
      { place: "treadmill" },
      { date: plus(-1) },
    ] as Partial<RanRun>[])
      expect(
        booked(afterRace({}), ranOnTheDay(run)),
        JSON.stringify(run)
      ).toBeUndefined();
  });

  it("is not one missed and moved to a later date the day after", () => {
    const moved = { ...RACE, targetDate: "2027-05-02" };
    const plan = saveOn(afterRace({}), plus(1), moved).programState.runPlan!;
    expect(plan.recoveryRace).toBeUndefined();
    expect(plan.raceGoal?.targetDate).toBe(moved.targetDate);
  });

  it("asks for a race just gone by to be logged first, unless it was skipped", () => {
    const line = (state: ProgramState) =>
      getRaceGoalPlannerState({
        distance: TEN_K.distance,
        targetDate: TEN_K.targetDate,
        currentDate: plus(1),
        liftDays: 0,
        weeklyRunDays: 4,
        tuning: DEFAULT_RUN_TUNING,
        existingState: state,
      } as unknown as Parameters<typeof getRaceGoalPlannerState>[0])
        .statusDescription;
    expect(line(afterRace({}))).toContain(
      "If you ran the marathon on Sunday 11 April, log it before you save this, so the first weeks stay easy."
    );
    expect(line(afterRace({ status: "skipped" }))).not.toContain("log it");
    expect(line(afterRace(RUN_IT))).toContain("Runs stay easy until");
  });
});

describe("changing your mind in the weeks after a marathon", () => {
  const easyOnly = (state: ProgramState) =>
    expect(typesOf(state).every((type) => type === "easy")).toBe(true);

  it("keeps them easy through a race booked, deleted and another booked", () => {
    const ten = saveOn(afterRace(RUN_IT), plus(1), TEN_K).programState;
    expect(ten.runPlan?.recoveryRace).toEqual(RACE);
    const none = saveOn(ten, plus(2), null).programState;
    expect(none.runPlan).toBeUndefined();
    expect(none.recoveringFrom).toEqual(RACE);
    // The Monday after, in the second easy week.
    const half = saveOn(none, plus(8), HALF).programState;
    expect(half.runPlan?.recoveryRace).toEqual(RACE);
    expect(half.recoveringFrom).toBeUndefined();
    expect(half.runDays!.length).toBeGreaterThan(0);
    easyOnly(half);
    // Forgotten once the recovery would have ended.
    expect(
      saveOn(none, plus(29), null).programState.recoveringFrom
    ).toBeUndefined();
    expect(
      saveOn(none, plus(29), HALF).programState.runPlan?.recoveryRace
    ).toBeUndefined();
  });

  it("has a goal with no race date wait for them, and a race booked after it", () => {
    const ten = saveOn(afterRace(RUN_IT), plus(1), TEN_K).programState;
    const build = saveOn(ten, plus(8), null, { rollingGoal: "build_10k" });
    const waiting = build.programState;
    expect(waiting.runPlan?.rollingGoal).toBe("build_10k");
    expect(waiting.runPlan?.recoveryEndDate).toBe(plus(28));
    expect(waiting.runDays!.length).toBeGreaterThan(0);
    easyOnly(waiting);
    // And back again, both ways.
    const again = saveOn(waiting, plus(9), TEN_K).programState;
    expect(again.runPlan?.recoveryRace).toEqual(RACE);
    easyOnly(again);
    const back = saveOn(again, plus(9), null, { rollingGoal: "build_10k" });
    expect(back.programState.runPlan?.recoveryEndDate).toBe(plus(28));
    easyOnly(back.programState);
  });
});

describe("booking on the day of the race itself", () => {
  it("has the plan ready that evening, whatever day the race was on", () => {
    for (const days of [0, 1]) {
      const saved = saveOn(afterRace(RUN_IT), plus(days), TEN_K);
      expect(saved.programState.runPlan?.recoveryRace).toEqual(RACE);
      expect(saved.programState.runDays).toEqual([]);
      const profile = {
        ...saved.profileUpdates,
        runMode: "race_prep",
        raceGoal: TEN_K,
      } as unknown as UserProfile;
      for (let day = days; day < 8; day++)
        expect(
          raceWeekNeedsBuilding(saved.programState, profile, plus(day)),
          plus(day)
        ).toBe(false);
      expect(raceWeekNeedsBuilding(saved.programState, profile, plus(8))).toBe(
        true
      );
    }
  });
});

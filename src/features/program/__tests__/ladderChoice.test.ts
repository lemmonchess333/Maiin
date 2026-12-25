/**
 * E2: do this week again, go back a session, and where to pick up after a
 * break, for the starter goal and for a new runner's plan with no race date.
 * The plans are the engine's own, and move on through the rollover.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  addLocalDays,
  localDateString,
  localWeekKey,
  parseLocalDate,
} from "@/lib/dateHelpers";
import type { UserProfile } from "@/lib/auth";
import type { ScheduleDay } from "@/lib/scheduleUtils";
import { ranAllOn } from "@/test/ladderRuns";
import type { DatedRun } from "../layoffDetection";
import {
  canRepeatWeek,
  ladderPlace,
  returnQuestion,
  returnRun,
  sessionBefore,
  stoppedEarlyThisWeek,
  weekRepeats,
  withWeekRepeated,
} from "../ladderChoice";
import { withReturnStage } from "../ladderReturn";
import { planNewRunnerUntil, runWalkStage } from "../newRunner";
import {
  CURRENT_PROGRAM_SCHEMA_VERSION,
  type ProgramState,
} from "../programTypes";
import { countsForLadder } from "../ranAllOfIt";
import { starterProgress } from "../starterProgress";
import { starterRunPlan } from "../starterWeek";
import { weekKeyAfter } from "../starterPlan";
import { scheduleStarterWeek } from "../runScheduler";
import { nextRunWeek, rollRunWeeks } from "../weekRollover";

/** A Monday, and the Mondays after it. */
const W0 = "2026-09-07";
const week = (n: number) => weekKeyAfter(W0, n);
const day = (weekKey: string, n: number) =>
  localDateString(addLocalDays(parseLocalDate(weekKey), n));

const SCHEDULE: ScheduleDay[] = [
  { day: 0, type: "rest" },
  { day: 1, type: "rest" },
  { day: 2, type: "run" },
  { day: 3, type: "rest" },
  { day: 4, type: "run" },
  { day: 5, type: "rest" },
  { day: 6, type: "run" },
];
const at = (key: string) => ({
  toMillis: () => parseLocalDate(key).getTime() + 9 * 3600 * 1000,
});
const starter = {
  uid: "u",
  runMode: "starter",
  starterGoal: { startedOn: W0 },
  weekSchedule: SCHEDULE,
} as unknown as UserProfile;
/** New to running, on "Build to 5K". */
const rolling = {
  uid: "u",
  runMode: "freeform",
  runFrequency: "new",
  createdAt: at(W0),
  onboardingCompletedAt: at(W0),
  weekSchedule: SCHEDULE,
} as unknown as UserProfile;

const state = (rest: Partial<ProgramState>): ProgramState =>
  ({
    goal: "recomp",
    currentPhase: "base",
    weekNumber: 1,
    splitType: "full_body",
    workouts: [],
    updatedAt: 0,
    settings: { autoProgression: true, smallPlates: false },
    weekHistory: [],
    programSchemaVersion: CURRENT_PROGRAM_SCHEMA_VERSION,
    liftWeekKey: W0,
    ...rest,
  }) as unknown as ProgramState;
const starterAt = (stage: number, weekKey: string) =>
  state({
    liftWeekKey: weekKey,
    runDays: scheduleStarterWeek({
      weekSchedule: SCHEDULE,
      weekStart: weekKey,
      stage,
    }),
    runPlan: starterRunPlan(stage, weekKey),
  });
/** The rolling plan in week `n`, two runs in full every week before it. */
const rollingAt = (n: number, runs: DatedRun[] = twoAWeek(n)) => {
  let plan = nextRunWeek(
    state({
      runDays: [],
      runPlan: {
        mode: "rolling",
        rollingGoal: "build_5k",
        currentWeek: -1,
        rollingWeekKey: week(-1),
      },
    }),
    { weekStart: W0, date: W0 },
    rolling,
    "none",
    []
  );
  for (let i = 1; i <= n; i++)
    plan = nextRunWeek(
      state(plan),
      { weekStart: week(i), date: week(i) },
      rolling,
      "none",
      runs
    );
  return state(plan);
};
const twoAWeek = (n: number) =>
  Array.from({ length: n }, (_, i) =>
    ranAllOn(day(week(i), 1), day(week(i), 3))
  ).flat();
const sessions = (s: Pick<ProgramState, "runDays">) =>
  (s.runDays ?? []).map((run) => run.templateId);
const rollOn = (
  s: ProgramState,
  who: UserProfile,
  n: number,
  runs: DatedRun[]
) =>
  state(
    nextRunWeek(s, { weekStart: week(n), date: week(n) }, who, "none", runs)
  );

afterEach(() => vi.useRealTimers());

describe("doing a week again", () => {
  it("holds the starter's stage for a week its runs would have moved on", () => {
    const asked = withWeekRepeated(
      starterAt(4, W0),
      starter,
      day(W0, 5),
      true
    )!;
    expect(weekRepeats(asked, day(W0, 5))).toBe(true);
    expect(canRepeatWeek(asked, starter, day(W0, 5))).toBe(true);
    // This week's runs stay as they are.
    expect(sessions(asked)).toEqual(sessions(starterAt(4, W0)));
    const done = ranAllOn(day(W0, 1), day(W0, 3));
    const next = rollOn(asked, starter, 1, done);
    expect(next.runPlan?.stage).toBe(4);
    expect(sessions(next)).toEqual(Array(3).fill("run_walk_4"));
    const said = starterProgress(next, starter.starterGoal, done)!;
    // Counted afresh, and said to repeat.
    expect(said).toMatchObject({
      runsThisStage: 0,
      repeated: true,
      repeating: false,
    });
    // Once: two more full runs move it on.
    const after = rollOn(next, starter, 2, [
      ...done,
      ...ranAllOn(day(week(1), 1), day(week(1), 3)),
    ]);
    expect(after.runPlan).toEqual(starterRunPlan(5, week(2)));
  });

  it("can be taken back, and moves on as it would have", () => {
    const asked = withWeekRepeated(
      starterAt(4, W0),
      starter,
      day(W0, 5),
      true
    )!;
    const back = withWeekRepeated(asked, starter, day(W0, 5), false)!;
    expect(back).toEqual(starterAt(4, W0));
    expect(
      rollOn(back, starter, 1, ranAllOn(day(W0, 1), day(W0, 3))).runPlan?.stage
    ).toBe(5);
  });

  it("isn't offered on the last stage, for a week gone, or while something hurts", () => {
    expect(canRepeatWeek(starterAt(9, W0), starter, W0)).toBe(false);
    expect(canRepeatWeek(starterAt(4, W0), starter, week(1))).toBe(false);
    const sore = starterAt(4, W0);
    sore.runPlan!.pause = { kind: "sore", since: W0, askedWeek: W0 };
    expect(canRepeatWeek(sore, starter, W0)).toBe(false);
    expect(withWeekRepeated(sore, starter, W0, true)).toBeNull();
    // Someone who has been running has no ladder.
    const regular = { ...rolling, runFrequency: "regular" } as UserProfile;
    expect(canRepeatWeek(rollingAt(2), regular, week(2))).toBe(false);
  });

  it("holds a new runner's run-walk stage, and then the build's minutes", () => {
    const third = rollingAt(2);
    expect(sessions(third)).toEqual(Array(3).fill("run_walk_3"));
    const again = rollOn(
      withWeekRepeated(third, rolling, week(2), true)!,
      rolling,
      3,
      twoAWeek(3)
    );
    expect(sessions(again)).toEqual(Array(3).fill("run_walk_3"));

    // The first week of the build, and the same runs again.
    const building = rollingAt(6);
    const runs = twoAWeek(7);
    expect(canRepeatWeek(building, rolling, week(6))).toBe(true);
    const moved = sessions(rollOn(building, rolling, 7, runs));
    const held = sessions(
      rollOn(
        withWeekRepeated(building, rolling, week(6), true)!,
        rolling,
        7,
        runs
      )
    );
    expect(held).not.toEqual(moved);
    expect(held).toEqual(sessions(building));
  });

  it("knows a run stopped early this week, saved or marked by hand", () => {
    const plan = starterAt(3, W0);
    const today = day(W0, 4);
    const [saved] = ranAllOn(day(W0, 1));
    expect(stoppedEarlyThisWeek([saved], plan, today)).toBe(false);
    const short = { ...saved, ranAll: "short" as const };
    expect(stoppedEarlyThisWeek([short], plan, today)).toBe(true);
    expect(stoppedEarlyThisWeek([short], plan, week(1))).toBe(false);
    const marked = {
      ...plan,
      manualCompletions: {
        [plan.runDays![0].id!]: { completedAt: 0, ranAll: "short" as const },
      },
    } as ProgramState;
    expect(stoppedEarlyThisWeek([], marked, today)).toBe(true);
  });
});

describe("the session before", () => {
  it("is the last one, past a twin of the same length", () => {
    const place = (stage: number) =>
      ladderPlace(starterAt(stage, W0), starter, W0);
    expect(sessionBefore(place(1))).toBeNull();
    expect(sessionBefore(place(3))).toBe("run_walk_2");
    // Run-walk 6 and Run 20 min are the same run.
    expect(sessionBefore(place(7))).toBe("run_walk_5");
    expect(sessionBefore(place(8))).toBe("run_nonstop_20");
    expect(sessionBefore(ladderPlace(rollingAt(2), rolling, week(2)))).toBe(
      "run_walk_2"
    );
    expect(sessionBefore(null)).toBeNull();
  });

  it("doesn't count to move on, whatever its answer", () => {
    const [yes] = ranAllOn(day(W0, 1));
    const run = { ...yes, templateId: "run_walk_3" };
    expect(countsForLadder(run, "run_walk_5")).toBe(false);
    const { ranAll: _, ...unanswered } = run;
    expect(
      countsForLadder({ ...unanswered, duration: 60 * 60 }, "run_walk_5")
    ).toBe(false);
    expect(countsForLadder(run, "run_walk_3")).toBe(true);
    expect(
      countsForLadder({ ...yes, templateId: "run_walk_6" }, "run_nonstop_20")
    ).toBe(true);
    // Stage 5's week with stage 3's session on both days stays at 5.
    expect(
      rollOn(
        starterAt(5, W0),
        starter,
        1,
        ranAllOn(day(W0, 1), day(W0, 3)).map((r) => ({
          ...r,
          templateId: "run_walk_3",
        }))
      ).runPlan?.stage
    ).toBe(5);
  });
});

describe("coming back", () => {
  const reading = (today: string, recentRuns: DatedRun[] | null) => ({
    today,
    recentLayoff: "detrained" as const,
    recentRuns,
  });
  /** The starter at stage 5, last run on the Thursday of the week before
   *  `W0`, with the app next opened on `today`. */
  const lastRuns = ranAllOn(day(week(-1), 1), day(week(-1), 3));
  const openedOn = (today: string, who = starter, from = starterAt(5, W0)) => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(parseLocalDate(today).getTime() + 12 * 3600 * 1000);
    return rollRunWeeks(
      from,
      who,
      localWeekKey(parseLocalDate(today)),
      "detrained",
      lastRuns
    ).state;
  };

  it("picks up with the plan's own session, not 20 minutes without a walk", () => {
    // Two weeks and more away on stage 2.
    const today = day(week(2), 0);
    const plan = openedOn(today, starter, starterAt(2, W0));
    expect(returnQuestion(plan, starter, today, 18)).toBeNull();
    expect(returnRun(plan, starter, today)).toEqual({
      templateId: "run_walk_2",
      planned: true,
    });
    // On a run day it is that day's run.
    expect(returnRun(plan, starter, day(week(2), 1))).toMatchObject({
      templateId: "run_walk_2",
      scheduledRunId: plan.runDays![0].id,
    });
  });

  it("is the short easy run where the plan's next is long, hard or not there", () => {
    const easy = { templateId: "easy_20", planned: false };
    expect(returnRun(null, rolling, W0)).toEqual(easy);
    expect(returnRun(state({ runDays: [] }), rolling, W0)).toEqual(easy);
    const run = scheduleStarterWeek({
      weekSchedule: SCHEDULE,
      weekStart: W0,
      stage: 1,
    })[0];
    for (const templateId of ["long_10k", "tempo_5k", "easy_30_strides"])
      expect(
        returnRun(
          state({ runDays: [{ ...run, templateId }] }),
          { ...rolling, runFrequency: "regular" } as UserProfile,
          W0
        )
      ).toEqual(easy);
  });

  it("asks after three weeks, two back or where they left off, before the plan has stepped", () => {
    // Thursday, three weeks to the day: two whole weeks empty.
    const today = day(week(2), 3);
    const plan = openedOn(today);
    expect(plan.runPlan?.stage).toBe(5);
    expect(returnQuestion(plan, starter, today, 20)).toBeNull();
    expect(returnQuestion(plan, starter, today, 21)).toEqual({
      back: { stage: 3, templateId: "run_walk_3" },
      leftOff: { stage: 5, templateId: "run_walk_5" },
    });
    const back = withReturnStage(
      plan,
      starter,
      "back",
      21,
      reading(today, lastRuns)
    )!;
    expect(back.runPlan).toEqual(starterRunPlan(3, week(2)));
    // From today: the week's days gone stay as they were.
    expect(
      back.runDays!.filter((r) => r.date! >= today).map((r) => r.templateId)
    ).toEqual(["run_walk_3", "run_walk_3"]);
    expect(returnQuestion(back, starter, today, 21)).toBeNull();
    // The week it was said in ends empty: it isn't stepped back again.
    expect(rollOn(back, starter, 3, lastRuns).runPlan?.stage).toBe(3);
  });

  it("has stepped back by itself after the third empty week, and can go back up", () => {
    const today = day(week(4), 2);
    const plan = openedOn(today);
    expect(plan.runPlan).toMatchObject({ stage: 3, leftOff: 4 });
    // The fifth stage began as the break did, and was never run.
    const question = returnQuestion(plan, starter, today, 34)!;
    expect(question).toMatchObject({
      back: { stage: 3 },
      leftOff: { stage: 4 },
    });
    const kept = withReturnStage(
      plan,
      starter,
      "left-off",
      34,
      reading(today, null)
    )!;
    expect(kept.runPlan).toEqual(starterRunPlan(4, week(4)));
    const back = withReturnStage(
      plan,
      starter,
      "back",
      34,
      reading(today, lastRuns)
    )!;
    expect(back.runPlan).toEqual(starterRunPlan(3, week(4)));
  });

  it("asks nothing on the first stage", () => {
    const today = day(week(4), 2);
    const plan = openedOn(today, starter, starterAt(1, W0));
    expect(returnQuestion(plan, starter, today, 34)).toBeNull();
    expect(returnRun(plan, starter, today).templateId).toBe("run_walk_1");
  });

  it("does the same for a new runner on a plan with no race date", () => {
    // Four done weeks, then away from the fifth.
    const runs = twoAWeek(4);
    let plan = rollingAt(4, runs);
    expect(sessions(plan)[0]).toBe("run_walk_5");
    for (let n = 5; n <= 8; n++) plan = rollOn(plan, rolling, n, runs);
    const today = day(week(8), 1);
    const stageOf = (s: ProgramState) =>
      runWalkStage(week(8), planNewRunnerUntil(rolling, s.runPlan));
    expect(stageOf(plan)).toBe(3);
    expect(returnQuestion(plan, rolling, today, 34)).toMatchObject({
      back: { stage: 3 },
      leftOff: { stage: 4 },
    });
    const kept = withReturnStage(
      plan,
      rolling,
      "left-off",
      34,
      reading(today, runs)
    )!;
    expect(stageOf(kept)).toBe(4);
    expect(sessions(kept).every((id) => id === "run_walk_4")).toBe(true);
    expect(returnQuestion(kept, rolling, today, 34)).toBeNull();
    const back = withReturnStage(
      plan,
      rolling,
      "back",
      34,
      reading(today, runs)
    )!;
    expect(stageOf(back)).toBe(3);
    expect(returnRun(back, rolling, today).templateId).toBe("run_walk_3");
  });

  it("leaves a race plan to its own sheet", () => {
    const racing = {
      ...rolling,
      runMode: "race_prep",
      raceGoal: { distance: "10k", targetDate: week(20) },
    } as unknown as UserProfile;
    expect(
      returnQuestion(rollingAt(3), racing, day(week(3), 3), 40)
    ).toBeNull();
  });
});

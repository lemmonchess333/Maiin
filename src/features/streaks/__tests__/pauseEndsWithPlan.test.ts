/**
 * A pause that ends with its plan keeps the days it held (D2).
 *
 * The days of a live pause are read from `runPlan.pause`; once it is over,
 * from `ProgramState.runsOff`. Better and Worse record them. A pause also ends
 * with no word from the person, when its plan does: free running chosen, a
 * missed race let go by the server, recovery ended early, a starter goal
 * finished. Each of those dropped the days, and 21 days held through ten ill
 * ones read 0.
 */
import { describe, expect, it, vi } from "vitest";
import { createRequire } from "node:module";

vi.mock("firebase/firestore");
vi.mock("@/lib/firebase", () => ({ db: {}, auth: { currentUser: null } }));

import type { UserProfile } from "@/lib/auth";
import {
  addLocalDays,
  localDateString,
  parseLocalDate,
} from "@/lib/dateHelpers";
import { withOffRecorded, type OffRecord, type RunPause } from "@/lib/runPause";
import {
  buildPlan,
  type PlanBuilderInput,
} from "@/features/program/planBuilder";
import type { ProgramState } from "@/features/program/programTypes";
import { rollRunWeeks } from "@/features/program/weekRollover";
import { quietDays } from "../restDays";
import { computeStreakState } from "../useStreaks";

const require = createRequire(import.meta.url);
const server = {
  ...(require("../../../../functions/lib/runsOff") as {
    offRecorded: (
      state: unknown,
      today: string
    ) => ProgramState["runsOff"] | undefined;
  }),
  ...(require("../../../../functions/lib/raceReconciliation") as {
    decideReconciliationActions: (
      profile: unknown,
      state: unknown,
      runs: unknown[],
      nowMs: number
    ) => { payload: Partial<ProgramState> | null };
  }),
  ...(require("../../../../functions/lib/programCommands") as {
    applyProgramCommand: (args: {
      state: unknown;
      profile: unknown;
      command: unknown;
      now: number;
    }) => { state: ProgramState };
  }),
};

const plus = (day: string, days: number) =>
  localDateString(addLocalDays(parseLocalDate(day), days));
/** A Monday. 21 days logged, ill from the 22nd, still ill ten days on. */
const START = "2026-05-04";
const ILL = plus(START, 21);
const TODAY = plus(START, 31);
const LOGGED = new Set(Array.from({ length: 21 }, (_, n) => plus(START, n)));
const HELD = [{ from: ILL, until: TODAY, lifts: true }];
const pause = { kind: "ill", since: ILL, askedWeek: ILL } as RunPause;

const input = (over: Partial<PlanBuilderInput> = {}): PlanBuilderInput => ({
  primaryGoal: "hypertrophy",
  nutritionPhase: "recomp",
  experience: "intermediate",
  liftDays: 3,
  preferredSplit: "full_body",
  runMode: "race_prep",
  weeklyRunDays: 3,
  raceGoal: { distance: "10k", targetDate: plus(TODAY, 60) },
  equipment: "full_gym",
  injuries: [],
  currentDate: START,
  ...over,
});
const racing = buildPlan(input());
const ill: ProgramState = {
  ...racing.programState,
  runDays: [],
  runPlan: { ...racing.programState.runPlan!, pause },
};

it("a crowded week keeps its removed days as rest after rollover", () => {
  const { programState, weekSchedule } = racing;
  const run = programState.runDays!.find((r) =>
    weekSchedule.some((s) => s.day === r.dayIndex && s.type === "run")
  )!;
  expect(run.date).toBeTruthy();
  const reduced: ProgramState = {
    ...programState,
    runDays: programState.runDays!.map((r) =>
      r === run ? { ...r, status: "skipped", skipReason: "crowded" } : r
    ),
  };
  const profile = {
    runMode: "race_prep",
    raceGoal: input().raceGoal,
    weekSchedule,
    experience: "intermediate",
    weeklyRunDaysTarget: 3,
  } as UserProfile;
  const monday = plus(START, 7);
  const rolled = rollRunWeeks(reduced, profile, monday, "none").state;
  expect(rolled.restedRunDays).toContain(run.date);
  const { rest } = quietDays(
    { profile, startKey: START, programState: rolled },
    START,
    monday,
    monday
  );
  expect(rest.has(run.date!)).toBe(true);
});

const streakOn = (
  state: ProgramState,
  weekSchedule: typeof racing.weekSchedule,
  today = TODAY
) => {
  const { rest, held } = quietDays(
    { profile: { weekSchedule }, startKey: START, programState: state },
    START,
    today,
    today
  );
  return computeStreakState(LOGGED, null, parseLocalDate(today), rest, held)
    .savable;
};

describe("a pause that ends with its plan", () => {
  it("holds 21 days while it stands", () => {
    expect(streakOn(ill, racing.weekSchedule)).toBe(21);
  });

  it("keeps the days when free running is chosen while ill", () => {
    const saved = buildPlan(
      input({
        runMode: "freeform",
        weeklyRunDays: 0,
        raceGoal: undefined,
        currentDate: TODAY,
        preserveHistory: true,
        existingState: ill,
      })
    );
    expect(saved.programState.runPlan).toBeUndefined();
    expect(saved.programState.runsOff).toEqual(HELD);
    // The 21, and today, a rest day of the lifts left.
    expect(streakOn(saved.programState, saved.weekSchedule)).toBe(22);
  });

  it("records nothing while the plan and its pause go on", () => {
    const saved = buildPlan(
      input({ currentDate: TODAY, preserveHistory: true, existingState: ill })
    );
    expect(saved.programState.runPlan!.pause).toMatchObject(pause);
    expect(saved.programState.runsOff).toBeUndefined();
  });

  it("keeps the days when the server lets a missed race go", () => {
    const raceDate = plus(TODAY, -16);
    const goal = { distance: "10k", targetDate: raceDate };
    const missed = {
      ...ill,
      runPlan: { ...ill.runPlan, raceGoal: goal },
      runDays: [
        { id: "race", type: "race", date: raceDate, status: "race_no_show" },
      ],
    };
    const { payload } = server.decideReconciliationActions(
      { runMode: "race_prep", raceGoal: goal, timezone: "Europe/London" },
      missed,
      [],
      Date.parse(`${TODAY}T04:00:00Z`)
    );
    expect(payload!.runPlan!.pause).toBeNull();
    expect(payload!.runsOff).toEqual(HELD);
    expect(
      streakOn({ ...ill, ...payload } as ProgramState, racing.weekSchedule)
    ).toBe(21);
  });

  it("keeps them when recovery ends early", () => {
    const goal = { distance: "10k", targetDate: plus(ILL, -1) };
    const { state } = server.applyProgramCommand({
      state: {
        ...ill,
        runPlan: {
          ...ill.runPlan,
          raceGoal: goal,
          phase: "recovery",
          recoveryEndDate: plus(TODAY, 3),
        },
      },
      profile: { runMode: "race_prep", raceGoal: goal },
      command: {
        kind: "skipRecoveryEarly",
        commandId: "0123456789abcdef0123456789abcdef",
      },
      now: Date.parse(`${TODAY}T12:00:00Z`),
    });
    expect(state.runPlan).toBeUndefined();
    expect(state.runsOff).toEqual(HELD);
  });

  it("keeps them when the week that finishes a starter goal is left", () => {
    // Run in full on the Monday and Wednesday, ill from the Thursday.
    const starter = buildPlan(
      input({ runMode: "starter", raceGoal: undefined })
    );
    const since = plus(START, 3);
    const profile = {
      runMode: "starter",
      weekSchedule: starter.weekSchedule,
      experience: "intermediate",
    } as unknown as UserProfile;
    const rolled = rollRunWeeks(
      {
        ...starter.programState,
        runPlan: {
          ...starter.programState.runPlan!,
          stage: 9,
          stageStartedWeek: START,
          pause: { ...pause, since },
        },
      },
      profile,
      plus(START, 7),
      "none",
      [0, 2].map((n) => ({
        date: plus(START, n),
        distance: 6000,
        duration: 40 * 60,
        ranAll: "all" as const,
      }))
    );
    expect(rolled.starterFinishedOn).toBe(plus(START, 2));
    expect(rolled.state.runPlan).toBeUndefined();
    expect(rolled.state.runsOff).toEqual([
      { from: since, until: plus(START, 7), lifts: true },
    ]);
  });
});

describe("the server records a stretch as the app does", () => {
  const spells = (n: number) =>
    Array.from({ length: n }, (_, i) => ({
      from: plus(START, -40 + 2 * i),
      until: plus(START, -39 + 2 * i),
    }));
  const cases: OffRecord[] = [
    {},
    { runsOff: spells(2) },
    ...(["ill", "stopped", "sore", "cold", "ladder"] as const).map((kind) => ({
      runPlan: { pause: { ...pause, kind } },
    })),
    // Said today: no day has been held yet.
    { runPlan: { pause: { ...pause, since: TODAY } } },
    // The newest twelve are kept.
    { runPlan: { pause }, runsOff: spells(12) },
  ];

  it.each(cases)("%j", (state) => {
    expect(server.offRecorded(state, TODAY)).toEqual(
      withOffRecorded(state, TODAY).runsOff
    );
  });
});

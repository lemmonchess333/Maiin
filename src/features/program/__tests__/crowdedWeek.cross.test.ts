/**
 * D1: "My week is crowded" is read in four places, and each has its own
 * copy of what a run taken out of the week is: the phone while the save is
 * on its way (`crowdedWeek.ts`), the server that saves it
 * (`programCommands.js`), the Monday check (`fellBehindWeek.js`) and the
 * week every screen counts (`trainingWeek.ts`). Run here end to end on the
 * plan setup builds, so the four can't come apart.
 */
import { createRequire } from "node:module";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  cutCrowdedRuns,
  planCrowdedWeek,
  restoreCrowdedRuns,
} from "@/lib/crowdedWeek";
import type { UserProfile } from "@/lib/auth";
import {
  addLocalDays,
  localDateString,
  localWeekKey,
  parseLocalDate,
} from "@/lib/dateHelpers";
import type { OnboardingDraft } from "@/lib/onboardingDraft";
import { buildOnboardingPlan } from "@/lib/onboardingPlan";
import { isNotThisWeek } from "@/lib/scheduledRunStatus";
import { trainingWeek } from "@/lib/trainingWeek";
import { migrateProgramState } from "../migrations";
import { normalizeProgramState, type ProgramState } from "../programTypes";
import { easeWeekKey } from "../reductionWeek";
import { rollRunWeeks } from "../weekRollover";

const require_ = createRequire(import.meta.url);
const commands = require_("../../../../functions/lib/programCommands") as {
  applyProgramCommand: (args: {
    state: unknown;
    profile: unknown;
    command: unknown;
    now: number;
  }) => { state: ProgramState };
};
const mondayCheck = require_("../../../../functions/lib/fellBehindWeek") as {
  plannedRunsInWeek: (
    profile: unknown,
    state: unknown,
    weekKey: string
  ) => number | null;
};

/** A Monday. */
const START = "2026-09-07";
const shift = (date: string, days: number) =>
  localDateString(addLocalDays(parseLocalDate(date), days));

afterEach(() => {
  vi.useRealTimers();
});

function onDay<T>(day: string, run: () => T): T {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(parseLocalDate(day).getTime() + 12 * 3600 * 1000);
  try {
    return run();
  } finally {
    vi.useRealTimers();
  }
}

const draft: OnboardingDraft = {
  step: 7,
  primaryGoal: "hypertrophy",
  daysPerWeek: 2,
  equipment: "full_gym",
  runFrequency: "regular",
  runMode: "race_prep",
  weeklyRunDays: 5,
  raceDistance: "half",
  raceTargetDate: shift(START, 14 * 7 + 6),
  injuries: ["none"],
  gender: "male",
  heightCm: 175,
  weightKg: 75,
  heightUnit: "cm",
  weightUnit: "kg",
  trainingWhy: "",
  experience: "intermediate",
};

const { state: PLAN, profile: PROFILE } = onDay(START, () => {
  const plan = buildOnboardingPlan(draft, "recomp", START);
  return {
    state: migrateProgramState(
      normalizeProgramState(plan.programState),
      localWeekKey(parseLocalDate(START))
    ),
    profile: {
      uid: "u",
      ...plan.profileUpdates,
    } as unknown as UserProfile,
  };
});

let sent = 0;
const send = (
  state: ProgramState,
  kind: string,
  over: Record<string, unknown> = {}
) =>
  commands.applyProgramCommand({
    state,
    profile: {},
    command: {
      kind,
      commandId: `cross-crowded-week-${String(++sent).padStart(4, "0")}`,
      expectedWeekNumber: state.weekNumber,
      expectedWeekKey: easeWeekKey(state) ?? localWeekKey(),
      ...over,
    },
    now: 1_760_000_000_000,
  }).state;

const cutTo = (keep: number) => {
  const week = planCrowdedWeek(PLAN.runDays!, START, keep, {
    isDone: () => false,
    returning: false,
  })!;
  const ids = week.out.map((run) => run.id);
  return { ids, saved: send(PLAN, "applyCrowdedWeek", { runDayIds: ids }) };
};

const planned = (state: ProgramState, today: string) =>
  trainingWeek({
    weekKey: START,
    profile: PROFILE,
    programState: state,
    workouts: [],
    runs: [],
    now: parseLocalDate(today),
  }).runs.planned;

describe("a crowded week, on the phone and on the server", () => {
  it("is the same week in both, for every number of runs kept", () => {
    expect(PLAN.runDays).toHaveLength(5);
    for (const keep of [1, 2, 3, 4]) {
      const { ids, saved } = cutTo(keep);
      expect(cutCrowdedRuns(PLAN.runDays!, new Set(ids))).toEqual(
        saved.runDays
      );
      expect(saved.runDays!.filter(isNotThisWeek)).toHaveLength(5 - keep);
      const back = send(saved, "revertCrowdedWeek").runDays;
      expect(restoreCrowdedRuns(saved.runDays!)).toEqual(back);
      expect(back).toEqual(PLAN.runDays);
    }
  });

  it("plans the runs kept, on Home and at Monday's check, before and after the rollover", () => {
    const { saved } = cutTo(2);
    expect(planned(saved, START)).toBe(2);
    expect(mondayCheck.plannedRunsInWeek(PROFILE, saved, START)).toBe(2);

    const monday = shift(START, 7);
    const next = onDay(monday, () =>
      rollRunWeeks(saved, PROFILE, monday, "none", null)
    ).state;
    // The next week is the plan's: nothing is out of it.
    expect(next.runDays!.every((rd) => rd.date! >= monday)).toBe(true);
    expect(next.runDays!.some(isNotThisWeek)).toBe(false);
    expect(planned(next, monday)).toBe(2);
    expect(mondayCheck.plannedRunsInWeek(PROFILE, next, START)).toBe(2);
  });
});

/**
 * An easier week and a lighter week belong to the calendar week they were
 * taken in (audit H19, and the gap #3727 left): the server's commands take
 * and check the snapshot, the client's week engine rolls the plan on, and
 * each reads the other's half. Run here end to end, the server's reducer
 * feeding the client's rollover and back, so a change to either side's
 * half of the handshake shows.
 *
 * The snapshots were held to the lift week's NUMBER, which a week with no
 * lift trained holds and "Start next week" moves mid-week. So a run-only
 * plan, whose number never moves, eased once and was refused every week
 * after; a quiet lift week kept the last week's snapshot; and an easier
 * week taken before "Start next week" lost its Undo and could be taken
 * again.
 */
import { createRequire } from "node:module";
import { afterEach, describe, expect, it, vi } from "vitest";
import { buildOnboardingPlan } from "@/lib/onboardingPlan";
import type { OnboardingDraft } from "@/lib/onboardingDraft";
import {
  addLocalDays,
  localDateString,
  localWeekKey,
  parseLocalDate,
} from "@/lib/dateHelpers";
import type { UserProfile } from "@/lib/auth";
import { normalizeProgramState, type ProgramState } from "../programTypes";
import { migrateProgramState } from "../migrations";
import { advanceWeek } from "../programEngine";
import { rollLiftWeeks, rollRunWeeks } from "../weekRollover";
import {
  deloadWeekKey,
  easeIsThisWeeks,
  easeWeekKey,
} from "../reductionWeek";

const require = createRequire(import.meta.url);
const server = require("../../../../functions/lib/programCommands") as {
  applyProgramCommand: (args: {
    state: unknown;
    profile: unknown;
    command: unknown;
    now: number;
  }) => { state: ProgramState };
};

/** A Monday. */
const START = "2026-09-07";
const shift = (date: string, days: number) =>
  localDateString(addLocalDays(parseLocalDate(date), days));
const weekOf = (date: string) => localWeekKey(parseLocalDate(date));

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
  daysPerWeek: 3,
  equipment: "full_gym",
  runFrequency: "regular",
  runMode: "race_prep",
  weeklyRunDays: 3,
  raceDistance: "10k",
  raceTargetDate: shift(START, 12 * 7 + 5),
  injuries: ["none"],
  gender: "male",
  ageRange: "25-34",
  heightCm: 175,
  weightKg: 81.5,
  heightUnit: "cm",
  weightUnit: "kg",
  trainingWhy: "",
  experience: "intermediate",
};

/** The plan setup builds on START, as the loader reads it back. */
function build(answers: Partial<OnboardingDraft> = {}) {
  return onDay(START, () => {
    const plan = buildOnboardingPlan({ ...draft, ...answers }, "recomp", START);
    return {
      state: migrateProgramState(
        normalizeProgramState(plan.programState),
        weekOf(START)
      ),
      profile: { uid: "u", ...plan.profileUpdates } as unknown as UserProfile,
    };
  });
}

let ids = 0;
const commandId = () => `cross-snapshot-week-${String(++ids).padStart(4, "0")}`;

function send(state: ProgramState, command: Record<string, unknown>) {
  return server.applyProgramCommand({
    state,
    profile: {},
    command: { commandId: commandId(), ...command },
    now: 1_760_000_000_000,
  }).state;
}

/** "Make this week easier", as the app sends it on `day`: the week's
 *  runs still to come, each made an easy `to`. */
function ease(
  state: ProgramState,
  day: string,
  to = "easy_20"
): ProgramState {
  const swaps = (state.runDays ?? []).filter(
    (rd) => (rd.date ?? "") >= day && rd.templateId !== to
  );
  expect(swaps.length).toBeGreaterThan(0);
  const weekKey = easeWeekKey(state);
  return send(state, {
    kind: "applyEaseWeek",
    expectedWeekNumber: state.weekNumber,
    ...(weekKey ? { expectedWeekKey: weekKey } : {}),
    runSwaps: swaps.map((rd) => ({
      runDayId: String(rd.id ?? rd.dayIndex),
      templateId: to,
    })),
  });
}

function undoEase(state: ProgramState): ProgramState {
  const weekKey = easeWeekKey(state);
  return send(state, {
    kind: "revertEaseWeek",
    expectedWeekNumber: state.weekNumber,
    ...(weekKey ? { expectedWeekKey: weekKey } : {}),
  });
}

const allDone = (s: ProgramState): ProgramState => ({
  ...s,
  workouts: s.workouts.map((d) => ({ ...d, completed: true })),
});

describe("an easier week, by the run week it was taken in", () => {
  it("a run-only plan can ease again the week after an eased week", () => {
    const { state, profile } = build({ daysPerWeek: 0 });
    expect(state.workouts).toEqual([]);
    const eased = ease(state, START);
    expect(easeIsThisWeeks(eased)).toBe(true);

    const monday = shift(START, 7);
    const nextWeek = onDay(monday, () =>
      rollRunWeeks(eased, profile, monday, "none", null)
    ).state;
    expect(easeWeekKey(nextWeek)).toBe(weekOf(monday));
    // No lifts, so the number has not moved: it is still week 1.
    expect(nextWeek.weekNumber).toBe(eased.weekNumber);
    // Last week's snapshot went with last week's runs, so the sheet offers
    // no Undo, and this week can be made easier too.
    expect(nextWeek.easeSnapshot).toBeUndefined();
    expect(easeIsThisWeeks(nextWeek)).toBe(false);
    const easedAgain = ease(nextWeek, monday);
    expect(easedAgain.easeSnapshot?.weekKey).toBe(weekOf(monday));
  });

  it("keeps its Undo after Start next week, and is not taken twice", () => {
    const { state } = build();
    const eased = ease(state, START);
    // Lifts done by Wednesday: "Start next week" moves the lifts on and
    // leaves this week's runs where they are (H21, `advanceToNextWeek`).
    const started = advanceWeek(
      allDone(eased),
      "intermediate",
      weekOf(shift(START, 7))
    );
    expect(started.weekNumber).toBe(eased.weekNumber + 1);
    expect(started.runDays).toEqual(eased.runDays);
    expect(easeIsThisWeeks(started)).toBe(true);
    // The server refuses a second easier week of the same runs...
    expect(() => ease(started, shift(START, 2), "easy_30")).toThrow(
      "You've already made this week easier."
    );
    // ...and the first one's Undo still puts the week back.
    const undone = undoEase(started);
    expect(undone.runDays).toEqual(state.runDays);
    expect(undone.easeSnapshot).toBeUndefined();
  });
});

describe("a lighter week, by the lift week it was taken in", () => {
  it("does not outlive a quiet lift week", () => {
    const { state, profile } = build({
      runFrequency: "none",
      runMode: "freeform",
      weeklyRunDays: 0,
    });
    const weekKey = deloadWeekKey(state);
    const lighter = send(state, {
      kind: "applyDeloadWeek",
      expectedWeekNumber: state.weekNumber,
      ...(weekKey ? { expectedWeekKey: weekKey } : {}),
    });
    expect(lighter.deloadSnapshot?.weekKey).toBe(state.liftWeekKey);

    // Nothing lifted; the rollover holds the number and moves the week.
    const monday = shift(state.liftWeekKey ?? START, 7);
    const rolled = onDay(monday, () =>
      rollLiftWeeks(lighter, profile, weekOf(monday))
    ).state;
    expect(rolled.weekNumber).toBe(lighter.weekNumber);
    expect(rolled.liftWeekKey).toBe(weekOf(monday));
    expect(rolled.deloadSnapshot).toBeUndefined();
    // Nor does the server undo it, from a plan that still carries it.
    expect(() =>
      send(
        { ...rolled, deloadSnapshot: lighter.deloadSnapshot },
        {
          kind: "revertDeloadWeek",
          expectedWeekNumber: rolled.weekNumber,
          expectedWeekKey: rolled.liftWeekKey,
        }
      )
    ).toThrow("There is no deload to undo for this week.");
  });

  it("refuses an offline replay after a quiet week (M31c)", () => {
    const { state, profile } = build({
      runFrequency: "none",
      runMode: "freeform",
      weeklyRunDays: 0,
    });
    // Planned and queued on Sunday, against this week.
    const weekKey = deloadWeekKey(state);
    const queued = {
      kind: "applyDeloadWeek",
      expectedWeekNumber: state.weekNumber,
      ...(weekKey ? { expectedWeekKey: weekKey } : {}),
    };
    const monday = shift(state.liftWeekKey ?? START, 7);
    const rolled = onDay(monday, () =>
      rollLiftWeeks(state, profile, weekOf(monday))
    ).state;
    expect(rolled.weekNumber).toBe(state.weekNumber);
    expect(() => send(rolled, queued)).toThrow(
      "Your training week changed since you started."
    );
  });
});

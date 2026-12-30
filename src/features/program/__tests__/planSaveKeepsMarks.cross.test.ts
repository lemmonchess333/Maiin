/**
 * What a plan save keeps of the week the person is in (audit M27).
 *
 * A Lift plan or Run plan save is `buildPlan` with `preserveHistory`, and
 * `configurePlan` applies the fields it changed (`mergeChangedFields`),
 * deleting any the built plan leaves out. Its literal names every field a
 * save keeps (Blk2), and named only a race plan's runs marked done by hand:
 * a plan with no race date or a starter plan lost them on every save, the
 * week's counts with them, and every save lost the Undo of an easier or a
 * lighter week, after which a second easier week stepped the eased days
 * down again.
 *
 * The easier week here is the server's own command (`applyEaseWeek`, then
 * `revertEaseWeek`), run on the plan the save built, so the snapshot the
 * save keeps is the one the server checks.
 */
import { generateSchedule } from "@/lib/scheduleUtils";
import { createRequire } from "node:module";
import { describe, expect, it } from "vitest";
import {
  addLocalDays,
  localDateString,
  localWeekKey,
  parseLocalDate,
} from "@/lib/dateHelpers";
import { buildPlan, type PlanBuilderInput } from "../planBuilder";
import {
  deloadIsThisWeeks,
  deloadWeekKey,
  easeIsThisWeeks,
  easeWeekKey,
} from "../reductionWeek";
import { advanceWeek } from "../programEngine";
import type {
  ManualCompletion,
  ProgramState,
  ScheduledRunDay,
} from "../programTypes";

const require = createRequire(import.meta.url);
const server = require("../../../../functions/lib/programCommands") as {
  applyProgramCommand: (args: {
    state: unknown;
    profile: unknown;
    command: unknown;
    now: number;
  }) => { state: ProgramState };
};

/** A Monday, and the Wednesday of its week the saves are made on. */
const MONDAY = "2026-10-12";
const shift = (day: string, n: number) =>
  localDateString(addLocalDays(parseLocalDate(day), n));
const WEDNESDAY = shift(MONDAY, 2);

const base: PlanBuilderInput = {
  primaryGoal: "general",
  nutritionPhase: "recomp",
  experience: "intermediate",
  liftDays: 3,
  preferredSplit: "full_body",
  runMode: "freeform",
  weeklyRunDays: 4,
  equipment: "full_gym",
  injuries: [],
  currentDate: MONDAY,
};

const rolling: PlanBuilderInput = { ...base, rollingGoal: "build_10k" };
const starter: PlanBuilderInput = {
  ...base,
  runMode: "starter",
  weeklyRunDays: 3,
  // Chosen days with a Tuesday run, so the week has one before Wednesday: a
  // new plan of three and three now runs on Wednesday and Sunday.
  weekSchedule: generateSchedule(3, 3),
};

/** The plan made on Monday, with its first run of the week (Monday's or
 *  Tuesday's, gone by Wednesday) marked done by hand. The entry carries
 *  more than `completedAt`, as one paired with a saved run by a tap does
 *  (#3719): a save keeps whole entries. */
function markedOnMonday(input: PlanBuilderInput) {
  const made = buildPlan(input);
  const marked = (made.programState.runDays ?? []).find(
    (run) => run.date! < WEDNESDAY
  );
  expect(marked, "the anchor: a run before Wednesday").toBeDefined();
  const entry = {
    completedAt: 1_760_000_000_000,
    savedRunId: "run-1",
  } as ManualCompletion;
  const existing: ProgramState = {
    ...made.programState,
    manualCompletions: { [marked!.id!]: entry },
  };
  return { made, existing, marked: marked!, entry };
}

/** The saves the person can make on Wednesday, each with what it changes. */
const saves = (input: PlanBuilderInput, existing: ProgramState) => ({
  "a Lift plan save": buildPlan({
    ...input,
    currentDate: WEDNESDAY,
    preserveHistory: true,
    existingState: existing,
    previousExperience: input.experience,
    equipment: "home_gym",
  }),
  "a Run plan save": buildPlan({
    ...input,
    currentDate: WEDNESDAY,
    preserveHistory: true,
    existingState: existing,
    previousExperience: input.experience,
    runTuning: { volume: "lighter", difficulty: "standard" },
  }),
});

describe("a plan save keeps the runs marked done by hand (M27)", () => {
  for (const [name, input] of [
    ["a plan with no race date", rolling],
    ["a starter plan", starter],
  ] as const) {
    it(`${name} keeps its mark across a Lift plan save and a Run plan save`, () => {
      const { existing, marked, entry } = markedOnMonday(input);
      for (const [save, saved] of Object.entries(saves(input, existing))) {
        const state = saved.programState;
        expect(
          state.runDays?.some((run) => run.id === marked.id),
          `${save}: the marked run is still the week's`
        ).toBe(true);
        expect(state.manualCompletions, save).toEqual({
          [marked.id!]: entry,
        });
        expect(state.manualCompletions?.[marked.id!], save).toBe(entry);
      }
    });
  }

  it("drops a mark whose run the save took out, and keeps one from an earlier week", () => {
    // A starter week is laid again from today: a run of a week the rollover
    // left behind goes, and its mark with it (P19). One of this week's done
    // ahead of its day stays, with its mark: the new week doesn't ask again
    // for what is done.
    const { existing, marked } = markedOnMonday(starter);
    const lastWeek = `runday_${shift(MONDAY, -7)}_2_easy_30`;
    const gone = {
      ...existing,
      runDays: [
        ...(existing.runDays ?? []),
        {
          ...marked,
          id: "runday_gone",
          weekKey: shift(MONDAY, -7),
          date: shift(MONDAY, -4),
          dayIndex: 4,
        } as ScheduledRunDay,
        // Thursday's, which no week laid today holds.
        {
          ...marked,
          id: "runday_ahead",
          date: shift(MONDAY, 3),
          dayIndex: 4,
        } as ScheduledRunDay,
      ],
      manualCompletions: {
        ...existing.manualCompletions,
        runday_gone: { completedAt: 1 },
        runday_ahead: { completedAt: 3 },
        [lastWeek]: { completedAt: 2 },
      },
    };
    const saved = saves(starter, gone)["a Lift plan save"].programState;
    const has = (id: string) => saved.runDays?.some((run) => run.id === id);
    expect(has("runday_gone")).toBe(false);
    expect(has("runday_ahead")).toBe(true);
    expect(Object.keys(saved.manualCompletions ?? {}).sort()).toEqual(
      [marked.id!, lastWeek, "runday_ahead"].sort()
    );
  });

  it("a fresh plan starts with none", () => {
    const { existing } = markedOnMonday(rolling);
    const fresh = buildPlan({
      ...rolling,
      currentDate: WEDNESDAY,
      existingState: existing,
    });
    expect(fresh.programState.manualCompletions).toBeUndefined();
  });
});

describe("a plan save keeps this week's easier or lighter week (M27)", () => {
  const NOW = 1_760_000_000_000;
  // As the app sends it: the week it is for (useProgram).
  const command = (kind: string, state: ProgramState, extra = {}) => ({
    kind,
    commandId: `m27-${kind}-${state.weekNumber}-0001`,
    expectedWeekNumber: state.weekNumber,
    expectedWeekKey:
      (kind.endsWith("EaseWeek") ? easeWeekKey(state) : deloadWeekKey(state)) ??
      localWeekKey(),
    ...extra,
  });
  const run = (state: ProgramState, cmd: unknown) =>
    server.applyProgramCommand({ state, profile: {}, command: cmd, now: NOW })
      .state;

  it("an easier week's Undo survives a settings save in the same week", () => {
    const { existing } = markedOnMonday(rolling);
    // Eased on Wednesday: Saturday's run steps down.
    const later = (existing.runDays ?? []).find(
      (day) => day.date! > WEDNESDAY && day.templateId !== "easy_20"
    )!;
    expect(later, "the anchor: a run still to come").toBeDefined();
    const eased = run(
      existing,
      command("applyEaseWeek", existing, {
        runSwaps: [{ runDayId: later.id, templateId: "easy_20" }],
      })
    );
    expect(easeIsThisWeeks(eased)).toBe(true);

    for (const [save, saved] of Object.entries(saves(rolling, eased))) {
      const state = saved.programState;
      expect(state.easeSnapshot, save).toEqual(eased.easeSnapshot);
      expect(
        state.runDays?.find((day) => day.id === later.id)?.templateId,
        `${save}: the eased run stays eased`
      ).toBe("easy_20");
      // A second easier week is refused: the eased days aren't stepped
      // down again.
      expect(
        () =>
          run(
            state,
            command("applyEaseWeek", state, {
              runSwaps: [{ runDayId: later.id, templateId: "easy_15" }],
            })
          ),
        save
      ).toThrow(/already made this week easier/);
      // And Undo puts the run back.
      const undone = run(state, command("revertEaseWeek", state));
      expect(
        undone.runDays?.find((day) => day.id === later.id)?.templateId,
        save
      ).toBe(later.templateId);
    }
  });

  it("a lighter week taken keeps its snapshot, which the rollover counts", () => {
    const { existing } = markedOnMonday(rolling);
    const lighter = run(existing, command("applyDeloadWeek", existing));
    expect(deloadIsThisWeeks(lighter)).toBe(true);
    for (const [save, saved] of Object.entries(saves(rolling, lighter))) {
      const state = saved.programState;
      expect(state.deloadSnapshot, save).toEqual(lighter.deloadSnapshot);
      // The rollover counts it as the cycle's lighter week (Lift4 (9)): the
      // next week is the next cycle's first, not week 2 of this one with
      // another lighter week two trained weeks on.
      const trained = {
        ...state,
        workouts: state.workouts.map((day) => ({ ...day, completed: true })),
      };
      expect(advanceWeek(trained, "intermediate").weekNumber, save).toBe(5);
    }
  });

  it("leaves a snapshot from an earlier week behind", () => {
    const { existing } = markedOnMonday(rolling);
    const stale = {
      ...existing,
      weekNumber: 3,
      easeSnapshot: { weekNumber: 2, runDays: [], appliedAt: 1 },
      deloadSnapshot: {
        weekNumber: 2,
        workouts: [],
        runDays: [],
        currentPhase: "progression",
        appliedAt: 1,
      },
    } as ProgramState;
    const saved = saves(rolling, stale)["a Run plan save"].programState;
    expect(saved.easeSnapshot).toBeUndefined();
    expect(saved.deloadSnapshot).toBeUndefined();
  });
  it("leaves last calendar week's snapshot behind when the number held (H19)", () => {
    // A week with no lift trained holds the week number, so a snapshot
    // from last week has this week's number. Held to the number, the save
    // carried it: last week's Undo was offered over this week's runs, and
    // this week could not be made easier.
    const { existing } = markedOnMonday(rolling);
    const lastWeek = shift(MONDAY, -7);
    const stale = {
      ...existing,
      easeSnapshot: {
        weekNumber: existing.weekNumber,
        weekKey: lastWeek,
        runDays: [],
        appliedAt: 1,
      },
      deloadSnapshot: {
        weekNumber: existing.weekNumber,
        weekKey: lastWeek,
        workouts: [],
        runDays: [],
        currentPhase: "progression",
        appliedAt: 1,
      },
    } as ProgramState;
    for (const [save, saved] of Object.entries(saves(rolling, stale))) {
      expect(saved.programState.easeSnapshot, save).toBeUndefined();
      expect(saved.programState.deloadSnapshot, save).toBeUndefined();
    }
  });
});

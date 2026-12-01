import { describe, it, expect } from "vitest";
import { createRequire } from "node:module";

import {
  legacyInstanceId,
  normalizeProgramState,
  transitionStatus,
} from "@/features/program/programTypes";
import { workoutDaySignature } from "@/features/program/programCommandPrecondition";
import type { ScheduledRunDay } from "@/features/program/programTypes";
import {
  getScheduledRunStatus,
  isScheduledRunEditable,
} from "@/lib/scheduledRunStatus";
import type { AnyScheduledRunStatus } from "@/lib/scheduledRunStatus";
import {
  deloadIsThisWeeks,
  deloadWeekKey,
  easeIsThisWeeks,
  easeWeekKey,
  runWeekKeyOf,
} from "@/features/program/reductionWeek";

/**
 * Parity guard (packet 18): the Cloud-Functions programme reducer
 * (functions/lib/programCommands.js) mirrors the client run-day transition
 * table + status helpers so one server transaction can apply the same rules
 * the client renders. These copies MUST agree; this test is the lockstep pin
 * (the sanctioned mitigation for the tested-copy-vs-running-copy rule). If a
 * transition rule changes on one side and not the other, this fails.
 */
const require = createRequire(import.meta.url);
const cf = require("../../../../functions/lib/programCommands") as {
  transitionStatus: (from: string, to: string) => boolean;
  getScheduledRunStatus: (rd: unknown) => string;
  isScheduledRunEditable: (status: string) => boolean;
  workoutDaySignature: (day: unknown) => string;
  normalizeForReducer: (state: unknown) => { workouts: unknown[] };
  legacyInstanceId: (d: number, i: number, exerciseId: string) => string;
};

const STATUSES: AnyScheduledRunStatus[] = [
  "planned",
  "race_no_show",
  "skipped",
  "completed_exact",
  "completed_modified",
  "completed_late",
];

describe("CF reducer ↔ client parity", () => {
  it("transitionStatus agrees across every from×to pair", () => {
    for (const from of STATUSES) {
      for (const to of STATUSES) {
        expect(cf.transitionStatus(from, to)).toBe(transitionStatus(from, to));
      }
    }
    // unknown from-state → both deny
    expect(cf.transitionStatus("bogus", "planned")).toBe(
      transitionStatus("bogus" as AnyScheduledRunStatus, "planned")
    );
  });

  it("isScheduledRunEditable agrees for every status", () => {
    for (const status of STATUSES) {
      expect(cf.isScheduledRunEditable(status)).toBe(
        isScheduledRunEditable(status)
      );
    }
  });

  it("getScheduledRunStatus agrees on status / legacy-completed / planned", () => {
    const fixtures: ScheduledRunDay[] = [
      { dayIndex: 0, templateId: "easy_30", type: "easy", status: "planned" },
      { dayIndex: 1, templateId: "tempo_20", type: "tempo", status: "skipped" },
      { dayIndex: 2, templateId: "easy_30", type: "easy", completed: true },
      { dayIndex: 3, templateId: "easy_30", type: "easy", completed: false },
      { dayIndex: 4, templateId: "easy_30", type: "easy" },
    ];
    for (const rd of fixtures) {
      expect(cf.getScheduledRunStatus(rd)).toBe(getScheduledRunStatus(rd));
    }
  });

  it("workoutDaySignature is dayName joined with exercise instanceIds", () => {
    const day = {
      dayName: "Push",
      exercises: [{ instanceId: "inst-a" }, { instanceId: "inst-b" }],
    };
    expect(cf.workoutDaySignature(day)).toBe("Push|inst-a|inst-b");
  });

  it("a legacy day (rows stored without instanceId) signs identically on both sides", () => {
    // The owner's "some things don't work" (2026-09-02): the client gave a
    // missing id a random UUID on load, the server signed it as undefined,
    // and every command on that day failed its precondition. Both sides now
    // derive the same positional id; this pins that they agree AND that the
    // client's answer is stable across loads (a random id never was).
    const raw = {
      weekNumber: 1,
      workouts: [
        {
          dayName: "Push",
          exercises: [
            {
              name: "Bench Press",
              exerciseId: "bench-press",
              sets: 3,
              reps: 8,
              weight: 60,
            },
            {
              name: "Dips",
              exerciseId: "dips",
              instanceId: "inst-b",
              sets: 3,
              reps: 10,
              weight: 0,
            },
          ],
        },
      ],
    };
    const client = workoutDaySignature(
      normalizeProgramState(raw as never).workouts[0]
    );
    const server = cf.workoutDaySignature(
      cf.normalizeForReducer(raw).workouts[0]
    );
    expect(client).toBe(server);
    expect(client).toBe("Push|legacy-d0-0-bench-press|inst-b");
    expect(
      workoutDaySignature(normalizeProgramState(raw as never).workouts[0])
    ).toBe(client);
    // The formula itself is mirrored.
    expect(legacyInstanceId(3, 2, "squat")).toBe(
      cf.legacyInstanceId(3, 2, "squat")
    );
  });
});

/**
 * The week an easier week's and a lighter week's snapshot belong to (H19):
 * the server stamps it and holds the Undo, the refusal of a second easier
 * week and the week cursor to it (`functions/lib/reductionWeek.js`); the
 * client offers the Undo, counts a lighter week taken, carries a snapshot
 * through a plan save and drops one at the rollover by it
 * (`reductionWeek.ts`). A disagreement offers an Undo the server refuses,
 * or refuses an easier week the sheet offered.
 */
describe("the snapshots' week agrees across client and server", () => {
  const srv = require("../../../../functions/lib/reductionWeek") as {
    runWeekKeyOf: (state: unknown) => string | undefined;
    easeWeekKey: (state: unknown) => string | undefined;
    deloadWeekKey: (state: unknown) => string | undefined;
    easeIsThisWeeks: (state: unknown) => boolean;
    deloadIsThisWeeks: (state: unknown) => boolean;
  };
  const W = "2026-11-23";
  const W1 = "2026-11-30";
  const run = (weekKey: string) => ({
    id: `run-${weekKey}`,
    dayIndex: 2,
    weekKey,
    templateId: "easy_30",
    type: "easy",
  });
  const plans: Record<string, Record<string, unknown>> = {
    "run days": { weekNumber: 3, runDays: [run(W)], liftWeekKey: W },
    "lifts ahead of the runs": {
      weekNumber: 4,
      runDays: [run(W)],
      liftWeekKey: W1,
    },
    "runs ahead of the lifts": {
      weekNumber: 4,
      runDays: [run(W1)],
      liftWeekKey: W,
    },
    "lift only": { weekNumber: 2, runDays: [], liftWeekKey: W },
    "no week key stored": { weekNumber: 2 },
    starter: {
      weekNumber: 1,
      runDays: [],
      runPlan: { mode: "starter", stageWeekKey: W1 },
      liftWeekKey: W,
    },
    "no race date": {
      weekNumber: 1,
      runDays: [run(W)],
      runPlan: { mode: "rolling", rollingWeekKey: W1 },
    },
    "a week with no run day": {
      weekNumber: 1,
      runDays: [],
      runPlan: { mode: "race_prep", emptyRunWeekKey: W1 },
    },
  };
  const snapshots: Record<string, Record<string, unknown> | undefined> = {
    none: undefined,
    "this run week": { weekNumber: 3, weekKey: W },
    "next week": { weekNumber: 3, weekKey: W1 },
    "stored without a week, same number": { weekNumber: 3 },
    "stored without a week, another number": { weekNumber: 1 },
  };

  it("names the same week for each snapshot", () => {
    for (const [name, plan] of Object.entries(plans)) {
      const state = plan as never;
      expect(srv.runWeekKeyOf(state), name).toBe(runWeekKeyOf(state));
      expect(srv.easeWeekKey(state), name).toBe(easeWeekKey(state));
      expect(srv.deloadWeekKey(state), name).toBe(deloadWeekKey(state));
    }
  });

  it("reads a snapshot as this week's alike", () => {
    for (const [name, plan] of Object.entries(plans))
      for (const [label, snapshot] of Object.entries(snapshots)) {
        const state = {
          ...plan,
          easeSnapshot: snapshot,
          deloadSnapshot: snapshot,
        } as never;
        expect(srv.easeIsThisWeeks(state), `${name}, ${label}`).toBe(
          easeIsThisWeeks(state)
        );
        expect(srv.deloadIsThisWeeks(state), `${name}, ${label}`).toBe(
          deloadIsThisWeeks(state)
        );
      }
  });
});

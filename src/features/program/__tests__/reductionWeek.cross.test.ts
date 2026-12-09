/**
 * The week an easier week's and a lighter week's snapshot belong to (H19):
 * the server stamps it and holds the Undo, the refusal of a second easier
 * week and the week cursor to it (`functions/lib/reductionWeek.js`); the
 * client offers the Undo, counts a lighter week taken, carries a snapshot
 * through a plan save and drops one at the rollover by it
 * (`reductionWeek.ts`). A disagreement offers an Undo the server refuses,
 * or refuses an easier week the sheet offered.
 *
 * Both copies run, so this pins the running copy on each side (ADR-0008):
 * the server's is what `programCommands.js` requires, the app's what the
 * rollover, the plan builder, the hook and the sheet import.
 */
import { describe, it, expect } from "vitest";
import { createRequire } from "node:module";
import {
  deloadIsThisWeeks,
  deloadWeekKey,
  easeIsThisWeeks,
  easeWeekKey,
  runWeekKeyOf,
} from "@/features/program/reductionWeek";

const require = createRequire(import.meta.url);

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

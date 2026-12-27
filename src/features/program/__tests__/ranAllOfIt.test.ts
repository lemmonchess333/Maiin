/**
 * What counts for the run-walk ladder (E1): the runner's answer to "Did you
 * run all of it?", and, without one, whether the run lasted most of its
 * stage's session.
 */
import { describe, expect, it } from "vitest";
import { isVolumeEligible } from "@/lib/runStatsEligibility";
import { RUN_TEMPLATES } from "@/lib/workoutTemplates";
import type { RanAll } from "@/types/run";
import { ranAllOn } from "@/test/ladderRuns";
import type { DatedRun } from "../layoffDetection";
import type { ProgramState } from "../programTypes";
import {
  asksRanAll,
  countsForLadder,
  UNANSWERED_RUN_SHARE,
  withMarkedRuns,
} from "../ranAllOfIt";
import { STARTER_STAGE_TEMPLATE_IDS } from "../starterPlan";

const run = (over: Partial<DatedRun> = {}): DatedRun => ({
  date: "2026-10-06",
  distance: 2500,
  duration: 30 * 60,
  ...over,
});
const session = (id: string) => RUN_TEMPLATES.find((t) => t.id === id)!;

describe("countsForLadder", () => {
  it("goes by the answer to a session off the ladder", () => {
    const counted = (ranAll: RanAll, duration = 1740) =>
      countsForLadder(
        run({ templateId: "run_walk_5", ranAll, duration }),
        "run_walk_5"
      );
    expect(counted("all")).toBe(true);
    expect(counted("some")).toBe(false);
    expect(counted("short")).toBe(false);
    // The runner's word beats the clock: a paused watch still says Yes.
    expect(counted("all", 900)).toBe(true);
  });

  it("goes by most of the session's minutes with no answer", () => {
    // Run-walk 5 is 30 minutes: 24 count, 23 don't.
    expect(countsForLadder(run({ duration: 24 * 60 }), "run_walk_5")).toBe(
      true
    );
    expect(countsForLadder(run({ duration: 23 * 60 }), "run_walk_5")).toBe(
      false
    );
  });

  it("does not take a ten-minute jog's Yes for the session", () => {
    expect(
      countsForLadder(run({ duration: 600, ranAll: "all" }), "run_nonstop_30")
    ).toBe(false);
    expect(
      countsForLadder(run({ duration: 1980, ranAll: "all" }), "run_nonstop_30")
    ).toBe(true);
  });

  it("counts no run that counts nowhere, whatever was said", () => {
    expect(
      countsForLadder(
        run({ templateId: "run_walk_1", ranAll: "all", isInvalid: true }),
        "run_walk_1"
      )
    ).toBe(false);
  });

  it("counts a run ended after the last run, not one ended before it", () => {
    for (const id of STARTER_STAGE_TEMPLATE_IDS) {
      const { runWalk } = session(id).config;
      const { warmupWalkSec, runSecs, walkSecs } = runWalk!;
      const sum = (seconds: number[]) => seconds.reduce((a, b) => a + b, 0);
      const toLastRun = warmupWalkSec + sum(runSecs) + sum(walkSecs);
      expect(countsForLadder(run({ duration: toLastRun }), id), id).toBe(true);
      // Stopped as the last run begins.
      expect(
        countsForLadder(
          run({ duration: toLastRun - runSecs[runSecs.length - 1] }),
          id
        ),
        id
      ).toBe(false);
    }
    expect(UNANSWERED_RUN_SHARE).toBe(0.8);
  });
});

describe("withMarkedRuns", () => {
  const day = (id: string, date: string, templateId = "run_walk_3") => ({
    id,
    date,
    templateId,
    type: "easy",
  });
  const state = {
    runDays: [day("a", "2026-10-13"), day("b", "2026-10-15")],
    manualCompletions: {
      a: { completedAt: 0, ranAll: "all" },
      b: { completedAt: 0, savedRunId: "run-1" },
    },
    runWeekHistory: [
      {
        weekKey: "2026-10-05",
        runDays: [day("c", "2026-10-06"), day("d", "2026-10-08")],
        manualCompletions: { c: { completedAt: 0, ranAll: "some" } },
      },
    ],
  } as unknown as ProgramState;

  it("dates each mark by its planned day, with the weeks kept", () => {
    const saved = ranAllOn("2026-10-14");
    const all = withMarkedRuns(saved, state);
    expect(all.map((r) => [r.date, r.ranAll, r.markedDone])).toEqual([
      ["2026-10-14", "all", undefined],
      ["2026-10-06", "some", true],
      ["2026-10-13", "all", true],
    ]);
    // A mark that counts Monday's saved run is that run's to answer for.
    expect(all.some((r) => r.date === "2026-10-15")).toBe(false);
  });

  it("adds no run to anything else that reads the runs", () => {
    expect(withMarkedRuns([], state).filter(isVolumeEligible)).toEqual([]);
    expect(withMarkedRuns([], null)).toEqual([]);
  });

  it("counts a mark with a Yes, and none without one", () => {
    const mark = (ranAll?: RanAll) =>
      withMarkedRuns([], {
        runDays: state.runDays,
        manualCompletions: {
          a: { completedAt: 0, ...(ranAll ? { ranAll } : {}) },
        },
      } as unknown as ProgramState)[0];
    expect(countsForLadder(mark("all"), "run_walk_3")).toBe(true);
    expect(countsForLadder(mark("some"), "run_walk_3")).toBe(false);
    expect(countsForLadder(mark(), "run_walk_3")).toBe(false);
  });
});

describe("asksRanAll", () => {
  it("asks after the ladder's sessions, and every run on the starter goal", () => {
    for (const id of STARTER_STAGE_TEMPLATE_IDS)
      expect(asksRanAll(id, false)).toBe(true);
    expect(asksRanAll("easy_30", false)).toBe(false);
    expect(asksRanAll(null, false)).toBe(false);
    expect(asksRanAll("easy_30", true)).toBe(true);
  });
});

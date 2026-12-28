/**
 * What a finished run did to its plan (owner, 29 November 2026): the
 * planned day it counted for, which the finish names whatever the run was
 * started as, and the race plan's week it finished ("You finished week 3
 * of 10."), as a lift's finish says it.
 *
 * Dates are this week's, from the clock, so the suite reads the same in
 * any time zone and on any day.
 */
import { ranAllOn } from "@/test/ladderRuns";
import { describe, expect, it } from "vitest";
import type { ScheduledRunDay } from "@/features/program/programTypes";
import {
  addLocalDays,
  localDateString,
  localWeekKey,
  parseLocalDate,
} from "@/lib/dateHelpers";
import type { SavedRun } from "@/lib/savedRuns";
import {
  runPlanFacts,
  runPlanFinished,
  type FinishedRunForPlan,
} from "@/lib/runPlanFacts";

const MONDAY = localWeekKey(new Date());
/** This week's day: 0 is Monday. */
const day = (offset: number) =>
  localDateString(addLocalDays(parseLocalDate(MONDAY), offset));

function planned(
  id: string,
  offset: number,
  templateId: string,
  extra: Partial<ScheduledRunDay> = {}
): ScheduledRunDay {
  const date = day(offset);
  return {
    id,
    date,
    dayIndex: parseLocalDate(date).getDay(),
    templateId,
    type: templateId.startsWith("tempo") ? "tempo" : "easy",
    status: "planned",
    ...extra,
  } as ScheduledRunDay;
}

/** An earlier saved run: 5 km in 30 minutes on `offset`'s day. */
function earlier(id: string, offset: number): SavedRun {
  return {
    id,
    day: day(offset),
    distance: 5000,
    duration: 1800,
    avgPace: 360,
    activityType: "freerun",
    savedAtSeconds: 1_000 + offset,
  } as unknown as SavedRun;
}

/** The run on the finish screen: a free run of 5 km on `offset`'s day. */
function finished(
  offset: number,
  extra: Partial<FinishedRunForPlan> = {}
): FinishedRunForPlan {
  return {
    id: "this-run",
    day: day(offset),
    distance: 5000,
    avgPace: 330,
    activityType: "freerun",
    counts: true,
    atSeconds: 9_999_999_999,
    ...extra,
  };
}

/** A race plan in its third week of twelve, its race well ahead. */
const RACE = {
  runPlan: { currentWeek: 2, totalWeeks: 12 },
  raceGoal: { targetDate: localDateString(addLocalDays(new Date(), 120)) },
};

describe("runPlanFacts — the planned day a run counted for", () => {
  it("names the planned day a free run filled, though it was not started from it", () => {
    const easy = planned("rd-easy", 2, "easy_30");
    const facts = runPlanFacts({
      run: finished(2),
      earlierRuns: [],
      programState: { runDays: [easy] },
      raceGoal: null,
    });
    expect(facts.day?.id).toBe("rd-easy");
  });

  it("names no day for an extra run, on a day the plan has none", () => {
    const facts = runPlanFacts({
      run: finished(4),
      earlierRuns: [],
      programState: { runDays: [planned("rd-easy", 2, "easy_30")] },
      raceGoal: null,
    });
    expect(facts).toMatchObject({ day: null, plan: null });
  });

  it("names no day when an earlier run that day already filled it", () => {
    const facts = runPlanFacts({
      run: finished(2),
      earlierRuns: [earlier("morning", 2)],
      programState: { runDays: [planned("rd-easy", 2, "easy_30")] },
      raceGoal: null,
    });
    expect(facts.day).toBeNull();
  });

  it("says nothing while the history is unknown, or for a run that counts nowhere", () => {
    const programState = { runDays: [planned("rd-easy", 2, "easy_30")] };
    expect(
      runPlanFacts({
        run: finished(2),
        earlierRuns: null,
        programState,
        raceGoal: null,
      }).day
    ).toBeNull();
    expect(
      runPlanFacts({
        run: finished(2, { counts: false }),
        earlierRuns: [],
        programState,
        raceGoal: null,
      }).day
    ).toBeNull();
  });
});

describe("runPlanFacts — what is still to do", () => {
  const programState = {
    runDays: [
      planned("rd-easy", 2, "easy_30"),
      planned("rd-hard", 4, "sharpener_5k"),
    ],
  };
  const left = (args: Partial<Parameters<typeof runPlanFacts>[0]> = {}) =>
    runPlanFacts({
      run: finished(2),
      earlierRuns: [],
      programState,
      raceGoal: null,
      ...args,
    }).left;

  it("drops the day this run did, or one before it", () => {
    expect([...left()!]).toEqual(["rd-hard"]);
    expect([...left({ earlierRuns: [earlier("morning", 2)] })!]).toEqual([
      "rd-hard",
    ]);
  });

  it("drops a day ticked off by hand, and one skipped", () => {
    const manualCompletions = { "rd-hard": { completedAt: new Date() } };
    expect(
      left({ programState: { ...programState, manualCompletions } })!.size
    ).toBe(0);
    const [easy, hard] = programState.runDays;
    expect(
      left({
        programState: { runDays: [easy, { ...hard, status: "skipped" }] },
      })!.size
    ).toBe(0);
  });

  it("is not known while the history is not", () => {
    expect(left({ earlierRuns: null })).toBeNull();
  });
});

describe("runPlanFacts — the race plan's week it finished", () => {
  it("finishes the week when it fills the last planned run still to do", () => {
    const facts = runPlanFacts({
      run: finished(4),
      earlierRuns: [earlier("tue", 1)],
      programState: {
        runDays: [
          planned("rd-tue", 1, "easy_30"),
          planned("rd-fri", 4, "easy_30"),
        ],
        runPlan: RACE.runPlan,
      },
      raceGoal: RACE.raceGoal,
    });
    expect(facts.plan).toEqual({
      week: 3,
      weeks: 12,
      ends: false,
      weekDone: true,
    });
  });

  it("counts a planned run skipped or marked done by hand as done", () => {
    const facts = runPlanFacts({
      run: finished(4),
      earlierRuns: [],
      programState: {
        runDays: [
          planned("rd-mon", 0, "easy_30", { status: "skipped" }),
          planned("rd-wed", 2, "easy_30"),
          planned("rd-fri", 4, "easy_30"),
        ],
        manualCompletions: {
          "rd-wed": { completedAt: "x" } as never,
        },
        runPlan: RACE.runPlan,
      },
      raceGoal: RACE.raceGoal,
    });
    expect(facts.plan?.weekDone).toBe(true);
  });

  it("does not finish the week while a planned run is still to do", () => {
    const facts = runPlanFacts({
      run: finished(1),
      earlierRuns: [],
      programState: {
        runDays: [
          planned("rd-tue", 1, "easy_30"),
          planned("rd-fri", 4, "easy_30"),
        ],
        runPlan: RACE.runPlan,
      },
      raceGoal: RACE.raceGoal,
    });
    expect(facts.day?.id).toBe("rd-tue");
    expect(facts.plan?.weekDone).toBe(false);
  });

  it("finishes no week for an extra run after the week was already done", () => {
    const facts = runPlanFacts({
      run: finished(5),
      earlierRuns: [earlier("tue", 1)],
      programState: {
        runDays: [planned("rd-tue", 1, "easy_30")],
        runPlan: RACE.runPlan,
      },
      raceGoal: RACE.raceGoal,
    });
    expect(facts).toMatchObject({ day: null, plan: null });
  });

  it("names no week for a plan with no length to count: no race goal", () => {
    const facts = runPlanFacts({
      run: finished(4),
      earlierRuns: [],
      programState: { runDays: [planned("rd-fri", 4, "easy_30")] },
      raceGoal: null,
    });
    expect(facts.day?.id).toBe("rd-fri");
    expect(facts.plan).toBeNull();
  });

  it("names no week when the run filled the week before's last day, a day late", () => {
    // Sunday's planned run, filled on Monday: the plan may already count
    // the new week, so the week it finished is not named.
    const sunday = localDateString(addLocalDays(parseLocalDate(MONDAY), -1));
    const lastWeek: ScheduledRunDay = {
      ...planned("rd-sun", 0, "easy_30"),
      date: sunday,
      dayIndex: 0,
    };
    const facts = runPlanFacts({
      run: finished(0),
      earlierRuns: [],
      programState: { runDays: [lastWeek], runPlan: RACE.runPlan },
      raceGoal: RACE.raceGoal,
    });
    expect(facts.day?.id).toBe("rd-sun");
    expect(facts.plan).toBeNull();
  });
});

describe("runPlanFinished — the run that finished its plan", () => {
  /** A starter in the last of its nine stages since this week's Monday. */
  const starter = {
    profile: {
      runMode: "starter" as const,
      starterGoal: { startedOn: day(-56) },
    },
    programState: {
      runPlan: {
        mode: "starter",
        stage: 9,
        stageWeekKey: MONDAY,
        stageStartedWeek: MONDAY,
      },
    },
  };
  const finishedBy = (
    earlierRunDays: string[] | null,
    runDay: string,
    over: Partial<{ goalRace: boolean; counts: boolean }> = {}
  ) =>
    runPlanFinished({
      goalRace: false,
      counts: true,
      ...starter,
      programState: starter.programState as never,
      earlierRuns: earlierRunDays && ranAllOn(...earlierRunDays),
      run: ranAllOn(runDay)[0],
      ...over,
    });

  it("is the goal race", () => {
    expect(
      runPlanFinished({
        goalRace: true,
        profile: null,
        programState: null,
        earlierRuns: null,
        run: ranAllOn(day(5))[0],
        counts: true,
      })
    ).toBe(true);
  });

  it("is the run that completes the starter goal's last stage", () => {
    // Two run days in the last stage's week make it done.
    expect(finishedBy([day(0)], day(2))).toBe(true);
  });

  it("is not a run before the last stage is done, nor one after it was", () => {
    expect(finishedBy([], day(2))).toBe(false);
    expect(finishedBy([day(0), day(2)], day(4))).toBe(false);
    // A second run on a day that already counted adds no day.
    expect(finishedBy([day(0)], day(0))).toBe(false);
  });

  it("finishes nothing while the history is unknown, or for a run that counts nowhere", () => {
    expect(finishedBy(null, day(2))).toBe(false);
    expect(finishedBy([day(0)], day(2), { counts: false })).toBe(false);
    expect(finishedBy(null, day(2), { goalRace: true, counts: false })).toBe(
      false
    );
  });
});

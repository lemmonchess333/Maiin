/**
 * A lift day's "Why this session". Each sentence restates an engine rule,
 * so the tests below pin the words to the rule as well as to the
 * branches: a focus that changed its reps or sets, a lighter week that
 * moved in the cycle, or a sentence about a rule that went (the easing
 * block's weight hold, Eng1 call 8) would leave the copy describing a plan
 * the user does not have.
 */
import { describe, expect, it } from "vitest";
import {
  CYCLE,
  FOCUS_PURPOSE,
  LAST_FULL_WEEK,
  LIGHTER_WEEK,
  liftSessionPurpose,
  RACE_CYCLE,
  type LiftPurposeProgramme,
} from "../liftSessionPurpose";
import { goalProfileFor } from "@/features/program/programEngine";
import { generateWeekPrescription } from "@/features/program/weekPrescription";
import { volumeLandmark } from "@/features/program/volumeModel";
import { buildPlan } from "@/features/program/planBuilder";
import { applySessionProgression } from "@/features/program/sessionCompletion";
import type {
  ActiveTrainingBlock,
  BlockPace,
  PrimaryGoal,
} from "@/features/program/programTypes";

const DAY = { isCustom: false };
const TODAY = "2026-10-05";

function block(
  overrides: Partial<ActiveTrainingBlock> = {}
): ActiveTrainingBlock {
  return {
    id: "2026-10-05-1",
    owned: true,
    focus: "strength",
    pace: "full",
    durationWeeks: 8,
    startDate: "2026-10-05",
    goalBefore: "hypertrophy",
    weeklyLiftTarget: 3,
    anchorExerciseIds: [],
    why: "",
    createdAt: 1,
    schemaVersion: 1,
    ...overrides,
  };
}

/** A three-day plan: with an intermediate's level, the calendar brings
 *  it lighter weeks (`lighterWeeksScheduled`). */
const THREE_DAYS = [{}, {}, {}] as LiftPurposeProgramme["workouts"];

function purpose(programme: LiftPurposeProgramme, date = TODAY) {
  return liftSessionPurpose(
    { workouts: THREE_DAYS, ...programme },
    DAY,
    date,
    "intermediate"
  );
}

describe("a session beside Sunday's long run, done on the Monday", () => {
  const squat = {
    exerciseId: "squat",
    name: "Barbell Squat",
    movementCategory: "knee_dominant",
    sets: 3,
    reps: 8,
  };
  const day = (weight: number) =>
    ({
      isCustom: false,
      exercises: [{ ...squat, weight, preDeloadWeight: 85 }],
    }) as unknown as Parameters<typeof liftSessionPurpose>[1];
  const programme = {
    workouts: THREE_DAYS,
    weekNumber: 2,
    runDays: [
      {
        id: "long",
        type: "long",
        date: TODAY,
        weekKey: TODAY,
        carried: { from: "2026-10-04" },
      },
    ],
  } as unknown as LiftPurposeProgramme;
  const said = (weight: number, date = TODAY) =>
    liftSessionPurpose(programme, day(weight), date, "intermediate");

  it("says why its leg lifts are light, and that they come back", () => {
    expect(said(42.5)).toContain(
      "Your long run is today too, so the leg lifts are at about half weight. Your usual weights are back next time."
    );
  });

  it("doesn't say half of a lift that had little to take off", () => {
    expect(said(75)).toContain(
      "Your long run is today too, so the leg lifts are lighter."
    );
  });

  it("says nothing of it on another day, or of one at the plan's weight", () => {
    expect(said(42.5, "2026-10-07")).not.toContain("long run is today");
    expect(said(85)).not.toContain("long run is today");
  });
});

describe("liftSessionPurpose", () => {
  it("says nothing without a programme, a day, or a week it can place", () => {
    expect(liftSessionPurpose(null, DAY, TODAY)).toBeNull();
    expect(liftSessionPurpose(undefined, DAY, TODAY)).toBeNull();
    expect(liftSessionPurpose({ weekNumber: 1 }, null, TODAY)).toBeNull();
    expect(purpose({})).toBeNull();
    expect(purpose({ weekNumber: 0 })).toBeNull();
    expect(purpose({ weekNumber: 1.5 })).toBeNull();
    expect(purpose({ weekNumber: Number.NaN })).toBeNull();
  });

  it("names the focus and where the week sits", () => {
    expect(
      purpose({
        weekNumber: 1,
        currentPhase: "progression",
        primaryGoal: "strength",
      })
    ).toBe(
      "This session is built for strength: heavier main lifts for lower reps. Your plan builds for three weeks, then a lighter week follows."
    );
  });

  it.each(Object.keys(FOCUS_PURPOSE) as PrimaryGoal[])(
    "describes the %s focus",
    (goal) => {
      expect(purpose({ weekNumber: 2, primaryGoal: goal })).toBe(
        `${FOCUS_PURPOSE[goal]} ${CYCLE}`
      );
    }
  );

  it("reads a programme with no stored focus as the general one the engine built", () => {
    /* `goalProfileFor(undefined)` is the general profile, so that is the
       prescription such a programme carries. */
    expect(goalProfileFor(undefined)).toEqual(goalProfileFor("general"));
    expect(purpose({ weekNumber: 1 })).toBe(
      `${FOCUS_PURPOSE.general} ${CYCLE}`
    );
  });

  it("calls the week before a planned lighter one the last full week", () => {
    for (const weekNumber of [3, 7, 51]) {
      const text = purpose({ weekNumber, primaryGoal: "hypertrophy" });
      expect(text, `week ${weekNumber}`).toContain(LAST_FULL_WEEK);
      expect(text, `week ${weekNumber}`).not.toContain(CYCLE);
    }
  });

  it("says nothing of a cycle when the calendar brings no lighter weeks", () => {
    // A beginner, an unknown level, or a plan of two days (Lift4 (9)).
    const programme = { weekNumber: 3, primaryGoal: "strength" as const };
    for (const [experience, workouts] of [
      ["beginner", THREE_DAYS],
      [undefined, THREE_DAYS],
      ["intermediate", [{}, {}]],
    ] as const) {
      expect(
        liftSessionPurpose(
          { ...programme, workouts } as LiftPurposeProgramme,
          DAY,
          TODAY,
          experience
        )
      ).toBe(FOCUS_PURPOSE.strength);
    }
  });

  /* Lift4 (9): with a race plan the lighter weeks fall on the run plan's
     step-back weeks, so the sentence reads them from there. A 16-week half
     steps back in weeks 3, 7 and 11 (0-based) and tapers from week 13. */
  it("reads the weeks ahead from the run plan with a race plan", () => {
    const race = (currentWeek: number) =>
      purpose({
        weekNumber: 3,
        primaryGoal: "running",
        runPlan: {
          mode: "race_prep",
          raceGoal: { distance: "half", targetDate: "2026-12-20" },
          currentWeek,
          totalWeeks: 16,
        },
      });
    // Lifting week 3 would be the cycle's last full week; the race's week 6
    // is the one before a step-back.
    expect(race(6)).toBe(`${FOCUS_PURPOSE.running} ${LAST_FULL_WEEK}`);
    expect(race(4)).toBe(`${FOCUS_PURPOSE.running} ${RACE_CYCLE}`);
    // A step-back week that came full, and the weeks past the last one,
    // say nothing of lighter weeks.
    expect(race(7)).toBe(FOCUS_PURPOSE.running);
    expect(race(12)).toBe(FOCUS_PURPOSE.running);
    expect(race(14)).toBe(FOCUS_PURPOSE.running);
  });

  it("describes a lighter week only when the lighter recipe was applied", () => {
    /* The calendar's fourth week, after a week with no training in it, is
       an ordinary week: advanceWeek withheld the recipe and left the phase
       at "progression". */
    expect(purpose({ weekNumber: 4, currentPhase: "progression" })).toBe(
      FOCUS_PURPOSE.general
    );
    expect(purpose({ weekNumber: 4, currentPhase: "deload" })).toBe(
      LIGHTER_WEEK
    );
  });

  it("drops the focus in a lighter week, whenever it falls", () => {
    /* A lighter week the user applied, or one escalated by two regressing
       sessions, can land in any week of the cycle. */
    for (const weekNumber of [1, 2, 3, 4]) {
      expect(
        purpose({ weekNumber, currentPhase: "deload", primaryGoal: "strength" })
      ).toBe(LIGHTER_WEEK);
    }
  });

  it("leaves the focus off a day the user built themselves", () => {
    const custom = { isCustom: true };
    expect(
      liftSessionPurpose(
        { weekNumber: 1, primaryGoal: "strength", workouts: THREE_DAYS },
        custom,
        TODAY,
        "intermediate"
      )
    ).toBe(CYCLE);
    expect(
      liftSessionPurpose(
        { weekNumber: 3, workouts: THREE_DAYS },
        custom,
        TODAY,
        "intermediate"
      )
    ).toBe(LAST_FULL_WEEK);
    expect(
      liftSessionPurpose(
        { weekNumber: 4, currentPhase: "progression", workouts: THREE_DAYS },
        custom,
        TODAY,
        "intermediate"
      )
    ).toBeNull();
    expect(
      liftSessionPurpose(
        { weekNumber: 4, currentPhase: "deload", workouts: THREE_DAYS },
        custom,
        TODAY,
        "intermediate"
      )
    ).toBe(LIGHTER_WEEK);
  });

  it("explains a block's focus while the block owns the plan", () => {
    const programme = {
      weekNumber: 1,
      primaryGoal: "hypertrophy" as const,
      trainingBlock: block({ focus: "strength" }),
    };
    expect(purpose(programme)).toBe(`${FOCUS_PURPOSE.strength} ${CYCLE}`);
    // Outside its window the block owns nothing yet, or any longer.
    expect(purpose(programme, "2026-10-04")).toBe(
      `${FOCUS_PURPOSE.hypertrophy} ${CYCLE}`
    );
    expect(purpose(programme, "2026-11-30")).toBe(
      `${FOCUS_PURPOSE.hypertrophy} ${CYCLE}`
    );
    // A block adopted at deploy never owned the prescription.
    expect(
      purpose({ ...programme, trainingBlock: block({ owned: false }) })
    ).toBe(`${FOCUS_PURPOSE.hypertrophy} ${CYCLE}`);
  });

  it("says no hold in an easing block's first weeks (Eng1 call 8)", () => {
    /* The block's two-week weight hold went with Eng1 call 8; coming back
       is Welcome back's Ease back in. Its first week reads as any week. */
    const programme = {
      weekNumber: 1,
      primaryGoal: "general" as const,
      trainingBlock: block({ pace: "easing", focus: "general" }),
    };
    expect(purpose(programme, "2026-10-05")).toBe(
      `${FOCUS_PURPOSE.general} ${CYCLE}`
    );
    expect(purpose(programme, "2026-10-18")).not.toMatch(/hold/i);
    expect(
      purpose({ ...programme, currentPhase: "deload" }, "2026-10-05")
    ).toBe(LIGHTER_WEEK);
  });
});

describe("the words match the engine", () => {
  it("has a sentence for every focus", () => {
    expect(Object.keys(FOCUS_PURPOSE).sort()).toEqual(
      ["fat_loss", "general", "hypertrophy", "running", "strength"].sort()
    );
  });

  it("gives a strength focus heavier main lifts for lower reps", () => {
    const strength = goalProfileFor("strength");
    for (const goal of ["hypertrophy", "fat_loss", "general"] as const)
      expect(strength.mainReps, goal).toBeLessThan(
        goalProfileFor(goal).mainReps
      );
  });

  it("gives building muscle the most weekly sets, and claims no reps", () => {
    const muscle = volumeLandmark("hypertrophy");
    /* A heavier day's main lifts are at 4–8 (Lift8 (3)): the sentence
       speaks for every day of the week, so it says nothing of reps. */
    expect(FOCUS_PURPOSE.hypertrophy).not.toMatch(/reps/);
    for (const goal of ["strength", "general", "running"]) {
      expect(muscle.low, goal).toBeGreaterThan(volumeLandmark(goal).low);
      expect(muscle.high, goal).toBeGreaterThan(volumeLandmark(goal).high);
    }
    // Losing fat trains as building muscle (Lift4 (4)).
    expect(volumeLandmark("fat_loss")).toEqual(muscle);
  });

  it("gives running support heavy main lifts and fewer sets", () => {
    const running = goalProfileFor("running");
    expect(running.mainReps).toBeLessThanOrEqual(
      goalProfileFor("strength").mainReps
    );
    expect(running.volumeMultiplier).toBeLessThan(1);
    expect(volumeLandmark("running").low).toBeLessThan(
      volumeLandmark("general").low
    );
  });

  it("keeps a fat-loss focus on the general reps, not high-rep work", () => {
    /* "There to keep your strength and muscle" is true because the reps
       are the general focus's, not the 12-15 the row once held. */
    expect(goalProfileFor("fat_loss").mainReps).toBe(
      goalProfileFor("general").mainReps
    );
  });

  it("counts the weeks the plan builds before a lighter one", () => {
    expect(
      [1, 2, 3, 4, 5].map((week) => generateWeekPrescription(week).deload)
    ).toEqual([false, false, false, true, false]);
    expect(CYCLE).toContain("three weeks");
  });
});

describe("an easing block's first weeks: the finish moves the weight (Eng1 call 8)", () => {
  /* Until 28 November 2026 the finish held every weight in an easing
     block's first two weeks, and the purpose said so. Drive a real finish
     with every set beaten: the weight moves whatever the pace or week, and
     the purpose never says it holds. */
  function finish(date: string, pace: BlockPace, owned = true) {
    const state = buildPlan({
      primaryGoal: "strength",
      nutritionPhase: "recomp",
      experience: "beginner",
      liftDays: 3,
      preferredSplit: "full_body",
      runMode: "freeform",
      weeklyRunDays: 0,
      equipment: "full_gym",
      injuries: [],
      currentDate: "2026-10-05",
      bodyweightKg: 80,
    }).programState;
    state.trainingBlock = block({ pace, focus: "strength", owned });
    const ex = state.workouts[0].exercises.find((e) => e.weight > 0)!;
    const next = applySessionProgression(state, 0, {
      completionId: `finish-${date}-${pace}`,
      date,
      prescription: { exercises: [ex], progressionBaseline: [ex] },
      setLogs: [
        Array.from({ length: ex.sets }, () => ({
          reps: (ex.repRangeMax ?? ex.reps) + 2,
          weight: ex.weight,
          completed: true,
          type: "working" as const,
        })),
      ],
    });
    const after = next.workouts[0].exercises.find(
      (e) => e.instanceId === ex.instanceId
    )!;
    return {
      moved: after.weight !== ex.weight,
      says: /hold/i.test(purpose({ ...state }, date) ?? ""),
    };
  }

  it.each([
    ["2026-10-05", "easing", true],
    ["2026-10-18", "easing", true],
    ["2026-10-19", "easing", true],
    ["2026-10-05", "lighter", true],
    ["2026-10-05", "full", true],
    ["2026-10-05", "easing", false],
  ] as const)("on %s in a %s block (owned: %s)", (date, pace, owned) => {
    const { moved, says } = finish(date, pace, owned);
    expect(moved).toBe(true);
    expect(says).toBe(false);
  });
});

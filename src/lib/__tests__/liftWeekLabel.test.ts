import { describe, expect, it } from "vitest";
import { planPosition } from "../homeHero";
import { liftWeekLabel } from "../liftWeekLabel";
import { generateWeekPrescription } from "@/features/program/weekPrescription";
import { FOCUS_ORDER, focusLabel } from "@/features/program/trainingBlock";
import type {
  ActiveTrainingBlock,
  ProgramState,
  RunPlan,
  WorkoutDay,
} from "@/features/program/programTypes";

const today = "2026-09-06";
/** Three lift days: with an intermediate's level, a plan the calendar
 *  gives lighter weeks, so it counts a cycle of four. */
const threeDays = [{}, {}, {}] as WorkoutDay[];
const state = {
  weekNumber: 2,
  currentPhase: "progression",
  primaryGoal: "strength" as const,
  workouts: threeDays,
};
const block: ActiveTrainingBlock = {
  id: "test",
  owned: true,
  focus: "strength",
  pace: "full",
  durationWeeks: 8,
  startDate: "2026-08-30",
  goalBefore: "general",
  weeklyLiftTarget: 4,
  anchorExerciseIds: [],
  why: "",
  createdAt: 1,
  schemaVersion: 1,
};

describe("the lift week label derives from programme facts", () => {
  it.each([undefined, null])(
    "omits missing programme context (%s)",
    (value) => {
      expect(liftWeekLabel(value, today)).toBeNull();
    }
  );
  it.each([0, -1, NaN, Infinity, 1.5])(
    "omits invalid week %s",
    (weekNumber) => {
      expect(liftWeekLabel({ ...state, weekNumber }, today)).toBeNull();
    }
  );
  it.each([1, 2, 3, 4, 5, 7, 8, 51, 52])(
    "agrees with the engine's cycle at week %s",
    (weekNumber) => {
      const deload = generateWeekPrescription(weekNumber).deload;
      const label = liftWeekLabel(
        {
          ...state,
          weekNumber,
          currentPhase: deload ? "deload" : "progression",
        },
        today,
        "intermediate"
      );
      expect(label).toBe(
        `Week ${((weekNumber - 1) % 4) + 1} of 4 · ${deload ? "Lighter week" : "Get stronger"}`
      );
    }
  );
  /* One setting, one name on Train. The plain cycle named the focus
     "Hypertrophy" and a block named it "Build muscle", so starting a block
     appeared to rename the setting, and the block picker beside the row
     offered "Build muscle" for what the row called "Hypertrophy". */
  for (const focus of FOCUS_ORDER) {
    it(`names the ${focus} focus as Settings and a block do`, () => {
      expect(
        liftWeekLabel({ ...state, primaryGoal: focus }, today, "intermediate")
      ).toBe(`Week 2 of 4 · ${focusLabel(focus)}`);
    });
  }
  it("names a programme with no stored focus as the general one", () => {
    expect(
      liftWeekLabel({ weekNumber: 1, currentPhase: "progression" }, today)
    ).toBe(`Week 1 · ${focusLabel("general")}`);
  });
  /* Lift4 (9): a cycle of four is counted only where the calendar gives
     lighter weeks. Without them the counter would point at a week that
     never comes. */
  it.each([
    ["a beginner", "beginner" as const, threeDays],
    ["an unknown level", undefined, threeDays],
    ["a two-day plan", "advanced" as const, threeDays.slice(0, 2)],
  ])("counts the weeks without a cycle for %s", (_who, level, workouts) => {
    expect(
      liftWeekLabel({ ...state, weekNumber: 7, workouts }, today, level)
    ).toBe("Week 7 · Get stronger");
  });
  /* Lift4 (3) and (9): with a race plan the lighter weeks follow the run
     plan, so the week is counted in the race block and named by its phase,
     in the run plan's own words, whatever the level. */
  describe("with a race plan", () => {
    const race = (currentWeek: number, over = {}) => ({
      ...state,
      weekNumber: 5,
      runPlan: {
        mode: "race_prep",
        raceGoal: { distance: "half", targetDate: "2026-12-20" },
        currentWeek,
        totalWeeks: 16,
      } as RunPlan,
      ...over,
    });
    it.each([
      [0, "Week 1 of 16 · Base"],
      [6, "Week 7 of 16 · Build"],
      [13, "Week 14 of 16 · Taper"],
      [15, "Week 16 of 16 · Race"],
    ])("week %s reads %s", (currentWeek, label) => {
      for (const level of ["intermediate", "beginner"] as const) {
        expect(liftWeekLabel(race(currentWeek), today, level)).toBe(label);
      }
    });
    it("names a lighter week as one", () => {
      expect(
        liftWeekLabel(
          race(7, { currentPhase: "deload" }),
          today,
          "intermediate"
        )
      ).toBe("Week 8 of 16 · Lighter week");
    });
    it("goes back to the plan's own counter in the recovery after it", () => {
      const after = race(15);
      after.runPlan = { ...after.runPlan, phase: "recovery" };
      expect(liftWeekLabel(after, today, "intermediate")).toBe(
        "Week 1 of 4 · Get stronger"
      );
    });
    /* Home's date line and the run side count the recovery ("Recovery week
       1 of 4"), so the lifting plan's own "Week 4 of 4" beside it read as
       another answer to the same question. */
    it("counts the recovery's weeks while one runs, as Home and the runs do", () => {
      const recovering = (over = {}) =>
        race(15, {
          runPlan: {
            mode: "race_prep",
            raceGoal: { distance: "marathon", targetDate: "2026-12-20" },
            currentWeek: 15,
            totalWeeks: 16,
            phase: "recovery",
            recoveryEndDate: "2027-01-17",
          } as RunPlan,
          ...over,
        });
      const first = recovering({
        weekNumber: 8,
        currentPhase: "deload",
        raceWeek: "after",
      });
      expect(liftWeekLabel(first, "2026-12-21", "intermediate")).toBe(
        "Recovery week 1 of 4"
      );
      expect(planPosition(first as unknown as ProgramState, "2026-12-21")).toBe(
        "Recovery week 1 of 4"
      );
      expect(
        liftWeekLabel(
          recovering({ weekNumber: 9 }),
          "2026-12-30",
          "intermediate"
        )
      ).toBe("Recovery week 2 of 4 · Get stronger");
      expect(
        liftWeekLabel(
          recovering({ weekNumber: 9 }),
          "2027-01-18",
          "intermediate"
        )
      ).toBe("Week 1 of 4 · Get stronger");
    });
    /* Owner, 1 Nov 2026: the run side said "Week 15 of 15" two weeks after
       the marathon, and the lifting counted the same race block. The run
       plan's counter waits on race week until the race's ending, with no
       recovery when the race went unlogged; the lifting counts its own
       weeks then, as it does in a recovery. */
    describe("once race day has passed with no recovery", () => {
      const raceDay = "2026-12-19"; // a Saturday
      const passed = (over = {}) =>
        race(15, {
          runPlan: {
            mode: "race_prep",
            raceGoal: { distance: "half", targetDate: raceDay },
            currentWeek: 15,
            totalWeeks: 16,
          } as RunPlan,
          ...over,
        });
      it("still counts the race block on race day", () => {
        expect(
          liftWeekLabel(
            passed({ currentPhase: "deload", raceWeek: "race" }),
            raceDay,
            "intermediate"
          )
        ).toBe("Week 16 of 16 · Race");
      });
      it("names the rest of race week by its own mark", () => {
        expect(
          liftWeekLabel(
            passed({ currentPhase: "deload", raceWeek: "race" }),
            "2026-12-20",
            "intermediate"
          )
        ).toBe("Week 1 of 4 · Race");
      });
      it("counts the plan's own weeks after it", () => {
        expect(
          liftWeekLabel(
            passed({
              weekNumber: 6,
              currentPhase: "deload",
              raceWeek: "after",
            }),
            "2026-12-27",
            "intermediate"
          )
        ).toBe("Week 2 of 4 · Recovery");
        expect(
          liftWeekLabel(passed({ weekNumber: 7 }), "2027-01-03", "intermediate")
        ).toBe("Week 3 of 4 · Get stronger");
      });
    });
  });
  it("names a week from the history by its own number and mark", () => {
    // Where it sat in a cycle, a block or a race block isn't kept.
    expect(
      liftWeekLabel(
        {
          weekNumber: 8,
          currentPhase: "deload",
          primaryGoal: "strength",
          archived: true,
        },
        today,
        "intermediate"
      )
    ).toBe("Week 8 · Lighter week");
    expect(
      liftWeekLabel(
        {
          ...state,
          weekNumber: 6,
          trainingBlock: block,
          archived: true,
        },
        today,
        "intermediate"
      )
    ).toBe("Week 6 · Get stronger");
  });
  it("names a lighter week in a training block", () => {
    expect(
      liftWeekLabel(
        { ...state, trainingBlock: block, currentPhase: "deload" },
        today,
        "intermediate"
      )
    ).toBe("Week 2 of 8 · Lighter week");
  });
  it("names a lighter week the person took, with or without a cycle", () => {
    const lighter = { ...state, weekNumber: 6, currentPhase: "deload" };
    expect(liftWeekLabel(lighter, today, "intermediate")).toBe(
      "Week 2 of 4 · Lighter week"
    );
    expect(liftWeekLabel(lighter, today, "beginner")).toBe(
      "Week 6 · Lighter week"
    );
  });
  for (const focus of FOCUS_ORDER) {
    it(`names a ${focus} block's week and focus`, () => {
      expect(
        liftWeekLabel({ ...state, trainingBlock: { ...block, focus } }, today)
      ).toBe(`Week 2 of 8 · ${focusLabel(focus)}`);
    });
  }
  it("does not use a future or finished block for today's label", () => {
    for (const day of ["2026-08-29", "2026-10-25"]) {
      expect(liftWeekLabel({ ...state, trainingBlock: block }, day)).toBe(
        liftWeekLabel(state, day)
      );
    }
  });
});

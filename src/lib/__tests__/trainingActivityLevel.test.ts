/**
 * G1: the daily target counts the running in the plan. The level comes from
 * the energy a plan's ordinary week takes, never from a count of days. A
 * lifter keeps the level their lift days gave them, a step under it at six
 * days where the week does not reach it (batch 5).
 */
import { describe, expect, it } from "vitest";
import {
  ACTIVITY_MULTIPLIERS,
  calculateTDEE,
  type ActivityLevel,
} from "../tdee";
import {
  activityLevelForLiftDays,
  activityLevelForPlan,
  activityLevelForTraining,
  dailyNeedForTraining,
  levelCoversPlan,
  planLevelMove,
  plannedTrainingPhrase,
  planLevelOfferWords,
  type PlannedTraining,
  type TrainingBody,
} from "../trainingActivityLevel";
import { ACTIVITY_LEVEL_ORDER } from "../stepActivity";
import { group } from "@/test/localeGrouping";

const WOMAN_62: TrainingBody = {
  weightKg: 62,
  heightCm: 165,
  age: 33,
  sex: "female",
};
const MAN_80: TrainingBody = {
  weightKg: 80,
  heightCm: 180,
  age: 35,
  sex: "male",
};
const WOMAN_95: TrainingBody = {
  weightKg: 95,
  heightCm: 165,
  age: 45,
  sex: "female",
};
const BODIES = [WOMAN_62, MAN_80, WOMAN_95];

const maintenance = (body: TrainingBody, level: ActivityLevel) =>
  calculateTDEE(
    body.weightKg,
    body.heightCm,
    body.age,
    level,
    "recomp",
    body.sex
  ).tdee;

describe("the level a week of training asks for", () => {
  // The build list's table: lifts of an hour.
  it.each<[number, number, number, ActivityLevel, number]>([
    [0, 25, 1820, "light", 1822],
    [0, 45, 2003, "moderate", 2054],
    [0, 65, 2187, "active", 2286],
    [0, 81, 2334, "active", 2286],
    [3, 25, 1939, "moderate", 2054],
    [4, 45, 2163, "moderate", 2054],
    // Six hours on their own do not reach "very active". With 25 km they do.
    [6, 0, 1829, "active", 2286],
    [6, 25, 2058, "very_active", 2518],
  ])(
    "woman, 62 kg: %i lifts and %i km a week",
    (liftDays, weeklyRunKm, need, level, kcal) => {
      const week = { liftDays, weeklyRunKm, sessionMinutes: 60 };
      // Within a kcal or two of the table, which rounded each part.
      expect(
        Math.abs(dailyNeedForTraining(WOMAN_62, week) - need)
      ).toBeLessThanOrEqual(2);
      expect(activityLevelForTraining({ ...WOMAN_62, ...week })).toBe(level);
      expect(Math.abs(maintenance(WOMAN_62, level) - kcal)).toBeLessThanOrEqual(
        1
      );
    }
  );

  it("a runner's target stays within a level's step of the need, for every body", () => {
    for (const body of BODIES)
      for (let weeklyRunKm = 10; weeklyRunKm <= 90; weeklyRunKm += 5) {
        const week = { liftDays: 0, weeklyRunKm };
        const target = maintenance(
          body,
          activityLevelForTraining({ ...body, ...week })
        );
        const need = dailyNeedForTraining(body, week);
        // Half the gap between two multipliers. The highest is someone who
        // runs 10 km a week, whose "light" is the level they always had.
        expect(
          target / need,
          `${body.weightKg} kg, ${weeklyRunKm} km`
        ).toBeGreaterThan(0.92);
        expect(target / need).toBeLessThan(1.09);
      }
  });

  it("three lifts and three runs is never over 1.10 of its need", () => {
    for (const body of BODIES)
      for (const weeklyRunKm of [12, 18, 25, 32, 40]) {
        const week = { liftDays: 3, weeklyRunKm, sessionMinutes: 60 };
        const target = maintenance(
          body,
          activityLevelForTraining({ ...body, ...week })
        );
        expect(target / dailyNeedForTraining(body, week)).toBeLessThanOrEqual(
          1.1
        );
      }
  });

  it("is never below the level the lift days gave before, bar one step at six days", () => {
    for (const body of BODIES)
      for (let liftDays = 0; liftDays <= 7; liftDays++)
        for (const weeklyRunKm of [0, 10, 25, 45, 65, 90])
          for (const sessionMinutes of [30, 45, 60, 75, null]) {
            const before = activityLevelForLiftDays(liftDays);
            const level = activityLevelForTraining({
              ...body,
              liftDays,
              weeklyRunKm,
              sessionMinutes,
            });
            const steps =
              ACTIVITY_LEVEL_ORDER.indexOf(before) -
              ACTIVITY_LEVEL_ORDER.indexOf(level);
            expect(steps).toBeLessThanOrEqual(liftDays >= 6 ? 1 : 0);
          }
  });

  it("comes down at six days for a body of 45 to 100 kg, on hours", () => {
    for (const weightKg of [45, 62, 80, 100])
      for (const sex of ["male", "female", null])
        expect(
          activityLevelForTraining({
            weightKg,
            heightCm: 172,
            age: 35,
            sex: sex as "male",
            liftDays: 6,
            weeklyRunKm: 0,
            sessionMinutes: 60,
          }),
          `${weightKg} kg, ${sex}`
        ).toBe("active");
  });

  it("counts the lifting and the running once each at six days", () => {
    const at = (weeklyRunKm: number, sessionMinutes = 60) =>
      activityLevelForTraining({
        ...MAN_80,
        liftDays: 6,
        weeklyRunKm,
        sessionMinutes,
      });
    expect(at(0)).toBe("active");
    // Half an hour a day is the same step down, never two.
    expect(at(0, 30)).toBe("active");
    expect(at(10)).toBe("very_active");
    expect(at(45)).toBe("very_active");
    // Six sessions of an hour and a half reach it by themselves.
    expect(at(0, 90)).toBe("very_active");
  });

  it("more running never lowers it", () => {
    for (const body of BODIES) {
      let last = 0;
      for (let weeklyRunKm = 0; weeklyRunKm <= 140; weeklyRunKm += 2) {
        const at = ACTIVITY_LEVEL_ORDER.indexOf(
          activityLevelForTraining({ ...body, liftDays: 0, weeklyRunKm })
        );
        expect(at).toBeGreaterThanOrEqual(last);
        last = at;
      }
      expect(last).toBe(ACTIVITY_LEVEL_ORDER.length - 1);
    }
  });

  it("falls back to the lift days with no body to work from", () => {
    expect(
      activityLevelForTraining({
        weightKg: NaN,
        heightCm: 165,
        age: 33,
        liftDays: 4,
        weeklyRunKm: 40,
      })
    ).toBe("moderate");
  });
});

const plan = (over: Partial<PlannedTraining>): PlannedTraining => ({
  runs: 5,
  runKm: 45,
  liftDays: 0,
  sessionMinutes: null,
  ...over,
});

describe("when a plan asks for another level", () => {
  it("asks up when the plan holds more, and down when it holds less", () => {
    expect(planLevelMove("light", WOMAN_62, plan({ runKm: 65 }))).toBe(
      "active"
    );
    expect(planLevelMove("active", WOMAN_62, plan({ runKm: 20 }))).toBe(
      "light"
    );
    expect(planLevelMove("moderate", WOMAN_62, plan({}))).toBeNull();
  });

  it("leaves a level alone when the need sits on the line between two", () => {
    // The first distance that rounds up to moderate.
    let onTheLine = 25;
    while (
      activityLevelForPlan(WOMAN_62, plan({ runKm: onTheLine })) === "light"
    )
      onTheLine += 0.1;
    expect(
      planLevelMove("light", WOMAN_62, plan({ runKm: onTheLine }))
    ).toBeNull();
    // And a kilo either way asks nothing of the person beside it.
    for (const weightKg of [61, 63])
      for (const stored of ["light", "moderate"] as const)
        expect(
          planLevelMove(
            stored,
            { ...WOMAN_62, weightKg },
            plan({ runKm: onTheLine })
          )
        ).toBeNull();
  });

  it("never asks a lifter below their lift days' level", () => {
    expect(
      planLevelMove("moderate", WOMAN_62, plan({ liftDays: 4, runKm: 0 }))
    ).toBeNull();
  });

  it("asks the six-day lifter who has the old level to come down, once", () => {
    const six = plan({ liftDays: 6, runs: 0, runKm: 0 });
    expect(planLevelMove("very_active", MAN_80, six)).toBe("active");
    expect(planLevelMove("active", MAN_80, six)).toBeNull();
    // A km either side of the line moves nobody back and forth.
    let onTheLine = 0;
    while (
      activityLevelForPlan(MAN_80, { ...six, runKm: onTheLine }) === "active"
    )
      onTheLine += 0.1;
    for (const runKm of [onTheLine - 0.5, onTheLine + 0.5])
      for (const stored of ["active", "very_active"] as const)
        expect(planLevelMove(stored, MAN_80, { ...six, runKm })).toBeNull();
  });

  it("covers the plan when the level is at or over its own", () => {
    expect(levelCoversPlan("moderate", WOMAN_62, plan({}))).toBe(true);
    expect(levelCoversPlan("very_active", WOMAN_62, plan({}))).toBe(true);
    expect(levelCoversPlan("light", WOMAN_62, plan({}))).toBe(false);
  });
});

describe("the words", () => {
  it("name the training a level was set for", () => {
    expect(plannedTrainingPhrase(plan({ runKm: 45.4 }), "km")).toBe(
      "5 runs a week, about 45\u00a0km"
    );
    expect(plannedTrainingPhrase(plan({ runKm: 45.4 }), "mi")).toBe(
      "5 runs a week, about 28\u00a0mi"
    );
    expect(
      plannedTrainingPhrase(plan({ runs: 1, liftDays: 3, runKm: 8 }), "km")
    ).toBe("3 lifts and 1 run a week, about 8\u00a0km");
    expect(
      plannedTrainingPhrase(plan({ runs: 0, runKm: 0, liftDays: 4 }), "km")
    ).toBe("4 lifts a week");
    expect(plannedTrainingPhrase(plan({ runs: 0, runKm: 0 }), "km")).toBeNull();
  });

  it("offer the target, and to keep the one they have", () => {
    expect(
      planLevelOfferWords(
        { planned: plan({ runKm: 65 }), from: "moderate", to: "active" },
        { now: 2054, next: 2286 },
        "km"
      )
    ).toMatchObject({
      heading: "Your plan now has about 65\u00a0km a week.",
      line: `Eat ${group(2286)} kcal a day?`,
      accept: `Use ${group(2286)}`,
      keep: `Keep ${group(2054)}`,
    });
    expect(
      planLevelOfferWords(
        {
          planned: plan({ runKm: 25, liftDays: 3 }),
          from: "light",
          to: "moderate",
        },
        { now: 1822, next: 2054 },
        "km"
      ).heading
    ).toBe("Your plan now has about 25\u00a0km and 3 lifts a week.");
  });
});

it("a plan that did not change is told how the app counts it, and neither answer stands out", () => {
  const words = planLevelOfferWords(
    {
      planned: plan({ runs: 0, runKm: 0, liftDays: 6 }),
      from: "very_active",
      to: "active",
    },
    { now: 3321, next: 3015 },
    "km"
  );
  expect(words).toMatchObject({
    heading: "A new estimate for your week",
    line: `Your plan has 6 lifts a week. Our Active estimate is ${group(3015)} kcal a day, 306 less.`,
    caveat:
      "Keep your current target if you’re on your feet at work or your weight is on track.",
    evenly: true,
  });
});

it("a plan that holds less now is said as it is, and lets the scale decide", () => {
  const words = planLevelOfferWords(
    {
      planned: plan({ runKm: 20, liftDays: 2 }),
      from: "active",
      to: "moderate",
    },
    { now: 2286, next: 2054 },
    "km"
  );
  expect(words.heading).toBe(
    "Your plan now has about 20\u00a0km and 2 lifts a week."
  );
  expect(words.line).toBe(`Eat ${group(2054)} kcal a day?`);
  expect(words.caveat).toBe(
    "Keep your current target if you’re on your feet at work or your weight is on track."
  );
  expect(words.evenly).toBe(true);
  const up = planLevelOfferWords(
    { planned: plan({}), from: "light", to: "moderate" },
    { now: 1822, next: 2054 },
    "km"
  );
  expect(up.caveat).toBeNull();
  expect(up).not.toHaveProperty("evenly");
});

it("the multipliers rise with the levels", () => {
  const values = ACTIVITY_LEVEL_ORDER.map((l) => ACTIVITY_MULTIPLIERS[l]);
  expect([...values].sort((a, b) => a - b)).toEqual(values);
});

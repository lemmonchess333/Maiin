/**
 * The rules sheet (Lift4 (3)) says what the engine does, for this person.
 * Each number is read back against the engine's own constant, so a rule
 * changed in the code changes here or fails.
 */
import { describe, expect, it } from "vitest";
import {
  liftRules,
  liftRulesContext,
  smallPlatesHint,
  type LiftRule,
} from "../liftRules";
import {
  AUTOMATIC_STEP_SHARE,
  BARBELL_STEP_KG,
  loadGridFor,
  LOWERED_SHARE,
  MISSES_BEFORE_LOWERING,
  SMALL_PLATES_STEP_KG,
} from "@/features/program/loadSteps";
import {
  EASE_BACK_SHARE,
  LONG_BREAK_DAYS,
  LONG_BREAK_EASE_BACK_SHARE,
  WELCOME_BACK_DAYS,
} from "@/features/program/liftLayoff";
import { LIGHTER_WEEK_EVERY } from "@/features/program/weekPrescription";
import { RACE_REST_DAYS } from "@/features/program/raceRest";

const rule = (rules: LiftRule[], id: string) =>
  rules.find((r) => r.id === id)?.body ?? "";

const intermediate = liftRules({
  experience: "intermediate",
  liftDays: 3,
  smallPlates: false,
  racing: false,
});

describe("liftRules", () => {
  it("states the steps the engine takes", () => {
    expect(rule(intermediate, "steps")).toContain(`${BARBELL_STEP_KG} kg`);
    expect(rule(intermediate, "steps")).toContain(
      `${Math.round(AUTOMATIC_STEP_SHARE * 100)}%`
    );
    const small = liftRules({
      experience: "intermediate",
      liftDays: 3,
      smallPlates: true,
      racing: false,
    });
    expect(rule(small, "steps")).toContain(`${SMALL_PLATES_STEP_KG} kg`);
  });

  it("says a bodyweight lift climbs in reps", () => {
    // A fixed target met on every set climbs a rep, a range climbs to its
    // top (bodyweightFixedTarget.test.ts); with no weight added, neither
    // adds any.
    expect(rule(intermediate, "climb")).toContain(
      "A bodyweight lift, such as pull-ups, climbs in reps instead."
    );
  });

  it("says a bodyweight lift with weight added goes up as any lift does, a plate at a time (Pgm8 L6)", () => {
    // The plan follows the weight on the belt and steps it a plate
    // (progressionUserLoad.test.ts), small plates included.
    expect(rule(intermediate, "climb")).toContain(
      `With weight added, on a belt or a vest, it goes up like any other lift, ${BARBELL_STEP_KG} kg at a time.`
    );
    const small = liftRules({
      experience: "intermediate",
      liftDays: 3,
      smallPlates: true,
      racing: false,
    });
    expect(rule(small, "climb")).toContain(
      `like any other lift, ${SMALL_PLATES_STEP_KG} kg at a time.`
    );
  });

  it("says what small plates change: a barbell's step and a belt's (Pgm8 L6)", () => {
    // Under the switch in setup and in Programme settings. It said
    // "Barbell lifts" alone, and the setting now steps a belt too.
    expect(smallPlatesHint("kg")).toBe(
      "Barbell lifts and weight on a belt go up 1.25 kg at a time instead of 2.5 kg."
    );
    // On an lb kit (Lift18), the lb steps.
    expect(smallPlatesHint("lbs")).toBe(
      "Barbell lifts and weight on a belt go up 2.5 lb at a time instead of 5 lb."
    );
    // The two numbers are the steps the engine takes, on both.
    for (const lift of ["bench-press", "pull-ups"]) {
      expect(loadGridFor(lift, true).above(10) - 10).toBe(SMALL_PLATES_STEP_KG);
      expect(loadGridFor(lift, false).above(10) - 10).toBe(BARBELL_STEP_KG);
    }
  });

  it("states the miss rule", () => {
    expect(MISSES_BEFORE_LOWERING).toBe(2);
    // A miss is the session's reps in total (sessionOutcome), so 8, 8 and
    // 6 against 3×8 is one. "Short on every set" read as each set falling
    // short, which is not the rule.
    expect(rule(intermediate, "misses")).toMatch(
      /^Fewer reps in total than planned, at the planned weight, is a miss/
    );
    expect(rule(intermediate, "misses")).not.toMatch(/every set/);
    expect(rule(intermediate, "misses")).toContain("Two misses in a row");
    expect(rule(intermediate, "misses")).toContain(
      `${Math.round(LOWERED_SHARE * 100)}% lighter`
    );
  });

  it("states who gets lighter weeks", () => {
    expect(rule(intermediate, "lighter")).toContain(
      `Every ${LIGHTER_WEEK_EVERY}th week you train is lighter`
    );
    expect(
      rule(
        liftRules({
          experience: "beginner",
          liftDays: 3,
          smallPlates: false,
          racing: false,
        }),
        "lighter"
      )
    ).toContain("schedules none while you’re new to lifting");
    expect(
      rule(
        liftRules({
          experience: "advanced",
          liftDays: 2,
          smallPlates: false,
          racing: false,
        }),
        "lighter"
      )
    ).toContain("schedules none on two lift days a week");
    // Anyone can take one.
    for (const r of [intermediate]) {
      expect(rule(r, "lighter")).toContain("You can take one any time");
    }
  });

  it("follows the run plan's easier weeks, and names the race weeks, with a race", () => {
    const racing = liftRules({
      experience: "intermediate",
      liftDays: 3,
      smallPlates: false,
      racing: true,
    });
    expect(rule(racing, "lighter")).toContain("your run plan’s easier weeks");
    expect(rule(racing, "race")).toContain(
      "The last two weeks before your race are lighter"
    );
    expect(RACE_REST_DAYS).toBe(2);
    expect(rule(racing, "race")).toContain(
      "at least three days before the race: the two days before it have no lifting"
    );
    expect(rule(racing, "race")).toContain(
      "Leg lifts are at about half weight in the final three days before a 5K or 10K, four before a half marathon and five before a marathon or longer."
    );
    expect(rule(racing, "race")).toContain(
      "or five after a marathon or longer. After a marathon or longer your leg lifts then start 10% lighter, and each session with every set inside its rep range closes half the gap to the weight you had before the race."
    );
    expect(rule(intermediate, "race")).toBe("");
  });

  it("states the return after a break", () => {
    const body = rule(intermediate, "return");
    expect(WELCOME_BACK_DAYS).toBe(14);
    expect(LONG_BREAK_DAYS).toBe(56);
    expect(body).toContain("After two weeks or more away");
    expect(body).toContain(`${Math.round(EASE_BACK_SHARE * 100)}% lighter`);
    expect(body).toContain(
      `${Math.round(LONG_BREAK_EASE_BACK_SHARE * 100)}% after more than eight weeks`
    );
  });

  it("carries the owner's line on a stuck lift", () => {
    const stuck = intermediate.find((r) => r.id === "stuck")!;
    expect(`${stuck.title} ${stuck.body}`).toBe(
      "Stuck on a lift? A variation often gets it moving."
    );
  });
});

describe("liftRulesContext", () => {
  it("reads the plan's days, plates and race", () => {
    expect(
      liftRulesContext(
        {
          workouts: [{}, {}, {}] as never,
          settings: { autoProgression: true, smallPlates: true },
          runPlan: { mode: "race_prep" },
        },
        "advanced"
      )
    ).toEqual({
      experience: "advanced",
      liftDays: 3,
      smallPlates: true,
      racing: true,
    });
    expect(liftRulesContext(null, undefined)).toEqual({
      experience: undefined,
      liftDays: 0,
      smallPlates: false,
      racing: false,
    });
  });
});

import { describe, expect, it } from "vitest";
import fc from "fast-check";
import { assertProperty } from "@/test/property";
import {
  appliedLearnedTarget,
  applyWeeklyCap,
  resolveAdaptiveTarget,
  type CapState,
} from "../adaptiveTarget";
import { weighInProfilePatch } from "../bodyweightLogs";
import { knownRestingBurn } from "../foodAfterTraining";
import {
  buildGoalWeightPersistPayload,
  buildKeptGoalPayload,
  goalCalorieOffset,
  learnedGoalOffset,
  learnedTargetForGoal,
  MIN_DEFICIT_BMI,
  type GoalWeightProfileInputs,
} from "../goalWeightPlan";
import { KCAL_PER_KG, MIN_TARGET_CALORIES } from "../macroConstants";
import { paceAtFloor } from "../paceAtFloor";
import type { ActivityLevel, FitnessGoal } from "../tdee";
import type { UserProfile } from "../auth";

/**
 * The limits on what a calorie target may be, for every body and plan: a
 * learned target is never under 1,200 kcal or read off a burn below resting,
 * a weigh-in never leaves a loss under a BMI of 18.5, a save that did not
 * touch the goal never turns the plan round, and the pace the app shows is
 * the one its target gives.
 */

const person = fc.record({
  weightKg: fc.double({ min: 35, max: 200, noNaN: true }),
  heightCm: fc.double({ min: 140, max: 210, noNaN: true }),
  age: fc.integer({ min: 16, max: 90 }),
  sex: fc.constantFrom<"male" | "female" | undefined>(
    "male",
    "female",
    undefined
  ),
  activityLevel: fc.constantFrom<ActivityLevel>(
    "sedentary",
    "light",
    "moderate",
    "active",
    "very_active"
  ),
});

/** The plan as setup and Settings save it, at the weight it was made at. */
const planned = fc
  .tuple(
    person,
    fc.double({ min: -30, max: 30, noNaN: true }),
    fc.constantFrom(0.25, 0.5, 0.75)
  )
  .map(([who, away, rate]) => ({
    ...who,
    ...buildGoalWeightPersistPayload({
      profile: who,
      currentKg: who.weightKg,
      targetKg: Math.max(30, who.weightKg + away),
      rateKgPerWeek: rate,
    }).payload,
  }));

const learned = fc.integer({ min: 1000, max: 6500 });
const APPLIED_AT = "2026-05-01T00:00:00.000Z";
const NOW = new Date("2026-06-01T12:00:00.000Z");

/** Three weeks logged at `kcal` a day at a steady `weightKg`. */
const threeWeeks = (kcal: number, weightKg: number) => {
  const days = Array.from({ length: 21 }, (_, i) =>
    new Date(Date.UTC(2026, 4, 11 + i)).toISOString().slice(0, 10)
  );
  return {
    intakeByDay: days.map((dateKey) => ({ dateKey, kcal })),
    weighIns: days.map((dateKey) => ({ dateKey, weightKg })),
  };
};

describe("a learned target's floor", () => {
  it("is held by the weekly step, wherever it starts and whatever it is told", () => {
    assertProperty(
      fc.property(
        fc.integer({ min: 700, max: 4000 }),
        fc.integer({ min: 300, max: 6500 }),
        (formulaTarget, rawLearned) => {
          let prev: CapState | null = null;
          for (let week = 0; week < 12; week++) {
            const now = new Date(NOW.getTime() + week * 7 * 86_400_000);
            const step = applyWeeklyCap({
              rawLearned,
              formulaTarget,
              prev,
              now,
            });
            expect(step.applied).toBeGreaterThanOrEqual(MIN_TARGET_CALORIES);
            prev = step.capState;
          }
        }
      )
    );
  });

  it("is held for the free and the Pro account at any intake, weight and goal", () => {
    assertProperty(
      fc.property(
        planned,
        fc.integer({ min: 800, max: 5000 }),
        fc.boolean(),
        (profile, kcal, isPro) => {
          const { view, capState } = resolveAdaptiveTarget({
            hasUser: true,
            isPro,
            isManualOverride: false,
            formulaTarget: profile.targetCalories,
            goalOffset: learnedGoalOffset(profile),
            restingBurn: knownRestingBurn(profile as unknown as UserProfile),
            ...threeWeeks(kcal, profile.weightKg),
            loaded: true,
            capPrev: null,
            now: NOW,
            latched: 0,
          });
          if (view.personalTarget !== null)
            expect(view.personalTarget).toBeGreaterThanOrEqual(
              MIN_TARGET_CALORIES
            );
          if (capState)
            expect(capState.lastApplied).toBeGreaterThanOrEqual(
              MIN_TARGET_CALORIES
            );
          // At a steady weight the burn is what was logged, so logging less
          // than rest is held back, and the bar says what it may be.
          const rest = knownRestingBurn(profile as unknown as UserProfile)!;
          if (Math.max(kcal, 1000) < rest) {
            expect(view.personalTarget).toBeNull();
            expect(view.value).toBe(profile.targetCalories);
            expect(view.warmupNeed).toBe("wholeDays");
          } else {
            expect(view.personalTarget).not.toBeNull();
          }
        }
      )
    );
  });

  it("is held for one read back from the profile, whenever it was stored", () => {
    assertProperty(
      fc.property(
        planned,
        fc.integer({ min: 0, max: 5000 }),
        fc.option(fc.integer({ min: 500, max: 6500 }), { nil: undefined }),
        fc.integer({ min: 0, max: 60 }),
        fc.option(fc.integer({ min: 800, max: 5000 }), { nil: null }),
        fc.boolean(),
        (profile, lastApplied, maintenance, daysAgo, kcal, frozen) => {
          const adaptiveCapState = {
            lastApplied,
            lastAppliedAt: new Date(
              NOW.getTime() - daysAgo * 86_400_000
            ).toISOString(),
            maintenance,
          };
          const rest = knownRestingBurn(profile as unknown as UserProfile)!;
          const { view } = resolveAdaptiveTarget({
            hasUser: true,
            isPro: true,
            isManualOverride: false,
            formulaTarget: profile.targetCalories,
            goalOffset: learnedGoalOffset(profile),
            restingBurn: rest,
            intakeByDay: [],
            weighIns: [],
            ...(kcal !== null && threeWeeks(kcal, profile.weightKg)),
            loaded: true,
            capPrev: adaptiveCapState,
            now: NOW,
            latched: 0,
            frozen,
          });
          if (view.source === "learned")
            expect(view.value).toBeGreaterThanOrEqual(MIN_TARGET_CALORIES);
          expect(appliedLearnedTarget(adaptiveCapState)).toBe(
            Math.max(MIN_TARGET_CALORIES, lastApplied)
          );
        }
      )
    );
  });

  it("is held when a change of goal moves the applied target", () => {
    assertProperty(
      fc.property(
        planned,
        planned,
        fc.integer({ min: 1200, max: 5000 }),
        fc.option(learned, { nil: undefined }),
        (before, after, lastApplied, maintenance) => {
          const moved = learnedTargetForGoal(
            {
              ...before,
              adaptiveCapState: {
                lastApplied,
                lastAppliedAt: APPLIED_AT,
                maintenance,
              },
            },
            after
          );
          if (moved)
            expect(moved.lastApplied).toBeGreaterThanOrEqual(
              MIN_TARGET_CALORIES
            );
        }
      )
    );
  });
});

describe("a loss under a BMI of 18.5", () => {
  const bmi = (kg: number, cm: number) => kg / (cm / 100) ** 2;
  /** Near the limit from both sides, where a uniform weight rarely lands. */
  const weighIn = fc
    .tuple(planned, fc.double({ min: 15, max: 24, noNaN: true }), learned)
    .map(([profile, atBmi, maintenance]) => ({
      loggedKg: atBmi * (profile.heightCm / 100) ** 2,
      profile: {
        ...profile,
        adaptiveCapState: {
          lastApplied: Math.max(
            MIN_TARGET_CALORIES,
            maintenance + goalCalorieOffset(profile)
          ),
          lastAppliedAt: APPLIED_AT,
          maintenance,
        },
      } as GoalWeightProfileInputs & {
        heightCm: number;
        targetCalories: number;
        program: { goal: FitnessGoal; currentPhase: string };
        adaptiveCapState: CapState;
      },
    }));

  it("is ended by the weigh-in, for the formula's target and the learned one", () => {
    assertProperty(
      fc.property(weighIn, ({ profile, loggedKg }) => {
        const after = { ...profile, ...weighInProfilePatch(profile, loggedKg) };
        if (
          bmi(loggedKg, profile.heightCm) >= MIN_DEFICIT_BMI ||
          goalCalorieOffset(profile) >= 0
        ) {
          // At or over it, or on no loss, the plan does not move.
          expect(after.targetCalories).toBe(profile.targetCalories);
          expect(after.adaptiveCapState).toEqual(profile.adaptiveCapState);
          return;
        }
        expect(goalCalorieOffset(after)).toBeGreaterThanOrEqual(0);
        const maintenance = buildGoalWeightPersistPayload({
          profile: { ...profile, adaptiveCapState: undefined },
          currentKg: loggedKg,
          targetKg: loggedKg,
          rateKgPerWeek: 0,
        }).payload.targetCalories;
        // The weight is kept to 0.1 kg in the plan, worth a few kcal.
        expect(after.targetCalories).toBeGreaterThanOrEqual(maintenance - 5);
        expect(after.adaptiveCapState.lastApplied).toBeGreaterThanOrEqual(
          after.adaptiveCapState.maintenance!
        );
      })
    );
  });

  it("is never what the learned target is worked out with", () => {
    assertProperty(
      fc.property(weighIn, ({ profile, loggedKg }) => {
        const offset = learnedGoalOffset({ ...profile, weightKg: loggedKg });
        if (bmi(loggedKg, profile.heightCm) < MIN_DEFICIT_BMI)
          expect(offset).toBeGreaterThanOrEqual(0);
        else expect(offset).toBe(goalCalorieOffset(profile));
      })
    );
  });
});

describe("a save that did not touch the goal", () => {
  it("keeps the plan the person chose, or ends it at maintenance", () => {
    assertProperty(
      fc.property(
        planned,
        // Across the goal and well past it, in either direction.
        fc.double({ min: -15, max: 15, noNaN: true }),
        (profile, past) => {
          const weightKg = Math.max(30, profile.goalWeightKg + past);
          const before = goalCalorieOffset(profile);
          const saved = buildKeptGoalPayload({ ...profile, weightKg }).payload;
          const after = goalCalorieOffset(saved);
          expect([Math.sign(before), 0]).toContain(Math.sign(after));
          // Saved again at that weight, it stays where it was put.
          const again = buildKeptGoalPayload({
            ...profile,
            ...saved,
            weightKg,
          });
          // Maintenance is worked out at the weight to 0.1 kg, so a finer
          // weight can move it by its rounding.
          expect(
            Math.abs(again.payload.targetCalories - saved.targetCalories)
          ).toBeLessThanOrEqual(3);
          expect(again.payload.program.goal).toBe(saved.program.goal);
        }
      )
    );
  });
});

describe("the pace shown", () => {
  it("is the one the final target gives, floored or not", () => {
    assertProperty(
      fc.property(
        person,
        fc.double({ min: 2, max: 30, noNaN: true }),
        fc.constantFrom(0.25, 0.5, 0.75),
        (who, away, picked) => {
          const { plan, tdee } = buildGoalWeightPersistPayload({
            profile: who,
            currentKg: who.weightKg,
            targetKg: who.weightKg - away,
            rateKgPerWeek: picked,
          });
          fc.pre(plan.direction === "lose");
          const gives = ((tdee.tdee - tdee.targetCalories) * 7) / KCAL_PER_KG;
          const shown = paceAtFloor(plan, tdee) ?? picked;
          // 0.05 is the rounding of a pace said to 0.1 kg, and 10 kcal the
          // rounding of the day's offset.
          expect(Math.abs(shown - gives)).toBeLessThan(0.06);
          if (tdee.targetCalories > MIN_TARGET_CALORIES)
            expect(shown).toBe(picked);
        }
      )
    );
  });
});

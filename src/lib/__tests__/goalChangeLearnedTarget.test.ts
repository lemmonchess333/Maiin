/**
 * A goal change moves the learned target with it.
 *
 * The learned target is learned MAINTENANCE plus the goal's offset, but the
 * engine steps from `adaptiveCapState.lastApplied`, which only the adaptive
 * hook wrote. A goal or pace change wrote `targetCalories` alone, so a
 * cutter (maintenance 2500, 1950 applied) who switched to maintenance kept
 * 1950 and climbed back 150 a week, taking four weeks to reach 2500; a
 * switch to a +550 bulk took eight. With the weigh-ins lapsed (stale-hold)
 * or the race taper on (freeze) the target never moved at all, and the
 * `maintenance` the engine derived from it (`lastApplied - goalOffset`)
 * read 1400, a phantom 550 surplus on the calorie balance chart.
 *
 * These drive the real persist recipe and then the real engine, with the
 * offset worked out from the saved profile as the hook works it out.
 */
import { describe, it, expect } from "vitest";
import {
  buildGoalWeightPersistPayload,
  buildMaintenancePayload,
  buildActivityLevelPersistPayload,
  goalCalorieOffset,
  type GoalWeightProfileInputs,
} from "../goalWeightPlan";
import {
  resolveAdaptiveTarget,
  type CapState,
  CAP_STATE_EPOCH,
} from "../adaptiveTarget";
import { offsetFromWeeklyRate } from "../macroConstants";

const NOW = new Date("2026-05-20T12:00:00.000Z");
const MAINTENANCE = 2500;

/** 14 days at 2500 kcal and a flat 80 kg: the estimate reads 2500. */
function readyWindow() {
  const intakeByDay = Array.from({ length: 14 }, (_, i) => ({
    dateKey: `2026-05-${String(i + 1).padStart(2, "0")}`,
    kcal: MAINTENANCE,
  }));
  const weighIns = [1, 3, 5, 7, 9, 11, 13, 15].map((d) => ({
    dateKey: `2026-05-${String(d).padStart(2, "0")}`,
    weightKg: 80,
  }));
  return { intakeByDay, weighIns };
}

type Profile = GoalWeightProfileInputs & {
  targetCalories?: number;
  adaptiveCapState?: CapState | null;
};

/** A Pro cutter at 80 kg heading for 75 at 0.5 kg a week, with the learned
 *  target settled at maintenance less 550. */
function cutter(appliedAt: string): Profile {
  return {
    weightKg: 80,
    heightCm: 180,
    age: 30,
    activityLevel: "moderate",
    sex: "male",
    goalWeightKg: 75,
    weeklyRateKg: -0.5,
    program: { goal: "cut", currentPhase: "base" },
    targetCalories: 2100,
    adaptiveCapState: { lastApplied: 1950, lastAppliedAt: appliedAt },
  };
}

/** Two days ago: inside the cap's 7-day window. */
const RECENT = "2026-05-18T12:00:00.000Z";
/** Ten days ago: a step is due. */
const DUE = "2026-05-10T12:00:00.000Z";

function saved(profile: Profile, patch: object): Profile {
  return { ...profile, ...patch } as Profile;
}

/** The engine, fed as `useAdaptiveTdee` feeds it from a saved profile. */
function resolve(
  profile: Profile,
  opts: { ready?: boolean; frozen?: boolean } = {}
) {
  const window = readyWindow();
  return resolveAdaptiveTarget({
    hasUser: true,
    isPro: true,
    isManualOverride: !!profile.customCalorieTarget,
    formulaTarget: profile.targetCalories ?? 2200,
    goalOffset: goalCalorieOffset(profile),
    intakeByDay: window.intakeByDay,
    weighIns: opts.ready === false ? [] : window.weighIns,
    loaded: true,
    capPrev: profile.adaptiveCapState ?? null,
    now: NOW,
    latched: 0,
    frozen: opts.frozen,
  }).view;
}

describe("the learned target follows a goal change", () => {
  it("the cutter's learned target is maintenance less 550 before any change", () => {
    const view = resolve(cutter(RECENT));
    expect(view.source).toBe("learned");
    expect(view.value).toBe(1950);
    expect(view.maintenance).toBe(MAINTENANCE);
  });

  for (const [label, at] of [
    ["inside the cap's window", RECENT],
    ["with a step due", DUE],
  ] as const) {
    it(`cut to maintenance: the next target is maintenance (${label})`, () => {
      const before = cutter(at);
      const after = saved(before, buildMaintenancePayload(before)!);
      const view = resolve(after);
      expect(view.value).toBe(MAINTENANCE);
      expect(view.maintenance).toBe(MAINTENANCE);
    });

    it(`cut to a 0.5 kg a week bulk: the next target is maintenance plus 550 (${label})`, () => {
      const before = cutter(at);
      const { payload } = buildGoalWeightPersistPayload({
        profile: before,
        currentKg: 80,
        targetKg: 85,
        rateKgPerWeek: 0.5,
      });
      const view = resolve(saved(before, payload));
      expect(view.value).toBe(MAINTENANCE + 550);
      expect(view.maintenance).toBe(MAINTENANCE);
    });
  }

  it("a slower pace on the same cut moves the target by the pace's offset", () => {
    const before = cutter(RECENT);
    const { payload } = buildGoalWeightPersistPayload({
      profile: before,
      currentKg: 80,
      targetKg: 75,
      rateKgPerWeek: 0.25,
    });
    const view = resolve(saved(before, payload));
    expect(view.value).toBe(MAINTENANCE + offsetFromWeeklyRate(-0.25));
  });

  it("keeps when the target was last applied, so the cap's week is not reset", () => {
    const before = cutter(RECENT);
    const payload = buildMaintenancePayload(before)!;
    expect(payload.adaptiveCapState).toEqual({
      lastApplied: MAINTENANCE,
      lastAppliedAt: RECENT,
    });
  });

  it("stale-hold: a switch with the weigh-ins lapsed holds the new goal's target on the true maintenance", () => {
    const before = cutter(RECENT);
    const after = saved(before, buildMaintenancePayload(before)!);
    const view = resolve(after, { ready: false });
    expect(view.ready).toBe(false);
    expect(view.source).toBe("learned");
    expect(view.value).toBe(MAINTENANCE);
    expect(view.maintenance).toBe(MAINTENANCE);
  });

  it("stale-hold: cut to bulk reads the true maintenance, not a phantom surplus", () => {
    const before = cutter(RECENT);
    const { payload } = buildGoalWeightPersistPayload({
      profile: before,
      currentKg: 80,
      targetKg: 85,
      rateKgPerWeek: 0.5,
    });
    const view = resolve(saved(before, payload), { ready: false });
    expect(view.value).toBe(MAINTENANCE + 550);
    expect(view.maintenance).toBe(MAINTENANCE);
  });

  it("taper freeze: a switch during the taper holds the new goal's target on the true maintenance", () => {
    const before = cutter(RECENT);
    const after = saved(before, buildMaintenancePayload(before)!);
    const view = resolve(after, { frozen: true });
    expect(view.source).toBe("learned");
    expect(view.value).toBe(MAINTENANCE);
    expect(view.maintenance).toBe(MAINTENANCE);
  });

  it("a legacy unsigned rate is read as the engine reads it (the cut band), not as a surplus", () => {
    // Pre-NUTR-M2: +0.5 stored on a cut. The hook reads the -500 band, so
    // the settled target is 2000, and maintenance is 2500.
    const before: Profile = {
      ...cutter(RECENT),
      weeklyRateKg: 0.5,
      adaptiveCapState: { lastApplied: 2000, lastAppliedAt: RECENT },
    };
    expect(resolve(before).maintenance).toBe(MAINTENANCE);
    const after = saved(before, buildMaintenancePayload(before)!);
    expect(resolve(after).value).toBe(MAINTENANCE);
  });

  it("floors the moved target as the engine floors a learned one", () => {
    // Maintenance 1500 on maintain, then a 0.5 kg a week cut: 950 is below
    // the floor, so it stops at 1200 as the engine's own target would.
    const before: Profile = {
      ...cutter(RECENT),
      weightKg: 80,
      goalWeightKg: 80,
      weeklyRateKg: 0,
      program: { goal: "recomp", currentPhase: "base" },
      adaptiveCapState: { lastApplied: 1500, lastAppliedAt: RECENT },
    };
    const { payload } = buildGoalWeightPersistPayload({
      profile: before,
      currentKg: 80,
      targetKg: 75,
      rateKgPerWeek: 0.5,
    });
    expect(payload.adaptiveCapState?.lastApplied).toBe(1200);
  });
});

describe("what the recipe leaves alone", () => {
  it("a save that keeps the goal's offset writes no learned target", () => {
    const before = cutter(RECENT);
    const { payload } = buildGoalWeightPersistPayload({
      profile: { ...before, sex: "female" },
      currentKg: 80,
      targetKg: 75,
      rateKgPerWeek: 0.5,
    });
    expect("adaptiveCapState" in payload).toBe(false);
  });

  it("an activity level change keeps the learned target where it is", () => {
    const { payload } = buildActivityLevelPersistPayload(
      cutter(RECENT),
      "active",
      "plan"
    );
    expect("adaptiveCapState" in payload).toBe(false);
  });

  it("an account with no learned target applied gets none", () => {
    for (const adaptiveCapState of [
      null,
      undefined,
      { lastApplied: 2100, lastAppliedAt: CAP_STATE_EPOCH },
    ]) {
      const before = { ...cutter(RECENT), adaptiveCapState };
      const payload = buildMaintenancePayload(before)!;
      expect("adaptiveCapState" in payload).toBe(false);
    }
  });

  it("a learned target held under a manual target or on Free still follows, ready for when it applies again", () => {
    // The cap state is kept for a downgraded account and under a manual
    // target (Nutr2 2026-08-05); it has to stay on the goal it serves.
    const before = { ...cutter(RECENT), customCalorieTarget: 1800 };
    const payload = buildMaintenancePayload(before)!;
    expect(payload.adaptiveCapState?.lastApplied).toBe(MAINTENANCE);
  });
});

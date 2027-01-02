/**
 * Settings pills cohesion. Pins that the Nutrition "Weekly pace" picker
 * renders through the shared SegmentedControl primitive (radiogroup) — not
 * the old bespoke purple-outline pills — and that picking a pace writes the
 * rate. Render-level (jsdom), no Firebase emulator.
 */
import { useState } from "react";
import { lbToKg } from "@/lib/weightUnits";
import { describe, it, expect, vi, afterEach } from "vitest";
import {
  render,
  screen,
  fireEvent,
  cleanup,
  act,
} from "@testing-library/react";
import NutritionSection from "../NutritionSection";
import type { UserProfile, UpdateProfileResult } from "@/lib/auth";
import type { ActivityLevel } from "@/lib/tdee";
import {
  buildActivityLevelPersistPayload,
  type GoalWeightPlan,
  resolveGoalWeightPlan,
} from "@/lib/goalWeightPlan";
import { calculateTDEE } from "@/lib/tdee";
import {
  offsetFromWeeklyRate,
  MIN_TARGET_CALORIES,
} from "@/lib/macroConstants";
import type { TDEEResult } from "@/lib/tdee";
import { getAdjustedTargets, LOW_CARB_G } from "@/lib/phaseNutrition";

afterEach(() => cleanup());

const goalPlan: GoalWeightPlan = {
  direction: "gain",
  fitnessGoal: "lean bulk",
  dailyOffset: 550,
  effectiveRateKgPerWeek: 0.5,
} as GoalWeightPlan;

const training = vi.hoisted(() => ({ planned: null as unknown }));
vi.mock("@/hooks/usePlannedTraining", () => ({
  usePlannedTraining: () => ({ planned: training.planned, pending: false }),
}));
/** The pace "Keep this pace" was answered on, null while it is read. */
const low = vi.hoisted(() => ({ kept: 0 as number | null }));
vi.mock("@/hooks/useLowTargetOffer", () => ({
  useLowTargetKept: () => ({ kept: low.kept, setKept: vi.fn() }),
}));
afterEach(() => {
  training.planned = null;
  low.kept = 0;
});

const DEFAULT_TDEE: TDEEResult = {
  bmr: 1600,
  tdee: 2400,
  targetCalories: 2950,
  protein: 135,
  carbs: 462,
  fat: 88,
  deficit: 0,
  proteinCapped: false,
  proteinUncapped: 135,
  infeasible: false,
  minFeasibleKcal: 405,
};

describe("NutritionSection — editing the calorie override", () => {
  function setup(customCalorieTarget?: number) {
    const updateProfile = vi.fn(
      async (_data: Partial<UserProfile>) =>
        ({ ok: true }) as UpdateProfileResult
    );
    const props = {
      profile: { uid: "u-1", customCalorieTarget } as UserProfile,
      age: 25,
      setAge: vi.fn(),
      activityLevel: "moderate" as ActivityLevel,
      setActivityLevel: vi.fn(),
      currentKg: 75,
      goalWeightKg: 76.5,
      setGoalWeightKg: vi.fn(),
      weeklyRateKg: 0.5,
      setWeeklyRateKg: vi.fn(),
      goalPlan,
      tdee: DEFAULT_TDEE,
      updateProfile,
      inline: true,
    };
    const view = render(<NutritionSection {...props} />);
    const input = screen.getByRole("spinbutton", {
      name: "Override daily target (optional)",
    });
    return { ...view, props, input, updateProfile };
  }

  it("keeps every typed digit visible before saving the complete value on blur", async () => {
    const { input, updateProfile } = setup();
    for (const value of ["2", "24", "240", "2400"]) {
      fireEvent.change(input, { target: { value } });
      expect(input).toHaveValue(Number(value));
    }
    expect(updateProfile).not.toHaveBeenCalled();
    await act(async () => fireEvent.blur(input));
    expect(updateProfile).toHaveBeenCalledTimes(1);
    expect(updateProfile).toHaveBeenCalledWith(
      expect.objectContaining({
        customCalorieTarget: 2400,
        targetCalories: 2400,
      })
    );
    const patch = updateProfile.mock.calls[0][0] as Partial<UserProfile>;
    // The stored targets only: the day's carbs and fat are worked out from
    // the calorie target wherever they are shown, never stored (App1 Q21).
    expect(Object.keys(patch).sort()).toEqual([
      "customCalorieTarget",
      "targetCalories",
      "targetProtein",
    ]);
    expect(patch.targetProtein! * 4).toBeLessThan(2400);
  });

  it("clears a stored override on blur", async () => {
    const { input, updateProfile } = setup(2400);
    fireEvent.change(input, { target: { value: "" } });
    expect(input).toHaveValue(null);
    await act(async () => fireEvent.blur(input));
    expect(updateProfile).toHaveBeenCalledWith(
      expect.objectContaining({
        customCalorieTarget: 0,
        targetCalories: expect.any(Number),
      })
    );
  });

  it("reset writes a persistent no-override value and restores calculated targets", async () => {
    const { updateProfile, props, rerender } = setup(2400);
    await act(async () =>
      fireEvent.click(
        screen.getByRole("button", { name: "Reset to calculated" })
      )
    );
    const patch = updateProfile.mock.calls[0][0];
    expect(patch.customCalorieTarget).toBe(0);
    expect(patch.targetCalories).toBeGreaterThan(0);
    expect(patch.targetProtein).toBeGreaterThan(0);
    expect(patch).not.toHaveProperty("targetCarbs");
    expect(patch).not.toHaveProperty("targetFat");
    rerender(
      <NutritionSection {...props} profile={{ ...props.profile, ...patch }} />
    );
    expect(
      screen.getByRole("spinbutton", {
        name: "Override daily target (optional)",
      })
    ).toHaveValue(null);
    expect(
      screen.queryByRole("button", { name: "Reset to calculated" })
    ).toBeNull();
  });

  it("puts an out-of-range override back and says the allowed range", async () => {
    const { input, updateProfile } = setup(2400);
    fireEvent.change(input, { target: { value: "10001" } });
    await act(async () => fireEvent.blur(input));
    expect(updateProfile).not.toHaveBeenCalled();
    expect(input).toHaveValue(2400);
    expect(screen.getByRole("alert")).toHaveTextContent(
      /Enter a calorie target between/
    );
    expect(input).toHaveAttribute("aria-invalid", "true");
  });

  it("still permits a below-floor override without silently clamping it", async () => {
    const { input, updateProfile } = setup();
    fireEvent.change(input, { target: { value: "900" } });
    await act(async () => fireEvent.blur(input));
    expect(updateProfile).toHaveBeenCalledWith(
      expect.objectContaining({ customCalorieTarget: 900, targetCalories: 900 })
    );
  });

  it("does not write a pending edit after the section unmounts", async () => {
    vi.useFakeTimers();
    try {
      const { input, unmount, updateProfile } = setup();
      fireEvent.change(input, { target: { value: "2400" } });
      unmount();
      await act(async () => vi.advanceTimersByTimeAsync(1000));
      expect(updateProfile).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it("restores the persisted target when saving is rejected", async () => {
    const { input, updateProfile } = setup(2400);
    updateProfile.mockResolvedValue({ ok: false } as UpdateProfileResult);
    fireEvent.change(input, { target: { value: "2600" } });
    await act(async () => fireEvent.blur(input));
    expect(updateProfile).toHaveBeenCalledWith(
      expect.objectContaining({
        customCalorieTarget: 2600,
        targetCalories: 2600,
      })
    );
    expect(input).toHaveValue(2400);
  });

  it("an older save response cannot erase a newer draft", async () => {
    const { input, updateProfile } = setup(2400);
    let complete!: (value: UpdateProfileResult) => void;
    updateProfile.mockReturnValueOnce(
      new Promise((resolve) => {
        complete = resolve;
      })
    );
    fireEvent.change(input, { target: { value: "2500" } });
    fireEvent.blur(input);
    fireEvent.change(input, { target: { value: "2600" } });
    await act(async () => complete({ ok: true } as UpdateProfileResult));
    expect(input).toHaveValue(2600);
  });

  it("does not carry an unsaved target across an account switch", () => {
    const { input, rerender, props } = setup(2400);
    fireEvent.change(input, { target: { value: "2600" } });
    rerender(
      <NutritionSection
        {...props}
        profile={{ uid: "u-2", customCalorieTarget: 1800 } as UserProfile}
      />
    );
    expect(
      screen.getByRole("spinbutton", {
        name: "Override daily target (optional)",
      })
    ).toHaveValue(1800);
  });
});

/** The body a tdee fixture was computed for: the grams shown are split from
 *  it, so a fixture rendered against another body shows another body's. */
interface Body {
  currentKg: number;
  fitnessGoal: GoalWeightPlan["fitnessGoal"];
  customCalorieTarget?: number;
}

function renderSection(
  weeklyRateKg = 0.5,
  tdee: TDEEResult = DEFAULT_TDEE,
  body: Body = { currentKg: 75, fitnessGoal: goalPlan.fitnessGoal }
) {
  const setWeeklyRateKg = vi.fn();
  render(
    <NutritionSection
      profile={
        {
          uid: "u-1",
          displayName: "T",
          customCalorieTarget: body.customCalorieTarget,
        } as UserProfile
      }
      age={25}
      setAge={vi.fn()}
      activityLevel={"moderate" as ActivityLevel}
      setActivityLevel={vi.fn()}
      currentKg={body.currentKg}
      goalWeightKg={76.5}
      setGoalWeightKg={vi.fn()}
      weeklyRateKg={weeklyRateKg}
      setWeeklyRateKg={setWeeklyRateKg}
      goalPlan={{ ...goalPlan, fitnessGoal: body.fitnessGoal }}
      tdee={tdee}
      updateProfile={vi.fn(async () => ({ ok: true }) as UpdateProfileResult)}
      inline
    />
  );
  return { setWeeklyRateKg };
}

describe("NutritionSection — whose activity level it is (G1)", () => {
  const RUNNER = {
    uid: "u-1",
    weightKg: 62,
    heightCm: 165,
    birthYear: 1993,
    sex: "female",
    activityLevel: "light",
    activityLevelSource: "chosen",
  };
  const planned = { runs: 5, runKm: 45, liftDays: 0, sessionMinutes: null };

  function setup(profile: object, activityLevel: ActivityLevel) {
    training.planned = planned;
    const updateProfile = vi.fn(
      async (_data: Partial<UserProfile>) =>
        ({ ok: true }) as UpdateProfileResult
    );
    render(
      <NutritionSection
        profile={profile as UserProfile}
        age={33}
        setAge={vi.fn()}
        activityLevel={activityLevel}
        setActivityLevel={vi.fn()}
        currentKg={62}
        goalWeightKg={62}
        setGoalWeightKg={vi.fn()}
        weeklyRateKg={0.5}
        setWeeklyRateKg={vi.fn()}
        goalPlan={goalPlan}
        tdee={DEFAULT_TDEE}
        updateProfile={updateProfile}
        inline
      />
    );
    fireEvent.click(
      screen.getByRole("button", { name: /Daily burn calculator/ })
    );
    return updateProfile;
  }

  it("says what a level from the plan was set for, with nothing to press", () => {
    setup({ ...RUNNER, activityLevelSource: "plan" }, "moderate");
    expect(
      screen.getByText("Set for 5 runs a week, about 45 km.")
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Use my plan’s level" })
    ).toBeNull();
  });

  it("says a picked level is theirs, and gives the plan's back in one tap", async () => {
    const updateProfile = setup(RUNNER, "light");
    expect(
      screen.getByText(
        "You chose this level. Your plan has 5 runs a week, about 45 km, which works out at Moderate."
      )
    ).toBeInTheDocument();
    await act(async () =>
      fireEvent.click(
        screen.getByRole("button", { name: "Use my plan’s level" })
      )
    );
    // The target goes with it in one save, so nothing stands between the two
    // for the drift notice to read as a change of body.
    expect(updateProfile).toHaveBeenCalledTimes(1);
    expect(updateProfile).toHaveBeenCalledWith(
      buildActivityLevelPersistPayload(RUNNER as never, "moderate", "plan")
        .payload
    );
  });

  it("leaves a decrease to Food and retains the manual choices", () => {
    setup({ ...RUNNER, activityLevel: "active" }, "active");
    expect(
      screen.queryByRole("button", { name: "Use my plan’s level" })
    ).toBeNull();
    expect(
      screen.getByRole("radio", { name: /^Moderate/ })
    ).toBeInTheDocument();
  });

  it("a level picked here is the person's from then on", async () => {
    const updateProfile = setup(
      { ...RUNNER, activityLevelSource: "plan" },
      "moderate"
    );
    await act(async () =>
      fireEvent.click(screen.getByRole("radio", { name: /^Active/ }))
    );
    expect(updateProfile).toHaveBeenCalledWith(
      expect.objectContaining({
        activityLevel: "active",
        activityLevelSource: "chosen",
      })
    );
  });
});

describe("NutritionSection — calories read as the rest of the app writes them", () => {
  it("prints the target chain in kcal with thousands grouped, like Home's target line", () => {
    // The section used to print "2950 cal" beside a Home reading
    // "Target 2,200 kcal" — the same number, two registers, one tap apart.
    renderSection(0.5, { ...DEFAULT_TDEE, deficit: 550 });
    expect(
      screen.getByText(`${groupText(2950)} kcal/day target`)
    ).toBeInTheDocument();
    expect(screen.getByText(`${groupText(2400)} kcal`)).toBeInTheDocument();
    expect(screen.getByText("+550 kcal")).toBeInTheDocument();
    expect(screen.getByText(`${groupText(2950)} kcal`)).toBeInTheDocument();
    expect(screen.queryByText(/\d cal\b/)).toBeNull();
  });
});

describe("NutritionSection — Weekly pace uses SegmentedControl", () => {
  it("renders the pace picker as a labelled radiogroup", () => {
    renderSection();
    expect(
      screen.getByRole("radiogroup", { name: "Weekly pace" })
    ).toBeTruthy();
    expect(screen.getByRole("radio", { name: /Relaxed/ })).toBeTruthy();
    expect(screen.getByRole("radio", { name: /Steady/ })).toBeTruthy();
    expect(screen.getByRole("radio", { name: /Fast/ })).toBeTruthy();
  });

  it("reflects the selected rate via aria-checked", () => {
    renderSection(0.5);
    expect(
      screen.getByRole("radio", { name: /Steady/ }).getAttribute("aria-checked")
    ).toBe("true");
  });

  it("picking a pace writes the rate", () => {
    const { setWeeklyRateKg } = renderSection(0.5);
    fireEvent.click(screen.getByRole("radio", { name: /Fast/ }));
    expect(setWeeklyRateKg).toHaveBeenCalledWith(0.75);
  });
});

/**
 * The pace picker can hand out a target too small to hold bodyweight protein
 * alongside the essential fat floor, in which case protein is set to what
 * fits. Before this notice the macro triple was the only trace, and a 168 g
 * figure where the plan intends 242 g reads as a plan choice rather than a
 * shortfall.
 *
 * Both tdee fixtures here come from the real `calculateTDEE` rather than
 * hand-written flags, so the notice is pinned to a state the app can actually
 * produce — if the pace options, the calorie floor or the protein cap move
 * such that no reachable body trips it, the first test fails on its own
 * precondition instead of passing against a staged prop.
 */
const HEAVY_FAST_CUT = calculateTDEE(
  110,
  180,
  65,
  "sedentary",
  "cut",
  "female",
  offsetFromWeeklyRate(-0.75)
);

const ORDINARY_CUT = calculateTDEE(
  75,
  185,
  40,
  "moderate",
  "cut",
  "male",
  offsetFromWeeklyRate(-0.5)
);

describe("NutritionSection — capped-protein notice", () => {
  it("says so when the chosen pace cannot hold the plan's protein", () => {
    // Precondition, asserted rather than assumed: this body really is capped,
    // and its target cleared the 1200 safety floor rather than being clamped.
    expect(HEAVY_FAST_CUT.proteinCapped).toBe(true);
    expect(HEAVY_FAST_CUT.targetCalories).toBeGreaterThan(1200);

    renderSection(0.75, HEAVY_FAST_CUT, { currentKg: 110, fitnessGoal: "cut" });
    const notice = screen.getByText(/A slower pace holds protein/);
    // Both numbers are present: what fits, and what the plan wanted.
    expect(notice.textContent).toContain(String(HEAVY_FAST_CUT.protein));
    expect(notice.textContent).toContain(
      String(HEAVY_FAST_CUT.proteinUncapped)
    );
  });

  it("stays silent on a pace that fits", () => {
    expect(ORDINARY_CUT.proteinCapped).toBe(false);
    renderSection(0.5, ORDINARY_CUT, { currentKg: 75, fitnessGoal: "cut" });
    expect(screen.queryByText(/A slower pace holds protein/)).toBeNull();
  });
});

/**
 * Nutr5. Settings showed the stored split, whose protein is the goal's
 * baseline (lean bulk 1.8 g/kg), while Home showed the day's, from the
 * training block (2.0): 126 g here, 140 g there, for one person. The grams
 * are now the display split on a rest day, and a cut pace that leaves almost
 * no carbs says so. Fixtures come from the real `calculateTDEE`, with their
 * preconditions asserted, as above.
 */
const LEAN_BULK_70 = calculateTDEE(
  70,
  178,
  30,
  "moderate",
  "lean bulk",
  "male",
  offsetFromWeeklyRate(0.25)
);

/** Steady pace, protein not capped, carbs left at 17 g. */
const HEAVY_STEADY_CUT = calculateTDEE(
  105,
  175,
  45,
  "sedentary",
  "cut",
  "female",
  offsetFromWeeklyRate(-0.5)
);

describe("NutritionSection — the grams Home shows", () => {
  it("shows the training block's protein, not the stored baseline", () => {
    expect(LEAN_BULK_70.protein).toBe(126);
    const home = getAdjustedTargets(
      {
        uid: "u-1",
        targetCalories: LEAN_BULK_70.targetCalories,
        weightKg: 70,
        program: { goal: "lean bulk", currentPhase: "base" },
      } as UserProfile,
      "rest"
    );
    expect(home.protein).toBe(140);

    renderSection(0.25, LEAN_BULK_70, {
      currentKg: 70,
      fitnessGoal: "lean bulk",
    });
    expect(screen.getByText("140 g")).toBeInTheDocument();
    expect(screen.queryByText("126 g")).toBeNull();
    expect(screen.getByText(`${home.carbs} g`)).toBeInTheDocument();
    expect(
      screen.getByText(/Protein follows your training block/)
    ).toBeInTheDocument();
  });

  it("says when a pace leaves little carbs to train on", () => {
    expect(HEAVY_STEADY_CUT.proteinCapped).toBe(false);
    expect(HEAVY_STEADY_CUT.carbs).toBeLessThan(LOW_CARB_G);
    renderSection(0.5, HEAVY_STEADY_CUT, {
      currentKg: 105,
      fitnessGoal: "cut",
    });
    const notice = screen.getByText(/of carbs a day/);
    expect(notice.textContent).toBe(
      `This pace leaves ${HEAVY_STEADY_CUT.carbs} g of carbs a day, which is little to train on. A gentler pace leaves more.`
    );
  });

  it("names the target, not the pace, when the target is the person's own", () => {
    renderSection(0.5, HEAVY_STEADY_CUT, {
      currentKg: 105,
      fitnessGoal: "cut",
      customCalorieTarget: HEAVY_STEADY_CUT.targetCalories,
    });
    expect(screen.getByText(/of carbs a day/).textContent).toMatch(
      /^Your target leaves .* A higher target leaves more\.$/
    );
  });

  it("says nothing of carbs on an ordinary cut, or when protein is the one capped", () => {
    expect(ORDINARY_CUT.carbs).toBeGreaterThanOrEqual(LOW_CARB_G);
    renderSection(0.5, ORDINARY_CUT, { currentKg: 75, fitnessGoal: "cut" });
    expect(screen.queryByText(/of carbs a day/)).toBeNull();
    cleanup();
    // Capped protein has its own sentence; one warning, not two.
    renderSection(0.75, HEAVY_FAST_CUT, { currentKg: 110, fitnessGoal: "cut" });
    expect(screen.getByText(/A slower pace holds protein/)).toBeInTheDocument();
    expect(screen.queryByText(/of carbs a day/)).toBeNull();
  });
});

/**
 * The manual override can be set below the 1200 kcal floor the app enforces
 * on the rate-derived path — `floorTargetCalories` guards that path only, and
 * the field is bounded by the profile sanitizer alone (0..10000).
 *
 * Owner decision 2026-08-12: warn, don't clamp. It is the user's own number,
 * and blocking it just pushes them to lower their goal weight instead. But the
 * app enforcing a floor higher up the same screen while saying nothing here is
 * the dishonest option.
 */
describe("NutritionSection — sub-floor override notice", () => {
  const withOverride = (customCalorieTarget?: number) =>
    ({
      uid: "u-1",
      displayName: "T",
      customCalorieTarget,
    }) as UserProfile;

  it("warns when the typed target is under the floor", () => {
    render(
      <NutritionSection
        profile={withOverride(900)}
        age={25}
        setAge={vi.fn()}
        activityLevel={"moderate" as ActivityLevel}
        setActivityLevel={vi.fn()}
        currentKg={75}
        goalWeightKg={70}
        setGoalWeightKg={vi.fn()}
        weeklyRateKg={0.5}
        setWeeklyRateKg={vi.fn()}
        goalPlan={goalPlan}
        tdee={DEFAULT_TDEE}
        updateProfile={vi.fn(async () => ({ ok: true }) as UpdateProfileResult)}
        inline
      />
    );
    const notice = screen.getByText(/kcal floor Tropos uses everywhere else/);
    // Names the actual constant, not a hardcoded string that could drift.
    expect(notice.textContent).toContain(group(MIN_TARGET_CALORIES));
  });

  it("stays silent at or above the floor, and when no override is set", () => {
    for (const target of [MIN_TARGET_CALORIES, 2000, undefined]) {
      cleanup();
      render(
        <NutritionSection
          profile={withOverride(target)}
          age={25}
          setAge={vi.fn()}
          activityLevel={"moderate" as ActivityLevel}
          setActivityLevel={vi.fn()}
          currentKg={75}
          goalWeightKg={70}
          setGoalWeightKg={vi.fn()}
          weeklyRateKg={0.5}
          setWeeklyRateKg={vi.fn()}
          goalPlan={goalPlan}
          tdee={DEFAULT_TDEE}
          updateProfile={vi.fn(
            async () => ({ ok: true }) as UpdateProfileResult
          )}
          inline
        />
      );
      expect(
        screen.queryByText(/cal floor Tropos uses everywhere else/)
      ).toBeNull();
    }
  });
});

/**
 * A held calorie target decays into a slower plan as the body changes, while
 * the app keeps naming the original pace. Adaptive TDEE answers this but is
 * Pro-gated, so a free user gets nothing.
 *
 * Owner decision 2026-08-12: surface it, offer a recalculation, never move
 * the number silently. These drive the REAL detector rather than a stubbed
 * flag, so the notice is pinned to a state the app can actually produce.
 */
describe("NutritionSection — target drift notice", () => {
  /** Maintenance for the body in DEFAULT_TDEE's fixture. */
  const MAINTENANCE = 2875;
  /** Target set at 90 kg for −0.5 kg/wk, now held at 78 kg. */
  const HELD = 2325;

  const driftedTdee = { ...DEFAULT_TDEE, tdee: 2689 };

  function renderDrift(
    over: Partial<UserProfile>,
    onRecalculate = vi.fn(),
    isPro?: boolean
  ) {
    render(
      <NutritionSection
        profile={
          {
            uid: "u-1",
            displayName: "T",
            targetCalories: HELD,
            weeklyRateKg: -0.5,
            ...over,
          } as UserProfile
        }
        age={35}
        setAge={vi.fn()}
        activityLevel={"moderate" as ActivityLevel}
        setActivityLevel={vi.fn()}
        currentKg={78}
        goalWeightKg={75}
        setGoalWeightKg={vi.fn()}
        weeklyRateKg={0.5}
        setWeeklyRateKg={vi.fn()}
        goalPlan={goalPlan}
        tdee={driftedTdee}
        updateProfile={vi.fn(async () => ({ ok: true }) as UpdateProfileResult)}
        onRecalculate={onRecalculate}
        isPro={isPro}
        inline
      />
    );
    return { onRecalculate };
  }

  it("names both paces — the real one and the chosen one", () => {
    renderDrift({});
    const notice = screen.getByText(/Your body has changed since this target/);
    expect(notice.textContent).toContain("\u22120.33 kg/wk"); // what it now is
    // What was picked, as the pace picker on this screen says it.
    expect(notice.textContent).toContain("not the 0.5 kg a week you picked");
  });

  it("uses pounds for both drift paces and the recalculation action", () => {
    renderDrift({ preferredWeightUnit: "lbs" });
    const notice = screen.getByText(/Your body has changed since this target/);
    expect(notice.textContent).toContain("\u22120.73 lb/wk");
    expect(notice.textContent).toContain("not the 1 lb a week you picked");
    expect(
      screen.getByRole("button", { name: "Recalculate for 172.0 lb" })
    ).toBeInTheDocument();
  });

  it("ends the status line with the target in use when the sum is not it", () => {
    /* The sum is worked out for today's body; Food and Home count down from
       the stored one, so the two screens disagreed about one number. */
    renderDrift({});
    const status = screen.getByText(/^Formula estimate/);
    expect(status.textContent).toContain(`In use now: ${group(HELD)} kcal.`);
    expect(document.getElementById("calorie-targets")!.textContent).toContain(
      group(driftedTdee.targetCalories)
    );
  });

  it("names no second target when the sum is the one in use, or the person's own", () => {
    renderDrift({ targetCalories: driftedTdee.targetCalories });
    expect(screen.queryByText(/In use now/)).toBeNull();
    cleanup();
    renderDrift({ customCalorieTarget: 1900 });
    expect(screen.queryByText(/In use now/)).toBeNull();
  });

  it("calls a pace of nothing a steady weight, not 0.00 kg", () => {
    renderDrift({ weeklyRateKg: 0 });
    const notice = screen.getByText(/Your body has changed since this target/);
    expect(notice.textContent).toContain("not the steady weight you picked");
  });

  it("offers a recalculation that fires the owner's persist recipe", () => {
    /* The button must not write targets itself — SettingsNutrition owns the
       payload, so a recalculation and an ordinary edit cannot drift apart. */
    const { onRecalculate } = renderDrift({});
    fireEvent.click(screen.getByRole("button", { name: /Recalculate for 78/ }));
    expect(onRecalculate).toHaveBeenCalledTimes(1);
  });

  it("says nothing to a user who pinned their own number", () => {
    cleanup();
    renderDrift({ customCalorieTarget: 1900 });
    expect(
      screen.queryByText(/Your body has changed since this target/)
    ).toBeNull();
  });

  it("says nothing while an adaptive target is already tracking", () => {
    cleanup();
    renderDrift({
      adaptiveCapState: {
        lastApplied: 2500,
        lastAppliedAt: "2026-08-04T00:00:00.000Z",
      },
    } as Partial<UserProfile>);
    expect(
      screen.queryByText(/Your body has changed since this target/)
    ).toBeNull();
  });

  it("offers the recalculation to a Free account a trial left adapted, and calls its target the formula's", () => {
    /* A trial that cleared the gate leaves a real lastAppliedAt. Free, the
       held value is never applied: Home and Food show the formula, so this
       line must not say "today's target is 2,500", and the drift is the
       Free account's to fix, as for any other. */
    cleanup();
    renderDrift(
      {
        adaptiveCapState: {
          lastApplied: 2500,
          lastAppliedAt: "2026-08-04T00:00:00.000Z",
        },
      } as Partial<UserProfile>,
      vi.fn(),
      false
    );
    expect(
      screen.getByText(/Your body has changed since this target/)
    ).toBeInTheDocument();
    expect(screen.queryByText(/Updated .* from your meals/)).toBeNull();
    expect(screen.queryByText(/today’s target is/)).toBeNull();
    expect(
      screen.getByText(/Formula estimate\. After about two weeks/)
    ).toBeInTheDocument();
  });

  it("keeps Pro's adapting line, and no notice, with the same state", () => {
    cleanup();
    renderDrift(
      {
        adaptiveCapState: {
          lastApplied: 2500,
          lastAppliedAt: "2026-08-04T00:00:00.000Z",
        },
      } as Partial<UserProfile>,
      vi.fn(),
      true
    );
    expect(
      screen.queryByText(/Your body has changed since this target/)
    ).toBeNull();
    expect(screen.getByText(/today’s target is/)).toBeInTheDocument();
  });

  it("says nothing when the target still matches the body", () => {
    cleanup();
    render(
      <NutritionSection
        profile={
          {
            uid: "u-1",
            displayName: "T",
            targetCalories: HELD,
            weeklyRateKg: -0.5,
          } as UserProfile
        }
        age={35}
        setAge={vi.fn()}
        activityLevel={"moderate" as ActivityLevel}
        setActivityLevel={vi.fn()}
        currentKg={90}
        goalWeightKg={75}
        setGoalWeightKg={vi.fn()}
        weeklyRateKg={0.5}
        setWeeklyRateKg={vi.fn()}
        goalPlan={goalPlan}
        tdee={{ ...DEFAULT_TDEE, tdee: MAINTENANCE }}
        updateProfile={vi.fn(async () => ({ ok: true }) as UpdateProfileResult)}
        onRecalculate={vi.fn()}
        inline
      />
    );
    expect(
      screen.queryByText(/Your body has changed since this target/)
    ).toBeNull();
  });
});

/**
 * Three-surface consistency: a target the split cannot fund is named in
 * the same sentence here, on Home and on Food (macroInfeasibility.ts). And
 * the calculation chain names a manual override for what it is — it used to
 * call the gap "Recomp offset −2400 cal", a plan choice the user never made.
 */
import { macroInfeasibilityMessage } from "@/lib/macroInfeasibility";
import { group, groupText } from "@/test/localeGrouping";

describe("NutritionSection — manual target naming and the infeasible notice", () => {
  function renderWith(profile: Partial<UserProfile>, tdee: TDEEResult) {
    return render(
      <NutritionSection
        profile={{ uid: "u-1", ...profile } as UserProfile}
        age={25}
        setAge={vi.fn()}
        activityLevel={"moderate" as ActivityLevel}
        setActivityLevel={vi.fn()}
        currentKg={70}
        goalWeightKg={68}
        setGoalWeightKg={vi.fn()}
        weeklyRateKg={-0.5}
        setWeeklyRateKg={vi.fn()}
        goalPlan={goalPlan}
        tdee={tdee}
        updateProfile={vi.fn(async () => ({ ok: true }) as UpdateProfileResult)}
        inline
      />
    );
  }

  it("labels the gap 'Manual target' when an override is set and pauses the pace offset badge", () => {
    renderWith(
      { customCalorieTarget: 100 },
      { ...DEFAULT_TDEE, targetCalories: 100, deficit: -2300 }
    );
    expect(screen.getByText("Manual target")).toBeInTheDocument();
    expect(screen.getByText("Paused by manual target")).toBeInTheDocument();
    expect(screen.queryByText(/\/day$/)).toBeNull();
    expect(screen.queryByText(/offset$/)).toBeNull();
    const reset = screen.getByRole("button", { name: "Reset to calculated" });
    expect(reset).toHaveClass("rounded-full");
  });

  it("keeps the goal's offset label when no override is set", () => {
    renderWith({}, { ...DEFAULT_TDEE, deficit: 550 });
    expect(screen.getByText("Lean bulk offset")).toBeInTheDocument();
    expect(screen.queryByText("Paused by manual target")).toBeNull();
  });

  it("renders the shared sentence when the target cannot fund essential fat", () => {
    renderWith(
      { customCalorieTarget: 100 },
      {
        ...DEFAULT_TDEE,
        targetCalories: 100,
        protein: 0,
        carbs: 0,
        fat: 42,
        infeasible: true,
        minFeasibleKcal: 378,
      }
    );
    expect(
      screen.getByText(macroInfeasibilityMessage(378))
    ).toBeInTheDocument();
  });

  it("says nothing on an ordinary target", () => {
    renderWith({}, DEFAULT_TDEE);
    expect(screen.queryByText(/essential fat alone exceeds/)).toBeNull();
  });
});

describe("NutritionSection — body-weight units", () => {
  function setup(unit: "kg" | "lbs" | "st", initialKg = 76.5) {
    const onGoal = vi.fn();
    const onRate = vi.fn();
    function Harness() {
      const [goalWeightKg, setGoal] = useState(initialKg);
      return (
        <NutritionSection
          profile={
            { uid: "unit-test", preferredWeightUnit: unit } as UserProfile
          }
          age={25}
          setAge={vi.fn()}
          activityLevel="moderate"
          setActivityLevel={vi.fn()}
          currentKg={75}
          goalWeightKg={goalWeightKg}
          setGoalWeightKg={(kg) => {
            onGoal(kg);
            setGoal(kg);
          }}
          weeklyRateKg={0.5}
          setWeeklyRateKg={onRate}
          goalPlan={goalPlan}
          tdee={DEFAULT_TDEE}
          updateProfile={vi.fn(
            async () => ({ ok: true }) as UpdateProfileResult
          )}
          inline
        />
      );
    }
    const view = render(<Harness />);
    return { ...view, onGoal, onRate };
  }

  it("displays stone & pounds and steps goal weight by 1 lb", () => {
    const { onGoal } = setup("st");
    expect(screen.getByText("11 st 11.3 lb")).toBeInTheDocument();
    expect(screen.getByText("12 st 0.7 lb")).toBeInTheDocument();
    expect(screen.getByText("target")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Raise goal weight" }));
    expect(onGoal).toHaveBeenCalled();
  });

  it("displays pounds and converts a one-pound goal edit back to kilograms", () => {
    const { onGoal, onRate } = setup("lbs");
    expect(screen.getByText("165.3")).toBeInTheDocument();
    expect(screen.getByText("168.7")).toBeInTheDocument();
    expect(screen.getByText("lb target")).toBeInTheDocument();
    expect(
      screen.getByRole("radio", { name: "Steady 1 lb" })
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Raise goal weight" }));
    expect(screen.getByText("169.7")).toBeInTheDocument();
    expect(onGoal).toHaveBeenLastCalledWith(lbToKg(169.7));
    fireEvent.click(screen.getByRole("button", { name: "Lower goal weight" }));
    expect(screen.getByText("168.7")).toBeInTheDocument();
    expect(onGoal).toHaveBeenLastCalledWith(lbToKg(168.7));
    fireEvent.click(screen.getByRole("radio", { name: "Fast 1.5 lb" }));
    expect(onRate).toHaveBeenCalledWith(0.75);
  });

  it("preserves kilogram steps and the engine's existing pace choices", () => {
    const { onGoal, onRate } = setup("kg");
    expect(screen.getByText("75.0")).toBeInTheDocument();
    expect(screen.getByText("kg target")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Raise goal weight" }));
    expect(onGoal).toHaveBeenLastCalledWith(77);
    fireEvent.click(screen.getByRole("button", { name: "Lower goal weight" }));
    expect(onGoal).toHaveBeenLastCalledWith(76.5);
    fireEvent.click(screen.getByRole("radio", { name: "Fast 0.75 kg" }));
    expect(onRate).toHaveBeenCalledWith(0.75);
  });

  it.each(["kg", "lbs"] as const)(
    "keeps the stored goal in bounds when editing in %s",
    (unit) => {
      const lower = setup(unit, 30);
      fireEvent.click(
        screen.getByRole("button", { name: "Lower goal weight" })
      );
      expect(lower.onGoal).toHaveBeenLastCalledWith(30);
      lower.unmount();
      const upper = setup(unit, 250);
      fireEvent.click(
        screen.getByRole("button", { name: "Raise goal weight" })
      );
      expect(upper.onGoal).toHaveBeenLastCalledWith(250);
    }
  );
});

/**
 * The calorie-target explanation carries the id the goal-weight journey
 * reads (`e2e/loseFatGoalWeight.auth.spec.ts`).
 */
describe("NutritionSection — the calorie-target chain", () => {
  it("renders the calorie chain under its id", () => {
    renderSection();
    const chain = document.getElementById("calorie-targets");
    expect(chain).not.toBeNull();
    // It is the explanation, not just an empty div wearing the id.
    expect(chain!.textContent).toContain("Base daily burn");
    expect(chain!.textContent).toContain("Daily target");
  });
});

/* The age field wrote `Number(text) || 25` on every keystroke: a cleared
   field became 25 at once (typing 3 next read 253), and 0, a negative or
   300 was saved on blur and fed the TDEE. It holds the typed text now and
   lets through only an age the profile keeps (bodyMetrics' AGE_YEARS). */
describe("NutritionSection — the age field", () => {
  function AgeHarness({
    profileAge,
    birthYear,
    updateProfile,
  }: {
    profileAge: number;
    birthYear?: number;
    updateProfile: (d: Partial<UserProfile>) => Promise<UpdateProfileResult>;
  }) {
    const [age, setAge] = useState(profileAge);
    return (
      <>
        <output data-testid="age-in-use">{age}</output>
        <NutritionSection
          profile={{ uid: "u-1", age: profileAge, birthYear } as UserProfile}
          age={age}
          setAge={setAge}
          activityLevel={"moderate" as ActivityLevel}
          setActivityLevel={vi.fn()}
          currentKg={75}
          goalWeightKg={76.5}
          setGoalWeightKg={vi.fn()}
          weeklyRateKg={0.5}
          setWeeklyRateKg={vi.fn()}
          goalPlan={goalPlan}
          tdee={DEFAULT_TDEE}
          updateProfile={updateProfile}
          inline
        />
      </>
    );
  }

  function setup(profileAge = 30) {
    const updateProfile = vi.fn(
      async (_data: Partial<UserProfile>) =>
        ({ ok: true }) as UpdateProfileResult
    );
    render(
      <AgeHarness profileAge={profileAge} updateProfile={updateProfile} />
    );
    fireEvent.click(
      screen.getByRole("button", { name: /Daily burn calculator/ })
    );
    const input = screen.getByLabelText("Age") as HTMLInputElement;
    const inUse = () => screen.getByTestId("age-in-use").textContent;
    return { updateProfile, input, inUse };
  }

  it("a cleared field stays empty while typing, and the new age is saved", () => {
    const { updateProfile, input, inUse } = setup(30);
    fireEvent.change(input, { target: { value: "" } });
    expect(input.value).toBe("");
    // Nothing invented while the field is empty.
    expect(inUse()).toBe("30");
    fireEvent.change(input, { target: { value: "3" } });
    expect(input.value).toBe("3");
    fireEvent.change(input, { target: { value: "34" } });
    expect(inUse()).toBe("34");
    fireEvent.blur(input);
    expect(updateProfile).toHaveBeenCalledWith({ age: 34 });
  });

  /* App1 (Q57, Q21): an account with a year of birth has its age worked
     out from it, so the age is set in one place, Profile. */
  it("with a year of birth, shows the age and sends the change to Profile", () => {
    const updateProfile = vi.fn(
      async (_data: Partial<UserProfile>) =>
        ({ ok: true }) as UpdateProfileResult
    );
    render(
      <AgeHarness
        profileAge={30}
        birthYear={1990}
        updateProfile={updateProfile}
      />
    );
    fireEvent.click(
      screen.getByRole("button", { name: /Daily burn calculator/ })
    );
    expect(screen.queryByLabelText("Age")).toBeNull();
    expect(
      screen.getByText("From your year of birth. Change it in Profile.")
    ).toBeInTheDocument();
    expect(screen.getByText("Age").nextElementSibling).toHaveTextContent("30");
  });

  it.each(["300", "0", "-5", "15", ""])(
    "puts %j back on blur and saves nothing",
    (typed) => {
      const { updateProfile, input, inUse } = setup(30);
      fireEvent.change(input, { target: { value: typed } });
      fireEvent.blur(input);
      expect(updateProfile).not.toHaveBeenCalled();
      expect(input.value).toBe("30");
      expect(inUse()).toBe("30");
      expect(screen.getByRole("alert")).toHaveTextContent(
        "Enter an age between 18 and 120."
      );
      expect(input).toHaveAttribute("aria-invalid", "true");
    }
  );
});

describe("NutritionSection — activity level radiogroup keys", () => {
  it("moves with the arrow keys, Home and End", async () => {
    const updateProfile = vi.fn(
      async (_data: Partial<UserProfile>) =>
        ({ ok: true }) as UpdateProfileResult
    );
    function Harness() {
      const [activityLevel, setActivityLevel] =
        useState<ActivityLevel>("moderate");
      return (
        <NutritionSection
          profile={{ uid: "u-1", age: 30 } as UserProfile}
          age={30}
          setAge={vi.fn()}
          activityLevel={activityLevel}
          setActivityLevel={setActivityLevel}
          currentKg={75}
          goalWeightKg={76.5}
          setGoalWeightKg={vi.fn()}
          weeklyRateKg={0.5}
          setWeeklyRateKg={vi.fn()}
          goalPlan={goalPlan}
          tdee={DEFAULT_TDEE}
          updateProfile={updateProfile}
          inline
        />
      );
    }
    render(<Harness />);
    fireEvent.click(
      screen.getByRole("button", { name: /Daily burn calculator/ })
    );
    const moderate = screen.getByRole("radio", {
      name: "Moderate (regular training)",
    });
    moderate.focus();
    fireEvent.keyDown(moderate, { key: "ArrowDown" });
    const active = screen.getByRole("radio", {
      name: "Active (a lot of training)",
    });
    expect(active).toHaveAttribute("aria-checked", "true");
    expect(active).toHaveFocus();
    fireEvent.keyDown(active, { key: "Home" });
    expect(
      screen.getByRole("radio", { name: "Sedentary (little or no training)" })
    ).toHaveAttribute("aria-checked", "true");
    fireEvent.keyDown(
      screen.getByRole("radio", { name: "Sedentary (little or no training)" }),
      { key: "End" }
    );
    expect(
      screen.getByRole("radio", {
        name: "Very active (long training most days)",
      })
    ).toHaveAttribute("aria-checked", "true");
  });
});

describe("NutritionSection — BMI 18.5 calorie-deficit guard (legal audit 6.4)", () => {
  it("shows the maintenance notice and Beat link when deficitBlockedByBmi is true", () => {
    const blockedPlan: GoalWeightPlan = {
      direction: "maintain",
      fitnessGoal: "recomp",
      dailyOffset: 0,
      effectiveRateKgPerWeek: 0,
      deficitBlockedByBmi: true,
    };
    render(
      <NutritionSection
        profile={{ uid: "u-1", age: 30, heightCm: 175 } as UserProfile}
        age={30}
        setAge={vi.fn()}
        activityLevel={"moderate" as ActivityLevel}
        setActivityLevel={vi.fn()}
        currentKg={54}
        goalWeightKg={50}
        setGoalWeightKg={vi.fn()}
        weeklyRateKg={0.5}
        setWeeklyRateKg={vi.fn()}
        goalPlan={blockedPlan}
        tdee={DEFAULT_TDEE}
        updateProfile={vi.fn(async () => ({ ok: true }) as UpdateProfileResult)}
        inline
      />
    );
    expect(screen.getByRole("status")).toHaveTextContent(
      /calorie deficit below a BMI of 18\.5/i
    );
    expect(
      screen.getByRole("link", { name: /Support from Beat/i })
    ).toHaveAttribute("href", "https://www.beateatingdisorders.org.uk/");
  });
});

describe("NutritionSection: a target under what the body uses at rest", () => {
  /** Losing half a kilo a week with little training: 1,272 against 1,325. */
  const LOW = {
    uid: "u-1",
    displayName: "T",
    weightKg: 62,
    heightCm: 165,
    age: 33,
    sex: "female",
    activityLevel: "light",
    goalWeightKg: 56,
    weeklyRateKg: -0.5,
    program: { goal: "cut", currentPhase: "base" },
    targetCalories: 1272,
  };
  const FACT = /less than your body uses at rest, by our estimate/;

  function renderLow(over: Partial<UserProfile> = {}, rate = 0.5) {
    const setWeeklyRateKg = vi.fn();
    const targetCalories = over.targetCalories ?? LOW.targetCalories;
    render(
      <NutritionSection
        profile={{ ...LOW, ...over } as UserProfile}
        age={33}
        setAge={vi.fn()}
        activityLevel={(over.activityLevel ?? "light") as ActivityLevel}
        setActivityLevel={vi.fn()}
        currentKg={62}
        goalWeightKg={56}
        setGoalWeightKg={vi.fn()}
        weeklyRateKg={rate}
        setWeeklyRateKg={setWeeklyRateKg}
        goalPlan={resolveGoalWeightPlan({
          currentKg: 62,
          targetKg: 56,
          rateKgPerWeek: rate,
          heightCm: 165,
        })}
        tdee={{ ...DEFAULT_TDEE, tdee: 1822, targetCalories, deficit: -550 }}
        updateProfile={vi.fn(async () => ({ ok: true }) as UpdateProfileResult)}
        inline
      />
    );
    return setWeeklyRateKg;
  }

  it("says it, and one tap picks the slower pace", () => {
    const setWeeklyRateKg = renderLow();
    expect(screen.getByText(FACT)).toBeInTheDocument();
    fireEvent.click(
      screen.getByRole("button", { name: "Lose 0.25 kg a week" })
    );
    expect(setWeeklyRateKg).toHaveBeenCalledWith(0.25);
  });

  it("is not a warning: no alert, and not in the warning colour", () => {
    renderLow();
    const line = screen.getByText(FACT);
    expect(line.closest("[role=alert]")).toBeNull();
    expect(line.className).not.toMatch(/warning|danger|error|destructive/);
  });

  it("says nothing of a pace kept on Food, or before that is known", () => {
    for (const kept of [0.5, 0.75, null]) {
      low.kept = kept;
      renderLow();
      expect(screen.queryByText(FACT)).toBeNull();
      expect(
        screen.queryByRole("button", { name: "Lose 0.25 kg a week" })
      ).toBeNull();
      cleanup();
    }
    low.kept = 0.25;
    renderLow();
    expect(screen.getByText(FACT)).toBeInTheDocument();
  });

  it("counts the plan's training, in its own words", () => {
    training.planned = {
      runs: 3,
      runKm: 35,
      liftDays: 3,
      sessionMinutes: 60,
    };
    renderLow({ activityLevel: "active", targetCalories: 1736 });
    expect(
      screen.getByText(
        "After your planned training, your daily target leaves less than your body uses at rest, by our estimate. Losing weight more slowly gives you more to eat."
      )
    ).toBeInTheDocument();
  });

  it("says nothing where the target is over it", () => {
    renderLow({ targetCalories: 1547, weeklyRateKg: -0.25 }, 0.25);
    expect(screen.queryByText(FACT)).toBeNull();
  });

  it("says the fact alone where no slower pace is left", () => {
    renderLow(
      {
        activityLevel: "sedentary",
        weeklyRateKg: -0.25,
        targetCalories: 1315,
      },
      0.25
    );
    expect(screen.getByText(FACT)).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /^Lose .* a week$/ })
    ).toBeNull();
  });
});

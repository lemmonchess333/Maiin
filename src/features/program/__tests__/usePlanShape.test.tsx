// @vitest-environment jsdom
/**
 * The plan's shape on a screen: laid out at once, worked out once the page
 * has painted (it walks the rollover, about 50 ms for a race block), and
 * kept for the session so the next screen draws it at once.
 */
import { describe, expect, it } from "vitest";
import { renderHook, waitFor } from "@testing-library/react";
import type { UserProfile } from "@/lib/auth";
import { buildOnboardingPlan } from "@/lib/onboardingPlan";
import type { OnboardingDraft } from "@/lib/onboardingDraft";
import { migrateProgramState } from "@/features/program/migrations";
import { normalizeProgramState } from "@/features/program/programTypes";
import { usePlanShape } from "@/features/program/usePlanShape";
import { localDateString } from "@/lib/dateHelpers";

const ANSWERS: OnboardingDraft = {
  step: 7,
  primaryGoal: "general",
  daysPerWeek: 3,
  equipment: "full_gym",
  runFrequency: "none",
  runMode: "freeform",
  weeklyRunDays: 0,
  raceDistance: "10k",
  raceTargetDate: "",
  injuries: ["none"],
  gender: "male",
  ageRange: "25-34",
  heightCm: 178,
  weightKg: 80,
  heightUnit: "cm",
  weightUnit: "kg",
  trainingWhy: "",
  experience: "intermediate",
};

/** An intermediate lifting alone, made today: a lifting cycle to draw. */
function lifter() {
  const today = localDateString();
  const plan = buildOnboardingPlan(ANSWERS, "recomp", today);
  const profile = {
    uid: "plan-shape-hook",
    onboardingComplete: true,
    ...plan.profileUpdates,
    experience: "intermediate",
  } as unknown as UserProfile;
  const programState = migrateProgramState(
    normalizeProgramState(plan.programState),
    today
  );
  return { profile, programState, today };
}

describe("usePlanShape", () => {
  it("lays the weeks out at once and works their figures out after the paint", async () => {
    const { profile, programState, today } = lifter();
    const { result } = renderHook(() =>
      usePlanShape({
        profile,
        programState,
        recentLayoff: "none",
        recentRuns: null,
        today,
      })
    );
    expect(result.current.outline?.kind).toBe("cycle");
    expect(result.current.outline?.slots).toHaveLength(8);
    expect(result.current.shape).toBeNull();
    expect(result.current.pending).toBe(true);
    // The walk loads from its own chunk and runs after the paint.
    await waitFor(() => expect(result.current.shape?.weeks).toHaveLength(8), {
      timeout: 10_000,
    });
    expect(result.current.pending).toBe(false);
    expect(result.current.shape?.weeks[0].liftMinutes).toBeGreaterThan(0);

    // The same plan on the next screen: drawn at once, from what was kept.
    const again = renderHook(() =>
      usePlanShape({
        profile,
        programState,
        recentLayoff: "none",
        recentRuns: null,
        today,
      })
    );
    expect(again.result.current.pending).toBe(false);
    expect(again.result.current.shape).toBe(result.current.shape);

    // A plan saved since is worked out again.
    const saved = { ...programState };
    const fresh = renderHook(() =>
      usePlanShape({
        profile,
        programState: saved,
        recentLayoff: "none",
        recentRuns: null,
        today,
      })
    );
    expect(fresh.result.current.pending).toBe(true);
    expect(fresh.result.current.shape).toBeNull();
  });

  it("draws nothing with no plan or profile, and never waits on one", () => {
    const { programState, today } = lifter();
    const { result } = renderHook(() =>
      usePlanShape({
        profile: null,
        programState,
        recentLayoff: "none",
        recentRuns: null,
        today,
      })
    );
    expect(result.current).toEqual({
      outline: null,
      shape: null,
      pending: false,
    });
  });
});

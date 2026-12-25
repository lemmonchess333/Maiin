/**
 * D3: "Rebuild my plan" is offered only where it gives this week other
 * runs. On the real engine: the preview is what the button saves.
 */
import { describe, expect, it, vi } from "vitest";
import type { UserProfile } from "@/lib/auth";
import {
  addLocalDays,
  localDateString,
  localWeekKey,
  parseLocalDate,
} from "@/lib/dateHelpers";
import type { OnboardingDraft } from "@/lib/onboardingDraft";
import { buildOnboardingPlan } from "@/lib/onboardingPlan";
import type { DatedRun } from "../layoffDetection";
import { migrateProgramState } from "../migrations";
import { normalizeProgramState, type ProgramState } from "../programTypes";
import { rebuildChangesWeek } from "../rebuildPreview";
import { rebuiltFromToday } from "../weekRollover";

const TODAY = localDateString(new Date());
const MONDAY = localWeekKey(parseLocalDate(TODAY));
const shift = (date: string, days: number) =>
  localDateString(addLocalDays(parseLocalDate(date), days));

const draft: OnboardingDraft = {
  step: 7,
  primaryGoal: "general",
  daysPerWeek: 3,
  equipment: "full_gym",
  runFrequency: "regular",
  runMode: "race_prep",
  weeklyRunDays: 4,
  raceDistance: "half",
  raceTargetDate: shift(MONDAY, 14 * 7 + 6),
  injuries: ["none"],
  gender: "female",
  heightCm: 168,
  weightKg: 62,
  heightUnit: "cm",
  weightUnit: "kg",
  trainingWhy: "",
  experience: "intermediate",
};

/** A plan made this Monday, on this Monday. */
const { state, profile } = (() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(parseLocalDate(MONDAY).getTime() + 12 * 3600 * 1000);
  try {
    const plan = buildOnboardingPlan(draft, "recomp", MONDAY);
    return {
      state: migrateProgramState(
        normalizeProgramState(plan.programState),
        MONDAY
      ) as ProgramState,
      profile: {
        uid: "u",
        ...plan.profileUpdates,
      } as unknown as UserProfile,
    };
  } finally {
    vi.useRealTimers();
  }
})();

/** Four runs a week for six weeks, up to yesterday. */
const RUNS: DatedRun[] = [1, 2, 3, 4, 5, 6].flatMap((w) =>
  [0, 2, 4, 6].map((d) => ({
    date: shift(MONDAY, -w * 7 + d),
    distance: d === 6 ? 12_000 : 6000,
    duration: d === 6 ? 4500 : 2200,
  }))
);

const ask = (programState: ProgramState | null) =>
  rebuildChangesWeek({
    profile,
    programState,
    recentLayoff: "none",
    recentRuns: RUNS,
    today: MONDAY,
  });

describe("rebuildChangesWeek", () => {
  it("is false for the week a rebuild has just made, and true for another", () => {
    const rebuilt = rebuiltFromToday(state, profile, MONDAY, "none", RUNS)!;
    expect(rebuilt.runDays!.length).toBeGreaterThan(0);
    expect(ask(rebuilt)).toBe(false);
    // A run the person swapped for another comes back with a rebuild.
    const swapped = {
      ...rebuilt,
      runDays: rebuilt.runDays!.map((run, i) =>
        i === 0 ? { ...run, templateId: "easy_20" } : run
      ),
    };
    expect(rebuilt.runDays![0].templateId).not.toBe("easy_20");
    expect(ask(swapped)).toBe(true);
  });

  it("keeps the button where it can't be told", () => {
    expect(ask(null)).toBe(true);
    expect(
      rebuildChangesWeek({
        profile,
        programState: state,
        recentLayoff: "none",
        recentRuns: null,
        today: MONDAY,
      })
    ).toBe(true);
  });
});

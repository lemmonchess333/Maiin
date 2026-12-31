/**
 * useEffectiveTargets — live program→nutrition wiring (running copy).
 *
 * The lib tests prove the translator + getAdjustedTargets. This proves the
 * RUNNING copy: useEffectiveTargets subscribes to the real programState doc
 * and feeds it through, so the dead-branch fix is actually live on the Food
 * hero — not just in a lib unit test. We assert the protein multiplier the
 * tiles render flips with the program's phase.
 */
import { describe, it, expect, beforeEach, vi } from "vitest";
import { act, renderHook } from "@testing-library/react";

import { useEffectiveTargets } from "../useEffectiveTargets";
import type { AdaptiveTdeeView } from "@/lib/adaptiveTarget";
import type { UserProfile } from "@/lib/auth";
import { seedFirestore, resetFirestore } from "@/test/firestoreHarness";
import {
  LIFT_ONLY,
  PRO_TAPER,
  FREE_RUN,
  makeProfile,
  makeProgram,
  liftDay,
  fixtureDateFor,
  fixtureKeyDay,
} from "@/test/nutritionFixtures";

const h = vi.hoisted(() => ({
  profile: null as UserProfile | null,
  // Stable across renders — see the note on the auth mock below.
  user: { uid: "u1" },
}));

// The `user` identity must be STABLE across renders. `useEffectiveTargets`
// subscribes in a `useEffect(..., [user])`, so a fresh object literal per
// render re-subscribes every render — and since each snapshot delivers a
// fresh `data()` object, that setState re-renders, which re-subscribes,
// which fires... a runaway synchronous loop that hangs the worker.
//
// The old inline stub hid this: it handed back the SAME `h.program`
// reference every time, so React bailed out of the re-render and the
// cycle never closed. The real `useAuth` returns a stable user from
// context, so this matches production rather than working around the
// fake.
vi.mock("@/lib/auth", () => ({
  useAuth: () => ({ user: h.user, profile: h.profile }),
  useUid: () => ({ user: h.user, profile: h.profile }).user?.uid ?? null,
}));

vi.mock("@/hooks/useAdaptiveTdee", () => ({
  useAdaptiveTdee: (): AdaptiveTdeeView => ({
    active: false,
    ready: false,
    source: "formula",
    // formula path → finalTarget === profile.targetCalories
    value: h.profile?.targetCalories ?? 2200,
    showWarmup: false,
    warmupFraction: 0,
    stalled: false,
    warmupNeed: null,
    maintenance: null,
    personalTarget: null,
  }),
}));

vi.mock("@/lib/firebase", () => ({ db: {} }));

/**
 * MIGRATED off the inline SDK factory 2026-07-26 (ADR-0009: one fake).
 *
 * The old stub keyed on a synthetic `__kind: "programDoc"` marker its own
 * `doc()` returned, and fired the callback only for that ref — so the
 * subscription under test was matched by a token the stub invented, not
 * by the path the hook actually asks for. Seeding
 * `users/u1/programState/current` means a wrong path now shows up as a
 * missing program (the legacy-fallback branch) instead of passing.
 *
 * The workouts / runs subscriptions were silently never fired by the
 * stub. They now deliver empty collections, which is the honest shape:
 * burn is display-only and irrelevant to the macro split, and an empty
 * result is what a real account with no logged sessions returns.
 */
vi.mock("firebase/firestore");

// All-lift schedule so any test date resolves to a training day (protein is
// phase-driven and dayType-independent, but this keeps the fixture coherent).
const ALL_LIFT = Array.from({ length: 7 }, (_, day) => ({
  day,
  type: "lift" as const,
}));

const PROGRAM_DOC = "users/u1/programState/current";

describe("useEffectiveTargets — live program-phase wiring", () => {
  beforeEach(() => {
    resetFirestore();
    h.profile = makeProfile({
      weightKg: 80,
      weeklyWorkoutsTarget: 4,
      primaryGoal: "strength",
      weekSchedule: ALL_LIFT,
    });
    // no programState doc — legacy fallback branch
  });

  it("deload-week program → tiles render eased deload protein (1.8 × kg)", () => {
    seedFirestore({
      [PROGRAM_DOC]: LIFT_ONLY({ currentPhase: "deload", weekNumber: 4 })
        .program! as unknown as Record<string, unknown>,
    });
    const { result } = renderHook(() => useEffectiveTargets());
    expect(result.current.protein).toBe(Math.round(1.8 * 80)); // 144
  });

  it("progression-week program → strength PrimaryGoal protein (2.2 × kg)", () => {
    // strength, progression, wk2
    seedFirestore({
      [PROGRAM_DOC]: LIFT_ONLY().program! as unknown as Record<string, unknown>,
    });
    const { result } = renderHook(() => useEffectiveTargets());
    expect(result.current.protein).toBe(Math.round(2.2 * 80)); // 176
  });

  it("no programState doc → safe legacy fallback (base 2.0 × kg)", () => {
    // no programState doc — legacy fallback branch
    const { result } = renderHook(() => useEffectiveTargets());
    expect(result.current.protein).toBe(Math.round(2.0 * 80)); // 160
  });

  it("macros still reconcile to finalTarget under the program-driven phase", () => {
    seedFirestore({
      [PROGRAM_DOC]: LIFT_ONLY().program! as unknown as Record<string, unknown>,
    });
    const { result } = renderHook(() => useEffectiveTargets());
    const t = result.current;
    const sum = t.protein * 4 + t.carbs * 4 + t.fat * 9;
    expect(Math.abs(sum - t.finalTarget)).toBeLessThanOrEqual(2);
  });
});

describe("useEffectiveTargets — race taper (the only forward calorie move)", () => {
  beforeEach(() => {
    // No programState doc: the fallback branch. In another order, one is left
    // here by the describe before, and on a Tuesday its plan fuels this one.
    resetFirestore();
  });

  const reconciles = (t: {
    finalTarget: number;
    protein: number;
    carbs: number;
    fat: number;
  }) => Math.abs(t.protein * 4 + t.carbs * 4 + t.fat * 9 - t.finalTarget);

  it("PRO_TAPER taper week: calories contract vs base, split reconciles, taperActive", () => {
    const { profile } = PRO_TAPER({ daysToRace: 6 });
    h.profile = profile; // targetCalories 2500
    const { result } = renderHook(() => useEffectiveTargets());
    const t = result.current;
    expect(t.taperActive).toBe(true);
    expect(t.finalTarget).toBeLessThan(2500); // contracted
    expect(reconciles(t)).toBeLessThanOrEqual(2);
  });

  it("final-days carb-load: calories bump back up and carbs exceed a taper-week day", () => {
    h.profile = PRO_TAPER({ daysToRace: 6 }).profile;
    const taperDay = renderHook(() => useEffectiveTargets()).result.current;

    h.profile = PRO_TAPER({ daysToRace: 1 }).profile;
    const carbLoad = renderHook(() => useEffectiveTargets()).result.current;

    expect(carbLoad.taperActive).toBe(true);
    expect(carbLoad.finalTarget).toBeGreaterThan(2500); // +carb-load bump
    expect(carbLoad.carbs).toBeGreaterThan(taperDay.carbs); // loading
    // Non-carb-load taper days must NOT drop fat to the 0.6 g/kg carb-load floor
    // (PRO_TAPER weightKg = 80 → 0.8 g/kg = 64g floor vs 0.6 g/kg = 48g floor).
    expect(taperDay.fat).toBeGreaterThanOrEqual(64);
    expect(carbLoad.fat).toBeLessThan(taperDay.fat);
    expect(reconciles(carbLoad)).toBeLessThanOrEqual(2);
  });

  it("Nutr4: a manual override outranks the taper — label shown, calorie move NOT applied", () => {
    const { profile } = PRO_TAPER({ daysToRace: 6 });
    h.profile = { ...profile, customCalorieTarget: 2500, targetCalories: 2500 };
    const { result } = renderHook(() => useEffectiveTargets());
    const t = result.current;
    expect(t.finalTarget).toBe(2500); // the pinned number, not the tapered one
    expect(t.taperActive).toBe(false);
    expect(t.annotation).toMatch(/taper|race|carb/i); // the label still renders
    expect(t.trainingFuel.eligible).toBe(true); // eligible-but-not-applied
    expect(reconciles(t)).toBeLessThanOrEqual(2);
  });

  it("LIFT_ONLY / no-race user: taper NEVER fires (no spurious calorie cut)", () => {
    h.profile = LIFT_ONLY().profile; // no runMode/raceGoal
    const { result } = renderHook(() => useEffectiveTargets());
    expect(result.current.taperActive).toBe(false);
    expect(result.current.finalTarget).toBe(2500); // flat, uncut
  });
});

describe("useEffectiveTargets — what a free account's day moves", () => {
  const reconcile = (t: {
    finalTarget: number;
    protein: number;
    carbs: number;
    fat: number;
  }) => Math.abs(t.protein * 4 + t.carbs * 4 + t.fat * 9 - t.finalTarget);
  // High-volume lift on an all-lift week → classifier HARD on any date, so the
  // gate is exercised without date alignment.
  const hardProgram = () =>
    makeProgram({
      primaryGoal: "hypertrophy",
      currentPhase: "progression",
      weekNumber: 2,
      workouts: [liftDay("Heavy", 8, 4, 6)], // 192 reps → HARD
    });
  const hardProfile = (tier: "free" | "pro") =>
    makeProfile({
      weightKg: 80,
      targetCalories: 2500,
      subscriptionTier: tier,
      weekSchedule: ALL_LIFT,
    });

  it("FREE on a HARD day: descriptive label shows, macros stay FLAT (no shift), copy never claims a change", () => {
    h.profile = hardProfile("free");
    seedFirestore({
      [PROGRAM_DOC]: hardProgram() as unknown as Record<string, unknown>,
    });
    const free = renderHook(() => useEffectiveTargets()).result.current;

    expect(free.annotation).toBe("Hard session"); // label visible to free
    // Flat baseline: fat at the ~25% calorie-fraction baseline (REST), NOT cut.
    expect(free.fat).toBe(69); // round(0.25 * 2500 / 9)
    expect(free.taperActive).toBe(false);
    // Honest copy — must not assert carbs/fat moved.
    expect(free.annotation).not.toMatch(/up|down|increase|loaded/i);
    // trainingFuel: eligible (real training day) but NOT applied for free.
    expect(free.trainingFuel.eligible).toBe(true);
    expect(free.trainingFuel.applied).toBe(false);
    expect(free.trainingFuel.carbDeltaG).toBe(0);
    expect(free.trainingFuel.fatDeltaG).toBe(0);
    expect(free.trainingFuel.proteinDeltaG).toBe(0);
  });

  it("PRO on the SAME HARD day: same label AND macros shift (fat down, carbs up)", () => {
    h.profile = hardProfile("free");
    seedFirestore({
      [PROGRAM_DOC]: hardProgram() as unknown as Record<string, unknown>,
    });
    const free = renderHook(() => useEffectiveTargets()).result.current;

    h.profile = hardProfile("pro");
    seedFirestore({
      [PROGRAM_DOC]: hardProgram() as unknown as Record<string, unknown>,
    });
    const pro = renderHook(() => useEffectiveTargets()).result.current;

    expect(pro.annotation).toBe(free.annotation); // same descriptive label
    expect(pro.fat).toBeLessThan(free.fat); // shift applied for Pro
    expect(pro.carbs).toBeGreaterThan(free.carbs);
    // trainingFuel reports the EXACT applied delta vs the same-calorie REST
    // split (== the free user's split at the same finalTarget).
    expect(pro.trainingFuel.eligible).toBe(true);
    expect(pro.trainingFuel.applied).toBe(true);
    expect(pro.trainingFuel.carbDeltaG).toBe(pro.carbs - free.carbs);
    expect(pro.trainingFuel.fatDeltaG).toBe(free.fat - pro.fat);
    expect(pro.trainingFuel.proteinDeltaG).toBe(
      Math.max(0, pro.protein - free.protein)
    );
    // The free account is told what Pro would add, not what it got.
    expect(free.trainingFuel.proCarbDeltaG).toBe(pro.carbs - free.carbs);
    // Both still reconcile to the (flat) calorie target.
    for (const t of [free, pro]) {
      expect(
        Math.abs(t.protein * 4 + t.carbs * 4 + t.fat * 9 - t.finalTarget)
      ).toBeLessThanOrEqual(2);
    }
  });

  it("a cut with no fat to spare: Pro would add nothing on a moderate day", () => {
    h.profile = makeProfile({
      weightKg: 80,
      targetCalories: 1800,
      subscriptionTier: "free",
      weekSchedule: ALL_LIFT,
    });
    seedFirestore({
      [PROGRAM_DOC]: makeProgram({
        primaryGoal: "hypertrophy",
        currentPhase: "progression",
        weekNumber: 2,
        workouts: [liftDay("Upper", 4, 4, 8)],
      }) as unknown as Record<string, unknown>,
    });
    const cut = renderHook(() => useEffectiveTargets()).result.current;
    expect(cut.trainingFuel.intensity).toBe("MODERATE");
    expect(cut.trainingFuel.proCarbDeltaG).toBe(0);
  });

  it("rest day: trainingFuel is not eligible and has zero deltas", () => {
    h.profile = makeProfile({
      subscriptionTier: "pro",
      weekSchedule: Array.from({ length: 7 }, (_, day) => ({
        day,
        type: "rest" as const,
      })),
    });
    // no programState doc — legacy fallback branch
    const rest = renderHook(() => useEffectiveTargets()).result.current;
    expect(rest.trainingFuel.eligible).toBe(false);
    expect(rest.trainingFuel.applied).toBe(false);
    expect(rest.trainingFuel.carbDeltaG).toBe(0);
    expect(rest.trainingFuel.fatDeltaG).toBe(0);
    expect(rest.trainingFuel.proteinDeltaG).toBe(0);
  });

  it("rest / planless day: annotation suppressed (empty)", () => {
    h.profile = makeProfile({
      subscriptionTier: "pro",
      weekSchedule: Array.from({ length: 7 }, (_, day) => ({
        day,
        type: "rest" as const,
      })),
    });
    // no programState doc — legacy fallback branch
    expect(
      renderHook(() => useEffectiveTargets()).result.current.annotation
    ).toBe("");

    h.profile = FREE_RUN().profile; // no plan
    // no programState doc — legacy fallback branch
    expect(
      renderHook(() => useEffectiveTargets()).result.current.annotation
    ).toBe("");
  });

  /* Race-week food is free (it protects the person, App1 Q45/Q46). The
     server scores a free account against these same numbers. */
  const onTier = (tier: "free" | "pro", daysToRace: number) => {
    h.profile = {
      ...PRO_TAPER({ daysToRace }).profile,
      subscriptionTier: tier,
    };
    return renderHook(() => useEffectiveTargets()).result.current;
  };

  it("a free account's carb load is the Pro one: calories, macros and label", () => {
    const free = onTier("free", 1);
    const pro = onTier("pro", 1);
    expect(free.fuelLabel).toBe("Race week, carb load");
    expect(free.taperActive).toBe(true);
    expect(free.finalTarget).toBeGreaterThan(2500);
    expect(free.finalTarget).toBe(pro.finalTarget);
    expect([free.protein, free.carbs, free.fat]).toEqual([
      pro.protein,
      pro.carbs,
      pro.fat,
    ]);
    // The split really moved, so Details may say so.
    expect(free.trainingFuel.applied).toBe(true);
    expect(free.calorieMove).toEqual({
      kcal: free.finalTarget - 2500,
      usual: 2500,
      reason: "carb_load",
    });
  });

  it("a free account's taper week has the taper's calories and an even split", () => {
    const free = onTier("free", 6);
    expect(free.finalTarget).toBe(onTier("pro", 6).finalTarget);
    expect(free.finalTarget).toBeLessThan(2500);
    expect(free.trainingFuel.applied).toBe(false);
    expect(free.fat).toBe(Math.round((0.25 * free.finalTarget) / 9));
    expect(free.calorieMove).toMatchObject({ usual: 2500, reason: "taper" });
    expect(reconcile(free)).toBeLessThanOrEqual(2);
  });

  it("a manual target wins in a race week on a free account too", () => {
    h.profile = {
      ...PRO_TAPER({ daysToRace: 1 }).profile,
      subscriptionTier: "free",
      customCalorieTarget: 2300,
    };
    const t = renderHook(() => useEffectiveTargets()).result.current;
    expect(t.finalTarget).toBe(2300);
    expect(t.calorieMove).toBeNull();
  });

  it("says a cutter's deficit is paused, not that they eat less", () => {
    h.profile = {
      ...PRO_TAPER({ daysToRace: 6 }).profile,
      subscriptionTier: "free",
      targetCalories: 1900,
      program: { currentPhase: "base", goal: "cut" },
    };
    const t = renderHook(() => useEffectiveTargets()).result.current;
    expect(t.finalTarget).toBeGreaterThan(1900);
    expect(t.calorieMove?.reason).toBe("deficit_paused");
  });
});

/* App1 Q29: the day's fuel label, said on Food's hero and Home's food
   card, is the annotation's fuelling part and nothing else. */
describe("useEffectiveTargets — the day's fuel label", () => {
  const REST_WEEK = Array.from({ length: 7 }, (_, day) => ({
    day,
    type: "rest" as const,
  }));
  /** A Long 20K on the fixture week's Thursday (dayIndex 4). */
  const longRunThursday = () =>
    makeProgram({
      primaryGoal: "running",
      runDays: [
        {
          id: "run-long",
          weekKey: fixtureKeyDay(0),
          date: fixtureKeyDay(4),
          dayIndex: 4,
          type: "long",
          templateId: "long_20k",
        },
      ],
    });

  beforeEach(() => {
    resetFirestore();
  });

  it("names tomorrow's long run on its quiet eve", () => {
    h.profile = makeProfile({ weekSchedule: REST_WEEK });
    seedFirestore({
      [PROGRAM_DOC]: longRunThursday() as unknown as Record<string, unknown>,
    });
    const wednesday = fixtureDateFor(3);
    const t = renderHook(() => useEffectiveTargets(wednesday)).result.current;
    expect(t.fuelLabel).toBe("Long 20K tomorrow, fuel up today");
    expect(t.annotation).toBe(t.fuelLabel);
  });

  it("names the long run in the reader's unit", () => {
    h.profile = makeProfile({
      weekSchedule: REST_WEEK,
      preferredDistanceUnit: "mi",
    });
    seedFirestore({
      [PROGRAM_DOC]: longRunThursday() as unknown as Record<string, unknown>,
    });
    const wednesday = fixtureDateFor(3);
    const t = renderHook(() => useEffectiveTargets(wednesday)).result.current;
    expect(t.fuelLabel).toMatch(/^Long [\d.]+ mi tomorrow, fuel up today$/);
  });

  it("says nothing on a day with no fuelling to do", () => {
    h.profile = makeProfile({ weekSchedule: REST_WEEK });
    seedFirestore({
      [PROGRAM_DOC]: longRunThursday() as unknown as Record<string, unknown>,
    });
    const tuesday = fixtureDateFor(2);
    expect(
      renderHook(() => useEffectiveTargets(tuesday)).result.current.fuelLabel
    ).toBeNull();
  });

  it("leaves a session's own intensity off: a hard day is not a fuel label", () => {
    h.profile = makeProfile({
      weightKg: 80,
      targetCalories: 2500,
      weekSchedule: ALL_LIFT,
    });
    seedFirestore({
      [PROGRAM_DOC]: makeProgram({
        primaryGoal: "hypertrophy",
        currentPhase: "progression",
        weekNumber: 2,
        workouts: [liftDay("Heavy", 8, 4, 6)],
      }) as unknown as Record<string, unknown>,
    });
    const t = renderHook(() => useEffectiveTargets()).result.current;
    expect(t.annotation).toBe("Hard session");
    expect(t.fuelLabel).toBeNull();
  });

  it("says a taper week", () => {
    h.profile = PRO_TAPER({ daysToRace: 6 }).profile;
    expect(
      renderHook(() => useEffectiveTargets()).result.current.fuelLabel
    ).toBe("Taper week");
  });
});

it("advances today's day type on resume without reopening Food", async () => {
  resetFirestore();
  vi.useFakeTimers({ toFake: ["Date"] });
  try {
    const first = new Date(2026, 8, 14, 23, 59);
    vi.setSystemTime(first);
    h.profile = makeProfile({
      weekSchedule: Array.from({ length: 7 }, (_, day) => ({
        day,
        type: day === first.getDay() ? "lift" : "rest",
      })),
    });
    const { result, unmount } = renderHook(() => useEffectiveTargets());
    expect(result.current.dayType).toBe("lift");
    vi.setSystemTime(new Date(2026, 8, 15, 0, 1));
    await act(async () => window.dispatchEvent(new Event("focus")));
    expect(result.current.dayType).toBe("rest");
    unmount();
  } finally {
    vi.useRealTimers();
  }
});

describe("useEffectiveTargets — same-day ≥2 h long-run refuel on a cut (N3)", () => {
  beforeEach(() => {
    resetFirestore();
  });

  it("adds a bounded carb refuel on ≥120-min scheduled long runs on a cut, the same for free and Pro, and leaves rest days untouched", () => {
    const cutThursday = makeProgram({
      primaryGoal: "running",
      goal: "cut",
      runDays: [
        {
          id: "run-long-24",
          weekKey: fixtureKeyDay(0),
          date: fixtureKeyDay(4),
          dayIndex: 4,
          type: "long",
          templateId: "long_24k", // 135 min ≥ 120 min
        },
      ],
    });
    const baseCutProfile = {
      weightKg: 70,
      targetCalories: 1800,
      program: { currentPhase: "base" as const, goal: "cut" as const },
    };

    // A free account on the long-run day: the refuel is theirs, since it
    // protects someone training in a deficit.
    h.profile = makeProfile({
      ...baseCutProfile,
      subscriptionTier: "free",
    });
    seedFirestore({
      [PROGRAM_DOC]: cutThursday as unknown as Record<string, unknown>,
    });
    const thursday = fixtureDateFor(4);
    const freeLong = renderHook(() => useEffectiveTargets(thursday)).result
      .current;
    expect(freeLong.finalTarget).toBeGreaterThan(1800);
    expect(freeLong.calorieMove).toEqual({
      kcal: freeLong.finalTarget - 1800,
      usual: 1800,
      reason: "long_run",
    });
    expect(freeLong.fuelLabel).toBe("Long 24K · long-run fuel");
    expect(freeLong.annotation).not.toMatch(/up|down|increase|loaded/i);

    // Pro user on the same ≥2h long-run day: gets same-day carb refuel, reconciling cleanly
    h.profile = makeProfile({
      ...baseCutProfile,
      subscriptionTier: "pro",
    });
    seedFirestore({
      [PROGRAM_DOC]: cutThursday as unknown as Record<string, unknown>,
    });
    const proLong = renderHook(() => useEffectiveTargets(thursday)).result
      .current;
    expect(proLong.finalTarget).toBeGreaterThan(1800);
    expect(proLong.finalTarget).toBeLessThanOrEqual(2250);
    expect(proLong.finalTarget).toBe(freeLong.finalTarget);
    expect(proLong.carbs).toBe(freeLong.carbs);
    expect(
      Math.abs(
        proLong.protein * 4 +
          proLong.carbs * 4 +
          proLong.fat * 9 -
          proLong.finalTarget
      )
    ).toBeLessThanOrEqual(2);

    // Rest day in the same week stays at 1800 kcal (no rest-day starvation)
    const tuesday = fixtureDateFor(2);
    const proRest = renderHook(() => useEffectiveTargets(tuesday)).result
      .current;
    expect(proRest.finalTarget).toBe(1800);
    expect(proRest.calorieMove).toBeNull();
    expect(proLong.carbs).toBeGreaterThan(proRest.carbs + 80);
  });

  it("honours customCalorieTarget over a stale targetCalories so Food and Settings agree", () => {
    h.profile = makeProfile({
      weightKg: 82,
      targetCalories: 3400,
      customCalorieTarget: 3083,
      weekSchedule: ALL_LIFT,
    });
    const { result } = renderHook(() => useEffectiveTargets());
    const t = result.current;
    expect(t.baseTarget).toBe(3083);
    expect(t.finalTarget).toBe(3083);
    const sum = t.protein * 4 + t.carbs * 4 + t.fat * 9;
    expect(Math.abs(sum - 3083)).toBeLessThanOrEqual(2);
  });
});

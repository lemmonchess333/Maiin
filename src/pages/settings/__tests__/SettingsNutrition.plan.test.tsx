/**
 * What Settings → Nutrition says and saves, with the real section, the real
 * recipe and the lifting plan's copy of the goal.
 *
 * Past a goal weight: the direction is read from today's weight against the
 * goal, so 1.2 kg past a loss read as a gain, and Recalculate, a change of
 * activity level or a cleared override each saved a 550 kcal surplus over a
 * goal nobody had changed.
 */
import { useSyncExternalStore } from "react";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { UserProfile } from "@/lib/auth";
import { buildMaintenancePayload } from "@/lib/goalWeightPlan";
import {
  flushSnapshots,
  readDoc,
  resetFirestore,
  seedFirestore,
} from "@/test/firestoreHarness";
import { groupText } from "@/test/localeGrouping";
import { formatCalories } from "@/utils/formatNutrition";

const h = vi.hoisted(() => ({
  profile: null as unknown,
  listeners: new Set<() => void>(),
  patches: [] as Record<string, unknown>[],
  isPro: false,
}));

vi.mock("firebase/firestore");
vi.mock("@/lib/firebase", () => ({ db: {} }));
vi.mock("@/lib/auth", () => ({
  useAuth: () => ({
    user: { uid: "u1" },
    profile: useSyncExternalStore(
      (on) => {
        h.listeners.add(on);
        return () => h.listeners.delete(on);
      },
      () => h.profile
    ),
    updateProfile: async (patch: Record<string, unknown>) => {
      h.patches.push(patch);
      h.profile = { ...(h.profile as object), ...patch };
      h.listeners.forEach((on) => on());
      return { ok: true };
    },
  }),
}));
vi.mock("@/lib/subscription", () => ({
  useSubscription: () => ({ isPro: h.isPro }),
}));
vi.mock("@/hooks/useTrainingFuelData", () => ({
  useTrainingFuelData: () => ({ program: null, sessions: [] }),
}));
vi.mock("@/hooks/usePlannedTraining", () => ({
  usePlannedTraining: () => ({ planned: null, pending: false }),
}));

import SettingsNutrition from "../SettingsNutrition";

/** Set out to lose from 80 to 70 kg and now 1.2 kg past it, with the target
 *  still the one the loss started on. */
const cutter: UserProfile = {
  uid: "u1",
  displayName: "T",
  weightKg: 68.8,
  heightCm: 178,
  age: 30,
  sex: "male",
  activityLevel: "moderate",
  goalWeightKg: 70,
  weeklyRateKg: -0.5,
  program: { goal: "cut", currentPhase: "base" },
  targetCalories: 2160,
} as unknown as UserProfile;
/** Set out to gain from 75 to 80 kg, now 81.3. */
const gainer: UserProfile = {
  ...cutter,
  weightKg: 81.3,
  goalWeightKg: 80,
  weeklyRateKg: 0.5,
  program: { goal: "lean bulk", currentPhase: "base" },
  targetCalories: 3182,
};

function open(profile: UserProfile) {
  h.profile = profile;
  seedFirestore({
    "users/u1/programState/current": {
      goal: profile.program!.goal,
      workouts: [{ day: "Upper A" }],
    },
  });
  render(
    <MemoryRouter>
      <SettingsNutrition />
    </MemoryRouter>
  );
}

/** Past the 400 ms the page waits before saving an edit. */
const settle = async () => {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(1000);
  });
  await flushSnapshots();
};
const stored = () => h.profile as UserProfile;
const liftGoal = () => readDoc("users/u1/programState/current")?.goal;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  resetFirestore();
  h.patches.length = 0;
  h.isPro = false;
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe.each([
  ["a loss", cutter],
  ["a gain", gainer],
])("past the goal of %s", (_name, profile) => {
  const maintenance = buildMaintenancePayload(profile)!;

  it("shows maintenance and why, and saves it on one tap", async () => {
    open(profile);
    expect(screen.getByText("To hold your weight")).toBeInTheDocument();
    expect(screen.queryByText(/^To (gain|lose) weight/)).toBeNull();
    expect(
      screen.getByText(
        "Your last weigh-in is past your goal, so this works out at maintenance."
      )
    ).toBeInTheDocument();
    // The goal they set is still the one shown until they answer.
    expect(screen.getByText(profile.goalWeightKg!.toFixed(1))).toBeVisible();

    fireEvent.click(
      screen.getByRole("button", { name: "Switch to maintenance" })
    );
    await settle();
    expect(stored()).toMatchObject(maintenance);
    expect(liftGoal()).toBe("recomp");
    // Saved once: the goal it moved is not read as one set here.
    expect(h.patches).toHaveLength(1);
    expect(screen.queryByText(/works out at maintenance/)).toBeNull();
    expect(screen.getByText("To hold your weight")).toBeInTheDocument();
  });

  it("gives maintenance at the new level when the activity level changes", async () => {
    open(profile);
    fireEvent.click(screen.getByText("Daily burn calculator"));
    fireEvent.click(screen.getByRole("radio", { name: /^Light\b/ }));
    await settle();
    expect(stored()).toMatchObject({
      ...buildMaintenancePayload({ ...profile, activityLevel: "light" })!,
      activityLevel: "light",
      activityLevelSource: "chosen",
    });
    expect(liftGoal()).toBe("recomp");
  });

  it("gives maintenance when the target they set themselves is cleared", async () => {
    open({ ...profile, customCalorieTarget: 2000, targetCalories: 2000 });
    expect(
      screen.getByText(groupText(maintenance.targetCalories))
    ).toBeInTheDocument();
    fireEvent.click(
      screen.getByRole("button", { name: "Reset to calculated" })
    );
    await settle();
    expect(stored()).toMatchObject({ ...maintenance, customCalorieTarget: 0 });
    expect(liftGoal()).toBe("recomp");
  });

  it("still turns round for a goal changed here", async () => {
    open(profile);
    const further = profile === cutter ? "Raise" : "Lower";
    fireEvent.click(
      screen.getByRole("button", { name: `${further} goal weight` })
    );
    await settle();
    expect(stored().program!.goal).toBe(
      profile === cutter ? "lean bulk" : "cut"
    );
    expect(liftGoal()).toBe(stored().program!.goal);
  });
});

/* Progress reads the trend, so on this day it says how far there is to go:
   "reached" here would answer the other way. */
it.each([
  ["kg", "1 kg"],
  ["lbs", "2.2 lb"],
  ["st", "2.2 lb"],
] as const)("says a weigh-in close to the goal is that, in %s", (unit, by) => {
  open({ ...cutter, weightKg: 70.9, preferredWeightUnit: unit });
  expect(
    screen.getByText(
      `Your last weigh-in is within ${by} of your goal, so this works out at maintenance.`
    )
  ).toBeInTheDocument();
  expect(screen.queryByText(/reached your goal/)).toBeNull();
});

it("holds a weight that has moved from the one it was set at", async () => {
  open({
    ...cutter,
    weightKg: 71.4,
    weeklyRateKg: 0,
    program: { goal: "recomp", currentPhase: "base" },
    targetCalories: 2550,
  });
  expect(screen.getByText("To hold your weight")).toBeInTheDocument();
  expect(screen.queryByText(/works out at maintenance/)).toBeNull();
  fireEvent.click(screen.getByText("Daily burn calculator"));
  fireEvent.click(screen.getByRole("radio", { name: /^Light\b/ }));
  await settle();
  expect(stored()).toMatchObject({
    weeklyRateKg: 0,
    program: { goal: "recomp" },
  });
  expect(liftGoal()).toBe("recomp");
});

it("Recalculate brings an older target up to today's weight, on the same plan", async () => {
  // Six kilos lost and four to go: 2,440 was 0.5 kg a week at 92 kg.
  const mid = { ...cutter, weightKg: 82, targetCalories: 2440 + 50 };
  open(mid);
  fireEvent.click(
    screen.getByRole("button", { name: "Recalculate for 82.0 kg" })
  );
  await settle();
  expect(stored()).toMatchObject({
    goalWeightKg: 70,
    weeklyRateKg: -0.5,
    program: { goal: "cut" },
  });
  expect(stored().targetCalories).toBeLessThan(mid.targetCalories);
  expect(liftGoal()).toBe("cut");
  expect(h.patches).toHaveLength(1);
});

it("a target that moved with the weight is not saved by itself", async () => {
  open({ ...cutter, weightKg: 82 });
  // The weigh-in queue writes the profile while this page is open.
  act(() => {
    h.profile = { ...stored(), weightKg: 78 };
    h.listeners.forEach((on) => on());
  });
  await settle();
  expect(h.patches).toEqual([]);
});

/** The page's own words, whatever elements its figures sit in. */
const says = (words: string) =>
  screen.queryAllByText((_, el) => el?.textContent === words).length > 0;

describe("a pace the lowest target cannot give", () => {
  /** 1,558 kcal a day burned: 1,200 loses 0.33 kg a week at any pace. */
  const small = {
    ...cutter,
    weightKg: 55,
    heightCm: 155,
    age: 45,
    sex: "female",
    activityLevel: "light",
    goalWeightKg: 50,
    weeklyRateKg: -0.75,
    targetCalories: 1200,
  } as UserProfile;

  it("says the pace the target gives, and nothing about a changed body", () => {
    open(small);
    const floor = formatCalories(1200);
    expect(
      says(
        `${floor} kcal is the lowest target Tropos sets, so expect about 0.3 kg a week.`
      )
    ).toBe(true);
    expect(says("\u2212358 kcal/day")).toBe(true);
    expect(screen.queryByText(/Your body has changed/)).toBeNull();
    expect(screen.queryByRole("button", { name: /Recalculate/ })).toBeNull();
  });

  it("reads an adapting target against the burn it has learned", () => {
    h.isPro = true;
    // The formula’s 1,558 has room for 0.25 kg a week; the 1,340 learned
    // from their own logs does not.
    open({
      ...small,
      weeklyRateKg: -0.25,
      targetCalories: 1279,
      adaptiveCapState: {
        lastApplied: 1200,
        lastAppliedAt: "2026-05-01T00:00:00.000Z",
        maintenance: 1340,
      },
    } as unknown as UserProfile);
    expect(screen.getByText(/so expect about/).textContent).toMatch(
      /expect about 0\.1 kg a week/
    );
  });

  it("says nothing where the pace fits, or the target is their own", () => {
    open({ ...small, weeklyRateKg: -0.25, targetCalories: 1279 });
    expect(screen.queryByText(/lowest target Tropos sets/)).toBeNull();
    cleanup();
    open({ ...small, customCalorieTarget: 1300 });
    expect(screen.queryByText(/lowest target Tropos sets/)).toBeNull();
  });
});

describe("what a blank override gives", () => {
  const onTheWay = {
    ...cutter,
    weightKg: 82,
    targetCalories: 2325,
    adaptiveCapState: {
      lastApplied: 2215,
      lastAppliedAt: "2026-05-01T00:00:00.000Z",
      maintenance: 2765,
    },
  } as unknown as UserProfile;
  const box = () =>
    screen.getByRole("spinbutton", {
      name: "Override daily target (optional)",
    });

  /* The figure above the line is the plan's own, so without this one the
     line called the formula's target the adapted one. */
  it("is named on the status line, never under the lowest target", () => {
    h.isPro = true;
    open(onTheWay);
    const inUse = () => screen.getByText(/^Updated .* ago/).textContent;
    expect(inUse()).toMatch(`today’s target is ${formatCalories(2215)} kcal.`);
    cleanup();
    // Stored before learned targets had that floor.
    const low = { ...onTheWay.adaptiveCapState!, lastApplied: 1000 };
    open({ ...onTheWay, adaptiveCapState: low });
    const floor = formatCalories(1200);
    expect(inUse()).toMatch(`today’s target is ${floor} kcal.`);
    expect(
      says(`Leave blank to use your learned target of ${floor} kcal.`)
    ).toBe(true);
  });

  it("is the learned target for a member whose target has adapted", () => {
    h.isPro = true;
    open(onTheWay);
    expect(
      says(
        `Leave blank to use your learned target of ${formatCalories(2215)} kcal.`
      )
    ).toBe(true);
    expect(box()).toHaveAttribute("placeholder", "2215");
    cleanup();
    // The same with a number typed in it, which is when it is read.
    open({ ...onTheWay, customCalorieTarget: 2000 });
    expect(box()).toHaveAttribute("placeholder", "2215");
  });

  it("is the calculated target for anyone else", () => {
    // A trial leaves the learned state behind; a free account is not on it.
    open(onTheWay);
    expect(box()).not.toHaveAttribute("placeholder", "2215");
    expect(
      screen.getByText(/Leave blank to use calculated target of/)
    ).toBeInTheDocument();
    cleanup();
    h.isPro = true;
    open({ ...onTheWay, adaptiveCapState: undefined });
    expect(
      screen.getByText(/Leave blank to use calculated target of/)
    ).toBeInTheDocument();
  });
});

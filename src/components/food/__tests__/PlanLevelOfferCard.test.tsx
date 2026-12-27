/**
 * G1 on Food: the plan's offer to move the daily target, where the level
 * sets it, and the line under "Activity today" that says whether the
 * target holds the training.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import type { EffectiveTargets } from "@/hooks/useEffectiveTargets";
import { group, groupText } from "@/test/localeGrouping";

const h = vi.hoisted(() => ({
  profile: {} as Record<string, unknown> | null,
  offer: null as unknown,
  reading: false,
  accept: vi.fn(() => Promise.resolve()),
  keep: vi.fn(() => Promise.resolve()),
  planned: null as unknown,
  pending: false,
}));
vi.mock("@/lib/auth", () => ({
  useAuth: () => ({ profile: h.profile }),
  useUid: () => "u1",
}));
vi.mock("@/lib/haptic", () => ({ haptic: vi.fn() }));
vi.mock("@/hooks/usePlanLevelOffer", () => ({
  usePlanLevelOffer: () => ({
    offer: h.offer,
    reading: h.reading,
    accept: h.accept,
    keep: h.keep,
  }),
}));
vi.mock("@/hooks/useTrainingFuelData", () => ({
  useTrainingFuelData: () => ({ program: {} }),
}));
vi.mock("@/hooks/usePlannedTraining", () => ({
  usePlannedTraining: (profile: unknown) => ({
    planned: profile ? h.planned : null,
    pending: profile ? h.pending : false,
  }),
}));
vi.mock("@/lib/subscription", () => ({
  useSubscription: () => ({ isPro: false }),
}));
vi.mock("@/hooks/useStepActivityOffer", () => ({
  useStepActivityOffer: () => ({ offer: null }),
}));

import PlanLevelOffer from "../PlanLevelOfferCard";
import TrainingInTargetLine from "../TrainingInTargetLine";

const FORMULA = {
  // A long-run day on a cut: today's number is not the everyday one.
  finalTarget: 2400,
  everydayTarget: 2054,
  adaptiveSource: "formula",
  taperActive: false,
} as EffectiveTargets;
const PLANNED = { runs: 5, runKm: 65, liftDays: 0, sessionMinutes: null };

beforeEach(() => {
  h.profile = {
    weightKg: 62,
    heightCm: 165,
    age: 33,
    sex: "female",
    activityLevel: "moderate",
  };
  h.offer = {
    planned: PLANNED,
    from: "moderate",
    to: "active",
    nextTarget: 2286,
  };
  h.reading = false;
  h.planned = PLANNED;
  h.pending = false;
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

const draw = (targets: EffectiveTargets = FORMULA) =>
  render(
    <PlanLevelOffer targets={targets}>
      <p>the steps’ offer</p>
    </PlanLevelOffer>
  );

describe("the plan's offer", () => {
  it("names the week and the target, and takes the place of the steps' offer", async () => {
    draw();
    expect(
      screen.getByText("Your plan now has about 65 km a week.")
    ).toBeInTheDocument();
    expect(
      screen.getByText(`Eat ${groupText(2286)} kcal a day?`)
    ).toBeInTheDocument();
    expect(screen.queryByText("the steps’ offer")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: `Use ${group(2286)}` }));
    await waitFor(() => expect(h.accept).toHaveBeenCalledTimes(1));
    fireEvent.click(
      await screen.findByRole("button", { name: `Keep ${group(2054)}` })
    );
    await waitFor(() => expect(h.keep).toHaveBeenCalledTimes(1));
  });

  it("draws no offer at all until it knows whether it has one", () => {
    h.offer = null;
    h.reading = true;
    expect(draw().container).toBeEmptyDOMElement();
    cleanup();
    h.reading = false;
    draw();
    expect(screen.getByText("the steps’ offer")).toBeInTheDocument();
  });

  it("gives a lower target no more weight than keeping the one there is", () => {
    const look = (name: string) =>
      screen.getByRole("button", { name }).className;
    draw();
    expect(look(`Use ${group(2286)}`)).not.toBe(look(`Keep ${group(2054)}`));
    cleanup();
    h.offer = {
      planned: { runs: 0, runKm: 0, liftDays: 6, sessionMinutes: 60 },
      from: "very_active",
      to: "active",
      nextTarget: 1800,
    };
    draw();
    expect(
      screen.getByText("A new estimate for your week")
    ).toBeInTheDocument();
    expect(screen.getByText(/60 min per lift/)).toBeInTheDocument();
    expect(look(`Use ${group(1800)}`)).toBe(look(`Keep ${group(2054)}`));
  });

  it("speaks in miles to a reader in miles", () => {
    h.profile = { ...h.profile, preferredDistanceUnit: "mi" };
    draw();
    expect(
      screen.getByText("Your plan now has about 40 mi a week.")
    ).toBeInTheDocument();
  });

  it("leaves the steps' offer where the level does not set the target", () => {
    for (const targets of [
      { ...FORMULA, adaptiveSource: "learned" },
      { ...FORMULA, taperActive: true },
    ] as EffectiveTargets[]) {
      draw(targets);
      expect(screen.getByText("the steps’ offer")).toBeInTheDocument();
      cleanup();
    }
    h.profile = { ...h.profile, customCalorieTarget: 2100 };
    draw();
    expect(screen.getByText("the steps’ offer")).toBeInTheDocument();
  });
});

describe("the line under Activity today", () => {
  const line = (adaptiveSource: "formula" | "learned" = "formula") => {
    const { container } = render(
      <TrainingInTargetLine targets={{ adaptiveSource }} />
    );
    return container.textContent;
  };

  it("says the target holds the plan only where its level does", () => {
    expect(line()).toBe("Your target is set for less training than this.");
    h.profile = { ...h.profile, activityLevel: "active" };
    expect(line()).toBe("Your target already includes your planned training.");
  });

  it("says what is true of a learned target, a typed one and no plan", () => {
    expect(line("learned")).toBe("Your target already includes your training.");
    h.planned = null;
    expect(line()).toBe("What you burn is not added to your target.");
    h.profile = { ...h.profile, customCalorieTarget: 2100 };
    expect(line()).toBe("What you burn is not added to the target you set.");
  });

  it("claims nothing until the plan is read", () => {
    h.pending = true;
    h.planned = null;
    expect(line()).toBe("");
  });
});

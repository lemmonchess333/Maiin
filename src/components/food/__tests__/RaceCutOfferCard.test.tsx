/**
 * G2 on Food: the slower cut's card, whose words and answers it draws, and
 * what stands in its place for everyone else.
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
import { groupText } from "@/test/localeGrouping";

const h = vi.hoisted(() => ({
  profile: null as Record<string, unknown> | null,
  offer: null as unknown,
  reading: false,
  owns: false,
  low: null as unknown,
  lowReading: false,
  reads: 0,
  accept: vi.fn(() => Promise.resolve()),
  keep: vi.fn(() => Promise.resolve()),
}));
vi.mock("@/lib/auth", () => ({ useAuth: () => ({ profile: h.profile }) }));
vi.mock("@/lib/haptic", () => ({ haptic: vi.fn() }));
vi.mock("@/hooks/useRaceCutOffer", () => ({
  useRaceCutOffer: () => {
    h.reads += 1;
    return {
      offer: h.offer,
      reading: h.reading,
      owns: h.owns,
      accept: h.accept,
      keep: h.keep,
    };
  },
}));
vi.mock("@/hooks/useLowTargetOffer", () => ({
  useLowTargetOffer: () => ({
    offer: h.low,
    reading: h.lowReading,
    accept: h.accept,
    keep: h.keep,
  }),
}));

import RaceCutOffer from "../RaceCutOfferCard";

const CUTTING = { weeklyRateKg: -0.5, program: { goal: "cut" } };
const draw = () =>
  render(
    <RaceCutOffer targets={{ everydayTarget: 1734 } as EffectiveTargets}>
      <p>the steps’ offer</p>
    </RaceCutOffer>
  );

beforeEach(() => {
  h.profile = CUTTING;
  h.reads = 0;
  h.reading = false;
  h.owns = false;
  h.low = null;
  h.lowReading = false;
  h.offer = {
    kind: "slow",
    from: 0.5,
    to: 0.25,
    race: "2027-02-21",
    nextTarget: 2014,
  };
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("the slower cut's card", () => {
  it("says the running and the pace, and takes either answer", async () => {
    draw();
    expect(
      screen.getByRole("heading", {
        name: "Your daily target is low for next week’s running.",
      })
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        `You would eat ${groupText(2014)} kcal a day and lose 0.25 kg a week in place of 0.5 kg.`
      )
    ).toBeInTheDocument();
    expect(screen.queryByText("the steps’ offer")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Slow it down" }));
    await waitFor(() => expect(h.accept).toHaveBeenCalledTimes(1));
    fireEvent.click(await screen.findByRole("button", { name: "Keep it" }));
    await waitFor(() => expect(h.keep).toHaveBeenCalledTimes(1));
  });

  it("draws nothing until it knows whether it was answered before", () => {
    h.offer = null;
    h.reading = true;
    expect(draw().container).toBeEmptyDOMElement();
  });

  it("offers the old pace back after the race", () => {
    h.offer = {
      kind: "resume",
      from: 0.25,
      to: 0.5,
      race: "2027-02-21",
      nextTarget: 1734,
    };
    draw();
    expect(
      screen.getByText("Go back to losing 0.5 kg a week?")
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Stay at 0.25 kg" })
    ).toBeInTheDocument();
  });

  it("stands aside with nothing to ask, and reads nothing for anyone not losing", () => {
    h.offer = null;
    draw();
    expect(screen.getByText("the steps’ offer")).toBeInTheDocument();
    expect(h.reads).toBeGreaterThan(0);
    for (const profile of [
      null,
      { weeklyRateKg: 0, program: { goal: "recomp" } },
      { ...CUTTING, customCalorieTarget: 1500 },
    ]) {
      cleanup();
      h.reads = 0;
      h.profile = profile;
      draw();
      expect(screen.getByText("the steps’ offer")).toBeInTheDocument();
      expect(h.reads).toBe(0);
    }
  });
});

describe("the line for a target under what the body uses at rest", () => {
  beforeEach(() => {
    h.offer = null;
    h.low = { why: "rest", from: 0.5, to: 0.25, nextTarget: 1547 };
  });

  it("says the fact and one slower pace, with no calorie figure and no alarm", async () => {
    const { container } = draw();
    expect(
      screen.getByText(
        "Your daily target is less than your body uses at rest, by our estimate. Losing weight more slowly gives you more to eat."
      )
    ).toBeInTheDocument();
    expect(container.textContent).not.toMatch(/kcal|\d{3}/);
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.queryByText("the steps’ offer")).toBeNull();
    fireEvent.click(
      screen.getByRole("button", { name: "Lose 0.25 kg a week" })
    );
    expect(h.accept).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole("button", { name: "Keep this pace" }));
    expect(h.keep).toHaveBeenCalledTimes(1);
  });

  it("speaks in pounds to a reader in pounds", () => {
    h.profile = { ...CUTTING, preferredWeightUnit: "lbs" };
    draw();
    expect(
      screen.getByRole("button", { name: "Lose 0.55 lb a week" })
    ).toBeInTheDocument();
  });

  it("draws no other offer until it knows whether it has something to say", () => {
    h.low = null;
    h.lowReading = true;
    expect(draw().container).toBeEmptyDOMElement();
    cleanup();
    h.lowReading = false;
    draw();
    expect(screen.getByText("the steps’ offer")).toBeInTheDocument();
  });

  it("stays out of the way while the race build's question is the one to ask", () => {
    h.owns = true;
    draw();
    expect(screen.getByText("the steps’ offer")).toBeInTheDocument();
    expect(screen.queryByText(/uses at rest/)).toBeNull();
  });
});

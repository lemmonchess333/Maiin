import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import type { HomeMoment } from "@/lib/homeMoment";
import type { LastReward } from "@/lib/lastReward";

const h = vi.hoisted(() => ({ track: vi.fn() }));
vi.mock("@/lib/homeAnalytics", () => ({ track: h.track }));
vi.mock("@/lib/haptic", () => ({ haptic: vi.fn() }));
vi.mock("@/hooks/useDistanceUnit", () => ({ useDistanceUnit: () => "km" }));
vi.mock("@/hooks/useLiftUnit", () => ({ useLiftUnit: () => "kg" }));

import HomeMomentRow from "../HomeMomentRow";

afterEach(() => {
  cleanup();
  h.track.mockClear();
});

const onOpenStreak = vi.fn();
const show = (moment: HomeMoment) =>
  render(
    <MemoryRouter>
      <HomeMomentRow moment={moment} onOpenStreak={onOpenStreak} />
    </MemoryRouter>
  ).container;

const lift: LastReward = {
  sport: "lift",
  id: "w1",
  day: "2027-01-04",
  first: false,
  best: { kind: "pr", exercise: "Barbell Squat", weightKg: 57.5, reps: 10 },
  exerciseId: "squat",
  setBefore: { weightKg: 55, reps: 10 },
};

describe("the line at the head of Home's week card", () => {
  it("opens the streak's days from a streak to keep", () => {
    show({ kind: "streak", was: 3, will: 5 });
    const row = screen.getByRole("button");
    expect(row).toHaveTextContent(
      /Keep your 3-\u2060day streak\s*Log a lift, run or meal today to reach 5\sdays\./
    );
    fireEvent.click(row);
    expect(onOpenStreak).toHaveBeenCalledOnce();
    // What the row says about the person never enters analytics.
    expect(h.track).toHaveBeenCalledWith("home_card_tapped", {
      card: "moment",
      action: "details",
    });
  });

  it("opens the review from last week, on the photograph the review has", () => {
    const container = show({
      kind: "review",
      week: { title: "Week nine", kicker: "Last week", number: 9 },
      weekKey: "2026-12-28",
      lifts: 2,
      runs: 1,
      tonnageKg: 4013,
      meters: 5000,
    });
    const row = screen.getByRole("link");
    expect(row).toHaveAttribute("href", "/review");
    expect(row).toHaveTextContent(/Last week\s*Week nine/);
    expect(row).toHaveTextContent(/3\ssessions · 4,013\skg · 5\.0\skm/);
    expect(container.querySelector("img")).toHaveAttribute("alt", "");
  });

  it("links the quiet first-lift medal to its own session", () => {
    const container = show({
      kind: "reward",
      reward: { ...lift, first: true },
    });
    expect(screen.getByRole("link")).toHaveAttribute("href", "/workout/w1");
    expect(container.querySelector("img")?.getAttribute("src")).toContain(
      "first-lift"
    );
    expect(container.querySelector(".first-lift-award")).toBeNull();
  });

  it("opens the session a best was in, with its lift drawn", () => {
    const container = show({ kind: "reward", reward: lift });
    const row = screen.getByRole("link");
    expect(row).toHaveAttribute("href", "/workout/w1");
    expect(row).toHaveTextContent(/57\.5\skg\s×\s10, up from 55\skg/);
    expect(container.querySelector("img")?.getAttribute("src")).toContain(
      "squat"
    );
  });

  it("opens the run, and draws a mark for a lift with no drawing", () => {
    show({
      kind: "reward",
      reward: { ...lift, sport: "run", id: "r1", first: true, meters: 5000 },
    });
    expect(screen.getByRole("link")).toHaveAttribute("href", "/run/r1");
    cleanup();
    const container = show({
      kind: "reward",
      reward: { ...lift, exerciseId: "custom-1" },
    });
    expect(container.querySelector("img")).toBeNull();
    expect(container.querySelector("svg")).not.toBeNull();
  });
});

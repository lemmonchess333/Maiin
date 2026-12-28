/**
 * A7 — RaceDayPlanCard render contract: the phase gate and the no-data
 * gate both null the card; a taper-week render carries the tiers, the
 * split table, and the honest note. All pacing logic is pinned in
 * `raceDayPlan.test.ts` — this only covers the component seam.
 */
import { afterEach, describe, it, expect, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { addLocalDays, localDateString } from "@/lib/dateHelpers";
import RaceDayPlanCard from "../RaceDayPlanCard";

/* These components read the display unit, which resolves from the auth
   profile — and `useAuth` throws outside an AuthProvider, which none of
   these render inside. Mocking the one-export hook rather than `@/lib/auth`
   keeps the blast radius at one symbol: a bare factory mock of `auth` would
   leave its other exports undefined and fail at some unrelated call site.
   Metric is the app default, so the existing assertions are unaffected. */
vi.mock("@/hooks/useDistanceUnit", () => ({
  useDistanceUnit: () => "km" as const,
}));

/** The runner's saved runs, which the card reads for a break (F3). */
const read = vi.hoisted(() => ({
  runs: [] as unknown[],
  days: [] as number[],
}));
vi.mock("@/hooks/useRunningStats", () => ({
  useRunningStats: (days: number) => {
    read.days.push(days);
    return { runs: read.runs, loading: false, failed: false };
  },
}));

const daysAgo = (days: number) => addLocalDays(new Date(), -days);
const ranOn = (days: number) => ({
  id: `run-${days}`,
  date: localDateString(daysAgo(days)),
  completedAt: daysAgo(days),
  distance: 8000,
  duration: 2880,
  avgPace: 360,
  activityType: "easy",
});

const fitness = {
  benchmark: { distanceM: 5000, timeS: 1200 },
  vdot: null,
  source: "race" as const,
  updatedAt: daysAgo(60).toISOString(),
};

afterEach(() => {
  cleanup();
  read.runs = [];
  read.days = [];
});

describe("RaceDayPlanCard", () => {
  it("renders goals + splits in taper week", () => {
    render(
      <RaceDayPlanCard
        distance="half"
        targetTimeS={5400}
        runFitness={fitness}
        currentWeek={7}
        totalWeeks={10}
      />
    );
    expect(screen.getByText("Race-day plan")).toBeInTheDocument();
    // Header meta AND the A-goal both show the plan time.
    expect(screen.getAllByText("1:30:00").length).toBeGreaterThanOrEqual(2);
    expect(screen.getByText("Your goal")).toBeInTheDocument();
    expect(screen.getByText("The goal that always counts")).toBeInTheDocument();
    expect(screen.getByText("20 km")).toBeInTheDocument();
    expect(screen.getByText(/negative split/i)).toBeInTheDocument();
    // A8: a 90-min half plan clears the fueling threshold — the consensus
    // carbs-per-hour line renders.
    expect(screen.getByText(/carbs per hour/i)).toBeInTheDocument();
  });

  it("nulls outside taper/race and without any time to pace from", () => {
    const build = render(
      <RaceDayPlanCard
        distance="half"
        targetTimeS={5400}
        runFitness={fitness}
        currentWeek={4}
        totalWeeks={10}
      />
    );
    expect(build.container).toBeEmptyDOMElement();

    const noData = render(
      <RaceDayPlanCard
        distance="half"
        targetTimeS={null}
        runFitness={null}
        currentWeek={7}
        totalWeeks={10}
      />
    );
    expect(noData.container).toBeEmptyDOMElement();
  });

  it("reads the runs only once it shows", () => {
    render(
      <RaceDayPlanCard
        distance="half"
        targetTimeS={5400}
        runFitness={fitness}
        currentWeek={4}
        totalWeeks={10}
      />
    );
    expect(read.days).toEqual([]);
  });

  it("says a time is from before the break, and opens with the slower plan (F3)", () => {
    const card = (
      <RaceDayPlanCard
        distance="half"
        targetTimeS={null}
        runFitness={fitness}
        currentWeek={7}
        totalWeeks={10}
      />
    );
    // Runs every few days: recent running.
    read.runs = [2, 5, 9, 12, 16, 20].map(ranOn);
    const steady = render(card);
    expect(
      screen.getByText("What your recent running implies")
    ).toBeInTheDocument();
    steady.unmount();
    // Three weeks off, back ten days ago, nothing measured since.
    read.runs = [2, 5, 10, 33, 36].map(ranOn);
    render(card);
    expect(screen.getByText("From before your break")).toBeInTheDocument();
    expect(screen.queryByText(/recent running/)).toBeNull();
    expect(screen.getByText("Eased for your break")).toBeInTheDocument();
  });
});

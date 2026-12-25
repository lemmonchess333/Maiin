import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import RunningBaselineSettings from "../RunningBaselineSettings";
import { getRaceGoalPlannerState } from "@/lib/raceGoalPlanner";
import { newRunnerUntil } from "@/features/program/newRunner";
import { generateSchedule } from "@/lib/scheduleUtils";
import { localDateString } from "@/lib/dateHelpers";
import type { RunningBaseline } from "@/features/program/runningBaseline";

// Reads the person's recent runs, which this section's copy doesn't.
vi.mock("../RecentRunningContext", () => ({ default: () => null }));

/* Run20 (5): a new runner's first weeks run as run-walk, which the starting
   point leaves as it is, so its promise that weekly time stays within the
   report was untrue for them (review of #2655). */
describe("the running starting point, for someone new to running", () => {
  const today = localDateString();
  const baseline: RunningBaseline = {
    version: 1,
    experience: "building",
    weeklyMinutes: 20,
    longestRunMinutes: 10,
    confirmedAt: today,
    source: "self_reported",
  };
  const preview = (until: string | null) =>
    getRaceGoalPlannerState({
      distance: "5k",
      targetDate: localDateString(
        new Date(Date.now() + 70 * 24 * 60 * 60 * 1000)
      ),
      currentDate: today,
      liftDays: 3,
      weeklyRunDays: 3,
      runningBaseline: baseline,
      newRunnerUntil: until,
      weekSchedule: generateSchedule(3, 3),
    });

  it("knows the plan's first week is run-walk", () => {
    expect(preview(newRunnerUntil("new", today)).runWalkWeeks).toBe(true);
    expect(preview(null).runWalkWeeks).toBe(false);
  });

  it("knows it from the six weeks, whatever this week still holds", () => {
    // A week with no runs left in it: a plan made from today (Run19) on
    // the week's last day, or a race week that holds only the race.
    const noRunsLeft = getRaceGoalPlannerState({
      distance: "5k",
      targetDate: localDateString(
        new Date(Date.now() + 70 * 24 * 60 * 60 * 1000)
      ),
      currentDate: today,
      liftDays: 3,
      weeklyRunDays: 0,
      runningBaseline: baseline,
      newRunnerUntil: newRunnerUntil("new", today),
      weekSchedule: generateSchedule(3, 0),
    });
    expect(noRunsLeft.firstWeekMinutes).toBe(0);
    expect(noRunsLeft.runWalkWeeks).toBe(true);
  });

  it("doesn't hold a run-walk week against the report", () => {
    render(
      <RunningBaselineSettings
        value={{ ...baseline, weeklyMinutes: 10 }}
        onChange={() => {}}
        week={{ minutes: 60, longKm: null, shortRuns: true }}
        runWalkWeeks
      />
    );
    expect(screen.queryByText(/more than your week/)).toBeNull();
  });

  /* R5, R6: the starting point is where the plan starts, and the plan
     climbs from it; it never promised to stay there again. */
  it("says where the plan starts, and never that it stays there", () => {
    render(
      <RunningBaselineSettings
        value={baseline}
        onChange={() => {}}
        week={{ minutes: 20, longKm: null, shortRuns: true }}
      />
    );
    expect(
      screen.getByText(
        (_, node) =>
          node?.tagName === "P" &&
          node.textContent ===
            "Starting from your running: about 20 min a week, longest run 10 min."
      )
    ).toBeInTheDocument();
    expect(screen.queryByText(/won['’]t increase on its own/)).toBeNull();
    expect(screen.queryByText(/needs a review/)).toBeNull();
  });

  /* It told someone eleven weeks into a plan to drop run days, for a week
     the plan had built. */
  it("says the plan has built, and blames the run days only for a first week of short runs", () => {
    const draw = (confirmedAt: string, shortRuns: boolean) =>
      render(
        <RunningBaselineSettings
          value={{ ...baseline, confirmedAt }}
          onChange={() => {}}
          week={{ minutes: 60, longKm: null, shortRuns }}
        />
      );
    const first = draw(today, true);
    expect(screen.getByText(/even the shortest runs/)).toBeInTheDocument();
    first.unmount();
    const longer = draw(today, false);
    expect(screen.queryByText(/even the shortest runs/)).toBeNull();
    longer.unmount();
    draw("2026-01-05", true);
    expect(screen.queryByText(/even the shortest runs/)).toBeNull();
    expect(
      screen.getByText(
        (_, node) =>
          node?.tagName === "P" &&
          node.textContent ===
            "Your plan has built from 20 to about 60 min a week."
      )
    ).toBeInTheDocument();
  });

  /* C1: how far the longest run was, optional, beside its minutes. */
  it("takes the longest run's distance and leaves it out when cleared", () => {
    const onChange = vi.fn();
    const value: RunningBaseline = {
      ...baseline,
      experience: "regular",
      weeklyMinutes: 200,
      longestRunMinutes: 90,
      longestRunKm: 10.8,
    };
    const { rerender } = render(
      <RunningBaselineSettings
        value={value}
        onChange={onChange}
        week={{ minutes: 20, longKm: null, shortRuns: true }}
      />
    );
    expect(
      screen.getByText(
        (_, node) =>
          node?.tagName === "P" &&
          node.textContent ===
            "Starting from your running: about 200 min a week, longest run 90 min, 10.8 km."
      )
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Change/ }));
    const box = screen.getByLabelText("Longest run, km");
    expect(box).toHaveValue("10.8");
    fireEvent.change(box, { target: { value: "" } });
    expect(onChange.mock.calls.at(-1)![0]).not.toHaveProperty("longestRunKm");
    fireEvent.change(box, { target: { value: "12.5" } });
    expect(onChange.mock.calls.at(-1)![0].longestRunKm).toBe(12.5);
    rerender(
      <RunningBaselineSettings
        value={{ ...value, longestRunKm: 108 }}
        onChange={onChange}
        week={{ minutes: 20, longKm: null, shortRuns: true }}
      />
    );
    expect(screen.getByRole("status")).toHaveTextContent(
      "Check the time and distance, or leave the distance empty. That pace isn’t one we can use."
    );
  });
});

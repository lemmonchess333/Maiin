import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { Timestamp } from "firebase/firestore";
import { afterEach, describe, expect, it, vi } from "vitest";
import ConsistencyCalendarCard from "../ConsistencyCalendarCard";
import { parseSavedRun, type SavedRun } from "@/lib/savedRuns";
import type { Workout } from "@/lib/savedWorkouts";

vi.mock("@/lib/haptic", () => ({ haptic: vi.fn() }));

const TODAY = "2026-10-15";

function makeWorkout(id: string, date: string, notes = "Push A"): Workout {
  return {
    id,
    date,
    exercises: [
      {
        exerciseId: "bench-press",
        exerciseName: "Bench Press",
        category: "chest",
        caloriesBurned: 140,
        sets: [
          { setNumber: 1, reps: 8, weightKg: 80 },
          { setNumber: 2, reps: 8, weightKg: 80 },
        ],
      },
    ],
    totalCalories: 140,
    durationMinutes: 45,
    notes,
    createdAt: Timestamp.fromMillis(1_760_000_000_000),
  };
}

function makeRun(id: string, date: string, distance = 6200): SavedRun {
  const run = parseSavedRun(id, {
    date,
    completedAt: new Date(`${date}T08:00:00`),
    startedAt: new Date(`${date}T07:25:00`),
    distance,
    duration: 1860,
    avgPace: 300,
    activityType: "easy",
    isInvalid: false,
    savedAnyway: false,
  });
  if (!run) throw new Error(`Failed to build run ${id}`);
  return run;
}

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("ConsistencyCalendarCard", () => {
  it("renders nothing when there are no active sessions in the 12-week window", () => {
    const { container } = render(
      <MemoryRouter>
        <ConsistencyCalendarCard
          workouts={[]}
          runs={[]}
          todayKey={TODAY}
          distanceUnit="km"
          liftUnit="kg"
        />
      </MemoryRouter>
    );
    expect(container.firstChild).toBeNull();
  });

  it("renders lift, run, and hybrid tiles and shows the latest active day by default", () => {
    const { container } = render(
      <MemoryRouter>
        <ConsistencyCalendarCard
          workouts={[
            makeWorkout("w1", "2026-10-12", "Upper Push"),
            makeWorkout("w2", "2026-10-14", "Lower Strength"),
          ]}
          runs={[
            makeRun("r1", "2026-10-13", 5000),
            makeRun("r2", "2026-10-14", 6200),
          ]}
          todayKey={TODAY}
          distanceUnit="km"
          liftUnit="kg"
          returnTo="/history"
        />
      </MemoryRouter>
    );

    expect(
      screen.getByRole("heading", { name: "Training calendar", level: 3 })
    ).toBeInTheDocument();
    expect(
      container.querySelector('[data-day="2026-10-12"]')?.getAttribute("data-kind")
    ).toBe("lift");
    expect(
      container.querySelector('[data-day="2026-10-13"]')?.getAttribute("data-kind")
    ).toBe("run");
    expect(
      container.querySelector('[data-day="2026-10-14"]')?.getAttribute("data-kind")
    ).toBe("hybrid");
    expect(
      container.querySelector('[data-day="2026-10-16"]')?.getAttribute("data-kind")
    ).toBe("future");

    const detail = screen.getByTestId("calendar-day-detail");
    expect(detail).toHaveTextContent("Lower Strength");
    expect(detail).toHaveTextContent("Easy run");
    expect(screen.getByText("1 day both")).toBeInTheDocument();
  });

  it("updates the day detail on tap and supports arrow-key navigation without entering future days", () => {
    render(
      <MemoryRouter>
        <ConsistencyCalendarCard
          workouts={[makeWorkout("w1", "2026-10-12", "Upper Push")]}
          runs={[makeRun("r1", "2026-10-13", 5000)]}
          todayKey={TODAY}
          distanceUnit="km"
          liftUnit="kg"
        />
      </MemoryRouter>
    );

    // Default selected is most recent active day (Tue 13 Oct)
    expect(screen.getByTestId("calendar-day-detail")).toHaveTextContent(
      "Easy run"
    );

    // Tap Monday 12 Oct
    const monCell = screen.getByRole("gridcell", { name: /Mon 12 Oct/ });
    fireEvent.click(monCell);
    expect(screen.getByTestId("calendar-day-detail")).toHaveTextContent(
      "Upper Push"
    );
    expect(screen.getByRole("link", { name: /Upper Push/ })).toHaveAttribute(
      "href",
      "/workout/w1"
    );

    // Tap Today (rest day)
    const todayCell = screen.getByRole("gridcell", {
      name: /Today, Thu 15 Oct/,
    });
    fireEvent.click(todayCell);
    expect(screen.getByTestId("calendar-day-detail")).toHaveTextContent(
      "Rest day"
    );

    // ArrowDown from today must not move into future Friday
    fireEvent.keyDown(todayCell, { key: "ArrowDown" });
    expect(todayCell).toHaveAttribute("aria-selected", "true");

    // ArrowUp moves back to Wed 14 Oct
    fireEvent.keyDown(todayCell, { key: "ArrowUp" });
    const wedCell = screen.getByRole("gridcell", { name: /Wed 14 Oct/ });
    expect(wedCell).toHaveAttribute("aria-selected", "true");
  });
});

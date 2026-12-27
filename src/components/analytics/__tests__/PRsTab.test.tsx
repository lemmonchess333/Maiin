import { afterEach, describe, expect, it } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import PRsTab from "../PRsTab";

afterEach(cleanup);

const EMPTY_RUNNING = {
  lifetime: [],
  recent30d: [],
  indoor: [],
  hasAnyIndoor: false,
  hasAnyRecent: false,
};

describe("PRsTab", () => {
  it("renders an unboxed cold-start empty state with one neutral Start a workout button", () => {
    const { container } = render(
      <MemoryRouter>
        <PRsTab
          runningPRs={EMPTY_RUNNING}
          lifetimePRs={[]}
          recentLiftPRs={[]}
          hasAnyLifetimeWorkout={false}
          hasAnyLifetimeRun={false}
        />
      </MemoryRouter>
    );

    expect(screen.getByText("Your bests appear here")).toBeInTheDocument();
    expect(container.querySelector(".bg-card")).toBeNull();
    const links = screen.getAllByRole("link");
    expect(links).toHaveLength(1);
    expect(links[0]).toHaveTextContent("Start a workout");
    expect(links[0]).toHaveAttribute("href", "/program");
  });

  it("names each sport once in the card heading and styles active muscle filter pills with --segment-selected", () => {
    const lifts = [
      // Long enough to be worth searching.
      ...Array.from({ length: 19 }, (_, i) => ({
        name: `Lift ${i + 1}`,
        weight: 20,
        reps: 8,
        date: "2026-07-01",
      })),
      { name: "Bench Press", weight: 80, reps: 8, date: "2026-08-01" },
      {
        name: "Incline Dumbbell Press",
        weight: 30,
        reps: 10,
        date: "2026-08-02",
      },
      { name: "Barbell Row", weight: 70, reps: 8, date: "2026-08-03" },
      { name: "Pull-Up", weight: 0, reps: 10, date: "2026-08-04" },
      { name: "Back Squat", weight: 110, reps: 5, date: "2026-08-05" },
      { name: "Overhead Press", weight: 50, reps: 8, date: "2026-08-06" },
    ];

    render(
      <MemoryRouter>
        <PRsTab
          runningPRs={{
            ...EMPTY_RUNNING,
            lifetime: [
              { label: "Fastest 5K", value: "22:10", date: "2026-08-01" },
            ],
          }}
          lifetimePRs={lifts}
          recentLiftPRs={lifts}
          hasAnyLifetimeWorkout
          hasAnyLifetimeRun
        />
      </MemoryRouter>
    );

    expect(
      screen.getByRole("heading", { name: "Lifting bests" })
    ).toBeInTheDocument();
    // One sport at a time, newest best first.
    expect(screen.queryByRole("heading", { name: "Running bests" })).toBeNull();
    expect(screen.getAllByRole("link")[0]).toHaveTextContent("Overhead Press");

    const chestChip = screen.getByRole("button", { name: "Chest" });
    fireEvent.click(chestChip);
    expect(chestChip).toHaveAttribute("aria-pressed", "true");
    expect(chestChip.className).toContain("bg-segment-selected");
    expect(chestChip.className).toContain("text-segment-selected-foreground");

    fireEvent.click(screen.getByRole("radio", { name: "Running" }));
    expect(
      screen.getByRole("heading", { name: "Running bests" })
    ).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Lifting bests" })).toBeNull();
  });

  it("renders a loading skeleton instead of flashing the cold-start empty state while loading", () => {
    render(
      <MemoryRouter>
        <PRsTab
          runningPRs={EMPTY_RUNNING}
          lifetimePRs={[]}
          recentLiftPRs={[]}
          hasAnyLifetimeWorkout={false}
          hasAnyLifetimeRun={false}
          loading
        />
      </MemoryRouter>
    );

    expect(screen.getByLabelText("Loading bests")).toBeInTheDocument();
    expect(screen.queryByText("Your bests appear here")).toBeNull();
  });

  it("says a sport is loading, not that it has no bests, until its read answers", () => {
    render(
      <MemoryRouter>
        <PRsTab
          runningPRs={EMPTY_RUNNING}
          lifetimePRs={[
            { name: "Bench Press", weight: 80, reps: 8, date: "2026-08-01" },
          ]}
          recentLiftPRs={[]}
          hasAnyLifetimeWorkout
          hasAnyLifetimeRun={false}
          loading
        />
      </MemoryRouter>
    );
    expect(screen.queryByRole("searchbox")).toBeNull();
    fireEvent.click(screen.getByRole("radio", { name: "Running" }));
    expect(screen.getByLabelText("Loading bests")).toBeInTheDocument();
  });

  it("routes run-only athletes to Start a run on Day-1 empty Bests", () => {
    render(
      <MemoryRouter>
        <PRsTab
          runningPRs={EMPTY_RUNNING}
          lifetimePRs={[]}
          recentLiftPRs={[]}
          hasAnyLifetimeWorkout={false}
          hasAnyLifetimeRun={false}
          sportMode="run"
        />
      </MemoryRouter>
    );

    const link = screen.getByRole("link", { name: "Start a run" });
    expect(link).toHaveAttribute("href", "/program?tab=run");
  });
});

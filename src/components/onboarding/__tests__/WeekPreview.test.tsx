/**
 * The onboarding week preview starts the week where the app does.
 *
 * `schedule` arrives in getDay() order (Sunday first); the preview used
 * to render it as-is, so after the Monday flip it read Sun … Sat beside
 * a Home strip reading Mon … Sun. Order follows WEEK_STARTS_ON; the day
 * indices themselves are untouched (the split indexer keys on them).
 */
import { describe, it, expect, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import WeekPreview from "../WeekPreview";
import { WEEK_STARTS_ON } from "@/lib/dateHelpers";
import type { ScheduleDay } from "@/lib/scheduleUtils";
import type {
  ProgramExercise,
  ScheduledRunDay,
} from "@/features/program/programTypes";

afterEach(cleanup);

const schedule: ScheduleDay[] = [
  { day: 0, type: "rest" },
  { day: 1, type: "lift" },
  { day: 2, type: "run" },
  { day: 3, type: "lift" },
  { day: 4, type: "rest" },
  { day: 5, type: "lift" },
  { day: 6, type: "run" },
];

describe("WeekPreview — day order", () => {
  it("renders the days from the app's week start, not from Sunday", () => {
    expect(WEEK_STARTS_ON).toBe(1);
    render(<WeekPreview unit="km" schedule={schedule} />);
    const labels = screen
      .getAllByRole("button", { pressed: false })
      .map((b) => b.textContent?.trim().slice(0, 3));
    expect(labels).toEqual(["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]);
  });

  it("announces only the days a plan edit changes", () => {
    const view = render(<WeekPreview unit="km" schedule={schedule} compact />);
    expect(screen.queryByText(/changed from/)).toBeNull();
    const updated: ScheduleDay[] = schedule.map((entry) =>
      entry.day === 4 ? { ...entry, type: "run" } : entry
    );
    view.rerender(<WeekPreview unit="km" schedule={updated} compact />);
    const note = screen.getByText("Thu changed from rest to run.");
    expect(note.closest('[aria-live="polite"]')).not.toBeNull();
    view.rerender(<WeekPreview unit="km" schedule={schedule} compact />);
    expect(
      screen.getByText("Thu changed from run to rest.")
    ).toBeInTheDocument();
  });

  it("keeps each day's own type — ordering never renumbers", () => {
    render(<WeekPreview unit="km" schedule={schedule} />);
    expect(
      screen.getByRole("button", { name: "Sun: rest" })
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Mon: lift" })
    ).toBeInTheDocument();
  });
});

/* The seven days share the card's width as seven equal cells, at every
   width and text size. jsdom lays nothing out, so this reads the grid's
   own terms; the 320 px large-text capture spec measures the result. */
describe("WeekPreview — the week's grid", () => {
  it("draws seven equal cells, none with a width of its own", () => {
    render(<WeekPreview unit="km" schedule={schedule} />);
    const days = screen.getAllByRole("button", {
      name: /^(Mon|Tue|Wed|Thu|Fri|Sat|Sun): /,
    });
    expect(days).toHaveLength(7);
    const grid = days[0].parentElement!;
    expect(grid).toHaveClass("grid", "grid-cols-7");
    expect(grid.children).toHaveLength(7);
    for (const day of days) {
      expect(day.parentElement).toBe(grid);
      // Each fills its column and may shrink below its content.
      expect(day).toHaveClass("w-full", "min-w-0");
      expect(day.className).not.toMatch(
        /(^|\s)(col-span-|w-\[|min-w-\[|basis-)/
      );
    }
  });

  it("gives each day its first letter for when its three do not fit", () => {
    render(<WeekPreview unit="km" schedule={schedule} />);
    const monday = screen.getByRole("button", { name: "Mon: lift" });
    const [full, initial] = [...monday.querySelectorAll(":scope > span")];
    expect(monday).toHaveClass("@container");
    expect(full).toHaveTextContent("Mon");
    expect(full).toHaveClass("@max-[2.75em]:hidden");
    expect(initial).toHaveTextContent(/^M$/);
    expect(initial).toHaveClass("hidden", "@max-[2.75em]:inline");
  });
});

/* §14az: the draft's days are capsules in their session's colour. */
describe("WeekPreview — the draft's days", () => {
  const day = (name: string) => screen.getByRole("button", { name });

  it("fills a training day with its sport's colour, and leaves rest quiet", () => {
    render(<WeekPreview unit="km" schedule={schedule} draft />);
    expect(day("Mon: lift")).toHaveClass("bg-lifting-fill", "text-white");
    expect(day("Tue: run")).toHaveClass("bg-running-fill", "text-white");
    expect(day("Thu: rest")).toHaveClass("bg-muted", "text-muted-foreground");
  });

  it("splits a day with both between the two", () => {
    render(
      <WeekPreview unit="km" schedule={[{ day: 1, type: "both" }]} draft />
    );
    const both = day("Mon: lift and run");
    expect(both.className).toContain("--lifting-fill");
    expect(both.className).toContain("--running-fill");
    expect(both.querySelectorAll("svg")).toHaveLength(2);
  });

  it("rings the day that is open, over its colour and not in place of it", () => {
    render(<WeekPreview unit="km" schedule={schedule} draft />);
    fireEvent.click(day("Tue: run"));
    expect(day("Tue: run")).toHaveAttribute("aria-pressed", "true");
    expect(day("Tue: run")).toHaveClass("ring-2", "bg-running-fill");
  });
});

describe("WeekPreview — a session's lifts", () => {
  it("shows a climbing lift's range and a fixed lift's target (Lift4 (3))", () => {
    const lift = (o: Partial<ProgramExercise>) =>
      ({ sets: 3, weight: 0, ...o }) as ProgramExercise;
    render(
      <WeekPreview
        unit="km"
        schedule={schedule}
        workouts={[
          {
            dayName: "Full body",
            dayType: "full_body",
            completed: false,
            exercises: [
              lift({
                name: "Bench Press",
                exerciseId: "bench-press",
                reps: 8,
                baseReps: 8,
                repRangeMax: 12,
                progressionType: "double",
              }),
              lift({
                name: "Squat",
                exerciseId: "squat",
                reps: 5,
                baseReps: 5,
                progressionType: "linear",
              }),
            ],
          },
        ]}
      />
    );
    const monday = screen.getByRole("button", { name: "Mon: lift" });
    expect(monday).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByText("Bench Press").parentElement).toHaveTextContent(
      "3 × 8–12 reps"
    );
    expect(screen.getByText("Squat").parentElement).toHaveTextContent(
      "3 × 5 reps"
    );
  });
});

/* Run21 (5): a run states its time; a long run its distance (its name
   says it), and its minutes only at a confirmed pace. "Long 15K · 80 min"
   assumed 5:20 /km. */
describe("WeekPreview — a run's minutes", () => {
  const runOn = (templateId: string) =>
    ({
      id: `runday_${templateId}`,
      dayIndex: 6,
      // A Saturday: the preview finds the run by its date's weekday.
      date: "2026-10-10",
      weekKey: "2026-10-05",
      templateId,
      type: "long",
      completed: false,
      status: "planned",
    }) as ScheduledRunDay;
  const open = (
    templateId: string,
    easyPaceSPerKm?: number | null,
    unit: "km" | "mi" = "km"
  ) => {
    const view = render(
      <WeekPreview
        unit={unit}
        schedule={schedule}
        runDays={[runOn(templateId)]}
        easyPaceSPerKm={easyPaceSPerKm}
      />
    );
    expect(screen.getByRole("button", { name: "Sat: run" })).toHaveAttribute(
      "aria-pressed",
      "true"
    );
    return view;
  };
  // Numerals sit in their own spans; read the heading whole.
  const heading = () =>
    screen.getByRole("heading", { level: 3 }).textContent ?? "";

  it("names a long run without minutes that aren't the runner's", () => {
    open("long_15k");
    expect(heading()).toBe("Long 15K");
  });

  it("gives a long run its minutes at a confirmed pace", () => {
    open("long_15k", 400);
    expect(heading()).toBe("Long 15K · about 100 min");
  });

  it("names a long run in miles for someone who reads them", () => {
    open("long_15k", 400, "mi");
    expect(heading()).toBe("Long 9.3 mi · about 100 min");
  });

  it("states a timed run's time", () => {
    open("easy_40");
    expect(heading()).toBe("Easy 40 · 40 min");
  });
});

/* FV3: the week names its lifts in order, and a day's lifts show their
   pictures. */
describe("WeekPreview — what the week holds (FV3)", () => {
  const day = (dayName: string, exerciseId = "squat") => ({
    dayName,
    dayType: "full_body" as const,
    completed: false,
    exercises: [
      { name: "Squat", exerciseId, sets: 3, weight: 0, reps: 5 },
    ] as ProgramExercise[],
  });

  it("names the lifts in the order they come, as Train names them", () => {
    render(
      <WeekPreview
        unit="km"
        schedule={schedule}
        workouts={[
          day("Full Body — Squat Focus"),
          day("Full Body — Deadlift Focus"),
          day("Full Body — Posterior Focus"),
        ]}
        draft
      />
    );
    expect(
      screen.getByRole("region", { name: "Draft week" })
    ).toHaveTextContent("Full Body A, Full Body B, Full Body C");
  });

  it("names no lifts for a week without any", () => {
    render(
      <WeekPreview
        unit="km"
        schedule={schedule.map((d) => ({ ...d, type: "rest" as const }))}
        draft
      />
    );
    expect(
      screen.getByRole("region", { name: "Draft week" })
    ).not.toHaveTextContent(/Full Body/);
  });

  it("shows each lift's picture beside it in a day's detail", () => {
    const { container } = render(
      <WeekPreview
        unit="km"
        schedule={schedule}
        workouts={[day("Full body")]}
      />
    );
    expect(screen.getByRole("button", { name: "Mon: lift" })).toHaveAttribute(
      "aria-pressed",
      "true"
    );
    expect(container.querySelectorAll("[data-thumb]")).toHaveLength(1);
    // Tapping a different day switches detail; tapping the open day collapses it.
    fireEvent.click(screen.getByRole("button", { name: "Tue: run" }));
    expect(screen.getByRole("button", { name: "Tue: run" })).toHaveAttribute(
      "aria-pressed",
      "true"
    );
  });
});

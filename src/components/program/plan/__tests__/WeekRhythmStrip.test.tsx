import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import WeekRhythmStrip from "../WeekRhythmStrip";
import { buildWeekRhythm } from "@/lib/hybridTrainingPath";
import type { ScheduledRunDay } from "@/features/program/programTypes";
import type { WorkspaceDay } from "@/lib/trainingPlanWorkspace";

vi.mock("@/lib/haptic", () => ({
  haptic: vi.fn(),
}));

const sampleDays: WorkspaceDay[] = [
  {
    dateKey: "2026-07-13",
    dayIndex: 1,
    isToday: false,
    beforeStart: false,
    plannedLift: true,
    isEmpty: false,
    activities: [
      {
        id: "l1",
        kind: "lift",
        title: "Lower Squat",
        meta: "Completed",
        href: "/workout/l1",
        completed: true,
        canMove: false,
      },
    ],
  },
  {
    dateKey: "2026-07-14",
    dayIndex: 2,
    isToday: true,
    beforeStart: false,
    plannedLift: true,
    isEmpty: false,
    activities: [
      {
        id: "r1",
        kind: "run",
        title: "Tempo 10 km",
        meta: "Planned",
        href: "/program?tab=run",
        completed: false,
        canMove: true,
        runDay: {
          id: "r1",
          dayIndex: 2,
          type: "tempo",
          completed: false,
        } as ScheduledRunDay,
      },
      {
        id: "l2",
        kind: "lift",
        title: "Upper Pull",
        meta: "Planned",
        href: "/program?tab=lift",
        completed: false,
        canMove: false,
      },
    ],
  },
  {
    dateKey: "2026-07-15",
    dayIndex: 3,
    isToday: false,
    beforeStart: false,
    plannedLift: false,
    isEmpty: true,
    activities: [],
  },
];

describe("WeekRhythmStrip", () => {
  it("renders sport capsules, spacing insight, and calls onSelectDay on tap", () => {
    const onSelectDay = vi.fn();
    const model = buildWeekRhythm(sampleDays);
    const { container } = render(
      <WeekRhythmStrip
        model={model}
        focusedDateKey="2026-07-14"
        onSelectDay={onSelectDay}
      />
    );

    expect(screen.getByTestId("week-rhythm-strip")).toBeInTheDocument();
    expect(screen.getByTestId("week-spacing-insight")).toBeInTheDocument();
    expect(
      container.querySelectorAll('[data-rhythm-sport="lift"]')
    ).toHaveLength(2);
    expect(
      container.querySelectorAll('[data-rhythm-sport="run"]')
    ).toHaveLength(1);

    const buttons = screen.getAllByRole("button");
    expect(buttons).toHaveLength(3);
    expect(buttons[1]).toHaveAttribute("aria-pressed", "true");

    fireEvent.click(buttons[0]);
    expect(onSelectDay).toHaveBeenCalledWith("2026-07-13");
  });

  /* It scrolled sideways under 332 px: a 320 px phone cut Saturday in half
     and hid Sunday, with nothing to say it was there. jsdom has no layout,
     so this holds the two things that made it; the large-text spec measures
     the page at 320. */
  it("shares its width between the days and never scrolls to show one", () => {
    render(
      <WeekRhythmStrip
        model={buildWeekRhythm(sampleDays)}
        focusedDateKey={null}
        onSelectDay={vi.fn()}
      />
    );
    const row = screen.getByRole("group", { name: "This week’s rhythm" });
    expect(row.className).not.toMatch(/min-w-/);
    expect(row.closest('[class*="overflow-x"]')).toBeNull();
    for (const day of screen.getAllByRole("button")) {
      expect(day).toHaveClass("min-w-0");
      expect(day.className).not.toMatch(/min-w-\[\d/);
      expect(day).toHaveAccessibleName(/^(Mon|Tue|Wed) 1\d/);
    }
  });

  it("hides sport capsules and insight while held during initial load", () => {
    const model = buildWeekRhythm(sampleDays);
    const { container } = render(
      <WeekRhythmStrip
        model={model}
        focusedDateKey={null}
        onSelectDay={vi.fn()}
        held
      />
    );

    expect(screen.getAllByRole("button")).toHaveLength(3);
    expect(container.querySelectorAll("[data-rhythm-sport]")).toHaveLength(0);
    expect(screen.queryByTestId("week-spacing-insight")).toBeNull();
  });
});

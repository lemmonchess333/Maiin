// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import type {
  LayoutDay,
  LayoutLift,
  LayoutRun,
  WeekLayout,
} from "@/lib/layOutWeek";

vi.mock("@/lib/haptic", () => ({ haptic: vi.fn() }));

import UnifiedTrainWeekStrip from "../UnifiedTrainWeekStrip";

afterEach(cleanup);

function makeLift(overrides: Partial<LayoutLift> = {}): LayoutLift {
  return {
    sport: "lift",
    plan: true,
    index: 0,
    workout: { dayName: "Upper A" } as LayoutLift["workout"],
    group: "day",
    date: "2026-09-07",
    state: "done",
    savedId: null,
    plannedOn: "2026-09-07",
    movedFrom: null,
    isNext: false,
    ...overrides,
  };
}

function makeRun(overrides: Partial<LayoutRun> = {}): LayoutRun {
  return {
    sport: "run",
    plan: true,
    runDay: {
      id: "r1",
      dayIndex: 1,
      date: "2026-09-08",
      templateId: "easy_30",
      type: "easy",
      status: "completed_exact",
      completed: true,
    },
    group: "day",
    date: "2026-09-08",
    state: "done",
    savedRunId: null,
    doneOn: null,
    movedFrom: null,
    counts: true,
    ...overrides,
  };
}

function makeDay(date: string, overrides: Partial<LayoutDay> = {}): LayoutDay {
  return {
    date,
    isToday: false,
    isPast: false,
    beforeStart: false,
    liftDay: false,
    raceRest: false,
    restsForRace: false,
    sessions: [],
    slidOut: [],
    skippedHere: [],
    rest: null,
    lanes: { lift: "none", run: "none" },
    clash: false,
    ...overrides,
  };
}

function sampleWeek(overrides: Partial<WeekLayout> = {}): WeekLayout {
  const days: LayoutDay[] = [
    makeDay("2026-09-07", {
      isPast: true,
      liftDay: true,
      lanes: { lift: "done", run: "none" },
      sessions: [
        makeLift({
          index: 0,
          date: "2026-09-07",
          state: "done",
          plannedOn: "2026-09-07",
          workout: { dayName: "Upper A" } as LayoutLift["workout"],
        }),
      ],
    }),
    makeDay("2026-09-08", {
      isPast: true,
      lanes: { lift: "none", run: "done" },
      sessions: [makeRun({ date: "2026-09-08", state: "done" })],
    }),
    makeDay("2026-09-09", {
      isToday: true,
      liftDay: true,
      lanes: { lift: "planned", run: "planned" },
      clash: true,
      sessions: [
        makeLift({
          index: 1,
          date: "2026-09-09",
          state: "today",
          plannedOn: "2026-09-09",
          isNext: true,
          workout: { dayName: "Lower A" } as LayoutLift["workout"],
        }),
        makeRun({
          date: "2026-09-09",
          state: "today",
          runDay: {
            id: "r2",
            dayIndex: 2,
            date: "2026-09-09",
            templateId: "tempo_30",
            type: "tempo",
            status: "planned",
            completed: false,
          },
        }),
      ],
    }),
    makeDay("2026-09-10", { rest: "rest" }),
    makeDay("2026-09-11", {
      lanes: { lift: "none", run: "planned" },
      sessions: [
        makeRun({
          date: "2026-09-11",
          state: "planned",
          runDay: {
            id: "r3",
            dayIndex: 4,
            date: "2026-09-11",
            templateId: "easy_30",
            type: "easy",
            status: "planned",
            completed: false,
          },
        }),
      ],
    }),
    makeDay("2026-09-12", { rest: "rest" }),
    makeDay("2026-09-13", { rest: "rest" }),
  ];

  return {
    weekKey: "2026-09-07",
    days,
    entries: days.flatMap((d) => d.sessions),
    stillToDo: [],
    skipped: [],
    raceRest: [],
    doneOffWeek: [],
    freeLiftDays: ["2026-09-09"],
    next: null,
    nextSession: null,
    kind: { lifts: true, runs: true },
    runFirst: false,
    liftsDone: false,
    ...overrides,
  } as WeekLayout;
}

describe("UnifiedTrainWeekStrip", () => {
  it("renders M–S columns with done days filled in their sport, dots for what is to do, and a single selected circle", () => {
    const onSelectDate = vi.fn();
    render(
      <UnifiedTrainWeekStrip
        week={sampleWeek()}
        selectedDate="2026-09-11"
        onSelectDate={onSelectDate}
        liftDayNames={["Upper A", "Lower A"]}
        runLabelForDay={(d) => (d.lanes.run !== "none" ? "Easy 30" : null)}
      />
    );

    const list = screen.getByRole("tablist", { name: "Training week" });
    const tabs = screen.getAllByRole("tab");
    expect(tabs).toHaveLength(7);

    // Weekday headers M T W T F S S
    const letters = [...list.querySelectorAll(":scope > div")].map(
      (col) => col.firstElementChild?.textContent
    );
    expect(letters).toEqual(["M", "T", "W", "T", "F", "S", "S"]);

    // Only Friday (index 4) has the solid selected pill; Today (Wednesday, index 2)
    // keeps its subtle outline + aria-current="date" without a second solid pill.
    expect(tabs[4]).toHaveAttribute("aria-selected", "true");
    expect(tabs[2]).toHaveAttribute("aria-selected", "false");
    expect(tabs[2]).toHaveAttribute("aria-current", "date");

    // A day done is a circle filled in its sport, which says it without a
    // dot: Mon a lift, Tue a run.
    const done = (i: number) => tabs[i].querySelector("[data-day-done]");
    expect(done(0)).toHaveClass("bg-lifting-fill", "text-white");
    expect(done(1)).toHaveClass("bg-running-fill", "text-white");
    for (const i of [0, 1])
      expect(tabs[i].querySelector("[data-sport-dot]")).toBeNull();
    // A day still to do keeps its number and its dots: Wed both, Thu none.
    expect(done(2)).toBeNull();
    expect(tabs[2].querySelector('[data-sport-dot="lift"]')).not.toBeNull();
    expect(tabs[2].querySelector('[data-sport-dot="run"]')).not.toBeNull();
    expect(tabs[3].querySelector("[data-sport-dot]")).toBeNull();

    // Each day in full: weekday and date, its sessions, what is done.
    expect(tabs.slice(0, 5).map((t) => t.getAttribute("aria-label"))).toEqual([
      "Monday 7 September, Upper A, completed lift",
      "Tuesday 8 September, Easy 30, completed run",
      "Wednesday 9 September, Lower A, Easy 30, today",
      "Thursday 10 September, rest day",
      "Friday 11 September, Easy 30",
    ]);

    fireEvent.click(tabs[2]);
    expect(onSelectDate).toHaveBeenCalledWith("2026-09-09");
  });

  it("uses Run week tablist name for run-only plans and supports arrow keyboard navigation", () => {
    const onSelectDate = vi.fn();
    render(
      <UnifiedTrainWeekStrip
        week={sampleWeek({ kind: { lifts: false, runs: true } })}
        selectedDate="2026-09-09"
        onSelectDate={onSelectDate}
        liftDayNames={[]}
      />
    );

    expect(
      screen.getByRole("tablist", { name: "Run week" })
    ).toBeInTheDocument();

    const tabs = screen.getAllByRole("tab");
    fireEvent.keyDown(tabs[2], { key: "ArrowRight" });
    expect(onSelectDate).toHaveBeenCalledWith("2026-09-10");

    fireEvent.keyDown(tabs[0], { key: "ArrowLeft" });
    expect(onSelectDate).toHaveBeenCalledWith("2026-09-13");

    fireEvent.keyDown(tabs[2], { key: "Home" });
    expect(onSelectDate).toHaveBeenCalledWith("2026-09-07");

    fireEvent.keyDown(tabs[2], { key: "End" });
    expect(onSelectDate).toHaveBeenCalledWith("2026-09-13");
  });

  it("renders overflow stillToDo lift pills and clears calendar selection when one is active", () => {
    const onSelectStillToDo = vi.fn();
    const overflowLift = makeLift({
      index: 2,
      group: "still-to-do",
      date: null,
      state: "still-to-do",
      plannedOn: null,
      workout: { dayName: "Push B" } as LayoutLift["workout"],
    });

    render(
      <UnifiedTrainWeekStrip
        week={sampleWeek({ stillToDo: [overflowLift] })}
        selectedDate="2026-09-09"
        selectedStillToDoIndex={2}
        onSelectDate={() => {}}
        onSelectStillToDo={onSelectStillToDo}
        liftDayNames={["Upper A", "Lower A", "Push B"]}
      />
    );

    // No calendar tab is aria-selected while an overflow lift pill is active.
    for (const tab of screen.getAllByRole("tab")) {
      expect(tab).toHaveAttribute("aria-selected", "false");
    }

    const pill = screen.getByRole("button", { name: "Push B" });
    fireEvent.click(pill);
    expect(onSelectStillToDo).toHaveBeenCalledWith(2);
  });
});

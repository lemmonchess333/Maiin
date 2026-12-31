import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  buildExpressSession,
  estimateSessionSeconds,
  sessionLengthChoices,
} from "@/features/program/expressSession";
import { buildTimeBudgetSession } from "@/features/program/liftTimeBudget";
import type {
  ProgramExercise,
  WorkoutDay,
} from "@/features/program/programTypes";
import SessionLengthPreview from "../SessionLengthPreview";

afterEach(cleanup);

const rest = { fixedRest: 60 };

function lift(name: string, isAccessory = false): ProgramExercise {
  return {
    name,
    exerciseId: name,
    instanceId: name,
    isAccessory,
    sets: 4,
    reps: 8,
    weight: 0,
    movementCategory: "horizontal_push",
    progressionType: "double",
    lastSuccessfulWeight: 0,
    lastAttemptedWeight: 0,
    consecutiveFailures: 0,
    plateauCount: 0,
    performanceHistory: [],
    lastPerformance: null,
  };
}

function push(): WorkoutDay {
  return {
    dayName: "Push",
    dayType: "push",
    completed: false,
    exercises: [
      lift("Press"),
      lift("Push up"),
      lift("Fly", true),
      lift("Raise", true),
      lift("Extension", true),
    ],
  };
}

describe("Preview a shorter lift", () => {
  it("keeps only shorter plans and labels the real minutes, including rests and setup", () => {
    // Four sets of each, 45 seconds of work, 60 of rest, 90 seconds setup per lift.
    // The 45-minute plan takes 39, 4 less than the full 43, so it is left out.
    expect(
      buildExpressSession(push(), "express45", rest).estimatedMinutes
    ).toBe(39);
    const options = sessionLengthChoices(push(), rest, null);
    expect(options.map((p) => [p.variant, p.estimatedMinutes])).toEqual([
      ["full", 43],
      ["express30", 26],
      ["express20", 17],
    ]);
    expect(options.at(-1)?.exercises.map((e) => e.name)).toEqual([
      "Press",
      "Push up",
    ]);
  });

  it("leaves the card out when the shorter plans save only a few minutes", () => {
    // A two-day lifter's full-body day: every lift a main one, so the trim
    // can only take single sets off it.
    const day = push();
    day.exercises = ["Squat", "Press", "Row", "Hinge"].map((name) =>
      lift(name)
    );
    const full = buildExpressSession(day, "full", rest).estimatedMinutes;
    const shorter = buildExpressSession(day, "express30", rest);
    expect(full - shorter.estimatedMinutes).toBe(5);
    expect(sessionLengthChoices(day, rest, null)).toHaveLength(1);
    const { container } = render(
      <SessionLengthPreview
        day={day}
        rest={rest}
        usual={null}
        onStart={vi.fn()}
      />
    );
    expect(container).toBeEmptyDOMElement();
  });

  it("does not advertise a 20-minute session that is 12 seconds too long, even when rounded to 20", () => {
    const day = push();
    day.exercises = [{ ...lift("Press"), sets: 6 }, lift("Fly", true)];
    const longerRest = { fixedRest: 142 };
    const trim = buildExpressSession(day, "express20", longerRest);
    expect(estimateSessionSeconds(trim.exercises, longerRest)).toBe(1212);
    expect(trim.estimatedMinutes).toBe(20);
    const { container } = render(
      <SessionLengthPreview
        day={day}
        rest={longerRest}
        usual={null}
        onStart={vi.fn()}
      />
    );
    expect(container).toBeEmptyDOMElement();
  });

  it("excludes a trim that loses the second half of a superset", () => {
    const day = push();
    // A sixth lift, so the 45-minute plan drops it and saves 12 minutes.
    day.exercises.push(lift("Curl", true));
    day.exercises[2].supersetWith = day.exercises[3].instanceId;
    const variants = sessionLengthChoices(day, rest, null).map(
      (p) => p.variant
    );
    expect(variants).toContain("express45");
    expect(variants).not.toContain("express30");
  });

  it("uses the saved time budget as Usual and never upsells a longer session", () => {
    const day = push();
    const usual = buildTimeBudgetSession(day, 30, rest);
    const choices = sessionLengthChoices(day, rest, usual);
    expect(choices[0]).toBe(usual);
    expect(
      choices.slice(1).every((p) => p.estimatedMinutes < usual.estimatedMinutes)
    ).toBe(true);
    render(
      <SessionLengthPreview
        day={day}
        rest={rest}
        usual={usual}
        onStart={vi.fn()}
      />
    );
    expect(screen.getByRole("radio", { name: "Usual" })).toBeChecked();
    // A saved shorter session still needs its differences on first open.
    expect(screen.getByRole("list")).toBeVisible();
    expect(
      screen.queryByRole("radio", { name: "Full" })
    ).not.toBeInTheDocument();
  });

  it("previews skipped slots without mutating the day or starting until confirmed", () => {
    const day = push();
    // Repeated exercise IDs in separate slots must not share their surviving sets.
    day.exercises[4].exerciseId = day.exercises[0].exerciseId;
    const original = structuredClone(day);
    const start = vi.fn();
    render(
      <SessionLengthPreview
        day={day}
        rest={rest}
        usual={null}
        onStart={start}
      />
    );
    const full = screen.getByRole("radio", { name: "Full" });
    expect(full).toBeChecked();
    expect(screen.queryByRole("list")).toBeNull();
    const originalRows = screen.getAllByRole("listitem", { hidden: true });
    expect(originalRows).toHaveLength(day.exercises.length);
    expect(originalRows[0]).not.toBeVisible();
    expect(within(originalRows[4]).getByText("4 sets")).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent(
      "About 43 min · 20 working sets"
    );
    fireEvent.click(screen.getByRole("radio", { name: "17 min" }));
    expect(screen.getByRole("status")).toHaveTextContent(
      "About 17 min · 8 working sets"
    );
    const rows = screen.getAllByRole("listitem");
    expect(rows[4]).toBe(originalRows[4]);
    expect(rows[0]).toBeVisible();
    expect(within(rows[0]).getByText("4 sets")).toBeInTheDocument();
    expect(within(rows[4]).getByText("Skipped")).toBeInTheDocument();
    fireEvent.click(full);
    expect(screen.queryByRole("list")).toBeNull();
    expect(screen.queryByText("Use 17 min today")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("radio", { name: "17 min" }));
    expect(start).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Use 17 min today" }));
    expect(start).toHaveBeenCalledExactlyOnceWith("express20");
    expect(day).toEqual(original);
  });
});

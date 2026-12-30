/**
 * Pre-session chooser contract (PROGRAM-FLEX-01 + PROGRAM-ADAPT-01):
 * Full is always the primary choice; "Easier today" is ALWAYS offered;
 * its "Recommended — {reason}" sublabel appears only when the caller's
 * pure recommendation says so (one factual reason, no percentages);
 * and each option fires onStart with its variant.
 */
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import ExpressSessionSheet from "../ExpressSessionSheet";
import SessionLengthPreview from "../SessionLengthPreview";
import { generateProgram } from "@/features/program/programEngine";
import {
  buildExpressSession,
  sessionLengthChoices,
} from "@/features/program/expressSession";
// The E2E journeys pick the full session by this (src/test/journeyScreens.ts).
import { WORKOUT } from "@/test/journeyScreens";
import type {
  ProgramExercise,
  WorkoutDay,
} from "@/features/program/programTypes";

afterEach(() => cleanup());

let uid = 0;
function ex(
  name: string,
  sets: number,
  isAccessory?: boolean
): ProgramExercise {
  return {
    name,
    exerciseId: `${name.toLowerCase().replace(/\s+/g, "-")}-${uid++}`,
    movementCategory: "horizontal_push",
    sets,
    reps: 8,
    weight: 60,
    progressionType: "double",
    lastSuccessfulWeight: 60,
    lastAttemptedWeight: 60,
    consecutiveFailures: 0,
    plateauCount: 0,
    performanceHistory: [],
    lastPerformance: null,
    ...(isAccessory === undefined ? {} : { isAccessory }),
  } as ProgramExercise;
}

/** Short day (~20 min): no express budget would change it. */
function shortDay(): WorkoutDay {
  return {
    dayName: "Push",
    dayType: "push",
    exercises: [ex("Bench Press", 4, false), ex("Lateral Raise", 4, true)],
    completed: false,
  };
}

function setup(
  overrides: Partial<React.ComponentProps<typeof ExpressSessionSheet>> = {}
) {
  const onStart = vi.fn();
  render(
    <ExpressSessionSheet
      open
      day={shortDay()}
      onClose={vi.fn()}
      onStart={onStart}
      {...overrides}
    />
  );
  return { onStart };
}

describe("ExpressSessionSheet", () => {
  it("always offers Easier today, even when no express budget applies", () => {
    const { onStart } = setup();
    expect(
      screen.getByRole("button", { name: WORKOUT.fullSession })
    ).toBeInTheDocument();
    const easier = screen.getByRole("button", { name: /easier today/i });
    expect(easier).toHaveTextContent(/one set less per lift, lighter loads/i);
    fireEvent.click(easier);
    expect(onStart).toHaveBeenCalledWith("easier_today");
  });

  it("full stays the primary choice and fires its own variant", () => {
    const { onStart } = setup();
    fireEvent.click(screen.getByRole("button", { name: /full session/i }));
    expect(onStart).toHaveBeenCalledWith("full");
  });

  it("shows the Recommended sublabel ONLY when the caller's signal says so", () => {
    setup({
      easierRecommendation: {
        recommended: true,
        reason: "hard run yesterday, and this session loads the same legs",
      },
    });
    expect(
      screen.getByText(/Recommended: hard run yesterday/i)
    ).toBeInTheDocument();

    cleanup();
    setup({ easierRecommendation: { recommended: false, reason: null } });
    expect(screen.queryByText(/Recommended/i)).toBeNull();

    cleanup();
    setup(); // no recommendation prop at all
    expect(screen.queryByText(/Recommended/i)).toBeNull();
  });

  /** What the sheet's shorter versions say, top to bottom. */
  const shorterRows = () =>
    screen
      .getAllByRole("button")
      .map((button) => button.textContent ?? "")
      .filter((text) => /^~?\d+ min/.test(text));

  it("gives each shorter version the minutes it takes, not the budget it was cut to", () => {
    // Cut to the 30-minute budget, this day still takes 42.
    const day: WorkoutDay = {
      ...shortDay(),
      exercises: [
        ex("Bench Press", 4, false),
        ex("Overhead Press", 4, false),
        ex("Incline Press", 3, true),
        ex("Lateral Raise", 3, true),
        ex("Pushdown", 3, true),
      ],
    };
    const plan = buildExpressSession(day, "express30");
    expect(plan.estimatedMinutes).toBe(42);
    const { onStart } = setup({ day });
    expect(shorterRows()).toEqual([
      `~${plan.estimatedMinutes} min · 2 accessories trimmed`,
    ]);
    fireEvent.click(
      screen.getByRole("button", {
        name: new RegExp(`^~${plan.estimatedMinutes} min`),
      })
    );
    expect(onStart).toHaveBeenCalledWith("express30");
  });

  it("offers the lengths the session's own card offers, day for day", () => {
    let days = 0;
    let withNone = 0;
    for (const perWeek of [2, 4, 6]) {
      for (const goal of ["hypertrophy", "strength"] as const) {
        for (const day of generateProgram(perWeek, undefined, goal).workouts) {
          for (const rest of [{}, { fixedRest: 60 }]) {
            setup({ day, rest });
            const sheet = shorterRows().map((text) => parseInt(text.slice(1)));
            cleanup();
            render(
              <SessionLengthPreview
                day={day}
                rest={rest}
                usual={null}
                onStart={vi.fn()}
              />
            );
            const card = screen
              .queryAllByRole("radio")
              .map((option) => option.textContent ?? "")
              .filter((text) => text !== "Full")
              .map((text) => parseInt(text));
            cleanup();
            expect(sheet).toEqual(card);
            days++;
            if (!sheet.length) withNone++;
          }
        }
      }
    }
    // Some days have a shorter version and some have none worth choosing.
    expect(withNone).toBeGreaterThan(0);
    expect(withNone).toBeLessThan(days);
  });

  it("leads a lighter block with the shorter version there is, when the 30 minute cut is not one", () => {
    // The 30 minute cut would split the pair, so only the 45 is offered.
    const slot = (name: string, isAccessory: boolean) => ({
      ...ex(name, 4, isAccessory),
      instanceId: name,
    });
    const day: WorkoutDay = {
      ...shortDay(),
      exercises: [
        slot("Bench Press", false),
        slot("Overhead Press", false),
        { ...slot("Fly", true), supersetWith: "Lateral Raise" },
        slot("Lateral Raise", true),
        slot("Pushdown", true),
        slot("Curl", true),
      ],
    };
    const rest = { fixedRest: 60 };
    expect(
      sessionLengthChoices(day, rest, null).map((plan) => plan.variant)
    ).toEqual(["full", "express45"]);
    setup({ day, rest, blockPrefersShorter: true });
    expect(screen.getByRole("button", { name: /^~\d+ min/ })).toHaveTextContent(
      "Your block is running lighter sessions."
    );
  });
});

/**
 * Train's card for a day with nothing of the plan on it: a rest day, or
 * what the person did anyway. The week above ticks a day with a saved
 * session, so the card under the tick never calls it a rest day.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import type { LayoutDay, LayoutSession } from "@/lib/layOutWeek";
import type { SavedRunDoc } from "@/lib/runClaims";
import type { Workout } from "@/lib/savedWorkouts";
import OpenDayCard from "../OpenDayCard";

let unit: "km" | "mi" = "km";
vi.mock("@/hooks/useDistanceUnit", () => ({ useDistanceUnit: () => unit }));

afterEach(() => {
  cleanup();
  unit = "km";
});

const DAY = "2026-12-24";
const lift = (savedId: string, over: Partial<LayoutSession> = {}) =>
  ({
    sport: "lift",
    plan: false,
    state: "done",
    savedId,
    ...over,
  }) as LayoutSession;
const run = (savedRunId: string, over: Partial<LayoutSession> = {}) =>
  ({
    sport: "run",
    plan: false,
    state: "done",
    savedRunId,
    ...over,
  }) as LayoutSession;
const workouts = [
  {
    id: "w1",
    notes: "Pull — Lat Focus",
    durationMinutes: 48,
    exercises: [],
  },
  { id: "w2", notes: "Beach day", durationMinutes: 0, exercises: [] },
] as unknown as Workout[];
const runs = [
  { id: "r1", distance: 5000, duration: 1800 },
  { id: "r2", distance: 8046.7, duration: 2700 },
  { id: "r3", distance: 0, duration: 1200 },
] as SavedRunDoc[];

function open(
  sessions: LayoutSession[] = [],
  over: Partial<React.ComponentProps<typeof OpenDayCard>> = {},
  rest: LayoutDay["rest"] = "rest"
) {
  return render(
    <MemoryRouter initialEntries={["/program"]}>
      <Routes>
        <Route
          path="/program"
          element={
            <OpenDayCard
              day={{ date: DAY, sessions, rest } as LayoutDay}
              workouts={workouts}
              runs={runs}
              onQuickStart={vi.fn()}
              {...over}
            />
          }
        />
        <Route path="/run/:id" element={<p>The run</p>} />
        <Route path="/workout/:id" element={<p>The workout</p>} />
      </Routes>
    </MemoryRouter>
  );
}
const read = (el: Element) =>
  (el.textContent ?? "").replace(/\s+/g, " ").trim();
const photo = () => document.querySelector("img")?.getAttribute("src");

describe("a day the person trained anyway", () => {
  it("says the run, over a run's photograph, and opens it", () => {
    open([run("r1")]);
    expect(read(screen.getByRole("region", { name: "Done: 5 km run" }))).toBe(
      "Done · 30 min5 km runView this run"
    );
    expect(photo()).toMatch(/home-run-/);
    expect(screen.queryByText("Rest day")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "View this run" }));
    expect(screen.getByText("The run")).toBeInTheDocument();
  });

  it("reads a run in the person's own unit", () => {
    unit = "mi";
    open([run("r2")]);
    expect(screen.getByRole("heading")).toHaveTextContent("5 mi run");
  });

  it("calls a run saved with no distance a run", () => {
    open([run("r3")]);
    expect(screen.getByRole("heading")).toHaveTextContent(/^Run$/);
  });

  it("says the lift by its name, over its own kind of photograph, and opens it", () => {
    open([lift("w1")]);
    expect(screen.getByRole("heading")).toHaveTextContent(/^Pull/);
    expect(photo()).toMatch(/home-pull-/);
    fireEvent.click(screen.getByRole("button", { name: "View this workout" }));
    expect(screen.getByText("The workout")).toBeInTheDocument();
  });

  it("leaves out a length nobody recorded, and names a second session", () => {
    open([lift("w2"), run("r1")]);
    expect(read(screen.getByRole("region", { name: "Done: Beach day" }))).toBe(
      "DoneBeach dayAlso done: 5 km runView this workout"
    );
  });
});

describe("a rest day", () => {
  it("names the day, over a rest photograph, with the next lift and Quick start", () => {
    const onOpen = vi.fn();
    const onQuickStart = vi.fn();
    open([], { nextLift: { name: "Push A", onOpen }, onQuickStart });
    expect(
      screen.getByRole("region", { name: "Thu 24 Dec: Rest day" })
    ).toHaveTextContent("Recovery is part of the plan.");
    expect(photo()).toMatch(/home-rest-/);
    fireEvent.click(screen.getByRole("button", { name: "Next lift (Push A)" }));
    expect(onOpen).toHaveBeenCalledOnce();
    fireEvent.click(screen.getByRole("button", { name: "Quick start" }));
    expect(onQuickStart).toHaveBeenCalledOnce();
  });

  it("offers no next lift once the week has none", () => {
    open();
    expect(screen.queryByRole("button", { name: /Next lift/ })).toBeNull();
  });

  it("says why before a race", () => {
    open([], {}, "race");
    expect(
      screen.getByRole("heading", { name: "Rest before your race" })
    ).toBeInTheDocument();
  });

  it("stays a rest day while a saved session is still being read", () => {
    open([run("not-read-yet")]);
    expect(
      screen.getByRole("heading", { name: "Rest day" })
    ).toBeInTheDocument();
  });
});

/**
 * The week on a lift's finish screen (owner, 29 November 2026): Home's
 * seven segments for the week the lift was done in, the session's own day
 * filling in once, and Home's counts with what comes next as the caption.
 *
 * Dates come from the clock, never a literal a window has to contain: the
 * week is the one holding today, whichever day CI runs on and in whichever
 * time zone.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, within } from "@testing-library/react";
import type { UserProfile } from "@/lib/auth";
import type { SavedRun } from "@/lib/savedRuns";
import { sessionWeek } from "@/lib/sessionWeek";
import {
  addLocalDays,
  localDateString,
  localWeekKey,
  parseLocalDate,
} from "@/lib/dateHelpers";

const motion = vi.hoisted(() => ({ reduce: false }));
vi.mock("@/hooks/useReducedMotion", () => ({
  useReducedMotion: () => motion.reduce,
}));

import FinishWeek from "../FinishWeek";

const today = localDateString(new Date());
const monday = localWeekKey(parseLocalDate(today));
/** Each day of this week, Monday first. */
const day = (n: number) =>
  localDateString(addLocalDays(parseLocalDate(monday), n));

/** Three lift days a week (the default layout), the lift saved today, and
 *  a run on another day of the week when there is one before today. */
function readyWeek(runDays: string[] = []) {
  const runs = runDays.map(
    (d, i) =>
      ({
        id: `run-${i}`,
        day: d,
        distance: 5000,
        duration: 1800,
      }) as unknown as SavedRun
  );
  return {
    status: "ready" as const,
    week: sessionWeek({
      weekKey: monday,
      today,
      profile: { uid: "u1" } as UserProfile,
      programState: null,
      workouts: [{ id: "lift-today", date: today }],
      runs,
    }),
  };
}

beforeEach(() => {
  motion.reduce = false;
});

describe("FinishWeek", () => {
  it("draws the week's seven days as one list, each read out as Home reads it", () => {
    render(
      <FinishWeek read={readyWeek()} sessionDay={today} next="Next: Push A" />
    );
    const week = screen.getByRole("list", { name: /^Week of / });
    const days = within(week).getAllByRole("listitem");
    expect(days).toHaveLength(7);
    // What a screen reader hears: the letter and the segment are hidden.
    const heard = days.map((li) => li.querySelector(".sr-only")?.textContent);
    expect(heard.filter((words) => /\(today\)$/.test(words ?? ""))).toEqual([
      expect.stringMatching(/, completed lift \(today\)$/),
    ]);
    for (const li of days)
      expect(li.querySelector("[aria-hidden='true']")).not.toBeNull();
    // The days are not buttons: the finish has no day to open.
    expect(within(week).queryAllByRole("button")).toHaveLength(0);
  });

  it("fills the session's own segment once, and no other", () => {
    const { container } = render(
      <FinishWeek read={readyWeek()} sessionDay={today} next={null} />
    );
    const arriving = container.querySelectorAll("[data-arriving]");
    expect(arriving).toHaveLength(1);
    expect(arriving[0]).toHaveAttribute("data-state", "lift-done");
    expect(arriving[0]).toHaveAttribute("data-today");
    // The fill grows inside the track, and the glow is the lifting purple.
    expect(arriving[0].firstElementChild).toHaveClass(
      "ds-segment-fill",
      "bg-lifting"
    );
    const glow = container.querySelector("[data-segment-glow]");
    expect(glow).toHaveClass("ds-segment-glow", "text-lifting");
  });

  it("moves nothing under Reduce Motion: the segment is drawn filled", () => {
    motion.reduce = true;
    const { container } = render(
      <FinishWeek read={readyWeek()} sessionDay={today} next={null} />
    );
    expect(container.querySelector("[data-arriving]")).toBeNull();
    expect(container.querySelector("[data-segment-glow]")).toBeNull();
    expect(container.querySelector(".ds-segment-fill")).toBeNull();
    expect(container.querySelector("[data-today]")).toHaveAttribute(
      "data-state",
      "lift-done"
    );
  });

  it("captions the week with Home's counts and what comes next", () => {
    const earlier = today === monday ? [] : [monday];
    render(
      <FinishWeek
        read={readyWeek(earlier)}
        sessionDay={today}
        next="Next: Push A"
      />
    );
    const counts = screen.getByRole("list", { name: "This week so far" });
    const parts = within(counts)
      .getAllByRole("listitem")
      .map((li) => (li.textContent ?? "").replace(/\s+/g, " ").trim());
    // Lifts are listed though the week may hold no run: nothing above
    // the segments says the count here.
    expect(parts[0]).toMatch(/^Lifts 1 of \d+$/);
    if (earlier.length) expect(parts).toContain("Runs 1");
    expect(screen.getByText("Next: Push A")).toBeInTheDocument();
  });

  it("draws the day before the session's as Home does, a run in coral", () => {
    if (today === monday) return; // No earlier day this week to hold a run.
    const { container } = render(
      <FinishWeek read={readyWeek([day(0)])} sessionDay={today} next={null} />
    );
    const segments = [...container.querySelectorAll("[data-state]")];
    expect(segments).toHaveLength(7);
    expect(segments[0]).toHaveAttribute("data-state", "run-done");
    expect(segments[0]).toHaveClass("bg-running");
    expect(segments[0]).not.toHaveAttribute("data-arriving");
  });

  it("holds its place unseen while the week is read", () => {
    const { container } = render(
      <FinishWeek
        read={{ status: "loading" }}
        sessionDay={today}
        next="Next: Push A"
      />
    );
    const block = container.querySelector("[data-finish-week]");
    expect(block).toHaveAttribute("data-finish-week", "loading");
    expect(block).toHaveClass("invisible");
    expect(block).toHaveAttribute("aria-hidden", "true");
    expect(container.querySelectorAll("li")).toHaveLength(7);
    expect(container.querySelector("[data-state]")).toBeNull();
  });
});

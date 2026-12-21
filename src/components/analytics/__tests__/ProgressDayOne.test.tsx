/**
 * Progress before the first session (owner, 6 December 2026, DESIGN_GUIDE
 * §14w): the person's own first week as the picture, over the first-week
 * card's words and button. Each day with a session is an outlined bar in
 * its sport's colour, told apart by its icon too; a rest day is the bare
 * track; the week is Home's (`sessionWeek`), so nothing in it is made up.
 *
 * Dates come from the clock, never a literal a window has to contain: the
 * week is the one holding today, and the plan is made on its Monday.
 */
import { describe, it, expect, afterEach } from "vitest";
import { readFileSync } from "node:fs";
import { cleanup, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { DayOneWeek, ProgressDayOneView } from "../ProgressDayOne";
import { buttonClasses } from "@/components/ui/buttonClasses";
import type { FirstWeekRead } from "@/hooks/useFirstWeek";
import type { OnboardingDraft } from "@/lib/onboardingDraft";
import { nextWeekOf, pickFirstWeek, thisWeekOf } from "@/lib/firstWeekPicture";
import { HYBRID, roll, setUpOn, weekdayKey } from "@/test/firstWeekPlans";

afterEach(cleanup);

/** This week's Monday: plans are made on it unless a test says when. */
const monday = weekdayKey(0);

/** The picture of a plan made on `today`, read that day. */
function ready(
  answers: Partial<OnboardingDraft>,
  today = monday
): Extract<FirstWeekRead, { status: "ready" }> {
  const input = setUpOn(today, answers);
  return {
    status: "ready",
    programState: input.programState,
    ...pickFirstWeek(thisWeekOf(input), nextWeekOf(input, roll)),
  };
}

function draw(read: FirstWeekRead, today = monday) {
  return render(
    <MemoryRouter>
      <ProgressDayOneView read={read} today={today} />
    </MemoryRouter>
  );
}

const bars = (root: ParentNode, sport?: "lift" | "run") => [
  ...root.querySelectorAll<HTMLElement>(
    sport ? `[data-dayone-session="${sport}"]` : "[data-dayone-session]"
  ),
];

describe("ProgressDayOne", () => {
  it("tailors the first-week card's words and button to the plan's sport and reader's units", () => {
    // Hybrid default (kg / km)
    draw(ready(HYBRID));
    expect(screen.getByText("Your first week starts here")).toBeTruthy();
    expect(
      screen.getByText(
        "Finish your first workout and this page draws your sessions, kg lifted and km run."
      )
    ).toBeTruthy();
    const start = screen.getByRole("link", { name: "Start a workout" });
    expect(start.getAttribute("href")).toBe("/program");
    expect(start.className).toBe(buttonClasses({ variant: "neutral" }));
    expect(screen.getAllByRole("link")).toHaveLength(1);
    cleanup();

    // Imperial units (lbs / mi)
    render(
      <MemoryRouter>
        <ProgressDayOneView
          read={ready(HYBRID)}
          today={monday}
          liftUnit="lbs"
          distanceUnit="mi"
        />
      </MemoryRouter>
    );
    expect(
      screen.getByText(
        "Finish your first workout and this page draws your sessions, lb lifted and mi run."
      )
    ).toBeTruthy();
    cleanup();

    // Running-only plan routes directly to the Run tab with run copy
    render(
      <MemoryRouter>
        <ProgressDayOneView
          read={ready({
            trainingActivity: "running",
            primaryGoal: "running",
            daysPerWeek: 0,
            runFrequency: "regular",
            runMode: "freeform",
            rollingGoal: "build_10k",
            weeklyRunDays: 3,
          })}
          today={monday}
          liftUnit="lbs"
          distanceUnit="mi"
        />
      </MemoryRouter>
    );
    expect(
      screen.getByText(
        "Finish your first run and this page draws your sessions and mi run."
      )
    ).toBeTruthy();
    const runStart = screen.getByRole("link", { name: "Start a run" });
    expect(runStart.getAttribute("href")).toBe("/program?tab=run");
  });

  it("draws the person's own week: a bar for every session it plans", () => {
    const read = ready(HYBRID);
    const week = read.status === "ready" ? read.week : null;
    const { container } = draw(read);
    const picture = screen.getByTestId("progress-day-one-picture");
    const days = within(
      within(picture).getByRole("list", { name: /^Week of / })
    ).getAllByRole("listitem");
    expect(days).toHaveLength(7);
    // The plan's own counts, not a number written here.
    expect(week!.lifts.planned).toBeGreaterThan(0);
    expect(week!.runs.planned).toBeGreaterThan(0);
    expect(bars(picture, "lift")).toHaveLength(week!.lifts.planned!);
    expect(bars(picture, "run")).toHaveLength(week!.runs.planned!);
    // Each bar is told apart by an icon as well as its colour.
    for (const bar of bars(picture))
      expect(bar.querySelector("svg")).not.toBeNull();
    // Nothing is filled before it is done.
    expect(picture.querySelectorAll("[data-done]")).toHaveLength(0);
    // A day with no session is the bare track.
    for (const li of days) {
      const held = bars(li).length;
      expect(li.querySelectorAll("[data-dayone-track]")).toHaveLength(
        held === 0 ? 1 : 0
      );
    }
    // No picture file, no hexagon, and no light behind it (§14o).
    expect(container.querySelector("img")).toBeNull();
    expect(container.querySelector("polygon")).toBeNull();
    expect(container.innerHTML).not.toMatch(/glow|box-shadow|blur/);
  });

  it("splits a day with a lift and a run between the two, in one column", () => {
    const read = ready({ ...HYBRID, daysPerWeek: 5, weeklyRunDays: 4 });
    draw(read);
    const days = screen.getAllByRole("listitem").slice(0, 7);
    const both = days.filter((li) => bars(li).length === 2);
    // Nine sessions in seven days: at least two days hold both.
    expect(both.length).toBeGreaterThanOrEqual(2);
    for (const li of both) {
      expect(bars(li, "lift")).toHaveLength(1);
      expect(bars(li, "run")).toHaveLength(1);
      // Both share the column's one height.
      for (const bar of bars(li)) expect(bar).toHaveClass("flex-1", "min-h-0");
    }
  });

  it("outlines the session up next at full strength and the days after it quieter", () => {
    draw(ready({ daysPerWeek: 6 }));
    const days = screen.getAllByRole("listitem").slice(0, 7);
    const today = bars(days[0]);
    expect(today).toHaveLength(1);
    expect(today[0].className).toMatch(/\bborder-lifting(?!\/)/);
    const later = days.slice(1).flatMap((li) => bars(li));
    expect(later.length).toBeGreaterThan(0);
    for (const bar of later) expect(bar).toHaveClass("border-lifting/45");
  });

  it("reads each day out as Home's strip does, and counts in Home's words", () => {
    const read = ready(HYBRID);
    const week = read.status === "ready" ? read.week : null;
    draw(read);
    const picture = screen.getByTestId("progress-day-one-picture");
    expect(picture.getAttribute("aria-hidden")).toBeNull();
    const heard = within(picture)
      .getAllByRole("listitem")
      .slice(0, 7)
      .map((li) => li.querySelector(".sr-only")?.textContent ?? "");
    expect(heard.filter((words) => /\(today\)$/.test(words))).toHaveLength(1);
    expect(heard.some((words) => /, lift day/.test(words))).toBe(true);
    expect(heard.some((words) => /run day/.test(words))).toBe(true);
    expect(heard.some((words) => /, rest day$/.test(words))).toBe(true);
    const counts = within(picture).getByRole("list", {
      name: "This week so far",
    });
    expect(counts.textContent).toContain(`Lifts 0 of ${week!.lifts.planned}`);
    expect(counts.textContent).toContain(`Runs 0 of ${week!.runs.planned}`);
  });

  it("holds its place while the week is read, and when the read fails", () => {
    for (const status of ["loading", "failed"] as const) {
      const { unmount } = draw({ status });
      const picture = screen.getByTestId("progress-day-one-picture");
      expect(picture.getAttribute("aria-hidden")).toBe("true");
      expect(picture.querySelectorAll("li")).toHaveLength(7);
      expect(picture.querySelectorAll("[data-dayone-track]")).toHaveLength(7);
      expect(bars(picture)).toHaveLength(0);
      // The stage is as tall as a drawn week's, so nothing under it moves.
      expect(picture.querySelectorAll(".h-20")).toHaveLength(7);
      expect(
        screen.getByRole("link", { name: "Start a workout" })
      ).toBeTruthy();
      unmount();
    }
  });

  it("draws a week with no plan as its seven days, with no bar made up", () => {
    const bare = { today: monday, profile: null, programState: null };
    render(
      <DayOneWeek
        read={{
          status: "ready",
          programState: null,
          ...pickFirstWeek(thisWeekOf(bare), nextWeekOf(bare, roll)),
        }}
        today={monday}
      />
    );
    const picture = screen.getByTestId("progress-day-one-picture");
    expect(bars(picture)).toHaveLength(0);
    expect(picture.querySelectorAll("[data-dayone-track]")).toHaveLength(7);
    expect(within(picture).getAllByRole("listitem").length).toBeGreaterThan(6);
    expect(within(picture).queryByText("Next week")).toBeNull();
  });

  it("draws next week, and says so, for a plan made after this week's last session", () => {
    // A Saturday, for lifts on Monday, Wednesday and Friday.
    const saturday = weekdayKey(5);
    const read = ready({}, saturday);
    expect(read.which).toBe("next");
    draw(read, saturday);
    const picture = screen.getByTestId("progress-day-one-picture");
    expect(within(picture).getByText("Next week")).toBeTruthy();
    expect(bars(picture, "lift")).toHaveLength(3);
    // Today is not in next week: no letter is marked, and no day is read
    // out as today.
    expect(picture.querySelector("[data-today-letter]")).toBeNull();
    const days = within(picture).getAllByRole("listitem").slice(0, 7);
    for (const li of days)
      expect(li.querySelector(".sr-only")?.textContent).not.toMatch(/today/);
    // The session up next takes the full-strength outline: Monday's.
    expect(bars(days[0])[0].className).toMatch(/\bborder-lifting(?!\/)/);
    for (const bar of days.slice(1).flatMap((li) => bars(li)))
      expect(bar).toHaveClass("border-lifting/45");
  });

  it("says nothing of which week while it is this one", () => {
    draw(ready({}));
    const picture = screen.getByTestId("progress-day-one-picture");
    expect(within(picture).queryByText("Next week")).toBeNull();
    expect(picture.querySelectorAll("[data-today-letter]")).toHaveLength(1);
  });

  it("raises the bars from Monday on, 50 ms apart", () => {
    draw(ready({ daysPerWeek: 6 }));
    const days = screen.getAllByRole("listitem").slice(0, 7);
    days.forEach((li, index) => {
      for (const bar of bars(li)) {
        expect(bar).toHaveClass("dayone-rise");
        expect(parseInt(bar.style.animationDelay, 10)).toBe(100 + index * 50);
      }
    });
  });

  it("moves only under no-preference, so Reduce Motion gets it still", () => {
    const css = readFileSync("src/styles/animations.css", "utf8");
    const from = css.indexOf("DAY ONE ON PROGRESS");
    const section = css.slice(from, css.indexOf("/* ───", from + 1));
    const gated = section.slice(
      section.indexOf("@media (prefers-reduced-motion: no-preference)")
    );
    // The rise runs inside the gate, and nowhere before it.
    expect(gated).toContain("animation: dayone-rise ");
    expect(section.slice(0, section.length - gated.length)).not.toContain(
      "animation: dayone-rise "
    );
    // Transform and opacity only, and never from nothing (§14h).
    const frames = [
      ...section.matchAll(/@keyframes dayone-[a-z]+ \{([\s\S]*?)\n\}/g),
    ]
      .map((m) => m[1])
      .join("\n");
    const props = new Set(
      [...frames.matchAll(/^\s+([a-z-]+):/gm)].map((m) => m[1])
    );
    expect([...props].sort()).toEqual(["opacity", "transform"]);
    expect(frames).not.toMatch(/scale[XY]?\(0\)/);
  });
});

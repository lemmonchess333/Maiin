/**
 * A day with no session leads with the week (owner, 28 November 2026):
 * the sessions done of those planned and the next session with its day,
 * the day's name a label over them and its picture smaller beside them. A
 * free day showed "Free run" over a running figure taking most of the
 * first screen, with "0 km this week" under it.
 */
import { describe, it, expect, afterEach, vi } from "vitest";
import { render, cleanup, screen } from "@testing-library/react";
import SessionHero from "../SessionHero";
import RestDayCard from "../RestDayCard";
import RunCTACard from "../RunCTACard";
import type { HeroWeek } from "@/lib/homeHero";
import { heroMotionFor } from "@/lib/heroMotion";

vi.mock("@/lib/haptic", () => ({ haptic: vi.fn() }));
vi.mock("@/lib/homeAnalytics", () => ({ track: vi.fn() }));

afterEach(cleanup);

const WEEK: HeroWeek = {
  counted: true,
  done: 2,
  of: 5,
  next: "Pull A tomorrow",
};

const read = (el: Element | null) =>
  (el?.textContent ?? "").replace(/\s+/g, " ").trim();

describe("the hero on a day with no session", () => {
  it("leads with the week: its count as the largest figure, then the next session", () => {
    const { container } = render(
      <SessionHero
        sport="rest"
        title="Rest day"
        description="A walk or some mobility helps."
        picture={{ src: "/run-poses/rest-walk.webp" }}
        week={WEEK}
      />
    );
    // The day's name is still the hero's heading, as a label over the week.
    const heading = screen.getByRole("heading", { name: "Rest day" });
    expect(heading).toHaveClass("text-sm");
    expect(read(container.querySelector("[data-hero-week-line]"))).toBe(
      "2 of 5 sessions this week"
    );
    const figures = container.querySelectorAll(
      "[data-hero-week-line] .text-display"
    );
    expect([...figures].map((f) => f.textContent)).toEqual(["2", "5"]);
    expect(read(container.querySelector("[data-hero-week-next]"))).toBe(
      "Pull A tomorrow"
    );
    expect(screen.getByText("A walk or some mobility helps.")).toBeTruthy();
    // Nothing is the size of the session's headline on a day with one.
    expect(container.querySelector(".text-hero")).toBeNull();
  });

  it("draws the picture smaller, beside the week, on its floor", () => {
    const { container } = render(
      <SessionHero
        sport="rest"
        title="Rest day"
        picture={{ src: "/run-poses/rest-walk.webp" }}
        week={WEEK}
      />
    );
    const box = container.querySelector("[data-hero-figure-box]");
    expect(box).not.toBeNull();
    // 176 px where the day's hero drew 280.
    expect(box).toHaveClass("h-[176px]");
    expect(box?.querySelector(".figure-floor")).not.toBeNull();
    expect(box?.querySelector("img")).not.toBeNull();
  });

  /* Owner's recording, 29 November 2026: on iPhone the free run's hero
     drew no runner. The box beside the week takes its width from what is
     in it, and the runner is a flipbook (HeroMotion): a box sized by an
     aspect ratio under `max-width: 100%`, which Safari's engine counts as
     0px wide when its box measures it (the sign-in lifter's bug, DS9
     STATUS). Measured in WebKitGTK 2.52: the box was 0 by 176px before
     this and 99 by 176px after; Chromium drew 99 both times. jsdom does no
     layout, so this holds the class that made the difference. */
  it("never holds the moving runner to a percentage of its box's width", () => {
    const sheet = heroMotionFor("form-art/run-easy.webp");
    expect(sheet, "the runner's flipbook").not.toBeNull();
    const { container } = render(
      <SessionHero
        sport="run"
        title="Free run"
        picture={{ src: "/form-art/run-easy.webp", motion: sheet }}
        week={WEEK}
      />
    );
    const box = container.querySelector("[data-hero-figure-box]");
    const runner = box?.querySelector("[data-hero-motion]");
    expect(runner, "the runner, moving, in the week's box").toBeTruthy();
    expect(runner).not.toHaveClass("max-w-full");
    expect(runner).toHaveClass("h-full");
  });

  it("counts a week that plans nothing by what was done", () => {
    const { container } = render(
      <SessionHero
        sport="run"
        title="Free run"
        week={{ counted: true, done: 1, of: null, next: null }}
      />
    );
    expect(read(container.querySelector("[data-hero-week-line]"))).toBe(
      "1 session this week"
    );
    expect(container.querySelector("[data-hero-week-next]")).toBeNull();
  });

  it("shows extra unplanned sessions beside the planned count without inflating the total", () => {
    const { container } = render(
      <SessionHero
        sport="rest"
        title="Rest day"
        week={{ counted: true, done: 1, of: 3, extra: 1, next: null }}
      />
    );
    expect(read(container.querySelector("[data-hero-week-line]"))).toBe(
      "1 of 3 sessions this week · +1 extra"
    );
  });

  it("holds the count's place while the sessions are read, never a zero", () => {
    const { container } = render(
      <SessionHero
        sport="rest"
        title="Rest day"
        week={{ counted: false, done: 0, of: 5, next: null }}
      />
    );
    expect(container.querySelector("[data-hero-week-pending]")).not.toBeNull();
    expect(container.querySelector("[data-hero-week-line] .text-display")).toBe(
      container.querySelector("[data-hero-week-pending]")
    );
    expect(screen.queryByText("0")).toBeNull();
  });
});

describe("the rest day's hero with the week", () => {
  it("names the next session once, in the week, and keeps its button", () => {
    const { container } = render(
      <RestDayCard
        tomorrow={{ label: "Pull A", target: "/program?day=0" }}
        navigate={() => {}}
        week={WEEK}
      />
    );
    expect(read(container.querySelector("[data-hero-week-next]"))).toBe(
      "Pull A tomorrow"
    );
    // The line it had of its own ("Pull A" over "Tomorrow") is gone.
    expect(screen.queryByText("Tomorrow")).toBeNull();
    expect(screen.getAllByText(/Pull A/)).toHaveLength(1);
    expect(screen.getByRole("button", { name: "See tomorrow" })).toBeTruthy();
  });

  it("is the rest day's hero as before without it", () => {
    const { container } = render(
      <RestDayCard
        tomorrow={{ label: "Pull A", target: "/program?day=0" }}
        navigate={() => {}}
      />
    );
    expect(container.querySelector("[data-hero-week]")).toBeNull();
    expect(screen.getByRole("heading", { name: "Rest day" })).toHaveClass(
      "text-hero"
    );
    expect(screen.getByText("Tomorrow")).toBeTruthy();
  });
});

describe("a free run's hero with the week", () => {
  it("keeps the week's distance line and Start run", () => {
    const { container } = render(
      <RunCTACard
        todayRun={null}
        navigate={() => {}}
        unit="km"
        startTarget="/run?startOnArrival=1"
        freeLine={{
          title: "0 km this week",
          detail: "28.6 km last week",
          mark: "run",
        }}
        week={{ counted: true, done: 0, of: 3, next: "Full Body A on Monday" }}
      />
    );
    expect(screen.getByRole("heading", { name: "Free run" })).toHaveClass(
      "text-sm"
    );
    expect(read(container.querySelector("[data-hero-week-line]"))).toBe(
      "0 of 3 sessions this week"
    );
    expect(read(container)).toContain("0 km this week28.6 km last week");
    expect(screen.getByRole("button", { name: "Start run" })).toBeTruthy();
  });

  it("is not given to the compact card under a lift", () => {
    const { container } = render(
      <RunCTACard
        todayRun={null}
        navigate={() => {}}
        unit="km"
        startTarget="/run?startOnArrival=1"
        variant="compact"
        week={WEEK}
      />
    );
    expect(container.querySelector("[data-hero-week]")).toBeNull();
  });
});

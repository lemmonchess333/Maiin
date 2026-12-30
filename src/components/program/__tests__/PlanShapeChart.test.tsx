/**
 * Your plan's chart of the plan's weeks (owner, 29 November 2026): this
 * week picked on opening, any week picked by a tap, a drag or the keys,
 * and the picked week read out in the app's words.
 */
import { describe, expect, it } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import PlanShapeChart from "@/components/program/PlanShapeChart";
import {
  planWeekLifting,
  planWeekRunning,
  planWeekTitle,
} from "@/components/program/planShapeView";
import type {
  PlanShape,
  PlanShapeOutline,
  PlanShapeSlot,
  PlanShapeWeek,
} from "@/features/program/planShapeLayout";

const monday = (i: number) => {
  const d = new Date(2026, 2, 9 + 7 * i);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

/** A 16-week half: base 1-4, build 5-13, taper 14-15, race 16; now week 6. */
function raceOutline(now = 5): PlanShapeOutline {
  const phase = (i: number) =>
    i < 4 ? "base" : i < 13 ? "build" : i < 15 ? "taper" : "race";
  const slots: PlanShapeSlot[] = Array.from({ length: 16 }, (_, i) => ({
    weekKey: monday(i),
    number: i + 1,
    when: i > now ? "ahead" : i === now ? "now" : "past",
    phase: phase(i),
    raceWeek: i === 15,
    runStepBack: [3, 7, 11].includes(i),
  }));
  return { kind: "race", slots, now, totalWeeks: 16, distance: "half" };
}

function shapeOf(outline: PlanShapeOutline): PlanShape {
  const { slots, ...rest } = outline;
  const weeks: PlanShapeWeek[] = slots.map((slot, i) => ({
    ...slot,
    liftSessions: i === 15 ? 1 : 3,
    liftMinutes: i === 15 ? 47 : [3, 7, 11, 13, 14].includes(i) ? 135 : 165,
    runs: 4,
    runMinutes: i === 15 ? 194 : 213,
    runKm: i === 15 ? 30 : 33,
    longKm: i === 15 ? null : 14,
    lighter: [3, 7, 11, 13, 14, 15].includes(i),
  }));
  return { ...rest, weeks };
}

function draw(shape: PlanShape | null, outline = raceOutline()) {
  return render(
    <PlanShapeChart
      outline={outline}
      shape={shape}
      unit="km"
      rule="Your lighter weeks fall on your run plan’s easier weeks, with fewer sets at the same weights."
    />
  );
}

describe("PlanShapeChart", () => {
  it("says a week with nothing left in it plainly, not as 0 min", () => {
    const outline = raceOutline(0);
    const shape = shapeOf(outline);
    shape.weeks[0] = {
      ...shape.weeks[0],
      liftSessions: 0,
      liftMinutes: 0,
      runs: 0,
      runMinutes: 0,
      longKm: null,
    };
    draw(shape, outline);
    expect(
      screen.getByText("No sessions left to plan this week.")
    ).toBeInTheDocument();
    expect(screen.queryByText(/^0/)).toBeNull();
    expect(
      screen.getByRole("slider", { name: "Weeks of your plan" })
    ).toHaveAttribute("aria-valuetext", "Week 1 · Base");
  });

  it("opens on this week, read out by its title, its lifting and its running", () => {
    const outline = raceOutline();
    draw(shapeOf(outline), outline);
    const slider = screen.getByRole("slider", { name: "Weeks of your plan" });
    expect(slider).toHaveAttribute("aria-valuenow", "6");
    expect(slider).toHaveAttribute("aria-valuemax", "16");
    expect(slider).toHaveAttribute(
      "aria-valuetext",
      "Week 6 · Build, 6 h 18 min"
    );
    expect(screen.getByText("Week 6 · Build")).toBeInTheDocument();
    expect(screen.getByText("3 sessions · 2 h 45 min")).toBeInTheDocument();
    expect(
      screen.getByText("4 runs · 3 h 33 min · Long run 14 km")
    ).toBeInTheDocument();
  });

  it("moves with the arrow keys, Home and End, and names race week", () => {
    const outline = raceOutline();
    draw(shapeOf(outline), outline);
    const slider = screen.getByRole("slider");
    fireEvent.keyDown(slider, { key: "ArrowRight" });
    expect(slider).toHaveAttribute("aria-valuenow", "7");
    fireEvent.keyDown(slider, { key: "End" });
    expect(slider).toHaveAttribute("aria-valuenow", "16");
    expect(screen.getByText("Week 16 · Race week")).toBeInTheDocument();
    expect(screen.getByText("1 session · 47 min")).toBeInTheDocument();
    expect(
      screen.getByText("4 runs · 3 h 14 min · Half Marathon")
    ).toBeInTheDocument();
    fireEvent.keyDown(slider, { key: "Home" });
    expect(slider).toHaveAttribute("aria-valuenow", "1");
    fireEvent.keyDown(slider, { key: "ArrowLeft" });
    expect(slider).toHaveAttribute("aria-valuenow", "1");
  });

  it("picks the week under the finger, and lights its column", () => {
    const outline = raceOutline();
    const { container } = draw(shapeOf(outline), outline);
    const slider = screen.getByRole("slider");
    slider.getBoundingClientRect = () =>
      ({ left: 0, width: 320, top: 0, height: 120 }) as DOMRect;
    // 320 px over 16 weeks: x = 250 is week 13's column.
    fireEvent.pointerDown(slider, { clientX: 250 });
    expect(slider).toHaveAttribute("aria-valuenow", "13");
    fireEvent.pointerMove(slider, { clientX: 70 });
    expect(slider).toHaveAttribute("aria-valuenow", "4");
    expect(
      screen.getByText("Week 4 · Base · Lighter week")
    ).toBeInTheDocument();
    fireEvent.pointerUp(slider);
    fireEvent.pointerMove(slider, { clientX: 300 });
    expect(slider).toHaveAttribute("aria-valuenow", "4");
    expect(container.querySelector("[data-selected]")).toHaveAttribute(
      "data-week",
      "4"
    );
  });

  it("keys the colours, rings the lighter weeks and says the plan's rule", () => {
    const outline = raceOutline();
    const { container } = draw(shapeOf(outline), outline);
    for (const word of ["Lifting", "Running", "Lighter week"])
      expect(screen.getAllByText(word).length).toBeGreaterThan(0);
    expect(container.querySelectorAll("[data-lighter]")).toHaveLength(6);
    expect(screen.getByText("Slide to see each week")).toBeInTheDocument();
    expect(
      screen.getByText(
        /Your lighter weeks fall on your run plan’s easier weeks/
      )
    ).toBeInTheDocument();
  });

  it("holds the picked week's lines while the weeks are worked out", () => {
    draw(null);
    expect(screen.getByText("Week 6 · Build")).toBeInTheDocument();
    expect(screen.queryByText(/sessions ·/)).toBeNull();
    expect(screen.getAllByRole("status").length).toBeGreaterThan(0);
  });
});

describe("a picked week's words", () => {
  it("says a lighter week outside the race's own weeks, and a cycle's place in it", () => {
    expect(
      planWeekTitle(
        { kind: "race" },
        { number: 8, phase: "build", lighter: true }
      )
    ).toBe("Week 8 · Build · Lighter week");
    expect(
      planWeekTitle(
        { kind: "race" },
        { number: 14, phase: "taper", lighter: true }
      )
    ).toBe("Week 14 · Taper");
    expect(
      planWeekTitle(
        { kind: "cycle" },
        { number: 28, phase: null, lighter: true }
      )
    ).toBe("Week 4 · Lighter week");
  });

  it("leaves out a sport the week has none of, and says a long run in the reader's unit", () => {
    expect(planWeekLifting({ liftSessions: 0, liftMinutes: 0 })).toBeNull();
    expect(
      planWeekRunning(
        { runs: 0, runMinutes: 0, raceWeek: false, longKm: null },
        null,
        "km"
      )
    ).toBeNull();
    // A span and a distance keep together on one line.
    expect(
      planWeekRunning(
        { runs: 1, runMinutes: 64, raceWeek: false, longKm: 16 },
        "half",
        "mi"
      )
    ).toBe("1 run · 1\u00a0h\u00a04\u00a0min · Long run 9.9\u00a0mi");
  });
});

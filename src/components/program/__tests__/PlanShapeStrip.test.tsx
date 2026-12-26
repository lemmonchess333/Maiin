/**
 * Train's plan strip (owner, 29 November 2026): the weeks drawn as the
 * engine plans them, this week dotted, race week flagged, the weeks ahead
 * quiet, and the whole of it one link to Your plan.
 */
import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import PlanShapeStrip from "@/components/program/PlanShapeStrip";
import {
  planShapeLinkLabel,
  riseStagger,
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
function raceOutline(now: number | null = 5): PlanShapeOutline {
  const phase = (i: number) =>
    i < 4 ? "base" : i < 13 ? "build" : i < 15 ? "taper" : "race";
  const slots: PlanShapeSlot[] = Array.from({ length: 16 }, (_, i) => ({
    weekKey: monday(i),
    number: i + 1,
    when: now === null || i > now ? "ahead" : i === now ? "now" : "past",
    phase: phase(i),
    raceWeek: i === 15,
    runStepBack: [3, 7, 11].includes(i),
  }));
  return { kind: "race", slots, now, totalWeeks: 16, distance: "half" };
}

function shapeOf(
  outline: PlanShapeOutline,
  minutes: (i: number) => [number, number]
): PlanShape {
  const { slots, ...rest } = outline;
  const weeks: PlanShapeWeek[] = slots.map((slot, i) => ({
    ...slot,
    liftMinutes: minutes(i)[0],
    runMinutes: minutes(i)[1],
    runKm: minutes(i)[1] / 6,
    liftSessions: 3,
    runs: 4,
    longKm: 10,
    lighter: false,
  }));
  return { ...rest, weeks };
}

function draw(outline: PlanShapeOutline, shape: PlanShape | null) {
  return render(
    <MemoryRouter>
      <PlanShapeStrip
        outline={outline}
        shape={shape}
        to="/program/plan"
        state={{ returnTo: "/program?tab=lift" }}
      />
    </MemoryRouter>
  );
}

const heightOf = (el: Element | null | undefined) =>
  Number.parseFloat((el as HTMLElement | null)?.style.height ?? "0");

describe("PlanShapeStrip", () => {
  it("is one link to Your plan, named by this week", () => {
    const outline = raceOutline();
    draw(
      outline,
      shapeOf(outline, () => [180, 180])
    );
    const link = screen.getByRole("link", {
      name: "Your plan: week 6 of 16",
    });
    expect(link).toHaveAttribute("href", "/program/plan");
  });

  it("stacks each week's running on its lifting, in proportion to its minutes", () => {
    const outline = raceOutline();
    // Week 16 is the longest, 180 + 270 = 450 minutes, and fills the bars.
    const shape = shapeOf(outline, (i) =>
      i === 15 ? [180, 270] : i === 3 ? [90, 135] : [180, 180]
    );
    const { container } = draw(outline, shape);
    const week = (n: number) => container.querySelector(`[data-week="${n}"]`);
    const run = (n: number) =>
      heightOf(week(n)?.querySelector('[data-sport="run"]'));
    const lift = (n: number) =>
      heightOf(week(n)?.querySelector('[data-sport="lift"]'));
    expect(run(16) + lift(16)).toBeCloseTo(48 - 8);
    expect(run(4) + lift(4)).toBeCloseTo((48 - 8) / 2);
    expect(lift(1)).toBeCloseTo(run(1));
  });

  it("dots this week, flags race week and quietens the weeks ahead", () => {
    const outline = raceOutline();
    const { container } = draw(
      outline,
      shapeOf(outline, () => [180, 180])
    );
    const now = container.querySelectorAll("[data-now]");
    expect(now).toHaveLength(1);
    expect(now[0].closest("[data-week]")).toHaveAttribute("data-week", "6");
    expect(container.querySelectorAll("[data-race-week]")).toHaveLength(1);
    const bar = (n: number) =>
      container.querySelector(`[data-week="${n}"] .ds-plan-bar`);
    expect(bar(5)).not.toHaveClass("opacity-55");
    expect(bar(6)).not.toHaveClass("opacity-55");
    expect(bar(7)).toHaveClass("opacity-55");
  });

  it("names the race plan's phases under the bars, and the race by its flag", () => {
    const outline = raceOutline();
    draw(
      outline,
      shapeOf(outline, () => [180, 180])
    );
    for (const name of ["Base", "Build", "Taper"])
      expect(screen.getByText(name)).toBeInTheDocument();
    expect(screen.queryByText("Race")).toBeNull();
  });

  it("rises left to right: each week a stagger later than the one before", () => {
    const outline = raceOutline();
    const { container } = draw(
      outline,
      shapeOf(outline, () => [180, 180])
    );
    const delays = [...container.querySelectorAll(".ds-plan-bar")].map((el) =>
      (el as HTMLElement).style.getPropertyValue("--rise-delay")
    );
    const step = riseStagger(16);
    expect(delays).toEqual(
      Array.from({ length: 16 }, (_, i) => `${i * step}ms`)
    );
    // A long plan rises in about the same second.
    expect(riseStagger(24) * 24).toBeLessThanOrEqual(600);
  });

  it("while the weeks are worked out, holds each week's place with its track and no bar", () => {
    const outline = raceOutline();
    const { container } = draw(outline, null);
    expect(container.querySelectorAll("[data-week]")).toHaveLength(16);
    expect(container.querySelectorAll(".ds-plan-bar")).toHaveLength(0);
    expect(screen.getByRole("link")).toBeInTheDocument();
  });

  it("a lifting cycle numbers its weeks as Train counts them, 1 to 4 and again", () => {
    const slots: PlanShapeSlot[] = Array.from({ length: 8 }, (_, i) => ({
      weekKey: monday(i),
      number: 25 + i,
      when: i < 2 ? "past" : i === 2 ? "now" : "ahead",
      phase: null,
      raceWeek: false,
      runStepBack: false,
    }));
    const outline: PlanShapeOutline = {
      kind: "cycle",
      slots,
      now: 2,
      totalWeeks: null,
      distance: null,
    };
    draw(
      outline,
      shapeOf(outline, (i) => [i % 4 === 3 ? 120 : 180, 0])
    );
    expect(
      screen.getByRole("link", { name: "Your plan: week 3 of 4" })
    ).toBeInTheDocument();
    expect(screen.getAllByText(/^[1-4]$/).map((el) => el.textContent)).toEqual([
      "1",
      "2",
      "3",
      "4",
      "1",
      "2",
      "3",
      "4",
    ]);
  });

  it("names a lead-in by the plan's first Monday, and a plan with no race date by its week", () => {
    expect(planShapeLinkLabel(raceOutline(null))).toBe(
      "Your plan: starts Mon 9 Mar"
    );
    const rolling: PlanShapeOutline = {
      ...raceOutline(),
      kind: "rolling",
      totalWeeks: null,
      distance: null,
    };
    expect(planShapeLinkLabel(rolling)).toBe("Your plan: week 6");
  });
});

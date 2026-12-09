// @vitest-environment jsdom
/**
 * The parts of a finished run plan's reward (owner, 29 November 2026, on
 * the moments' mockups): every week of the plan drawn filled, and the
 * starter goal's next goals, the 5K carrying today's predicted time when
 * the race predictor has one.
 */
import { describe, it, expect, vi } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import PlanWeeksBar from "../PlanWeeksBar";
import StarterNextGoals from "../StarterNextGoals";
import { fiveKLine } from "@/features/program/starterNextGoals";

describe("PlanWeeksBar", () => {
  it("draws every week of the plan, filled, the first and the last named", () => {
    const { container } = render(<PlanWeeksBar weeks={12} unit="week" />);
    const bar = container.querySelector("[data-plan-weeks]") as HTMLElement;
    expect(bar).toHaveAttribute("aria-hidden", "true");
    const fills = bar.querySelectorAll("[data-plan-week]");
    expect(fills).toHaveLength(12);
    for (const fill of fills) expect(fill).toHaveClass("bg-running");
    expect(bar).toHaveTextContent("Week 1Week 12");
  });

  it("names a starter goal's stages, as Train does", () => {
    const { container } = render(<PlanWeeksBar weeks={9} unit="stage" />);
    expect(container).toHaveTextContent("Stage 1Stage 9");
  });

  it("fills one after another inside about half a second, however long the plan", () => {
    const { container } = render(<PlanWeeksBar weeks={24} unit="week" />);
    const delays = [...container.querySelectorAll("[data-plan-week]")].map(
      (fill) => parseInt((fill as HTMLElement).style.animationDelay)
    );
    expect(delays[0]).toBe(300);
    expect(delays.at(-1)).toBeLessThanOrEqual(300 + 560);
    expect([...delays].sort((a, b) => a - b)).toEqual(delays);
  });

  it("draws nothing for a plan with no length", () => {
    const { container } = render(<PlanWeeksBar weeks={0} unit="week" />);
    expect(container).toBeEmptyDOMElement();
  });
});

describe("StarterNextGoals", () => {
  it("offers the three goals, the 5K with today's predicted time first", () => {
    const onSelect = vi.fn();
    render(<StarterNextGoals onSelect={onSelect} fiveKSeconds={1540} />);
    const group = screen.getByRole("group", { name: "What’s next" });
    expect(within(group).getAllByRole("button")).toHaveLength(3);
    const fiveK = screen.getByRole("button", { name: "Train for a 5K" });
    expect(fiveK).toHaveAccessibleDescription(
      "About 25:40 today. At a race or on your own, on a date you pick."
    );
    fireEvent.click(fiveK);
    expect(onSelect).toHaveBeenCalledWith("/settings/run-plan?goal=5k");
  });

  it("keeps the 5K's own line when the predictor has no figure", () => {
    render(<StarterNextGoals onSelect={vi.fn()} />);
    expect(
      screen.getByRole("button", { name: "Train for a 5K" })
    ).toHaveAccessibleDescription(
      "At a race or on your own, on a date you pick."
    );
    expect(fiveKLine("Line.", 0)).toBe("Line.");
    expect(fiveKLine("Line.", 3725)).toBe("About 1:02:05 today. Line.");
  });

  it("takes its name from a heading when it has one", () => {
    render(
      <>
        <h2 id="next">What’s next</h2>
        <StarterNextGoals onSelect={vi.fn()} labelledBy="next" />
      </>
    );
    expect(screen.getByRole("group", { name: "What’s next" })).toHaveAttribute(
      "aria-labelledby",
      "next"
    );
  });
});

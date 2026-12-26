import type { ReactNode } from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";

// The sheet, drawn in place while it is open.
vi.mock("@/components/ui/BottomSheet", () => ({
  BottomSheet: ({ open, children }: { open: boolean; children: ReactNode }) =>
    open ? <div role="dialog">{children}</div> : null,
}));

import EaseWeekNudgeCard from "../EaseWeekNudgeCard";

describe("easier-week evidence card", () => {
  it("offers a beginner the week again, after hard runs or one stopped early (E2)", () => {
    const repeat = vi.fn();
    const card = (rest: {
      trigger: "harder_ratings" | "stopped_early";
      count: number;
      total: number;
    }) => (
      <MemoryRouter>
        <EaseWeekNudgeCard
          {...rest}
          repeat
          evidence={[]}
          unit="km"
          onEase={repeat}
          onDismiss={vi.fn()}
        />
      </MemoryRouter>
    );
    const { rerender } = render(
      card({ trigger: "harder_ratings", count: 2, total: 2 })
    );
    // The row opens the sheet that asks.
    fireEvent.click(screen.getByRole("button", { name: /Repeat this week\?/ }));
    expect(document.body).toHaveTextContent(
      /2 of your last 2 rated runs harder than expected\. Next week can be the same runs again\./
    );
    rerender(card({ trigger: "stopped_early", count: 0, total: 0 }));
    expect(document.body).toHaveTextContent(
      "You stopped a run early this week."
    );
    expect(document.body).not.toHaveTextContent(/See runs|0 of/);
    fireEvent.click(screen.getByRole("button", { name: "Repeat this week" }));
    expect(repeat).toHaveBeenCalledTimes(1);
  });

  it("reveals actual saved targets and keeps changes behind the preview action", () => {
    const ease = vi.fn();
    const dismiss = vi.fn();
    render(
      <MemoryRouter>
        <EaseWeekNudgeCard
          trigger="short_sessions"
          count={2}
          total={3}
          evidence={[
            {
              id: "time-run",
              date: "2026-09-12",
              actual: 600,
              target: { unit: "seconds", value: 1800 },
            },
            {
              id: "distance-run",
              date: "2026-09-10",
              actual: 3000,
              target: { unit: "metres", value: 10000 },
            },
          ]}
          unit="mi"
          onEase={ease}
          onDismiss={dismiss}
        />
      </MemoryRouter>
    );
    expect(ease).not.toHaveBeenCalled();
    expect(screen.queryByRole("link")).not.toBeInTheDocument();
    const open = () =>
      fireEvent.click(
        screen.getByRole("button", { name: "Take this week easier?" })
      );
    open();
    fireEvent.click(screen.getByRole("button", { name: "See runs" }));
    expect(screen.getByRole("button", { name: "Hide runs" })).toHaveAttribute(
      "aria-expanded",
      "true"
    );
    const time = screen.getByRole("link", { name: /12 Sep/ });
    expect(time).toHaveAttribute("href", "/run/time-run");
    // Durations, not clock times: "10:00" over a run reads as a time of day.
    expect(time).toHaveTextContent("10 min / 30 min");
    expect(screen.getByRole("link", { name: /10 Sep/ })).toHaveTextContent(
      "1.9 mi / 6.2 mi"
    );
    expect(ease).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Review easier week" }));
    expect(ease).toHaveBeenCalledTimes(1);
    open();
    fireEvent.click(screen.getByRole("button", { name: "Not this week" }));
    expect(dismiss).toHaveBeenCalledTimes(1);
  });
});

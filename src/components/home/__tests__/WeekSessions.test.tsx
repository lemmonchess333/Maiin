import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import WeekSessions from "../WeekSessions";

afterEach(cleanup);

const read = (el: Element) =>
  (el.textContent ?? "").replace(/\s+/g, " ").trim();

describe("the week's count over its days", () => {
  it("is headed by what it counts, so Home can be stepped through by heading", () => {
    render(<WeekSessions done={2} of={4} next={null} />);
    expect(
      screen.getByRole("heading", { level: 2, name: "This week" })
    ).toBeInTheDocument();
  });

  it("says the sessions done of the plan's, the extra ones and the next", () => {
    const { container } = render(
      <WeekSessions
        done={2}
        of={4}
        extra={{ lifts: 0, runs: 1 }}
        next="Pull A tomorrow"
      />
    );
    expect(read(container)).toBe(
      "This week2 of 4 sessions · +1 runPull A tomorrow"
    );
  });

  it("is a small line under a row about the person", () => {
    const { container, rerender } = render(
      <WeekSessions brief done={3} of={6} next="Full Body C tomorrow" />
    );
    expect(read(container)).toBe("This week3 of 6 sessions");
    rerender(<WeekSessions brief done={1} of={null} next={null} />);
    expect(read(container)).toBe("This week1 session");
    rerender(
      <WeekSessions brief done={0} of={6} counted={false} next={null} />
    );
    expect(container.querySelector("[data-week-pending]")).not.toBeNull();
  });

  it("keeps the height it last had until the sessions are counted", () => {
    const line = (counted: boolean) => (
      <WeekSessions
        done={1}
        of={6}
        extra={{ lifts: 0, runs: 1 }}
        counted={counted}
        next="Pull A on Sunday"
        heldHeight={50}
      />
    );
    const { container, rerender } = render(line(false));
    expect(container.firstElementChild).toHaveStyle({ minHeight: "50px" });
    rerender(line(true));
    expect(container.firstElementChild).not.toHaveStyle({ minHeight: "50px" });
  });

  it("names each sport done beyond the plan", () => {
    const { container } = render(
      <WeekSessions done={6} of={6} extra={{ lifts: 1, runs: 2 }} next={null} />
    );
    expect(read(container)).toBe(
      "This week6 of 6 sessions · +1 lift · +2 runs"
    );
  });

  it("counts a week that plans nothing by what was done", () => {
    const { container } = render(
      <WeekSessions done={1} of={null} next={null} />
    );
    expect(read(container)).toBe("This week1 session");
  });

  it("holds the count's place while the sessions are read, never a zero", () => {
    const { container } = render(
      <WeekSessions
        done={0}
        of={4}
        extra={{ lifts: 0, runs: 2 }}
        counted={false}
        next={null}
      />
    );
    const held = container.querySelector("[data-week-pending]");
    expect(held).toHaveAttribute("aria-hidden", "true");
    expect(screen.queryByText(/\+|run/)).toBeNull();
  });
});

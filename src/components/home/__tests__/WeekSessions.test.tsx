import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import WeekSessions from "../WeekSessions";

afterEach(cleanup);

const read = (el: Element) =>
  (el.textContent ?? "").replace(/\s+/g, " ").trim();

describe("the week's count over its days", () => {
  it("says the sessions done of the plan's, the extra ones and the next", () => {
    const { container } = render(
      <WeekSessions done={2} of={4} extra={1} next="Pull A tomorrow" />
    );
    expect(read(container)).toBe(
      "2 of 4 sessions this week · +1 extraPull A tomorrow"
    );
  });

  it("counts a week that plans nothing by what was done", () => {
    const { container } = render(
      <WeekSessions done={1} of={null} next={null} />
    );
    expect(read(container)).toBe("1 session this week");
  });

  it("holds the count's place while the sessions are read, never a zero", () => {
    const { container } = render(
      <WeekSessions done={0} of={4} extra={2} counted={false} next={null} />
    );
    const held = container.querySelector("[data-week-pending]");
    expect(held).toHaveAttribute("aria-hidden", "true");
    expect(screen.queryByText(/extra/)).toBeNull();
  });
});

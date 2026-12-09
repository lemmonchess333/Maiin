// @vitest-environment jsdom
/**
 * The weekly running goal's card is the same card while the runs are
 * read. It was one line, "Loading your runs…", that became a count, a bar
 * and a line under it, and everything under the card on the Run tab
 * dropped when the runs arrived.
 */
import { beforeEach, describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { MemoryRouter } from "react-router-dom";
import { AuthUidContext } from "@/lib/auth";
import type { RunSummaryItem } from "@/hooks/useRunningStats";
import NonRaceGoalProgress from "../NonRaceGoalProgress";

function as(uid: string) {
  return function Wrapper({ children }: { children: ReactNode }) {
    return (
      <AuthUidContext.Provider value={uid}>
        <MemoryRouter>{children}</MemoryRouter>
      </AuthUidContext.Provider>
    );
  };
}

/** A run finished as the test starts: in this week, whatever day that is. */
const run = (id: string): RunSummaryItem => ({
  id,
  distance: 5000,
  duration: 1800,
  avgPace: 360,
  elevationGain: 0,
  calories: 300,
  activityType: "run",
  relativeEffort: null,
  completedAt: new Date(),
});

const goal = { kind: "runs", target: 2 } as const;

/** The card's rows after its title: each one's tag and classes. */
function rows(container: HTMLElement): string[] {
  return Array.from(
    container.querySelectorAll("[aria-label='Weekly running goal'] > *")
  )
    .filter((el) => !el.classList.contains("sr-only"))
    .map((el) => `${el.tagName.toLowerCase()}.${el.className}`);
}

beforeEach(() => {
  localStorage.clear();
});

describe("NonRaceGoalProgress", () => {
  it("draws nothing for an account with no weekly goal", () => {
    const { container } = render(
      <NonRaceGoalProgress goal={null} runs={[]} loading failed={false} />,
      { wrapper: as("u1") }
    );
    expect(container).toBeEmptyDOMElement();
  });

  it("holds the count, the bar and the line under it while the runs are read", () => {
    const loaded = render(
      <NonRaceGoalProgress
        goal={goal}
        runs={[run("a")]}
        loading={false}
        failed={false}
      />,
      { wrapper: as("u1") }
    );
    const drawn = rows(loaded.container);
    expect(drawn).toHaveLength(4);
    loaded.unmount();

    const { container } = render(
      <NonRaceGoalProgress goal={goal} runs={[]} loading failed={false} />,
      { wrapper: as("u1") }
    );
    // The same rows in the same classes, so the card is the height it
    // will be.
    expect(rows(container)).toEqual(drawn);
    expect(
      container.querySelector("[aria-label='Weekly running goal']")
    ).toHaveAttribute("aria-busy", "true");
    // The goal is known, so it is said; the count is not, so it is held.
    expect(container.textContent).toContain("/ 2");
    expect(container.querySelectorAll(".ds-skeleton")).toHaveLength(2);
    expect(container.querySelector("progress")).toHaveAttribute("value", "0");
    expect(container.querySelector("progress")).toHaveAttribute(
      "aria-hidden",
      "true"
    );
    // Still said to a screen reader, which the held words are kept from.
    expect(screen.getByText("Loading your runs…")).toHaveClass("sr-only");
  });

  it("says the count once the runs are read", () => {
    const { container } = render(
      <NonRaceGoalProgress
        goal={goal}
        runs={[run("a")]}
        loading={false}
        failed={false}
      />,
      { wrapper: as("u1") }
    );
    expect(screen.getByText("1 / 2")).toBeInTheDocument();
    expect(
      screen.getByText(
        "Your logged runs count, including treadmill and manual entries."
      )
    ).toBeInTheDocument();
    expect(container.querySelector(".ds-skeleton")).toBeNull();
    expect(screen.queryByText("Loading your runs…")).toBeNull();
  });

  it("holds the shorter line in a week the goal was reached, for that account", () => {
    render(
      <NonRaceGoalProgress
        goal={goal}
        runs={[run("a"), run("b")]}
        loading={false}
        failed={false}
      />,
      { wrapper: as("u1") }
    ).unmount();

    const same = render(
      <NonRaceGoalProgress goal={goal} runs={[]} loading failed={false} />,
      { wrapper: as("u1") }
    );
    expect(same.container.textContent).toContain("Goal reached for this week.");
    same.unmount();

    const other = render(
      <NonRaceGoalProgress goal={goal} runs={[]} loading failed={false} />,
      { wrapper: as("u2") }
    );
    expect(other.container.textContent).toContain("Your logged runs count");
  });

  it("says progress is unavailable when the read failed", () => {
    render(
      <NonRaceGoalProgress goal={goal} runs={[]} loading={false} failed />,
      { wrapper: as("u1") }
    );
    expect(
      screen.getByText("Progress is unavailable. Your saved goal is unchanged.")
    ).toBeInTheDocument();
  });
});

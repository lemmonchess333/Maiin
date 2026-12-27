import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent, within } from "@testing-library/react";
import AnalyticsGoDeeper from "../AnalyticsGoDeeper";

vi.mock("@/lib/haptic", () => ({ haptic: vi.fn() }));

const BODY = {
  detail: "Down 1.2 kg since 24 Nov",
  value: "82.2",
  unit: "kg",
};
const rowOf = (name: string) =>
  screen.getByText(name).closest<HTMLElement>("[data-read]")!;

describe("AnalyticsGoDeeper: the way into the four pages", () => {
  it("offers Lifting, Running, Body and Food, in that order", () => {
    render(<AnalyticsGoDeeper onOpen={() => {}} />);
    const names = screen
      .getAllByRole("button")
      .map((button) => button.textContent);
    expect(names).toEqual([
      "LiftingVolume, sessions, muscles",
      "RunningDistance, pace, races",
      "BodyWeight trend",
      "FoodCalories, macros, balance",
    ]);
  });

  it("says what a page holds for this user when it has something, and what it holds otherwise", () => {
    render(
      <AnalyticsGoDeeper
        onOpen={() => {}}
        rows={{ lifting: { detail: "2 holding" }, body: BODY }}
      />
    );
    const names = screen
      .getAllByRole("button")
      .map((button) => button.textContent);
    expect(names).toEqual([
      "Lifting2 holding",
      "RunningDistance, pace, races",
      "BodyDown 1.2 kg since 24 Nov82.2 kg",
      "FoodCalories, macros, balance",
    ]);
  });

  it("reads a short figure aloud in full", () => {
    render(
      <AnalyticsGoDeeper
        onOpen={() => {}}
        rows={{
          lifting: {
            detail: "9 of 13 muscles on target",
            value: "3",
            unit: "bests",
            said: "3 new bests in the last 7 days",
          },
        }}
      />
    );
    expect(
      screen.getByRole("button", {
        name: /^Lifting\s*9 of 13 muscles on target\s*3 new bests in the last 7 days$/,
      })
    ).toBeInTheDocument();
  });

  it("opens the page its row names", () => {
    const onOpen = vi.fn();
    render(<AnalyticsGoDeeper onOpen={onOpen} />);
    fireEvent.click(screen.getByRole("button", { name: /^Running/ }));
    fireEvent.click(screen.getByRole("button", { name: /^Food/ }));
    expect(onOpen.mock.calls).toEqual([["running"], ["food"]]);
  });
});

/* Each row waits for its own reads and no other's (owner, 26 December 2026,
   §14bb): one flag used to hold all four behind the slowest. */
describe("AnalyticsGoDeeper: each row on its own", () => {
  const meals = "your meals";

  it("shows what is in while another row is still out, and opens either", () => {
    const onOpen = vi.fn();
    render(
      <AnalyticsGoDeeper
        onOpen={onOpen}
        rows={{ body: BODY }}
        reads={{ food: { state: "wait", what: meals } }}
      />
    );
    expect(rowOf("Body")).toHaveTextContent("82.2");
    // Nothing the read might take back is said while it is out.
    expect(rowOf("Food")).toHaveTextContent(/^Food\s*$/);
    fireEvent.click(screen.getByRole("button", { name: /^Food/ }));
    expect(onOpen).toHaveBeenCalledWith("food");
  });

  it("says a failed read on its own row, and reads that one again", () => {
    const onOpen = vi.fn();
    const onRetry = vi.fn();
    render(
      <AnalyticsGoDeeper
        onOpen={onOpen}
        onRetry={onRetry}
        rows={{ body: BODY, food: { detail: "Logged 3 of 30 days" } }}
        reads={{ food: { state: "fail", what: meals } }}
      />
    );
    const row = rowOf("Food");
    expect(row).toHaveTextContent("Couldn’t load your meals");
    expect(row).not.toHaveTextContent("Logged 3 of 30 days");
    expect(screen.getByRole("status")).toHaveTextContent(
      "Couldn’t load your meals."
    );
    expect(rowOf("Body")).toHaveTextContent("82.2");
    fireEvent.click(
      within(row).getByRole("button", { name: "Try again to load your meals" })
    );
    expect(onRetry.mock.calls).toEqual([["food"]]);
    expect(onOpen).not.toHaveBeenCalled();
    // Try again goes as the read starts: the focus stays on its row.
    expect(within(row).getByRole("button", { name: /^Food/ })).toHaveFocus();
  });

  it("offers Reload on a row that is taking too long", () => {
    render(
      <AnalyticsGoDeeper
        onOpen={() => {}}
        reads={{ running: { state: "slow", what: "your runs" } }}
      />
    );
    const row = rowOf("Running");
    expect(row).toHaveTextContent("Taking longer than usual");
    expect(
      within(row).getByRole("button", { name: "Reload to load your runs" })
    ).toBeInTheDocument();
  });

  it("keeps what it showed while the read is asked again, but not past a failure", () => {
    const page = (state: "ok" | "wait" | "fail") => (
      <AnalyticsGoDeeper
        onOpen={() => {}}
        rows={state === "ok" ? { body: BODY } : {}}
        reads={{ body: { state, what: "your weigh-ins" } }}
      />
    );
    const view = render(page("ok"));
    view.rerender(page("wait"));
    expect(rowOf("Body")).toHaveTextContent("82.2");
    view.rerender(page("fail"));
    expect(rowOf("Body")).toHaveTextContent("Couldn’t load your weigh-ins");
    view.rerender(page("wait"));
    expect(rowOf("Body")).toHaveTextContent(/^Body\s*$/);
  });
});

import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import RunIntensitySplitCard from "../RunIntensitySplitCard";

afterEach(() => cleanup());

/* The minutes and how they were measured, with no verdict and no target
   share (owner, 28 November). */
describe("RunIntensitySplitCard", () => {
  it("shows the easy and hard minutes and says nothing of them", () => {
    render(
      <RunIntensitySplitCard
        split={{
          easySeconds: 130 * 60,
          hardSeconds: 15 * 60,
          measuredRuns: 3,
          unmeasuredRuns: 0,
        }}
        rangeLabel="Last 30 days"
      />
    );
    const card = screen.getByRole("region", { name: "Easy and hard minutes" });
    expect(card).toHaveTextContent("Easy 130 min");
    expect(card).toHaveTextContent("Hard 15 min");
    expect(card).toHaveTextContent("Last 30 days");
    expect(card.textContent).not.toMatch(
      /80\/20|target|too hard|polari|high|balance|%/i
    );
    expect(screen.queryByText(/had neither/)).not.toBeInTheDocument();
  });

  it("says how many runs had nothing to measure by", () => {
    render(
      <RunIntensitySplitCard
        split={{
          easySeconds: 1800,
          hardSeconds: 0,
          measuredRuns: 1,
          unmeasuredRuns: 2,
        }}
        rangeLabel="Last 7 days"
      />
    );
    expect(screen.getByText(/runs had neither\./)).toBeInTheDocument();
  });
});

// @vitest-environment jsdom
/**
 * Run9's starter goal on Train: the week in weeks of nine, never a date,
 * one plain line on a repeated week, and none of a race plan's phase,
 * compressed or easier-week words.
 */
import { describe, it, expect, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import StarterGoalCard from "../StarterGoalCard";
import type { StarterProgress } from "@/features/program/starterProgress";
import { STARTER } from "@/test/journeyScreens";

const progress = (p: Partial<StarterProgress> = {}): StarterProgress => ({
  stage: 3,
  weekLabel: "Stage 3 of 9",
  toGoLabel: "7 stages to go",
  runsThisStage: 0,
  runsForTheStage: 2,
  needsYes: false,
  repeated: false,
  repeating: false,
  reached: false,
  ...p,
});

describe("StarterGoalCard", () => {
  it("opens Adjust this week, where something that hurts can be said (D2)", () => {
    const onAdjustWeek = vi.fn();
    render(
      <StarterGoalCard onAdjustWeek={onAdjustWeek} progress={progress()} />
    );
    fireEvent.click(screen.getByRole("button", { name: "Adjust this week" }));
    expect(onAdjustWeek).toHaveBeenCalledTimes(1);
  });

  it("says the stage is kept while the runs are eased or off (D2)", () => {
    render(
      <StarterGoalCard onAdjustWeek={vi.fn()} progress={progress()} paused />
    );
    expect(
      screen.getByText("Stage 3 is kept for when you’re better.")
    ).toBeInTheDocument();
    expect(screen.queryByText(/full run/i)).toBeNull();
  });

  it("names the goal and the week, in weeks to go", () => {
    render(<StarterGoalCard onAdjustWeek={vi.fn()} progress={progress()} />);
    expect(screen.getByText("30 minutes without stopping")).toBeInTheDocument();
    expect(
      screen.getByText("Stage 3 of 9 · 7 stages to go")
    ).toBeInTheDocument();
    expect(
      screen.queryByText(/compress|taper|base|build|easier|realign/i)
    ).not.toBeInTheDocument();
  });

  it("says once, plainly, that a week repeats", () => {
    render(
      <StarterGoalCard
        onAdjustWeek={vi.fn()}
        progress={progress({ repeated: true })}
      />
    );
    expect(
      screen.getByText("Same week again. Two full runs move you on.")
    ).toBeInTheDocument();
  });

  it("offers the week again, says when it is, and takes it back (E2)", () => {
    const repeat = vi.fn();
    const { rerender } = render(
      <StarterGoalCard onAdjustWeek={vi.fn()} progress={progress()} />
    );
    expect(screen.queryByText("Repeat this week")).not.toBeInTheDocument();
    rerender(
      <StarterGoalCard
        onAdjustWeek={vi.fn()}
        repeat={repeat}
        progress={progress()}
      />
    );
    fireEvent.click(screen.getByRole("button", { name: "Repeat this week" }));
    expect(repeat).toHaveBeenLastCalledWith(true);
    rerender(
      <StarterGoalCard
        onAdjustWeek={vi.fn()}
        repeat={repeat}
        progress={progress({ runsThisStage: 2, repeating: true })}
      />
    );
    expect(
      screen.getByText("Next week is this stage again.")
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Move on instead" }));
    expect(repeat).toHaveBeenLastCalledWith(false);
  });

  it("says what one full run leaves, with nothing about the one that didn't count", () => {
    const { rerender } = render(
      <StarterGoalCard
        onAdjustWeek={vi.fn()}
        progress={progress({ runsThisStage: 1, repeated: true })}
      />
    );
    expect(
      screen.getByText(
        "Same week again. One more full run, on another day, moves you on."
      )
    ).toBeInTheDocument();
    rerender(<StarterGoalCard onAdjustWeek={vi.fn()} progress={progress()} />);
    expect(screen.getByText("Two full runs move you on.")).toBeInTheDocument();
  });

  it("asks for the Yes the last stage waits on", () => {
    render(
      <StarterGoalCard
        onAdjustWeek={vi.fn()}
        progress={progress({ stage: 9, runsThisStage: 2, needsYes: true })}
      />
    );
    expect(screen.getByText(/^Two runs done\. If you ran all/)).toBeVisible();
    expect(screen.queryByText("You’ve done it.")).not.toBeInTheDocument();
  });

  it("says when the week is done, and when the goal is", () => {
    const { rerender } = render(
      <StarterGoalCard
        onAdjustWeek={vi.fn()}
        progress={progress({ runsThisStage: 2, repeated: true })}
      />
    );
    // The name the journey waits on (src/test/journeyScreens.ts).
    expect(screen.getByText(STARTER.weekDone)).toBeInTheDocument();
    expect(screen.queryByText(/Same week again/)).not.toBeInTheDocument();
    rerender(
      <StarterGoalCard
        onAdjustWeek={vi.fn()}
        progress={progress({
          stage: 9,
          weekLabel: "Stage 9 of 9",
          toGoLabel: "the last stage",
          runsThisStage: 2,
          reached: true,
        })}
      />
    );
    expect(screen.getByText("You’ve done it.")).toBeInTheDocument();
  });
});

import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import AdaptiveWarmupBar from "../AdaptiveWarmupBar";

describe("AdaptiveWarmupBar", () => {
  it("renders the learning label and the rounded percentage", () => {
    render(<AdaptiveWarmupBar fraction={0.5} stalled={false} />);
    expect(screen.getByText("Learning your metabolism")).toBeTruthy();
    expect(screen.getByText("50%")).toBeTruthy();
  });

  it("shows the keep-logging nudge only when stalled", () => {
    const { rerender } = render(
      <AdaptiveWarmupBar fraction={0.6} stalled={false} />
    );
    expect(screen.queryByText(/keep logging/i)).toBeNull();

    rerender(<AdaptiveWarmupBar fraction={0.6} stalled={true} />);
    expect(screen.getByText(/keep logging/i)).toBeTruthy();
  });

  it("clamps the percentage to 0..100", () => {
    const { rerender } = render(
      <AdaptiveWarmupBar fraction={-0.2} stalled={false} />
    );
    expect(screen.getByText("0%")).toBeTruthy();
    rerender(<AdaptiveWarmupBar fraction={1.5} stalled={false} />);
    expect(screen.getByText("100%")).toBeTruthy();
  });

  it("says the one thing it is waiting for, and never a count of it", () => {
    const { rerender } = render(
      <AdaptiveWarmupBar fraction={0} stalled={false} need="firstWeighIn" />
    );
    const lines = {
      firstWeighIn: "It starts with a weigh-in.",
      weighIns: "It needs more weigh-ins, a few a week.",
      food: "It needs food logged on more days.",
      wholeDays:
        "Some days may be only part logged. Open a day’s Details to mark it as partial.",
      time: "Keep logging. It takes about two weeks.",
    } as const;
    for (const [need, line] of Object.entries(lines)) {
      rerender(
        <AdaptiveWarmupBar
          fraction={0.4}
          stalled={false}
          need={need as keyof typeof lines}
        />
      );
      expect(screen.getByText(line)).toBeTruthy();
      // The window slides, so a count would go down by itself (Nutr2 Q2).
      expect(line).not.toMatch(/\d/);
    }
  });

  it("keeps the stalled words, with the action still beside them", () => {
    render(
      <AdaptiveWarmupBar
        fraction={0.6}
        stalled
        need="weighIns"
        action={<button type="button">Weigh in</button>}
      />
    );
    expect(
      screen.getByText("Keep logging meals and weigh-ins to keep learning.")
    ).toBeTruthy();
    expect(screen.queryByText(/more weigh-ins/)).toBeNull();
    expect(screen.getByRole("button", { name: "Weigh in" })).toBeTruthy();
  });
});

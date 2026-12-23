import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import PaceZoneBar from "../PaceZoneBar";

afterEach(cleanup);

describe("PaceZoneBar — live target pace indicator", () => {
  it("marks on-pace state cleanly when within tolerance", () => {
    const { container } = render(
      <PaceZoneBar currentPace={305} targetPace={300} tolerance={10} />
    );
    expect(screen.getByText("On pace")).toBeInTheDocument();
    expect(container.firstElementChild).toHaveAttribute("data-on-pace", "true");
    // The target's range lights in the run's coral, and only then: coral
    // never means "slow" (DS10 call 2).
    expect(screen.getByTestId("pace-target")).toHaveClass("bg-running");
  });

  it("says which way and by how much when off the pace", () => {
    const { rerender, container } = render(
      <PaceZoneBar currentPace={318} targetPace={300} tolerance={10} />
    );
    expect(container.firstElementChild).toHaveAttribute(
      "data-on-pace",
      "false"
    );
    const slowFig = screen.getByText("18");
    expect(slowFig).toHaveClass("font-figure", "tabular-nums");
    expect(slowFig.parentElement).toHaveTextContent(/^18 s slow$/);

    expect(screen.getByTestId("pace-target")).not.toHaveClass("bg-running");

    rerender(<PaceZoneBar currentPace={284} targetPace={300} tolerance={10} />);
    const fastFig = screen.getByText("16");
    expect(fastFig).toHaveClass("font-figure", "tabular-nums");
    expect(fastFig.parentElement).toHaveTextContent(/^16 s fast$/);
  });

  it("returns null when pace is unavailable", () => {
    const { container } = render(
      <PaceZoneBar currentPace={0} targetPace={300} tolerance={10} />
    );
    expect(container.firstChild).toBeNull();
  });
});

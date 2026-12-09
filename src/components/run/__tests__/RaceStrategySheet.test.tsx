import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";

vi.mock("@/lib/haptic", () => ({ haptic: vi.fn() }));
vi.mock("@/hooks/useDistanceUnit", () => ({
  useDistanceUnit: () => "km" as const,
}));

import RaceStrategySheet from "../RaceStrategySheet";

describe("RaceStrategySheet", () => {
  afterEach(() => cleanup());

  it("switches between distances, adjusts finish time, and shows fueling checklist for long races", () => {
    render(
      <RaceStrategySheet
        open
        onClose={vi.fn()}
        initialDistance="marathon"
        initialTargetTimeS={210 * 60}
      />
    );

    expect(screen.getAllByText("3:30:00").length).toBeGreaterThanOrEqual(2);
    expect(screen.getByText(/Fueling checklist/i)).toBeInTheDocument();
    expect(screen.getByText(/60–90 g\/hr/i)).toBeInTheDocument();

    fireEvent.click(
      screen.getByRole("button", { name: "Decrease target finish time" })
    );
    expect(screen.getAllByText("3:29:00").length).toBeGreaterThanOrEqual(2);

    // Switching to 5K hides the in-race gel schedule
    fireEvent.click(screen.getByRole("button", { name: "5K" }));
    expect(screen.queryByText(/Fueling checklist/i)).toBeNull();
    expect(screen.getByText(/Under 75 minutes/i)).toBeInTheDocument();
  });
});

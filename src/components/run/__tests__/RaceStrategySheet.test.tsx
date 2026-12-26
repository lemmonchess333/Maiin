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
    expect(screen.getByText(/Fuelling checklist/i)).toBeInTheDocument();
    expect(screen.getByText(/60–90 g\/hr/i)).toBeInTheDocument();

    fireEvent.click(
      screen.getByRole("button", { name: "Decrease target finish time" })
    );
    expect(screen.getAllByText("3:29:00").length).toBeGreaterThanOrEqual(2);

    // Switching to 5K hides the in-race gel schedule
    fireEvent.click(screen.getByRole("button", { name: "5K" }));
    expect(screen.queryByText(/Fuelling checklist/i)).toBeNull();
    expect(screen.getByText(/Under 75 minutes/i)).toBeInTheDocument();
  });
});

describe("RaceStrategySheet opened from a race plan", () => {
  const bournemouth = {
    distance: "half" as const,
    name: "Bournemouth Half Marathon",
    dateKey: "2027-10-10",
  };

  afterEach(() => {
    cleanup();
    localStorage.clear();
  });

  it("plans that race alone, with no other distances on offer", () => {
    render(
      <RaceStrategySheet
        open
        onClose={vi.fn()}
        initialTargetTimeS={110 * 60}
        race={bournemouth}
      />
    );

    expect(screen.getByText("Bournemouth Half Marathon")).toBeInTheDocument();
    for (const name of ["5K", "10K", "Half", "Marathon"]) {
      expect(screen.queryByRole("button", { name })).toBeNull();
    }
    expect(screen.getAllByText("1:50:00").length).toBeGreaterThanOrEqual(2);
  });

  it("offers two ways to pace it, and no Conservative", () => {
    render(<RaceStrategySheet open onClose={vi.fn()} race={bournemouth} />);

    expect(screen.getByRole("radio", { name: "Start easier" })).toBeChecked();
    expect(screen.getByRole("radio", { name: "Even" })).toBeInTheDocument();
    expect(screen.queryByText(/Conservative/)).toBeNull();
  });

  it("keeps the time and pacing chosen for the race once it is closed", () => {
    const { unmount } = render(
      <RaceStrategySheet
        open
        onClose={vi.fn()}
        initialTargetTimeS={110 * 60}
        race={bournemouth}
      />
    );
    fireEvent.click(
      screen.getByRole("button", { name: "Increase target finish time" })
    );
    fireEvent.click(screen.getByRole("radio", { name: "Even" }));
    unmount();

    render(
      <RaceStrategySheet
        open
        onClose={vi.fn()}
        initialTargetTimeS={110 * 60}
        race={bournemouth}
      />
    );
    expect(screen.getAllByText("1:51:00").length).toBeGreaterThanOrEqual(2);
    expect(screen.getByRole("radio", { name: "Even" })).toBeChecked();
  });

  it("starts another race from its own goal time, not the last race's choices", () => {
    const { unmount } = render(
      <RaceStrategySheet
        open
        onClose={vi.fn()}
        initialTargetTimeS={110 * 60}
        race={bournemouth}
      />
    );
    fireEvent.click(
      screen.getByRole("button", { name: "Increase target finish time" })
    );
    unmount();

    render(
      <RaceStrategySheet
        open
        onClose={vi.fn()}
        initialTargetTimeS={110 * 60}
        race={{ ...bournemouth, dateKey: "2028-10-08" }}
      />
    );
    expect(screen.getAllByText("1:50:00").length).toBeGreaterThanOrEqual(2);
  });
});

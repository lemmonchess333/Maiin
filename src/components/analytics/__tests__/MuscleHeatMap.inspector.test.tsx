import { afterEach, describe, expect, it, vi } from "vitest";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";

const hapticMock = vi.fn();
vi.mock("@/lib/haptic", () => ({
  haptic: (...args: unknown[]) => hapticMock(...args),
}));

import MuscleHeatMap from "../MuscleHeatMap";

afterEach(() => {
  cleanup();
  hapticMock.mockClear();
});

function selectedMuscles(container: HTMLElement): string[] {
  return Array.from(
    new Set(
      Array.from(container.querySelectorAll('path[data-selected="true"]')).map(
        (el) => el.getAttribute("data-muscle") ?? ""
      )
    )
  );
}

describe("MuscleHeatMap — tap-to-isolate anatomy & legend inspector", () => {
  it("isolates a muscle group on legend tap with set share & recovery readout, and clears on second tap or Show all", async () => {
    const { container } = render(
      <MuscleHeatMap
        data={{ Legs: 12, Chest: 8 }}
        recovery={{
          Legs: { status: "recovering", readyInDays: 2 },
          Chest: { status: "ready", readyInDays: 0 },
        }}
      />
    );

    expect(
      container.querySelectorAll('path[data-trained="true"]').length
    ).toBeGreaterThan(0);
    expect(selectedMuscles(container)).toEqual([]);
    expect(screen.queryByTestId("muscle-focus-readout")).toBeNull();

    const legsButton = screen.getByRole("button", { name: /Legs/i });
    expect(legsButton).toHaveAttribute("aria-pressed", "false");

    fireEvent.click(legsButton);
    expect(legsButton).toHaveAttribute("aria-pressed", "true");
    expect(selectedMuscles(container)).toContain("quadriceps");
    expect(selectedMuscles(container)).not.toContain("chest");
    expect(hapticMock).toHaveBeenCalledWith("select");

    const readout = screen.getByTestId("muscle-focus-readout");
    expect(readout.textContent).toContain("Legs");
    expect(readout.textContent).toContain("12 sets");
    expect(readout.textContent).toContain("60% of volume");
    expect(readout.textContent).toContain("Ready in ~2d");

    // Clicking Show all restores all groups and collapses the readout
    fireEvent.click(screen.getByRole("button", { name: "Show all" }));
    expect(selectedMuscles(container)).toEqual([]);
    await waitFor(() =>
      expect(screen.queryByTestId("muscle-focus-readout")).toBeNull()
    );
  });

  it("isolates a group when tapping its muscle directly on the body diagram", () => {
    const { container } = render(
      <MuscleHeatMap
        data={{ Legs: 12, Chest: 8 }}
        recovery={{ Chest: { status: "ready", readyInDays: 0 } }}
      />
    );

    const chestPath = container.querySelector('path[data-muscle="chest"]');
    expect(chestPath).not.toBeNull();
    fireEvent.click(chestPath!);

    const readout = screen.getByTestId("muscle-focus-readout");
    expect(readout.textContent).toContain("Chest");
    expect(readout.textContent).toContain("40% of volume");
    expect(readout.textContent).toContain("Recovered");
    expect(selectedMuscles(container)).toEqual(["chest"]);
  });

  it("keeps compact variant non-interactive so overview cards remain single tap targets", () => {
    const { container } = render(
      <MuscleHeatMap variant="compact" data={{ Legs: 12, Chest: 8 }} />
    );
    const chestPath = container.querySelector('path[data-muscle="chest"]');
    expect(chestPath).not.toBeNull();
    fireEvent.click(chestPath!);
    expect(screen.queryByTestId("muscle-focus-readout")).toBeNull();
    expect(screen.queryByRole("button")).toBeNull();
  });
});

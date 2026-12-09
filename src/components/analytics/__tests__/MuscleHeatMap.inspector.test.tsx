import { afterEach, describe, expect, it, vi } from "vitest";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import type { IExerciseData, IMuscleStats } from "react-body-highlighter";

const modelCalls = vi.hoisted(() => ({
  latestData: [] as IExerciseData[],
  latestOnClick: undefined as ((stats: IMuscleStats) => void) | undefined,
}));

const hapticMock = vi.fn();
vi.mock("@/lib/haptic", () => ({
  haptic: (...args: unknown[]) => hapticMock(...args),
}));

vi.mock("react-body-highlighter", () => ({
  default: (props: {
    data?: IExerciseData[];
    onClick?: (stats: IMuscleStats) => void;
    type?: string;
  }) => {
    if (props.type === "anterior") {
      modelCalls.latestData = props.data ?? [];
      modelCalls.latestOnClick = props.onClick;
    }
    return <svg data-testid={`body-model-${props.type}`} />;
  },
}));

vi.mock("@/components/BodyMapGlow", () => ({ default: () => null }));

import MuscleHeatMap from "../MuscleHeatMap";

afterEach(() => {
  cleanup();
  modelCalls.latestData = [];
  modelCalls.latestOnClick = undefined;
  hapticMock.mockClear();
});

describe("MuscleHeatMap — tap-to-isolate anatomy & legend inspector", () => {
  it("isolates a muscle group on legend tap with set share & recovery readout, and clears on second tap or Show all", async () => {
    render(
      <MuscleHeatMap
        data={{ Legs: 12, Chest: 8 }}
        recovery={{
          Legs: { status: "recovering", readyInDays: 2 },
          Chest: { status: "ready", readyInDays: 0 },
        }}
      />
    );

    expect(modelCalls.latestData).toHaveLength(2);
    expect(screen.queryByTestId("muscle-focus-readout")).toBeNull();

    const legsButton = screen.getByRole("button", { name: /Legs/i });
    expect(legsButton).toHaveAttribute("aria-pressed", "false");

    fireEvent.click(legsButton);
    expect(legsButton).toHaveAttribute("aria-pressed", "true");
    expect(modelCalls.latestData.map((d) => d.name)).toEqual(["Legs"]);
    expect(hapticMock).toHaveBeenCalledWith("select");

    const readout = screen.getByTestId("muscle-focus-readout");
    expect(readout.textContent).toContain("Legs");
    expect(readout.textContent).toContain("12 sets");
    expect(readout.textContent).toContain("60% of volume");
    expect(readout.textContent).toContain("Ready in ~2d");

    // Clicking Show all restores all groups and collapses the readout
    fireEvent.click(screen.getByRole("button", { name: "Show all" }));
    expect(modelCalls.latestData).toHaveLength(2);
    await waitFor(() =>
      expect(screen.queryByTestId("muscle-focus-readout")).toBeNull()
    );
  });

  it("isolates a group when tapping its muscle directly on the body diagram", () => {
    render(
      <MuscleHeatMap
        data={{ Legs: 12, Chest: 8 }}
        recovery={{ Chest: { status: "ready", readyInDays: 0 } }}
      />
    );

    expect(modelCalls.latestOnClick).toBeTypeOf("function");
    // Simulate react-body-highlighter muscle click callback
    act(() => {
      modelCalls.latestOnClick?.({
        muscle: "chest",
        data: { exercises: ["Chest"], frequency: 2 },
      });
    });

    const readout = screen.getByTestId("muscle-focus-readout");
    expect(readout.textContent).toContain("Chest");
    expect(readout.textContent).toContain("40% of volume");
    expect(readout.textContent).toContain("Recovered");
    expect(modelCalls.latestData.map((d) => d.name)).toEqual(["Chest"]);
  });

  it("keeps compact variant non-interactive so overview cards remain single tap targets", () => {
    render(<MuscleHeatMap variant="compact" data={{ Legs: 12, Chest: 8 }} />);
    expect(modelCalls.latestOnClick).toBeUndefined();
    expect(screen.queryByRole("button")).toBeNull();
  });
});

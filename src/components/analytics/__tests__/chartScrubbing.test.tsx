import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { THEME } from "@/lib/theme";
import type { PerformanceWeekDoc } from "@/lib/performanceTypes";

const hapticMock = vi.fn();
vi.mock("@/lib/haptic", () => ({
  haptic: (...args: unknown[]) => hapticMock(...args),
}));
vi.mock("@/hooks/useChartEntrance", () => ({
  useChartEntrance: () => ({ current: null }),
}));
vi.mock("recharts", () => {
  const Pass = ({ children }: { children?: ReactNode }) => (
    <div>{children}</div>
  );
  const Noop = () => null;
  return {
    ResponsiveContainer: Pass,
    LineChart: Pass,
    AreaChart: Pass,
    Area: Noop,
    Line: Noop,
    XAxis: Noop,
    YAxis: Noop,
    CartesianGrid: Noop,
    ReferenceArea: Noop,
    Tooltip: Noop,
  };
});

import ExerciseProgressChart from "../ExerciseProgressChart";
import PerformanceIndexChart from "../PerformanceIndexChart";

afterEach(() => {
  cleanup();
  hapticMock.mockClear();
});

function mockBox(el: HTMLElement, width: number, height = 180) {
  el.getBoundingClientRect = () =>
    ({
      left: 0,
      top: 0,
      width,
      height,
      right: width,
      bottom: height,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    }) as DOMRect;
}

describe("thumb-free touch scrubbing on progress & score charts", () => {
  it("ExerciseProgressChart pins date, value, delta, and Best chip on scrub with haptic ticks", () => {
    render(
      <ExerciseProgressChart
        accent={THEME.lifting}
        metricLabel="Max weight"
        unit="kg"
        data={[
          { date: "2026-08-01", value: 80, isPR: false },
          { date: "2026-08-08", value: 85, isPR: false },
          { date: "2026-08-15", value: 90, isPR: true },
        ]}
      />
    );

    expect(screen.queryByTestId("exercise-scrub-readout")).toBeNull();
    const surface = screen.getByTestId("exercise-progress-scrub-surface");
    // Plot width = 252 - 40 - 12 = 200
    mockBox(surface, 252);

    // Drag to last point (PR, +10 kg vs start)
    fireEvent.pointerDown(surface, { clientX: 240, clientY: 80, pointerId: 1 });
    const readout = screen.getByTestId("exercise-scrub-readout");
    expect(readout.textContent).toContain("90 kg");
    expect(readout.textContent).toContain("+10 kg");
    expect(readout.textContent).toContain("Best");
    expect(hapticMock).toHaveBeenCalledWith("select");

    // Drag back to first point (80 kg, no delta or Best)
    fireEvent.pointerMove(surface, { clientX: 40, clientY: 80, pointerId: 1 });
    expect(screen.getByTestId("exercise-scrub-readout").textContent).toContain(
      "80 kg"
    );
    expect(
      screen.getByTestId("exercise-scrub-readout").textContent
    ).not.toContain("Best");

    // Release clears readout
    fireEvent.pointerUp(surface, { pointerId: 1 });
    expect(screen.queryByTestId("exercise-scrub-readout")).toBeNull();
  });

  it("PerformanceIndexChart pins weekly score and Lift/Run/Recovery breakdown while scrubbing", () => {
    const weeks: PerformanceWeekDoc[] = [
      {
        weekKey: "2026-08-03",
        performanceIndex: 62,
        breakdown: { liftLoadScore: 55, runLoadScore: 60, recoveryScore: 70 },
      },
      {
        weekKey: "2026-08-10",
        performanceIndex: 78,
        breakdown: { liftLoadScore: 81, runLoadScore: 74, recoveryScore: 79 },
      },
    ] as unknown as PerformanceWeekDoc[];

    render(<PerformanceIndexChart weeks={weeks} />);
    expect(screen.getByText("0–100 · 2 scores")).toBeInTheDocument();
    expect(screen.queryByTestId("pi-scrub-readout")).toBeNull();

    const surface = screen.getByTestId("pi-scrub-surface");
    // Plot width = 236 - 32 - 4 = 200
    mockBox(surface, 236);

    fireEvent.pointerDown(surface, { clientX: 232, clientY: 80, pointerId: 1 });
    expect(screen.getByTestId("pi-scrub-readout").textContent).toContain("78");
    const breakdown = screen.getByTestId("pi-scrub-breakdown");
    expect(breakdown.textContent).toContain("Lift 81");
    expect(breakdown.textContent).toContain("Run 74");
    expect(breakdown.textContent).toContain("Recovery 79");
    expect(hapticMock).toHaveBeenCalledWith("select");

    fireEvent.pointerUp(surface, { pointerId: 1 });
    expect(screen.queryByTestId("pi-scrub-readout")).toBeNull();
    expect(screen.getByText("0–100 · 2 scores")).toBeInTheDocument();
  });
});

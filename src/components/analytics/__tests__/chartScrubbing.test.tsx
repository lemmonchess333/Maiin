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

import { useState } from "react";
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
  /* The one lift's chart chooses instead: what is chosen stays when the
     finger lifts, and the page's own figure says it (owner, 26 December
     2026, §14bb). */
  describe("ExerciseProgressChart", () => {
    const DATA = [
      { id: "a", date: "2026-08-01", value: 80, isPR: false },
      { id: "b", date: "2026-08-08", value: 85, isPR: false },
      { id: "c", date: "2026-08-15", value: 90, isPR: true },
      { id: "d", date: "2026-08-22", value: 88, isPR: false },
      { id: "e", date: "2026-08-29", value: 89, isPR: false },
    ];
    function Chosen({ onChoose }: { onChoose?: (i: number) => void }) {
      const [chosen, setChosen] = useState(DATA.length - 1);
      return (
        <ExerciseProgressChart
          accent={THEME.lifting}
          metricLabel="Max weight"
          unit="kg"
          data={DATA}
          chosen={chosen}
          onChoose={(i) => {
            setChosen(i);
            onChoose?.(i);
          }}
        />
      );
    }
    const chosen = () =>
      document
        .querySelector("[data-chosen-point]")!
        .getAttribute("data-chosen-point");
    // The plot is 40 px in from the left and 14 from the right: 200 wide.
    const surface = () => {
      const el = screen.getByTestId("exercise-progress-scrub-surface");
      mockBox(el, 254);
      return el;
    };

    it("follows a finger with a tick a session, and keeps the one it leaves on", () => {
      const onChoose = vi.fn();
      render(<Chosen onChoose={onChoose} />);
      const el = surface();
      fireEvent.pointerDown(el, {
        clientX: 240,
        clientY: 80,
        pointerId: 1,
        isPrimary: true,
      });
      fireEvent.pointerMove(el, {
        clientX: 190,
        clientY: 80,
        pointerId: 1,
        isPrimary: true,
      });
      expect(chosen()).toBe("d");
      expect(hapticMock).toHaveBeenCalledWith("select");
      fireEvent.pointerMove(el, {
        clientX: 141,
        clientY: 80,
        pointerId: 1,
        isPrimary: true,
      });
      expect(chosen()).toBe("c");
      fireEvent.pointerUp(el, {
        clientX: 141,
        clientY: 80,
        pointerId: 1,
        isPrimary: true,
      });
      expect(chosen()).toBe("c");
      expect(screen.getByTestId("chosen-date")).toHaveTextContent("15 Aug");
      // Nothing is asked for twice.
      expect(onChoose.mock.calls).toEqual([[3], [2]]);
    });

    it("chooses the nearest session on a tap", () => {
      render(<Chosen />);
      const el = surface();
      fireEvent.pointerDown(el, {
        clientX: 95,
        clientY: 80,
        pointerId: 1,
        isPrimary: true,
      });
      // Not yet: it may be the start of a scroll.
      expect(chosen()).toBe("e");
      fireEvent.pointerUp(el, {
        clientX: 95,
        clientY: 80,
        pointerId: 1,
        isPrimary: true,
      });
      expect(chosen()).toBe("b");
    });

    it("leaves the choice alone when the touch becomes a scroll", () => {
      render(<Chosen />);
      const el = surface();
      fireEvent.pointerDown(el, {
        clientX: 95,
        clientY: 80,
        pointerId: 1,
        isPrimary: true,
      });
      fireEvent.pointerMove(el, {
        clientX: 96,
        clientY: 95,
        pointerId: 1,
        isPrimary: true,
      });
      fireEvent.pointerCancel(el, { pointerId: 1, isPrimary: true });
      expect(chosen()).toBe("e");
      expect(hapticMock).not.toHaveBeenCalled();
    });

    it("keeps the gold best on the line while another is chosen", () => {
      const { container } = render(<Chosen />);
      expect(container.querySelector("[data-best-point]")).not.toBeNull();
      fireEvent.change(screen.getByRole("slider"), { target: { value: "2" } });
      expect(chosen()).toBe("c");
      expect(screen.getByRole("slider")).toHaveAttribute(
        "aria-valuetext",
        "15 Aug, 90 kg, best"
      );
    });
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

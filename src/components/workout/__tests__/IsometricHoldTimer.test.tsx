import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";

const hapticMock = vi.fn();
vi.mock("@/lib/haptic", () => ({
  haptic: (...args: unknown[]) => hapticMock(...args),
}));
vi.mock("@/hooks/useReducedMotion", () => ({ useReducedMotion: () => true }));

import IsometricHoldTimer from "../IsometricHoldTimer";

describe("IsometricHoldTimer", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-06-01T10:00:00Z"));
    hapticMock.mockClear();
  });

  afterEach(() => {
    vi.useRealTimers();
    cleanup();
  });

  it("counts hold duration from wall clock, ticks 3-2-1 into restOver at target, and applies elapsed seconds", () => {
    const onApply = vi.fn();
    render(<IsometricHoldTimer targetSeconds={10} onApplySeconds={onApply} />);

    expect(screen.getByTestId("hold-timer-readout")).toHaveTextContent("0 s");
    const startBtn = screen.getByRole("button", { name: "Start hold" });
    // Secondary control so WorkoutSession's bottom Log set remains the one filled button (§14x).
    expect(startBtn.className).not.toMatch(/(^|\s)bg-foreground/);

    fireEvent.click(startBtn);
    act(() => {
      vi.advanceTimersByTime(6_000);
    });
    expect(screen.getByTestId("hold-timer-readout")).toHaveTextContent("6 s");
    expect(hapticMock).not.toHaveBeenCalledWith("tick");
    expect(hapticMock).not.toHaveBeenCalledWith("restOver");

    act(() => {
      vi.advanceTimersByTime(5_000);
    });
    expect(screen.getByTestId("hold-timer-readout")).toHaveTextContent("11 s");
    expect(screen.getByText("Target reached")).toBeInTheDocument();
    expect(
      hapticMock.mock.calls.filter(([name]) => name === "tick")
    ).toHaveLength(3);
    expect(hapticMock).toHaveBeenCalledWith("restOver");

    fireEvent.click(screen.getByRole("button", { name: "Use 11 s" }));
    expect(onApply).toHaveBeenCalledWith(11);

    fireEvent.click(screen.getByRole("button", { name: "Reset hold timer" }));
    expect(screen.getByTestId("hold-timer-readout")).toHaveTextContent("0 s");
  });

  /** The timer on a set's row: "Use" writes there, and the row's figure
   *  comes back as the target. */
  function onRow(targetSeconds: number) {
    const onApplySeconds = vi.fn();
    const view = render(
      <IsometricHoldTimer
        targetSeconds={targetSeconds}
        onApplySeconds={onApplySeconds}
      />
    );
    onApplySeconds.mockImplementation((next: number) =>
      view.rerender(
        <IsometricHoldTimer
          targetSeconds={next}
          onApplySeconds={onApplySeconds}
        />
      )
    );
    return onApplySeconds;
  }

  it("keeps its target once the seconds held are on the row, and Reset puts it back", () => {
    const onApplySeconds = onRow(30);
    fireEvent.click(screen.getByRole("button", { name: "Start hold" }));
    act(() => {
      vi.advanceTimersByTime(24_000);
    });
    fireEvent.click(screen.getByRole("button", { name: "Use 24 s" }));
    // 24 s is what was held, not what was asked for.
    expect(screen.queryByText("Target reached")).toBeNull();
    expect(screen.getByText("30 s")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Reset hold timer" }));
    expect(onApplySeconds).toHaveBeenLastCalledWith(30);
    expect(screen.getByText("30 s")).toBeInTheDocument();
  });

  it("leaves the row alone at a reset when nothing was put there", () => {
    const onApplySeconds = onRow(30);
    fireEvent.click(screen.getByRole("button", { name: "Start hold" }));
    act(() => {
      vi.advanceTimersByTime(5_000);
    });
    fireEvent.click(screen.getByRole("button", { name: "Reset hold timer" }));
    expect(onApplySeconds).not.toHaveBeenCalled();
  });

  it("writes a target past a minute as a clock", () => {
    onRow(75);
    expect(screen.getByText("1:15")).toBeInTheDocument();
  });
});

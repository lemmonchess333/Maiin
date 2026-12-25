import { createRef } from "react";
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

import IsometricHoldTimer, {
  type HoldTimerHandle,
} from "../IsometricHoldTimer";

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

  /** The timer as the workout holds it: the bar's button calls `toggle`,
   *  and the row takes the seconds. */
  function hold(targetSeconds = 10) {
    const onApplySeconds = vi.fn();
    const onState = vi.fn();
    const ref = createRef<HoldTimerHandle>();
    const props = { ref, onApplySeconds, onState };
    const view = render(
      <IsometricHoldTimer {...props} targetSeconds={targetSeconds} />
    );
    return {
      onApplySeconds,
      onState,
      toggle: () => act(() => ref.current!.toggle()),
      /** The row changed: a stop wrote its seconds there. */
      setTarget: (next: number) =>
        view.rerender(<IsometricHoldTimer {...props} targetSeconds={next} />),
      unmount: view.unmount,
    };
  }
  const readout = () => screen.getByTestId("hold-timer-readout");

  it("counts hold duration from wall clock and ticks 3-2-1 into restOver at target", () => {
    const { toggle } = hold();
    expect(readout()).toHaveTextContent("0 s");
    // The bar's button starts it: nothing in here does, before a stop.
    expect(screen.queryByRole("button")).toBeNull();

    toggle();
    act(() => {
      vi.advanceTimersByTime(6_000);
    });
    expect(readout()).toHaveTextContent("6 s");
    expect(hapticMock).not.toHaveBeenCalledWith("tick");
    expect(hapticMock).not.toHaveBeenCalledWith("restOver");

    act(() => {
      vi.advanceTimersByTime(5_000);
    });
    expect(readout()).toHaveTextContent("11 s");
    expect(screen.getByText("Target reached")).toBeInTheDocument();
    expect(
      hapticMock.mock.calls.filter(([name]) => name === "tick")
    ).toHaveLength(3);
    expect(hapticMock).toHaveBeenCalledWith("restOver");
  });

  it("puts the seconds held on the row at a stop, and keeps its target", () => {
    const { toggle, setTarget, onApplySeconds, onState } = hold(30);
    toggle();
    act(() => {
      vi.advanceTimersByTime(24_000);
    });
    expect(onState).toHaveBeenLastCalledWith({ running: true, seconds: 24 });
    toggle();
    expect(onApplySeconds).toHaveBeenLastCalledWith(24);
    expect(onState).toHaveBeenLastCalledWith({ running: false, seconds: 24 });
    setTarget(24);
    // 24 s is what was held, not what was asked for.
    expect(screen.queryByText("Target reached")).toBeNull();
    expect(screen.getByText("30 s")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Reset hold timer" }));
    expect(readout()).toHaveTextContent("0 s");
    expect(onApplySeconds).toHaveBeenLastCalledWith(30);
  });

  it("leaves the set alone when a double tap starts and stops it", () => {
    const { toggle, onApplySeconds, onState } = hold(30);
    toggle();
    act(() => {
      vi.advanceTimersByTime(300);
    });
    toggle();
    expect(onApplySeconds).not.toHaveBeenCalled();
    expect(onState).toHaveBeenLastCalledWith({ running: false, seconds: 0 });
    expect(screen.queryByRole("button")).toBeNull();

    // And the next hold counts from nothing.
    toggle();
    act(() => {
      vi.advanceTimersByTime(12_000);
    });
    toggle();
    expect(onApplySeconds).toHaveBeenLastCalledWith(12);
  });

  it("writes a target past a minute as the bar's button does", () => {
    hold(75);
    expect(screen.getByText("1:15")).toBeInTheDocument();
  });

  it("goes on from where it stopped", () => {
    const { toggle } = hold(30);
    toggle();
    act(() => {
      vi.advanceTimersByTime(5_000);
    });
    toggle();
    fireEvent.click(screen.getByRole("button", { name: "Resume" }));
    act(() => {
      vi.advanceTimersByTime(3_000);
    });
    expect(readout()).toHaveTextContent("8 s");
  });

  it("hands the bar's button back when it goes", () => {
    const { onState, unmount } = hold();
    expect(onState).toHaveBeenLastCalledWith({ running: false, seconds: 0 });
    unmount();
    expect(onState).toHaveBeenLastCalledWith(null);
  });
});

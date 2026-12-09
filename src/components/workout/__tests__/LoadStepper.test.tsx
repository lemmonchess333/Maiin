import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";

const hapticMock = vi.fn();
vi.mock("@/lib/haptic", () => ({
  haptic: (...args: unknown[]) => hapticMock(...args),
}));

import LoadStepper from "../LoadStepper";

function renderStepper(overrides: Partial<Parameters<typeof LoadStepper>[0]> = {}) {
  const onLess = vi.fn();
  const onMore = vi.fn();
  const onChange = vi.fn();
  const view = render(
    <LoadStepper
      caption="Weight"
      unit="kg"
      value={60}
      inputLabel="Set 1 weight"
      inputMode="decimal"
      lessLabel="Decrease weight"
      moreLabel="Increase weight"
      disabled={false}
      onChange={onChange}
      onLess={onLess}
      onMore={onMore}
      {...overrides}
    />
  );
  return { ...view, onLess, onMore, onChange };
}

beforeEach(() => {
  hapticMock.mockReset();
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("LoadStepper — tap, dial tick, and accelerating hold-to-repeat", () => {
  it("steps once on click with haptic feedback and alternating dial tick classes", () => {
    const { onMore, onLess } = renderStepper();
    const input = screen.getByLabelText("Set 1 weight");
    const plus = screen.getByRole("button", { name: "Increase weight" });
    const minus = screen.getByRole("button", { name: "Decrease weight" });

    fireEvent.click(plus);
    expect(onMore).toHaveBeenCalledTimes(1);
    expect(hapticMock).toHaveBeenCalledWith("select");
    expect(input.className).toContain("ds-stepper-tick-up-b");

    fireEvent.click(plus);
    expect(onMore).toHaveBeenCalledTimes(2);
    expect(input.className).toContain("ds-stepper-tick-up-a");

    fireEvent.click(minus);
    expect(onLess).toHaveBeenCalledTimes(1);
    expect(input.className).toContain("ds-stepper-tick-down-b");

    // Direct typing clears the stepper dial tick class.
    fireEvent.change(input, { target: { value: "75" } });
    expect(input.className).not.toMatch(/ds-stepper-tick/);
  });

  it("repeats and accelerates while held, stops on pointerUp, and does not double-fire on trailing click", () => {
    vi.useFakeTimers();
    const { onMore } = renderStepper();
    const plus = screen.getByRole("button", { name: "Increase weight" });

    fireEvent.pointerDown(plus, { button: 0, pointerType: "touch" });
    // Still within initial 350ms hold delay
    act(() => {
      vi.advanceTimersByTime(340);
    });
    expect(onMore).toHaveBeenCalledTimes(0);

    // First hold tick at 350ms
    act(() => {
      vi.advanceTimersByTime(10);
    });
    expect(onMore).toHaveBeenCalledTimes(1);

    // 5 more ticks at 120ms = 600ms → total 6 ticks, then switches to 65ms cadence
    act(() => {
      vi.advanceTimersByTime(120 * 5);
    });
    expect(onMore).toHaveBeenCalledTimes(6);

    // Accelerated cadence: 3 ticks in 195ms (65ms each)
    act(() => {
      vi.advanceTimersByTime(65 * 3);
    });
    expect(onMore).toHaveBeenCalledTimes(9);

    // Releasing stops repeating, and the browser's trailing click does not add a 10th step.
    fireEvent.pointerUp(plus);
    fireEvent.click(plus);
    act(() => {
      vi.advanceTimersByTime(500);
    });
    expect(onMore).toHaveBeenCalledTimes(9);

    // A fresh single click afterwards works normally.
    fireEvent.click(plus);
    expect(onMore).toHaveBeenCalledTimes(10);
  });

  it("stops repeating immediately if the control becomes disabled mid-hold", () => {
    vi.useFakeTimers();
    const { onLess, rerender } = renderStepper({ canLess: true });
    const minus = screen.getByRole("button", { name: "Decrease weight" });

    fireEvent.pointerDown(minus, { button: 0, pointerType: "touch" });
    act(() => {
      vi.advanceTimersByTime(350);
    });
    expect(onLess).toHaveBeenCalledTimes(1);

    rerender(
      <LoadStepper
        caption="Weight"
        unit="kg"
        value={0}
        inputLabel="Set 1 weight"
        inputMode="decimal"
        lessLabel="Decrease weight"
        moreLabel="Increase weight"
        disabled={false}
        canLess={false}
        onChange={vi.fn()}
        onLess={onLess}
        onMore={vi.fn()}
      />
    );
    act(() => {
      vi.advanceTimersByTime(500);
    });
    expect(onLess).toHaveBeenCalledTimes(1);
  });
});

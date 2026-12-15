import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import { RangeInput } from "../RangeInput";

const hapticMock = vi.fn();
vi.mock("@/lib/haptic", () => ({
  haptic: (...args: unknown[]) => hapticMock(...args),
}));

afterEach(() => {
  cleanup();
  hapticMock.mockClear();
});

describe("RangeInput — hardware detent haptics & fill tracking", () => {
  it("fires a select haptic detent on each discrete value step and updates --range-pct", () => {
    const onChange = vi.fn();
    const { rerender } = render(
      <RangeInput
        aria-label="Run days"
        min={1}
        max={7}
        step={1}
        value={3}
        onChange={onChange}
      />
    );
    const slider = screen.getByRole("slider", { name: "Run days" });
    expect(slider.style.getPropertyValue("--range-pct")).toBe("33.3%");

    fireEvent.change(slider, { target: { value: "4" } });
    expect(hapticMock).toHaveBeenCalledTimes(1);
    expect(hapticMock).toHaveBeenCalledWith("select");
    expect(onChange).toHaveBeenCalledTimes(1);

    // Repeating the same step does not double-fire
    rerender(
      <RangeInput
        aria-label="Run days"
        min={1}
        max={7}
        step={1}
        value={4}
        onChange={onChange}
      />
    );
    fireEvent.change(slider, { target: { value: "4" } });
    expect(hapticMock).toHaveBeenCalledTimes(1);

    fireEvent.change(slider, { target: { value: "5" } });
    expect(hapticMock).toHaveBeenCalledTimes(2);
  });
});

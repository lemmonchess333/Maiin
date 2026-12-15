import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";

const hapticMock = vi.hoisted(() => vi.fn());
vi.mock("@/lib/haptic", () => ({ haptic: hapticMock }));

import { useDaySwipe } from "../useDaySwipe";

function Harness({
  canGoBack = true,
  canGoForward = true,
  onStep = vi.fn(),
  onChildClick = vi.fn(),
}: {
  canGoBack?: boolean;
  canGoForward?: boolean;
  onStep?: (delta: -1 | 1) => void;
  onChildClick?: () => void;
}) {
  const { bindProps } = useDaySwipe({ canGoBack, canGoForward, onStep });
  return (
    <div data-testid="swipe-zone" {...bindProps}>
      <button type="button" onClick={onChildClick}>
        Inner tap
      </button>
    </div>
  );
}

afterEach(() => {
  vi.useRealTimers();
  cleanup();
  vi.clearAllMocks();
});

describe("useDaySwipe", () => {
  it("steps to previous day on horizontal swipe right and next day on swipe left", () => {
    const onStep = vi.fn();
    render(<Harness onStep={onStep} />);
    const zone = screen.getByTestId("swipe-zone");

    // Swipe right -> previous day (-1)
    fireEvent.touchStart(zone, { touches: [{ clientX: 80, clientY: 100 }] });
    fireEvent.touchMove(zone, { touches: [{ clientX: 160, clientY: 104 }] });
    fireEvent.touchEnd(zone, {
      changedTouches: [{ clientX: 160, clientY: 104 }],
    });
    expect(onStep).toHaveBeenCalledWith(-1);

    // Swipe left -> next day (+1)
    fireEvent.touchStart(zone, { touches: [{ clientX: 180, clientY: 100 }] });
    fireEvent.touchMove(zone, { touches: [{ clientX: 100, clientY: 102 }] });
    fireEvent.touchEnd(zone, {
      changedTouches: [{ clientX: 100, clientY: 102 }],
    });
    expect(onStep).toHaveBeenCalledWith(1);
    expect(hapticMock).toHaveBeenCalledWith("light");
  });

  it("ignores vertical scrolling and does not step days", () => {
    const onStep = vi.fn();
    render(<Harness onStep={onStep} />);
    const zone = screen.getByTestId("swipe-zone");

    fireEvent.touchStart(zone, { touches: [{ clientX: 100, clientY: 100 }] });
    fireEvent.touchMove(zone, { touches: [{ clientX: 112, clientY: 160 }] });
    fireEvent.touchEnd(zone, {
      changedTouches: [{ clientX: 112, clientY: 160 }],
    });
    expect(onStep).not.toHaveBeenCalled();
  });

  it("respects canGoForward=false at Today and suppresses synthetic clicks after swipe", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-15T12:00:00Z"));
    const onStep = vi.fn();
    const onChildClick = vi.fn();
    render(
      <Harness
        canGoBack
        canGoForward={false}
        onStep={onStep}
        onChildClick={onChildClick}
      />
    );
    const zone = screen.getByTestId("swipe-zone");

    fireEvent.touchStart(zone, { touches: [{ clientX: 180, clientY: 100 }] });
    fireEvent.touchMove(zone, { touches: [{ clientX: 90, clientY: 100 }] });
    fireEvent.touchEnd(zone, {
      changedTouches: [{ clientX: 90, clientY: 100 }],
    });
    expect(onStep).not.toHaveBeenCalled();

    // Immediate synthetic click right after horizontal drag is swallowed.
    fireEvent.click(screen.getByRole("button", { name: "Inner tap" }));
    expect(onChildClick).not.toHaveBeenCalled();

    // A deliberate tap after the 250ms suppression window passes through.
    vi.advanceTimersByTime(300);
    fireEvent.click(screen.getByRole("button", { name: "Inner tap" }));
    expect(onChildClick).toHaveBeenCalledTimes(1);
  });
});

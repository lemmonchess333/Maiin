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
vi.mock("@/lib/restOutside", () => ({
  showRestOutside: () => () => {},
}));
vi.mock("@/lib/restTimerNotification", () => ({
  restNotificationDelaySeconds: () => null,
  scheduleRestEndNotification: vi.fn(),
  cancelRestEndNotification: vi.fn(),
}));

import WorkoutRestTimer from "../WorkoutRestTimer";

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-08-21T10:00:00Z"));
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  hapticMock.mockClear();
});

describe("WorkoutRestTimer — final 3-2-1 haptic countdown ticks", () => {
  it("ticks haptically at 3, 2, and 1 seconds remaining before restOver, and re-arms after extending", () => {
    const startedAt = Date.now();
    render(
      <WorkoutRestTimer
        startedAt={startedAt}
        initialTarget={5}
        onStop={vi.fn()}
      />
    );

    // 5s → 4s remaining: silent
    act(() => {
      vi.advanceTimersByTime(1000);
    });
    expect(hapticMock).not.toHaveBeenCalledWith("tick");

    // 3s, 2s, 1s remaining: one tick each
    act(() => {
      vi.advanceTimersByTime(1000);
    });
    act(() => {
      vi.advanceTimersByTime(1000);
    });
    act(() => {
      vi.advanceTimersByTime(1000);
    });
    expect(
      hapticMock.mock.calls.filter(([kind]) => kind === "tick")
    ).toHaveLength(3);
    expect(hapticMock).not.toHaveBeenCalledWith("restOver");

    // Extend by +15s while at 1s remaining → re-arms the 3-2-1 window
    fireEvent.click(screen.getByRole("button", { name: /add 15/i }));
    hapticMock.mockClear();

    // Advance 13s (still 3s remaining → ticks once)
    act(() => {
      vi.advanceTimersByTime(13_000);
    });
    expect(hapticMock).toHaveBeenCalledWith("tick");

    // Advance remaining 3s → restOver fires
    act(() => {
      vi.advanceTimersByTime(3000);
    });
    expect(hapticMock).toHaveBeenCalledWith("restOver");
  });
});

import { useState } from "react";
import {
  adjustRest,
  restartRestClock,
} from "@/features/program/liftRestActions";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within,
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
import { cancelRestEndNotification } from "@/lib/restTimerNotification";

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-08-21T10:00:00Z"));
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  hapticMock.mockClear();
});

function Timer({
  duration,
  expand = false,
}: {
  duration: number;
  expand?: boolean;
}) {
  const [clock, setClock] = useState(() => ({
    startedAt: Date.now(),
    target: duration,
  }));
  return (
    <WorkoutRestTimer
      startedAt={clock.startedAt}
      initialTarget={clock.target}
      expandOnStart={expand}
      onStop={vi.fn()}
      onExtend={(extra) =>
        setClock((prev) => adjustRest(prev, extra, Date.now()))
      }
      onRestart={(target) =>
        setClock((prev) => restartRestClock(prev, target, Date.now()))
      }
    />
  );
}

it("does not replay the rest-over cue on a cold launch after zero", () => {
  render(
    <WorkoutRestTimer
      startedAt={Date.now() - 105_000}
      initialTarget={90}
      onStop={vi.fn()}
      onExtend={vi.fn()}
      onRestart={vi.fn()}
    />
  );
  expect(hapticMock).not.toHaveBeenCalledWith("restOver");
});

it("cancels the notification a closed app left booked, so a rest picked up again ends once", () => {
  vi.mocked(cancelRestEndNotification).mockClear();
  render(
    <WorkoutRestTimer
      startedAt={Date.now() - 30_000}
      initialTarget={90}
      onStop={vi.fn()}
      onExtend={vi.fn()}
      onRestart={vi.fn()}
    />
  );
  expect(cancelRestEndNotification).toHaveBeenCalledTimes(1);
});

it("names 15 seconds with the unit spaced, on the dial as on the bar", () => {
  render(<Timer duration={90} expand />);
  const dial = within(screen.getByRole("dialog"));
  expect(
    dial.getByRole("button", { name: "Remove 15 seconds of rest" })
  ).toHaveTextContent("−15 s");
  expect(
    dial.getByRole("button", { name: "Add 15 seconds of rest" })
  ).toHaveTextContent("+15 s");
});

it("resets both the dial and restart interval for a preset and for extra time after zero", () => {
  render(<Timer duration={90} expand />);
  const dial = within(screen.getByRole("dialog"));
  const click = (name: string) =>
    fireEvent.click(dial.getByRole("button", { name }));
  const advance = (ms: number) =>
    act(() => {
      vi.advanceTimersByTime(ms);
    });
  advance(45_200);
  expect(dial.getByRole("timer")).toHaveTextContent("0:45");
  click("Rest options and quick presets");
  click("1:00");
  expect(dial.getByRole("timer")).toHaveTextContent("1:00");
  expect(dial.getByText("of 1:00")).toBeInTheDocument();
  advance(60_000);
  click("Restart rest");
  expect(dial.getByRole("timer")).toHaveTextContent("1:00");
  advance(90_000);
  click("Add 15 seconds of rest");
  expect(dial.getByRole("timer")).toHaveTextContent("0:15");
  expect(dial.getByText("of 0:15")).toBeInTheDocument();
  advance(15_000);
  click("Restart rest");
  expect(dial.getByRole("timer")).toHaveTextContent("0:15");
});

describe("WorkoutRestTimer — final 3-2-1 haptic countdown ticks", () => {
  it("ticks haptically at 3, 2, and 1 seconds remaining before restOver, and re-arms after extending", () => {
    render(<Timer duration={5} />);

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

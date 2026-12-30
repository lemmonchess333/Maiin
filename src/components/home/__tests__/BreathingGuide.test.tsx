import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import BreathingGuide from "../BreathingGuide";

const awake = vi.hoisted(() => ({ request: vi.fn(), release: vi.fn() }));
vi.mock("@/hooks/useWakeLock", () => ({ useWakeLock: () => awake }));
vi.mock("@/lib/haptic", () => ({ haptic: vi.fn() }));
vi.mock("@/hooks/useIsDarkTheme", () => ({ useIsDarkTheme: () => true }));

const click = (name: string) =>
  fireEvent.click(screen.getByRole("button", { name }));
const advance = (ms: number) =>
  act(() => {
    vi.advanceTimersByTime(ms);
  });

describe("a voluntary minute on a rest day", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers();
  });
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it("guides six four-in, six-out breaths, then stops and can start again", () => {
    const close = vi.fn();
    render(<BreathingGuide onClose={close} />);
    expect(screen.getByRole("status")).toHaveTextContent(
      "Breathe inRound 1 of 6"
    );
    advance(4100);
    expect(screen.getByRole("status")).toHaveTextContent("Breathe out");
    advance(6000);
    expect(screen.getByRole("status")).toHaveTextContent(
      "Breathe inRound 2 of 6"
    );
    advance(50000);
    expect(screen.getByRole("status")).toHaveTextContent("All done");
    expect(close).not.toHaveBeenCalled();
    click("Another minute");
    expect(screen.getByRole("status")).toHaveTextContent("Round 1 of 6");
    click("End session");
    expect(close).toHaveBeenCalledOnce();
  });

  it("keeps its place while paused, changing scenery and in the background", () => {
    render(<BreathingGuide onClose={vi.fn()} />);
    advance(5100);
    click("Pause");
    advance(60000);
    expect(screen.getByText("0:55")).toBeInTheDocument();
    click("Resume");
    click("Change landscape");
    expect(screen.getByRole("button", { name: "Summit" })).toHaveAttribute(
      "aria-pressed",
      "true"
    );
    click("Shoreline");
    expect(screen.getByRole("status")).toHaveTextContent("Paused");
    click("Resume");
    advance(1000);
    vi.spyOn(document, "hidden", "get").mockReturnValue(true);
    fireEvent(document, new Event("visibilitychange"));
    advance(60000);
    expect(screen.getByRole("status")).toHaveTextContent("Paused");
    expect(screen.getByText("0:54")).toBeInTheDocument();
  });

  it("keeps the screen awake for the minute and no longer", () => {
    render(<BreathingGuide onClose={vi.fn()} />);
    expect(awake.request).toHaveBeenCalledOnce();
    awake.release.mockClear();
    click("Pause");
    expect(awake.release).toHaveBeenCalledOnce();
    click("Resume");
    expect(awake.request).toHaveBeenCalledTimes(2);
    awake.release.mockClear();
    advance(61000);
    expect(screen.getByRole("status")).toHaveTextContent("All done");
    expect(awake.release).toHaveBeenCalledOnce();
  });
});

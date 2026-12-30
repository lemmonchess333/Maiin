/**
 * The paused run screen's two buttons. Resume stands where Pause was and is
 * the coral fill; Finish is the grey one it is while running, in the same
 * row. It was a red ring, which called finishing destructive, though
 * finishing keeps the run (red belongs to Discard, in its dialog).
 *
 * Finish is a hold (RunFast1 (6)): a hold ends the run, and a tap, a key or
 * a screen reader's activation opens "Finish run?", which keeps Discard and
 * Keep going. Until December 2026 it was called Stop here and Finish on the
 * running screen.
 */
import { describe, it, expect, vi, afterEach } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";

vi.mock("@/hooks/useDistanceUnit", () => ({
  useDistanceUnit: () => "km" as const,
}));
vi.mock("@/lib/haptic", () => ({ haptic: vi.fn() }));

import RunBottomSheet from "../RunBottomSheet";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const FINISH = "Hold to finish run";

function renderPaused() {
  const onStop = vi.fn();
  render(
    <RunBottomSheet
      elapsed={600}
      distance={1800}
      points={[]}
      formatTime={(s: number) =>
        `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`
      }
      onPause={vi.fn()}
      onLock={vi.fn()}
      isPaused
      onResume={vi.fn()}
      onStop={onStop}
      onDiscard={vi.fn()}
      weightKg={72}
    />
  );
  return { onStop };
}

describe("RunBottomSheet — the paused controls", () => {
  it("draws Finish grey, with no red", () => {
    renderPaused();
    const finish = screen.getByRole("button", { name: FINISH });
    const style = finish.getAttribute("style") ?? "";
    expect(style).toMatch(/rgba\(255,\s*255,\s*255/);
    expect(finish.outerHTML).not.toMatch(
      /239,\s*68,\s*68|#EF4444|destructive/i
    );
  });

  it("greys the clock and says it is paused", () => {
    renderPaused();
    const time = screen.getByTestId("run-hud-time");
    const style = time.getAttribute("style") ?? "";
    expect(style).not.toContain("hsl(var(--running-fill))");
    expect(style).not.toMatch(/text-shadow/);
    expect(screen.getAllByText("Paused").length).toBeGreaterThan(0);
    expect(screen.queryByText("Time")).toBeNull();
    // The calories say the unit the summary and the run page say.
    expect(screen.getByText("kcal")).toBeInTheDocument();
    expect(screen.queryByText("cal")).toBeNull();
  });

  it("leaves Resume the one coral fill", () => {
    renderPaused();
    const resume = screen.getByRole("button", { name: "Resume run" });
    expect(resume.getAttribute("style")).toContain("hsl(var(--running-fill))");
    const finish = screen.getByRole("button", { name: FINISH });
    expect(finish.getAttribute("style")).not.toContain(
      "hsl(var(--running-fill))"
    );
  });
});

describe("RunBottomSheet — the paused Finish is a hold", () => {
  it("names the gesture and keeps the word on screen in its name", () => {
    renderPaused();
    const finish = screen.getByRole("button", { name: FINISH });
    // The word on it is Finish, and the name holds the word.
    expect(screen.getByText("Finish")).toBeInTheDocument();
    expect(finish.getAttribute("aria-label")?.toLowerCase()).toContain(
      "finish"
    );
    expect(screen.queryByText("Stop")).toBeNull();
  });

  it("ends the run on a full hold, with no dialog", () => {
    let now = 0;
    const frames: FrameRequestCallback[] = [];
    vi.stubGlobal("performance", { now: () => now });
    vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => {
      frames.push(cb);
      return frames.length;
    });
    vi.stubGlobal("cancelAnimationFrame", () => {});
    const { onStop } = renderPaused();
    const finish = screen.getByRole("button", { name: FINISH });
    fireEvent.pointerDown(finish);
    now = 1600;
    frames.shift()?.(0);
    expect(onStop).toHaveBeenCalledTimes(1);
    fireEvent.pointerUp(finish);
    fireEvent.click(finish);
    expect(screen.queryByText("Finish run?")).toBeNull();
  });

  it("opens Finish run? on a tap, as it always has", () => {
    const { onStop } = renderPaused();
    fireEvent.click(screen.getByRole("button", { name: FINISH }));
    expect(screen.getByText("Finish run?")).toBeInTheDocument();
    expect(onStop).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Finish run" }));
    expect(onStop).toHaveBeenCalledTimes(1);
  });
});

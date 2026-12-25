import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import FlightTimeline from "../FlightTimeline";
import { createFlightClock } from "@/lib/flyover/clock";
import { SHAPE_STEPS, type RunShape } from "@/lib/flyover/shape";

afterEach(cleanup);

const HILL: RunShape = {
  kind: "elevation",
  heights: Array.from({ length: SHAPE_STEPS + 1 }, (_, i) =>
    Math.sin((i / SHAPE_STEPS) * Math.PI)
  ),
};

/** A flight whose clock is its share of the run, in thousandths. */
function timeline({ shape = HILL, disabled = false } = {}) {
  const clock = createFlightClock(0);
  const now = () => {
    const progress = clock.ms / 1_000;
    return {
      progress,
      distM: progress * 7_200,
      elapsedSec: progress * 2_160,
      climbShare: progress,
      paceSecPerKm: 300,
    };
  };
  const [onHold, onSeek] = [vi.fn(), vi.fn()];
  const view = render(
    <FlightTimeline
      run={{ distanceM: 7_200, avgPaceSecPerKm: 300, climbM: 64, unit: "km" }}
      shape={shape}
      best={{ fromM: 2_000, toM: 3_000 }}
      totalDistM={7_200}
      clock={clock}
      now={now}
      disabled={disabled}
      onHold={onHold}
      onSeek={onSeek}
    />
  );
  return { ...view, clock, onHold, onSeek, slider: screen.getByRole("slider") };
}

describe("the flight's timeline", () => {
  it("says where the flight is, and what had been done by there", () => {
    const { clock, slider } = timeline();
    act(() => clock.set(320));
    expect(slider).toHaveAttribute("aria-valuenow", "32");
    expect(slider).toHaveAttribute(
      "aria-valuetext",
      "2.3 km of 7.2 km, 11:31, 20 m up"
    );
  });

  it("moves by its keys, a twentieth of the run at a time", () => {
    const { clock, slider, onHold, onSeek } = timeline();
    act(() => clock.set(500));
    for (const key of ["ArrowRight", "ArrowLeft", "Home", "End"])
      fireEvent.keyDown(slider, { key });
    expect(onSeek.mock.calls.map(([to]) => to)).toEqual([0.55, 0.45, 0, 1]);
    expect(onHold).toHaveBeenCalledTimes(4);
    fireEvent.keyDown(slider, { key: "a" });
    expect(onSeek).toHaveBeenCalledTimes(4);
  });

  it("is not theirs to move while a video is made", () => {
    const { slider, onSeek } = timeline({ disabled: true });
    fireEvent.keyDown(slider, { key: "End" });
    fireEvent.pointerDown(slider);
    expect(onSeek).not.toHaveBeenCalled();
  });

  it("is the shape of the run, gold where it was fastest", () => {
    const { container } = timeline();
    expect(screen.getByText("Elevation")).toBeInTheDocument();
    const inks = [...container.querySelectorAll("path[stroke]")].map((path) =>
      path.getAttribute("stroke")
    );
    // What is to come, whole; then what is done, in its three parts.
    expect(inks).toEqual([
      "hsl(var(--stage-foreground))",
      "#FF5D7A",
      "#FFC44D",
      "#FF5D7A",
    ]);
  });

  it("is a plain rail with nothing to draw, and still a slider", () => {
    const { container, slider } = timeline({
      shape: { kind: "rail", heights: HILL.heights.map(() => 0.5) },
    });
    expect(slider).toBeInTheDocument();
    expect(screen.queryByText(/Elevation|Pace/)).toBeNull();
    expect(container.querySelector("path[fill-opacity]")).toBeNull();
  });
});

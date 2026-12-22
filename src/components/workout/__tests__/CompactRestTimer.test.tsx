import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import CompactRestTimer from "../CompactRestTimer";

/** The rest row between sets (DS3): the time left as a clock beside a ring
 *  that empties, and a plain "done" once it is over. */
describe("CompactRestTimer", () => {
  function row(seconds: number, target: number) {
    const onExtend = vi.fn();
    const onStop = vi.fn();
    const view = render(
      <CompactRestTimer
        seconds={seconds}
        target={target}
        onExtend={onExtend}
        onStop={onStop}
      />
    );
    return { ...view, onExtend, onStop };
  }

  it("reads the time left as minutes and seconds", () => {
    row(6, 90);
    const group = screen.getByRole("group", { name: "Rest timer" });
    expect(group).toHaveTextContent("1:24");
  });

  it("empties the ring as the rest runs down", () => {
    const { container, rerender } = row(0, 100);
    const arc = () =>
      Number(
        container
          .querySelectorAll("circle")[1]
          .getAttribute("stroke-dashoffset")
      );
    const full = arc();
    rerender(
      <CompactRestTimer
        seconds={50}
        target={100}
        onExtend={() => {}}
        onStop={() => {}}
      />
    );
    expect(full).toBe(0);
    expect(arc()).toBeCloseTo(Math.PI * 15, 5);
  });

  it("sweeps the arc through each second rather than stepping (Pol1)", () => {
    // A one-second linear transition on the offset, which the global
    // Reduce Motion rule in animations.css takes back to a step.
    const { container } = row(10, 90);
    const arc = container.querySelectorAll("circle")[1];
    expect(arc).toHaveClass(
      "transition-[stroke-dashoffset]",
      "duration-1000",
      "ease-linear"
    );
  });

  it("says the rest is done once it is over, in the status green", () => {
    const { container } = row(95, 90);
    const group = screen.getByRole("group", { name: "Rest timer" });
    expect(group).toHaveTextContent("Rest done");
    expect(group).toHaveTextContent("0:00");
    const arc = container.querySelectorAll("circle")[1];
    expect(arc).toHaveClass("stroke-success");
    // The green has to be drawn to be seen. An arc offset by its whole
    // length paints nothing, which is where an emptied ring leaves it.
    expect(Number(arc.getAttribute("stroke-dashoffset"))).toBe(0);
  });

  it("draws the full green ring on the second the rest runs out", () => {
    const { container } = row(90, 90);
    const arc = container.querySelectorAll("circle")[1];
    expect(arc).toHaveClass("stroke-success");
    expect(Number(arc.getAttribute("stroke-dashoffset"))).toBe(0);
  });

  it("draws the track in the rings' groove, which reads on the page", () => {
    // `stroke-muted` is a near-white tile colour in the light theme, lighter
    // than the workout page behind it, so the emptied part of the ring
    // disappeared there. ProgressRing's track is the groove Home's rings use.
    const { container } = row(10, 90);
    const track = container.querySelectorAll("circle")[0];
    expect(track).not.toHaveClass("stroke-muted");
    expect(track).toHaveAttribute(
      "stroke",
      "hsl(var(--muted-foreground) / 0.22)"
    );
  });

  it("draws the time left in the display register, the live screen's one (DS4)", () => {
    row(6, 90);
    const time = screen.getByText("1:24");
    expect(time).toHaveClass("ds-display-figure", "ds-display-rest");
    // In the text colour while it runs and once it is over: green at this
    // size would be the largest colour on the screen.
    expect(time).toHaveClass("text-foreground");
  });

  it("names the set that comes next beside its exercise's drawing", () => {
    render(
      <CompactRestTimer
        seconds={10}
        target={90}
        next={{ exerciseId: "bench-press", name: "Set 2", load: "15 kg × 10" }}
        onExtend={() => {}}
        onStop={() => {}}
      />
    );
    const group = screen.getByRole("group", { name: "Rest timer" });
    expect(group).toHaveTextContent("Next · Set 2");
    expect(group).toHaveTextContent("15 kg × 10");
    expect(group.querySelector("[data-thumb]")).not.toBeNull();
  });

  /* The Log button right under the row says "Log set 2 · 15 kg × 10", and a
     second line of it here cost the set table a row (build 38). */
  it("leaves the next set of the same lift to the Log button", () => {
    render(
      <CompactRestTimer
        seconds={10}
        target={90}
        next={{
          exerciseId: "bench-press",
          name: "Set 2",
          load: "15 kg × 10",
          sameExercise: true,
        }}
        onExtend={() => {}}
        onStop={() => {}}
      />
    );
    const group = screen.getByRole("group", { name: "Rest timer" });
    expect(group).not.toHaveTextContent("Next");
    expect(group).not.toHaveTextContent("15 kg × 10");
    expect(group.querySelector("[data-thumb]")).toBeNull();
  });

  it("says nothing of a next set when none is left", () => {
    row(10, 90);
    expect(
      screen.getByRole("group", { name: "Rest timer" })
    ).not.toHaveTextContent("Next");
  });

  it("adds or removes fifteen seconds and ends the rest", () => {
    const { onExtend, onStop } = row(10, 90);
    fireEvent.click(
      screen.getByRole("button", { name: "Remove 15 seconds of rest" })
    );
    expect(onExtend).toHaveBeenCalledWith(-15);
    fireEvent.click(
      screen.getByRole("button", { name: "Add 15 seconds of rest" })
    );
    expect(onExtend).toHaveBeenCalledWith(15);
    fireEvent.click(screen.getByRole("button", { name: "End rest" }));
    expect(onStop).toHaveBeenCalled();
  });

  it("hides the remove-15-seconds button once the rest is done", () => {
    row(90, 90);
    expect(
      screen.queryByRole("button", { name: "Remove 15 seconds of rest" })
    ).toBeNull();
  });

  it("toggles quick rest presets when tapping the countdown and jumps in one tap", () => {
    const { onExtend } = row(10, 90); // 80 s left
    const trigger = screen.getByRole("button", {
      name: /Rest time remaining 1:20/i,
    });
    expect(trigger).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(trigger);
    expect(trigger).toHaveAttribute("aria-expanded", "true");
    fireEvent.click(screen.getByRole("button", { name: "3:00" }));
    expect(onExtend).toHaveBeenCalledWith(100); // 180 - 80
    expect(trigger).toHaveAttribute("aria-expanded", "false");
  });
});

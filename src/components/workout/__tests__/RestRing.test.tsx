import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import RestRing from "../RestRing";

/** The rest in the drawing's place (owner, 5 December 2026): the time
 *  left as a clock in a ring that empties, and "Rest done" once over. */
describe("RestRing", () => {
  function ring(seconds: number, target: number) {
    const onExtend = vi.fn();
    const onStop = vi.fn();
    const view = render(
      <RestRing
        seconds={seconds}
        target={target}
        onExtend={onExtend}
        onStop={onStop}
      />
    );
    return { ...view, onExtend, onStop };
  }
  const arcOf = (container: HTMLElement) =>
    container.querySelectorAll("circle")[1];

  it("reads the time left as minutes and seconds", () => {
    ring(6, 90);
    const group = screen.getByRole("group", { name: "Rest timer" });
    expect(group).toHaveTextContent("Rest");
    expect(group).toHaveTextContent("1:24");
  });

  it("empties the ring as the rest runs down", () => {
    const { container, rerender } = ring(0, 100);
    const offset = () =>
      Number(arcOf(container).getAttribute("stroke-dashoffset"));
    const full = offset();
    rerender(
      <RestRing
        seconds={50}
        target={100}
        onExtend={() => {}}
        onStop={() => {}}
      />
    );
    expect(full).toBe(0);
    expect(offset()).toBeCloseTo(Math.PI * 108, 5);
  });

  it("sweeps the arc through each second rather than stepping", () => {
    // A one-second linear transition on the offset, which the global
    // Reduce Motion rule takes back to a step.
    const { container } = ring(10, 90);
    expect(arcOf(container)).toHaveClass(
      "transition-[stroke-dashoffset]",
      "duration-1000",
      "ease-linear"
    );
  });

  it("says the rest is done once it is over, whole and in the status green", () => {
    const { container } = ring(95, 90);
    const group = screen.getByRole("group", { name: "Rest timer" });
    expect(group).toHaveTextContent("Rest done");
    expect(group).toHaveTextContent("0:00");
    // An arc offset by its whole length paints nothing: the green has to
    // be drawn whole to be seen.
    expect(arcOf(container)).toHaveClass("stroke-success");
    expect(Number(arcOf(container).getAttribute("stroke-dashoffset"))).toBe(0);
  });

  it("draws the track in the rings' groove, which reads on the page", () => {
    const { container } = ring(10, 90);
    const track = container.querySelectorAll("circle")[0];
    expect(track).not.toHaveClass("stroke-muted");
    expect(track).toHaveAttribute(
      "stroke",
      "hsl(var(--muted-foreground) / 0.22)"
    );
  });

  it("draws the time left in the display register, in the text colour", () => {
    ring(6, 90);
    const time = screen.getByText("1:24");
    expect(time).toHaveClass("ds-display-figure", "ds-display-ring");
    expect(time).toHaveClass("text-foreground");
  });

  it("names another exercise's set under the ring, and not this one's", () => {
    const { rerender } = render(
      <RestRing
        seconds={10}
        target={90}
        next={{
          exerciseId: "lat-pulldown",
          exerciseName: "Lat Pulldown",
          name: "Set 1",
          load: "30 kg × 10",
        }}
        onExtend={() => {}}
        onStop={() => {}}
      />
    );
    const group = () => screen.getByRole("group", { name: "Rest timer" });
    expect(group()).toHaveTextContent("Next · Lat Pulldown · 30 kg × 10");
    // The set after this one is in the steppers under the ring already.
    rerender(
      <RestRing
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
    expect(group()).not.toHaveTextContent("Next");
  });

  it("adds or removes fifteen seconds and ends the rest", () => {
    const { onExtend, onStop } = ring(10, 90);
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
    ring(90, 90);
    expect(
      screen.queryByRole("button", { name: "Remove 15 seconds of rest" })
    ).toBeNull();
  });

  it("offers quick lengths from a tap on the time, and jumps in one tap", () => {
    const { onExtend } = ring(10, 90); // 80 s left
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

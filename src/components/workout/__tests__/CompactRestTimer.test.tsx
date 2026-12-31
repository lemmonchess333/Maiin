import { describe, it, expect, vi } from "vitest";
import {
  render,
  screen,
  fireEvent,
  act,
  within,
  waitFor,
} from "@testing-library/react";
import CompactRestTimer from "../CompactRestTimer";

/** The rest row between sets: the time left as a clock under a line that
 *  shortens, and a plain "done" once it is over. */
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

  const line = (container: HTMLElement) =>
    container.querySelector<HTMLElement>("[data-rest-line]")!;

  it("shortens the line as the rest runs down", () => {
    const { container, rerender } = row(0, 100);
    expect(line(container).style.transform).toBe("scaleX(1)");
    rerender(
      <CompactRestTimer
        seconds={50}
        target={100}
        onExtend={() => {}}
        onStop={() => {}}
      />
    );
    expect(line(container).style.transform).toBe("scaleX(0.5)");
  });

  it("runs the line through each second rather than stepping (Pol1)", () => {
    const { container } = row(10, 90);
    expect(line(container)).toHaveClass(
      "transition-transform",
      "duration-1000",
      "ease-linear",
      "motion-reduce:transition-none"
    );
  });

  it("says the rest is done once it is over, with the whole line green", () => {
    // From the second it runs out, not only past it.
    for (const seconds of [90, 95]) {
      const { container, unmount } = row(seconds, 90);
      const group = screen.getByRole("group", { name: "Rest timer" });
      expect(group).toHaveTextContent("Rest done");
      expect(group).toHaveTextContent("0:00");
      expect(line(container)).toHaveClass("bg-success");
      expect(line(container)).not.toHaveClass("bg-lifting");
      // An emptied line would paint no green at all.
      expect(line(container).style.transform).toBe("scaleX(1)");
      unmount();
    }
  });

  it("sets the time left in the app's own face, as every other number", () => {
    row(6, 90);
    const time = screen.getByText("1:24");
    expect(time).toHaveClass("font-figure", "tabular-nums", "text-foreground");
    expect(time.className).not.toMatch(/ds-display|italic/);
  });

  it("gives −15 s, +15 s, Skip rest and Undo set one shape", () => {
    // Skip rest and Undo set were purple words in the bar's own size (build
    // 40), the only bare words among the workout's buttons.
    render(
      <CompactRestTimer
        seconds={10}
        target={90}
        onExtend={() => {}}
        onStop={() => {}}
        onUndo={() => {}}
      />
    );
    const shapes = [
      "Remove 15 seconds of rest",
      "Add 15 seconds of rest",
      "Skip rest",
      "Undo last set",
    ].map((name) =>
      screen
        .getByRole("button", { name })
        .className.split(/\s+/)
        // How each behaves at the largest text differs; how it looks does not.
        .filter((c) => !c.startsWith("@max-"))
        .sort()
        .join(" ")
    );
    expect(new Set(shapes).size).toBe(1);
  });

  it("puts the word over its clock, in the small grey of a figure's word", () => {
    row(6, 90);
    const word = screen.getByText("Rest");
    expect(word).toHaveClass("text-xs", "text-muted-foreground");
    expect(
      word.compareDocumentPosition(screen.getByText("1:24")) &
        Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy();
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
    fireEvent.click(screen.getByRole("button", { name: "Skip rest" }));
    expect(onStop).toHaveBeenCalled();
  });

  it("hides the remove-15-seconds button once the rest is done", () => {
    row(90, 90);
    expect(
      screen.queryByRole("button", { name: "Remove 15 seconds of rest" })
    ).toBeNull();
  });

  it("opens presets from the expanded clock without closing the timer", () => {
    const onExtend = vi.fn();
    const onRestart = vi.fn();
    render(
      <CompactRestTimer
        seconds={10}
        target={90}
        onExtend={onExtend}
        onRestart={onRestart}
        onStop={vi.fn()}
      />
    );
    const trigger = screen.getByRole("button", {
      name: /Rest time remaining 1:20/i,
    });
    expect(trigger).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(trigger);
    expect(trigger).toHaveAttribute("aria-expanded", "true");
    fireEvent.click(
      screen.getByRole("button", { name: /Rest options and quick presets/ })
    );
    fireEvent.click(screen.getByRole("button", { name: "3:00" }));
    expect(onRestart).toHaveBeenCalledWith(180);
    expect(onExtend).not.toHaveBeenCalled();
    expect(trigger).toHaveAttribute("aria-expanded", "true");
  });
});

const lockScreen = vi.hoisted(() => ({
  tap: undefined as undefined | (() => void),
}));
vi.mock("@/lib/liftActivityLink", () => ({
  listenForLiftTap: (onTap: () => void) => {
    lockScreen.tap = onTap;
    return () => {
      lockScreen.tap = undefined;
    };
  },
}));
it("opens the paused dial from the Lock Screen but leaves an expired rest on the correct set", async () => {
  const props = {
    target: 90,
    seconds: 22,
    endsAt: Date.now() - 1000,
    onStop: vi.fn(),
    onExtend: vi.fn(),
    onToggle: vi.fn(),
  };
  const view = render(<CompactRestTimer {...props} paused />);
  act(() => lockScreen.tap?.());
  const dial = within(screen.getByRole("dialog", { name: "Between sets" }));
  expect(dial.getByRole("timer")).toHaveTextContent("1:08");
  expect(dial.getByRole("button", { name: "Resume timer" })).toBeEnabled();
  view.rerender(<CompactRestTimer {...props} />);
  act(() => lockScreen.tap?.());
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(props.onStop).not.toHaveBeenCalled();
  expect(props.onToggle).not.toHaveBeenCalled();
});

it("keeps exactly one lit stroke per remaining second for a 90-second rest", () => {
  const renderAt = (left: number) => (
    <CompactRestTimer
      target={90}
      seconds={90 - left}
      onStop={vi.fn()}
      onExtend={vi.fn()}
      expandOnStart
    />
  );
  const view = render(renderAt(90));
  for (const left of [90, 68, 58, 55, 29, 1, 0]) {
    view.rerender(renderAt(left));
    const strokes = Array.from(
      screen
        .getByRole("dialog")
        .querySelectorAll('path[stroke-linecap="round"]')
    );
    expect(strokes).toHaveLength(90);
    expect(
      strokes.filter(
        (path) => path.getAttribute("stroke") !== "var(--ds-dial-track)"
      )
    ).toHaveLength(left);
  }
});

it("restarts a completed rest without changing the saved set", () => {
  const onRestart = vi.fn(),
    onStop = vi.fn(),
    onUndo = vi.fn();
  render(
    <CompactRestTimer
      seconds={108}
      target={90}
      expandOnStart
      onExtend={vi.fn()}
      onStop={onStop}
      onUndo={onUndo}
      onRestart={onRestart}
    />
  );
  fireEvent.click(screen.getByRole("button", { name: "Restart rest" }));
  expect(onRestart).toHaveBeenCalledOnce();
  expect(onStop).not.toHaveBeenCalled();
  expect(onUndo).not.toHaveBeenCalled();
});

it("resets from the expired compact bar without discarding the set", () => {
  const onRestart = vi.fn();
  const onStop = vi.fn();
  render(
    <CompactRestTimer
      seconds={95}
      target={90}
      onExtend={vi.fn()}
      onStop={onStop}
      onRestart={onRestart}
    />
  );
  fireEvent.click(screen.getByRole("button", { name: "Reset rest" }));
  expect(onRestart).toHaveBeenCalledOnce();
  expect(onStop).not.toHaveBeenCalled();
});

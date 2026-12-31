/**
 * The Run screen's step shell heads each step with its effort (Run21 (1)),
 * including a session saved before steps carried a heading: a run resumed
 * mid-session plays the segments it was started with.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import IntervalStepShell from "../IntervalStepShell";
import type { SessionPlayer } from "@/hooks/useSessionPlayer";
import { segmentsFromTimeTrial, type SessionSegment } from "@/lib/runSegments";

vi.mock("@/hooks/useDistanceUnit", () => ({ useDistanceUnit: () => "km" }));

afterEach(cleanup);

function playerAt(segments: SessionSegment[], index: number): SessionPlayer {
  return {
    state: { index, phaseElapsed: 0, phaseDistanceCovered: 0 },
    segments,
    current: segments[index] ?? null,
    next: segments[index + 1] ?? null,
    isComplete: false,
    start: vi.fn(),
    checkpoint: null,
    restore: vi.fn(() => false),
    tick: vi.fn(),
    skip: vi.fn(),
    workPortion: () => null,
    workRanges: () => [],
    lapSplits: () => [],
  };
}

const step = (
  type: SessionSegment["type"],
  extra: Partial<SessionSegment> = {}
): SessionSegment => ({
  type,
  label: type,
  instruction: "",
  target: { kind: "duration", seconds: 60 },
  ...extra,
});

function headingAt(segments: SessionSegment[], index: number) {
  const { container } = render(
    <IntervalStepShell player={playerAt(segments, index)} onSkip={vi.fn()} />
  );
  const text = container.querySelector("[data-step-eyebrow]")?.textContent;
  cleanup();
  return text;
}

describe("IntervalStepShell — step headings", () => {
  it("shows the heading a step carries", () => {
    expect(
      headingAt([step("hard", { eyebrow: "QUICK AND RELAXED · REP 1/8" })], 0)
    ).toBe("Quick and relaxed · Rep 1 of 8");
  });

  it("gives a step saved without one its effort, never its type key", () => {
    const legacy = [
      step("warmup"),
      step("moderate"),
      step("moderate", { rep: 2, totalReps: 2 }),
      step("hard", { rep: 3, totalReps: 5 }),
      step("recovery", { rep: 3, totalReps: 5 }),
      step("recovery"),
      step("cooldown"),
    ];
    expect(legacy.map((_, i) => headingAt(legacy, i))).toEqual([
      "Easy",
      "Comfortably hard",
      "Comfortably hard · Block 2 of 2",
      "Hard · Rep 3 of 5",
      "Easy · After rep 3 of 5",
      "Easy",
      "Easy",
    ]);
  });
});

/* Run24 (4): no pace on a time trial. With the Run screen's interval band
   handed in, the trial read "5 km time trial at 4:36–4:43 /km" (audit H7). */
describe("IntervalStepShell — a time trial", () => {
  const trial = segmentsFromTimeTrial({
    distanceKm: 5,
    warmupSec: 900,
    cooldownSec: 600,
  });
  const band: [number, number] = [276, 283];

  it("shows the trial up next and running with no pace", () => {
    const warmup = render(
      <IntervalStepShell
        player={playerAt(trial, 0)}
        band={band}
        onSkip={vi.fn()}
      />
    );
    expect(screen.getByText("5 km time trial")).toBeInTheDocument();
    expect(warmup.container.textContent).not.toMatch(/\/km/);
    cleanup();
    const running = render(
      <IntervalStepShell
        player={playerAt(trial, 1)}
        band={band}
        onSkip={vi.fn()}
      />
    );
    expect(screen.getByText("5 km time trial")).toBeInTheDocument();
    expect(running.container.textContent).not.toMatch(/\/km/);
  });
});

describe("IntervalStepShell — a session of one step", () => {
  it("names no next step and offers no skip", () => {
    render(
      <IntervalStepShell
        player={playerAt([step("easy", { label: "Easy 30 min" })], 0)}
        onSkip={vi.fn()}
      />
    );
    expect(screen.getByText("Easy 30 min")).toBeInTheDocument();
    expect(screen.queryByText(/bring it home/)).toBeNull();
    expect(screen.queryByRole("button", { name: /skip/i })).toBeNull();
  });

  it("still closes a longer session on its last step", () => {
    render(
      <IntervalStepShell
        player={playerAt([step("warmup"), step("cooldown")], 1)}
        onSkip={vi.fn()}
      />
    );
    expect(screen.getByText("Last step. Bring it home.")).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Skip to the next step" })
    ).toBeInTheDocument();
  });
});

describe("IntervalStepShell — manual distance", () => {
  it("allows a single distance step to be completed explicitly without claiming live metres", () => {
    const onSkip = vi.fn();
    const player = playerAt(
      [step("hard", { target: { kind: "distance", meters: 400 } })],
      0
    );
    // Even a stale device distance must not read as measured distance remaining.
    player.state.phaseDistanceCovered = 200;
    const view = render(
      <IntervalStepShell
        player={player}
        onSkip={onSkip}
        manualDistance
        paused
      />
    );
    // The figure and its unit are two faces in one line, so the line is
    // read whole rather than as one text node.
    const line = (text: string) =>
      screen.queryByText(
        (_, el) => el?.tagName === "P" && el.textContent === text
      );
    expect(line("0.40 km target")).toBeInTheDocument();
    expect(line("200 m")).toBeNull();
    const complete = screen.getByRole("button", {
      name: "Mark distance step complete",
    });
    expect(complete).toBeDisabled();
    view.rerender(
      <IntervalStepShell player={player} onSkip={onSkip} manualDistance />
    );
    fireEvent.click(complete);
    expect(onSkip).toHaveBeenCalledOnce();
    view.rerender(
      <IntervalStepShell
        player={{ ...player, isComplete: true }}
        onSkip={onSkip}
        manualDistance
      />
    );
    expect(
      screen.getByText(
        "Finish the run and enter the distance covered to save it."
      )
    ).toBeInTheDocument();
  });
});

describe("IntervalStepShell — live distance formatting", () => {
  it("formats live metric steps >= 1 km in km and shorter reps in m", () => {
    const longStep = playerAt(
      [step("moderate", { target: { kind: "distance", meters: 5000 } })],
      0
    );
    const { rerender } = render(
      <IntervalStepShell player={longStep} onSkip={vi.fn()} />
    );
    const line = (text: string) =>
      screen.queryByText(
        (_, el) => el?.tagName === "P" && el.textContent === text
      );
    expect(line("5.00 km")).toBeInTheDocument();
    expect(line("5000 m")).toBeNull();

    const shortStep = playerAt(
      [step("hard", { target: { kind: "distance", meters: 400 } })],
      0
    );
    rerender(<IntervalStepShell player={shortStep} onSkip={vi.fn()} />);
    expect(line("400 m")).toBeInTheDocument();
  });
});

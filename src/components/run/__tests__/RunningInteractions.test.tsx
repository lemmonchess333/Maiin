import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { SessionPlayer } from "@/hooks/useSessionPlayer";
import { segmentsFromIntervals } from "@/lib/runSegments";
import { RUN_TEMPLATES } from "@/lib/workoutTemplates";
import { buildSegmentLapSplits, type RunLapSplit } from "@/lib/runLaps";
import IntervalStepShell from "../IntervalStepShell";
import RecoveryCuePreview from "../RecoveryCuePreview";
import EffortReview from "../EffortReview";

const audio = vi.hoisted(() => ({ toggle: vi.fn(), preview: vi.fn() }));
vi.mock("@/hooks/useVoicePreview", () => ({ useVoicePreview: audio.preview }));
vi.mock("@/hooks/useDistanceUnit", () => ({ useDistanceUnit: () => "km" }));
afterEach(cleanup);

const config = RUN_TEMPLATES.find((t) => t.id === "fartlek_30")!.config;
const segments = segmentsFromIntervals(config.intervals!, "km", 0, {
  repeatsAt: config.repeatsAt,
});
function at(index: number, phaseElapsed: number): SessionPlayer {
  return {
    segments,
    current: segments[index],
    next: segments[index + 1] ?? null,
    isComplete: false,
    state: { index, phaseElapsed, phaseDistanceCovered: 0 },
    start: vi.fn(),
    checkpoint: null,
    restore: () => false,
    tick: vi.fn(),
    skip: vi.fn(),
    workPortion: () => null,
    workRanges: () => [],
    lapSplits: () => [],
  };
}

describe("Fartlek 30 — listen and follow", () => {
  it("plays only the first recovery cue, including if the runner has muted the run", () => {
    audio.preview.mockReturnValue({ playing: null, toggle: audio.toggle });
    const node = (
      <RecoveryCuePreview
        segments={segments}
        enabled={false}
        voice="phone"
        showRhythm
      />
    );
    const view = render(node);
    expect(audio.preview).toHaveBeenCalledWith(segments[2].cue);
    expect(screen.getByText("Off during the run")).toBeInTheDocument();
    expect(audio.toggle).not.toHaveBeenCalled();
    fireEvent.click(
      screen.getByRole("button", { name: "Preview recovery cue" })
    );
    expect(audio.toggle).toHaveBeenCalledWith("phone");
    audio.preview.mockReturnValue({ playing: "phone", toggle: audio.toggle });
    view.rerender(
      <RecoveryCuePreview
        segments={segments}
        enabled={false}
        voice="phone"
        showRhythm
      />
    );
    expect(screen.getByText(segments[2].cue!)).toHaveAttribute(
      "aria-hidden",
      "false"
    );
    fireEvent.click(screen.getByRole("button", { name: "Stop preview" }));
    expect(audio.toggle).toHaveBeenCalledTimes(2);
  });
  it("follows the committed session clock through a handoff and pause", () => {
    const skip = vi.fn();
    const shell = (player: SessionPlayer, paused = false) => (
      <IntervalStepShell
        player={player}
        timedEfforts
        paused={paused}
        onSkip={skip}
      />
    );
    const { rerender, container } = render(shell(at(5, 56.2)));
    expect(screen.getByRole("timer")).toHaveTextContent("0:04");
    // It stands on the run's sheet, dark in both themes. `dark` alone
    // leaves the light theme's near-black words on it.
    expect(container.querySelector("[data-timed-interval]")).toHaveClass(
      "dark",
      "on-photo",
      "on-stage"
    );
    expect(container.querySelector("circle")?.getAttribute("cx")).not.toBe("0");
    rerender(shell(at(6, 0)));
    expect(screen.getByRole("timer")).toHaveTextContent("1:00");
    expect(screen.getByText("Fast 4")).toBeInTheDocument();
    expect(container.querySelector("circle")).toHaveAttribute("cx", "0");
    rerender(shell(at(6, 15), true));
    expect(screen.getByRole("timer")).toHaveTextContent("0:45");
    expect(
      screen.getByRole("button", { name: "Skip to the next step" })
    ).toBeDisabled();
    rerender(shell(at(6, 15)));
    fireEvent.click(
      screen.getByRole("button", { name: "Skip to the next step" })
    );
    expect(skip).toHaveBeenCalledTimes(1);
  });
});

function run(): RunLapSplit[] {
  const distances = [
    1600, 202, 118, 207, 122, 205, 119, 218, 123, 211, 119, 214, 1400,
  ];
  let elapsed = 0,
    distance = 0;
  const starts = segments.map((step, i) => {
    const start = { elapsed, distance };
    elapsed += step.target.kind === "duration" ? step.target.seconds : 0;
    distance += distances[i];
    return start;
  });
  return buildSegmentLapSplits(segments, starts, elapsed, distance);
}

describe("Fartlek 30 — saved efforts", () => {
  it("starts on the last effort then keeps the selected minute and pace", () => {
    render(<EffortReview laps={run()} reliable unit="km" />);
    expect(screen.getByText("Effort 6")).toBeInTheDocument();
    expect(screen.getByText(/12 m further/)).toBeInTheDocument();
    const fourth = screen.getByRole("button", {
      name: /Effort 4, 218 m, furthest/,
    });
    fireEvent.click(fourth);
    fireEvent.pointerUp(fourth);
    expect(fourth).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByText("16:00 – 17:00")).toBeInTheDocument();
    expect(screen.getByText("4:35")).toBeInTheDocument();
  });
  it("keeps all six positions without scoring missing observations", () => {
    const laps = run();
    laps[5] = { ...laps[5], measurementGap: true, paceSecondsPerKm: null };
    render(<EffortReview laps={laps} reliable unit="km" />);
    expect(screen.getAllByRole("button")).toHaveLength(6);
    fireEvent.click(
      screen.getByRole("button", { name: "Effort 3, distance unavailable" })
    );
    expect(screen.getByText("14:00 – 15:00")).toBeInTheDocument();
    expect(
      screen.getByText("Distance and pace unavailable")
    ).toBeInTheDocument();
    expect(screen.queryByText(/Furthest|12 m further/)).toBeNull();
  });
  it("never ranks unreliable or unequal efforts and displays imperial figures", () => {
    const laps = run();
    const { rerender } = render(
      <EffortReview laps={laps} unit="mi" reliable={false} />
    );
    expect(
      screen.getByRole("button", { name: /Effort 4, 715 ft/ })
    ).toBeInTheDocument();
    expect(screen.queryByText(/Furthest|further/)).toBeNull();
    laps[5].durationSeconds = 37;
    rerender(<EffortReview laps={laps} reliable unit="km" />);
    expect(screen.queryByText(/Furthest|further/)).toBeNull();
    expect(screen.getByText(/different lengths/)).toBeInTheDocument();
  });
});

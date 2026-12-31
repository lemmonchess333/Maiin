import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import ExerciseFormFrames from "../ExerciseFormFrames";
import ExerciseRigDemo from "../ExerciseRigDemo";
const reduced = vi.hoisted(() => ({ value: false }));
vi.mock("@/hooks/useReducedMotion", () => ({
  useReducedMotion: () => reduced.value,
}));
const beats = Array.from({ length: 6 }, (_, i) => ({
  t: i / 5,
  label: `Position ${i + 1}`,
  cue: `Cue ${i + 1}`,
  image: `form-frames/test/${i + 1}.webp`,
}));
const load = (container: HTMLElement) =>
  container.querySelectorAll("img").forEach((image) => fireEvent.load(image));
beforeEach(() => {
  reduced.value = false;
  vi.useFakeTimers();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});
describe("six-frame form guide", () => {
  it.each([
    { top: -1250, selected: true, moves: true },
    { top: 80, selected: true, moves: false },
    { top: -1250, selected: false, moves: false },
  ])(
    "reveals a requested frame only when off screen ($top, selected $selected)",
    ({ top, selected, moves }) => {
      reduced.value = true;
      const scroll = vi.fn();
      const proto = HTMLElement.prototype;
      const old = Object.getOwnPropertyDescriptor(proto, "scrollIntoView");
      Object.defineProperty(proto, "scrollIntoView", {
        configurable: true,
        value: scroll,
      });
      vi.spyOn(proto, "getBoundingClientRect").mockReturnValue(
        new DOMRect(0, top, 320, 400)
      );
      try {
        render(
          <ExerciseRigDemo
            name="Sled"
            exerciseId="sled-push-pull"
            stepRequest={selected ? { index: 4, serial: 1 } : undefined}
          />
        );
        if (moves) {
          expect(scroll).toHaveBeenCalledWith({
            block: "center",
            behavior: "instant",
          });
          expect(screen.getByRole("slider")).toHaveFocus();
          expect(screen.getByRole("img")).toHaveAccessibleName("Sled, Pull");
        } else {
          expect(scroll).not.toHaveBeenCalled();
          expect(screen.getByRole("slider")).not.toHaveFocus();
        }
        fireEvent.click(screen.getByRole("button", { name: "Next frame" }));
        expect(scroll).toHaveBeenCalledTimes(moves ? 1 : 0);
      } finally {
        if (old) Object.defineProperty(proto, "scrollIntoView", old);
        else Reflect.deleteProperty(proto, "scrollIntoView");
      }
    }
  );

  it("shows the current movement cue in the compact picker guide", () => {
    const view = render(
      <ExerciseFormFrames name="Squat" beats={beats} compact />
    );
    expect(screen.getByText("Cue 1")).toBeInTheDocument();
    expect(
      view.container.querySelector(".max-w-\\[min\\(260px\\,34dvh\\)\\]")
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Next frame" }));
    expect(screen.getByText("Cue 2")).toBeInTheDocument();
    expect(screen.queryByText("Cue 1")).not.toBeInTheDocument();
  });
  it("keeps one camera for every pose while stepping", () => {
    const view = render(
      <ExerciseFormFrames
        name="Squat"
        beats={beats}
        framing={{ scale: 1.5, x: 0.02, y: -0.03 }}
      />
    );
    const camera = "translate(2%, -3%) scale(1.5)";
    for (let frame = 1; frame <= 6; frame += 1) {
      expect(screen.getByRole("img").parentElement).toHaveStyle({
        transform: camera,
      });
      if (frame < 6)
        fireEvent.click(screen.getByRole("button", { name: "Next frame" }));
    }
    expect(view.container.querySelector(".aspect-square")).toBeInTheDocument();
  });
  it("waits for current and adjacent images before advancing, with only two mounted", () => {
    const view = render(<ExerciseFormFrames name="Squat" beats={beats} />);
    expect(view.container.querySelectorAll("img")).toHaveLength(2);
    act(() => vi.advanceTimersByTime(6000));
    expect(screen.getByRole("img")).toHaveAttribute("alt", "Squat, Position 1");
    load(view.container);
    act(() => vi.advanceTimersByTime(1200));
    expect(screen.getByRole("img")).toHaveAttribute("alt", "Squat, Position 2");
  });
  // Decoded later, a drawing leaves the stage empty as each step begins:
  // 13 blank frames in nine seconds, filmed on 23 December 2026.
  it("paints every drawing with its step, never after it", () => {
    const { container } = render(
      <ExerciseFormFrames name="Man Maker" beats={beats} />
    );
    const drawings = [...container.querySelectorAll("section img")];
    expect(drawings.length).toBeGreaterThan(0);
    for (const drawing of drawings)
      expect(drawing.getAttribute("decoding")).toBe("sync");
  });

  it("plays all six in order and loops to the first without reversing", () => {
    const onStep = vi.fn();
    const view = render(
      <ExerciseFormFrames name="Squat" beats={beats} onStep={onStep} />
    );
    for (let i = 0; i < 6; i++) {
      load(view.container);
      act(() => vi.advanceTimersByTime(1200));
    }
    expect(onStep.mock.calls.map(([index]) => index)).toEqual([
      0, 1, 2, 3, 4, 5, 0,
    ]);
  });
  it("manual stepping pauses and slower playback takes twice as long", () => {
    const view = render(<ExerciseFormFrames name="Squat" beats={beats} />);
    fireEvent.click(screen.getByRole("button", { name: "Next frame" }));
    expect(screen.getByRole("button", { name: "Play" })).toBeInTheDocument();
    expect(view.container.querySelectorAll("img")).toHaveLength(1);
    fireEvent.click(screen.getByRole("button", { name: "Slower playback" }));
    fireEvent.click(screen.getByRole("button", { name: "Play" }));
    load(view.container);
    act(() => vi.advanceTimersByTime(1200));
    expect(screen.getByRole("img")).toHaveAttribute("alt", "Squat, Position 2");
    act(() => vi.advanceTimersByTime(1200));
    expect(screen.getByRole("img")).toHaveAttribute("alt", "Squat, Position 3");
  });
  it("stops an ascent-only lesson at the final pose until Replay is pressed", () => {
    const onStep = vi.fn();
    const view = render(
      <ExerciseFormFrames
        name="Get-up"
        beats={beats}
        loop={false}
        onStep={onStep}
      />
    );
    for (let i = 0; i < 5; i++) {
      load(view.container);
      act(() => vi.advanceTimersByTime(1200));
    }
    load(view.container);
    act(() => vi.advanceTimersByTime(12000));
    expect(onStep.mock.calls.map(([index]) => index)).toEqual([
      0, 1, 2, 3, 4, 5,
    ]);
    expect(view.container.querySelectorAll("img")).toHaveLength(1);
    expect(screen.getByRole("img")).toHaveAttribute(
      "alt",
      "Get-up, Position 6"
    );
    fireEvent.click(screen.getByRole("button", { name: "Replay" }));
    expect(screen.getByRole("img")).toHaveAttribute(
      "alt",
      "Get-up, Position 1"
    );
    load(view.container);
    act(() => vi.advanceTimersByTime(1200));
    expect(screen.getByRole("img")).toHaveAttribute(
      "alt",
      "Get-up, Position 2"
    );
  });
  it("keeps the current pose on a preload failure, with an explicit retry", () => {
    const view = render(<ExerciseFormFrames name="Squat" beats={beats} />);
    const images = view.container.querySelectorAll("img");
    fireEvent.load(images[0]);
    fireEvent.error(images[1]);
    expect(screen.getByRole("img")).toHaveAttribute("alt", "Squat, Position 1");
    expect(screen.getByRole("button", { name: "Play" })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Retry images" }));
    load(view.container);
    act(() => vi.advanceTimersByTime(1200));
    expect(screen.getByRole("img")).toHaveAttribute("alt", "Squat, Position 2");
  });
  it("makes all six positions manually accessible with reduced motion", () => {
    reduced.value = true;
    const view = render(<ExerciseFormFrames name="Squat" beats={beats} />);
    expect(
      view.container.querySelector("[data-demo-still=placard]")
    ).toBeInTheDocument();
    expect(view.container.querySelectorAll("img")).toHaveLength(1);
    expect(
      screen.queryByRole("button", { name: "Pause" })
    ).not.toBeInTheDocument();
    for (let i = 0; i < 5; i++)
      fireEvent.click(screen.getByRole("button", { name: "Next frame" }));
    expect(screen.getByRole("img")).toHaveAttribute("alt", "Squat, Position 6");
  });
  it("suspends when inactive or the tab is hidden", () => {
    const view = render(<ExerciseFormFrames name="Squat" beats={beats} />);
    load(view.container);
    view.rerender(
      <ExerciseFormFrames name="Squat" beats={beats} active={false} />
    );
    act(() => vi.advanceTimersByTime(5000));
    expect(screen.getByRole("img")).toHaveAttribute("alt", "Squat, Position 1");
    view.rerender(<ExerciseFormFrames name="Squat" beats={beats} active />);
    vi.spyOn(document, "hidden", "get").mockReturnValue(true);
    fireEvent(document, new Event("visibilitychange"));
    act(() => vi.advanceTimersByTime(5000));
    expect(screen.getByRole("img")).toHaveAttribute("alt", "Squat, Position 1");
  });
  it("refuses partial sequences instead of presenting misleading form", () => {
    render(<ExerciseFormFrames name="Squat" beats={beats.slice(0, 4)} />);
    expect(screen.getByRole("status")).toHaveTextContent("isn’t ready");
    expect(screen.queryByRole("img")).not.toBeInTheDocument();
  });

  it("lets lifters drag horizontally across the figure to scrub beats without hijacking vertical scroll", () => {
    const view = render(<ExerciseFormFrames name="Squat" beats={beats} />);
    const stage = screen.getByTestId("form-frames-stage");
    stage.getBoundingClientRect = () =>
      ({
        left: 0,
        top: 0,
        width: 300,
        height: 300,
        right: 300,
        bottom: 300,
        x: 0,
        y: 0,
        toJSON: () => ({}),
      }) as DOMRect;

    // Vertical scroll gesture leaves pose untouched
    fireEvent.pointerDown(stage, {
      clientX: 100,
      clientY: 100,
      pointerId: 1,
      pointerType: "touch",
      isPrimary: true,
    });
    fireEvent.pointerMove(stage, {
      clientX: 102,
      clientY: 160,
      pointerId: 1,
      pointerType: "touch",
      isPrimary: true,
    });
    fireEvent.pointerUp(stage, { pointerId: 1 });
    expect(screen.getByRole("img")).toHaveAttribute("alt", "Squat, Position 1");

    // Horizontal drag pauses playback and scrubs forward across poses
    fireEvent.pointerDown(stage, {
      clientX: 40,
      clientY: 150,
      pointerId: 2,
      pointerType: "touch",
      isPrimary: true,
    });
    fireEvent.pointerMove(stage, {
      clientX: 180,
      clientY: 152,
      pointerId: 2,
      pointerType: "touch",
      isPrimary: true,
    });
    fireEvent.pointerUp(stage, { pointerId: 2 });
    expect(screen.getByRole("button", { name: "Play" })).toBeInTheDocument();
    expect(screen.getByRole("img")).toHaveAttribute("alt", "Squat, Position 4");
    expect(view.container.querySelectorAll("img")).toHaveLength(1);
  });

  it("supports direct tap/drag and arrow keys on the 6-beat rep scrubber", () => {
    render(<ExerciseFormFrames name="Squat" beats={beats} />);
    const slider = screen.getByRole("slider", { name: "Squat rep position" });
    slider.getBoundingClientRect = () =>
      ({
        left: 0,
        top: 0,
        width: 300,
        height: 44,
        right: 300,
        bottom: 44,
        x: 0,
        y: 0,
        toJSON: () => ({}),
      }) as DOMRect;

    // Tap near the 5th segment (~80% across)
    fireEvent.pointerDown(slider, {
      clientX: 240,
      clientY: 22,
      pointerId: 1,
      isPrimary: true,
    });
    expect(slider).toHaveAttribute("aria-valuenow", "5");
    expect(screen.getByRole("img")).toHaveAttribute("alt", "Squat, Position 5");

    // Drag to last pose
    fireEvent.pointerMove(slider, {
      clientX: 295,
      clientY: 22,
      pointerId: 1,
      isPrimary: true,
    });
    fireEvent.pointerUp(slider, { pointerId: 1 });
    expect(slider).toHaveAttribute("aria-valuenow", "6");

    // Keyboard Home & ArrowRight work cleanly
    fireEvent.keyDown(slider, { key: "Home" });
    expect(slider).toHaveAttribute("aria-valuenow", "1");
    fireEvent.keyDown(slider, { key: "ArrowRight" });
    expect(slider).toHaveAttribute("aria-valuenow", "2");
  });
});

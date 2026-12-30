import { StrictMode } from "react";
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const reduced = vi.hoisted(() => ({ current: false }));
vi.mock("@/hooks/useReducedMotion", () => ({
  useReducedMotion: () => reduced.current,
}));

import WorkoutRise from "../WorkoutRise";

type Run = { frames: Keyframe[]; ms: number; finish: () => void };
let runs: Run[];
const own = Object.getOwnPropertyDescriptor(Element.prototype, "animate");

beforeEach(() => {
  runs = [];
  reduced.current = false;
  Element.prototype.animate = vi.fn((frames, options) => {
    let finish = () => {};
    const finished = new Promise<void>((resolve) => (finish = resolve));
    runs.push({
      frames: frames as Keyframe[],
      ms: (options as KeyframeAnimationOptions).duration as number,
      finish,
    });
    return { finished } as unknown as Animation;
  });
});
afterEach(async () => {
  cleanup();
  // It starts down a moment after React lets go of it.
  await Promise.resolve();
  document.querySelector("[data-workout-rise]")?.remove();
  if (own) Object.defineProperty(Element.prototype, "animate", own);
  else Reflect.deleteProperty(Element.prototype, "animate");
});

const layer = () => document.querySelector("[data-workout-rise]");

describe("WorkoutRise", () => {
  it("comes up over the page, and goes back down once it is closed", async () => {
    const view = render(
      <StrictMode>
        <WorkoutRise>
          <button type="button">Log set</button>
        </WorkoutRise>
      </StrictMode>
    );
    expect(runs[0].ms).toBe(350);
    expect(runs[0].frames[0]).toEqual({ transform: "translateY(100%)" });
    await act(async () => {});
    // Strict Mode's second run is not a close.
    expect(runs.every((run) => run.ms === 350)).toBe(true);

    view.unmount();
    await act(async () => {});
    const down = runs[runs.length - 1];
    expect(down.ms).toBe(250);
    // Only a picture of itself now: nothing in it can be pressed or read.
    expect(layer()).toHaveAttribute("aria-hidden", "true");
    expect(screen.queryByRole("button", { name: "Log set" })).toBeNull();
    down.finish();
    await act(async () => {});
    expect(layer()).toBeNull();
  });

  it("takes focus from Start to the workout's name, and gives it back", () => {
    const page = (training: boolean) => (
      <main>
        <h1>Pull B</h1>
        <button type="button">Start workout</button>
        {training && (
          <WorkoutRise>
            <p role="heading" aria-level={1}>
              Workout
            </p>
            <button type="button">Log set</button>
          </WorkoutRise>
        )}
      </main>
    );
    const view = render(page(false));
    const start = screen.getByRole("button", { name: "Start workout" });
    act(() => start.focus());
    view.rerender(page(true));
    expect(document.activeElement).toBe(
      screen.getByRole("heading", { name: "Workout" })
    );
    view.rerender(page(false));
    expect(document.activeElement).toBe(start);
  });

  it("fades with Reduce Motion", () => {
    reduced.current = true;
    render(<WorkoutRise>Workout</WorkoutRise>);
    expect(runs[0].frames[0]).toEqual({ opacity: 0 });
    expect(runs[0].ms).toBe(150);
  });
});

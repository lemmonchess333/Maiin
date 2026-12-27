/**
 * Home's wheel growing into Food's: only from the tap that leaves Home, only
 * for the same day's figures, and once.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, renderHook } from "@testing-library/react";
import {
  growFromHome,
  handOffRing,
  HANDOFF_MS,
  useRingHandedOff,
} from "@/lib/ringHandoff";
import { restoreRealTimers } from "@/test/fakeTimers";

const day = { consumed: 1160, target: 2350 };

function wheel(left: number, top: number, width: number) {
  const el = document.createElement("div");
  el.getBoundingClientRect = () =>
    ({ left, top, width, bottom: top + width }) as DOMRect;
  const animate = vi.fn();
  el.animate = animate as unknown as typeof el.animate;
  return { el, animate };
}
const home = () => wheel(30, 500, 110).el;
const food = () => wheel(60, 100, 264);

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["performance"] });
});
afterEach(async () => {
  growFromHome(null, day);
  await restoreRealTimers();
  cleanup();
});

describe("ringHandoff", () => {
  it("grows Food's wheel from where Home's stood", () => {
    const { el, animate } = food();
    handOffRing(home(), day);
    growFromHome(el, day);
    const [frames, timing] = animate.mock.calls[0];
    expect(frames[0].transform).toBe(
      `translate(-30px, 400px) scale(${110 / 264})`
    );
    expect(frames[1].transform).toBe("none");
    expect(timing.duration).toBe(350);
  });

  it("tells Food not to draw from zero while it is on its way", () => {
    const { result } = renderHook(() => useRingHandedOff());
    expect(result.current).toBe(false);
    act(() => handOffRing(home(), day));
    expect(result.current).toBe(true);
    act(() => growFromHome(food().el, day));
    expect(result.current).toBe(false);
  });

  it("happens once: the next visit opens as usual", () => {
    handOffRing(home(), day);
    growFromHome(food().el, day);
    const again = food();
    growFromHome(again.el, day);
    expect(again.animate).not.toHaveBeenCalled();
  });

  it.each([
    ["the figures differ", { consumed: 1200, target: 2350 }, 0],
    ["the target differs", { consumed: 1160, target: 2200 }, 0],
    ["Food took too long to open", day, HANDOFF_MS],
  ])("stays still when %s", (_why, figures, wait) => {
    const { el, animate } = food();
    handOffRing(home(), day);
    vi.advanceTimersByTime(wait);
    growFromHome(el, figures);
    expect(animate).not.toHaveBeenCalled();
  });

  it("stays still when either wheel is off the screen, or there is no target", () => {
    const { el, animate } = food();
    handOffRing(wheel(30, -400, 110).el, day);
    growFromHome(el, day);
    handOffRing(home(), { consumed: 0, target: 0 });
    growFromHome(el, { consumed: 0, target: 0 });
    handOffRing(home(), day);
    const above = wheel(60, -500, 264);
    growFromHome(above.el, day);
    expect(animate).not.toHaveBeenCalled();
    expect(above.animate).not.toHaveBeenCalled();
  });
});

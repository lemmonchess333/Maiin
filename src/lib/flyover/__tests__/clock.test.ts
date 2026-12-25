import { describe, expect, it, vi } from "vitest";
import { createFlightClock, momentOf } from "../clock";

describe("the flight's clock", () => {
  it("tells everyone reading it of a change, and nobody of none", () => {
    const clock = createFlightClock();
    const seen: number[] = [];
    const stop = clock.subscribe(() => seen.push(clock.ms));
    clock.set(16);
    clock.set(16);
    clock.set(33);
    stop();
    clock.set(50);
    expect(seen).toEqual([16, 33]);
    expect(clock.ms).toBe(50);
  });

  it("lets a reader leave while the clock is telling the others", () => {
    const clock = createFlightClock();
    const last = vi.fn();
    const stop = clock.subscribe(() => stop());
    clock.subscribe(last);
    clock.set(1);
    clock.set(2);
    expect(last).toHaveBeenCalledTimes(2);
  });

  it("works a moment out once, however many figures ask", () => {
    const clock = createFlightClock(100);
    const at = vi.fn((ms: number) => ({ half: ms / 2 }));
    const now = momentOf(clock, at);
    expect(now().half).toBe(50);
    expect(now()).toBe(now());
    clock.set(200);
    expect(now().half).toBe(100);
    now();
    expect(at).toHaveBeenCalledTimes(2);
  });
});

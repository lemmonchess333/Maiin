import { describe, it, expect } from "vitest";
import {
  restEnd,
  restLeft,
  toggleRest,
  adjustedRestTarget,
} from "@/lib/liftRest";

describe("a single rest deadline", () => {
  const start = { startedAt: 10_000, target: 90 };
  it("keeps the fraction of a second when pausing and resuming", () => {
    const stopped = toggleRest(start, 32_456);
    expect(restLeft(stopped, 960_000)).toBe(68);
    const resumed = toggleRest(stopped, 1_000_000);
    expect(restEnd(resumed)).toBe(1_067_544);
    expect(restLeft(resumed, 1_067_543)).toBe(1);
    expect(restLeft(resumed, 1_067_544)).toBe(0);
  });
  it("adjusts a paused timer without restarting it", () => {
    const stopped = toggleRest(start, 32_000);
    expect(adjustedRestTarget(stopped, 15, 400_000)).toBe(105);
    expect(adjustedRestTarget(stopped, -15, 400_000)).toBe(75);
  });
  it("can give a completed timer fifteen more seconds even after locking", () => {
    expect(toggleRest(start, 400_000)).toEqual(start);
    const target = adjustedRestTarget(start, 15, 400_000);
    expect(restLeft({ ...start, target }, 400_000)).toBe(15);
  });
});

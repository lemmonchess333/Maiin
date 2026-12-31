import { describe, it, expect } from "vitest";
import { type LiftRest, restEnd, restLeft } from "@/lib/liftRest";
import {
  toggleRest,
  adjustRest,
  restartRestClock,
} from "@/features/program/liftRestActions";

describe("a single rest deadline", () => {
  const start: LiftRest = { startedAt: 10_000, target: 90 };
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
    expect(adjustRest(stopped, 15, 400_000).target).toBe(105);
    expect(adjustRest(stopped, -15, 400_000).target).toBe(75);
  });
  it("can give a completed timer fifteen more seconds even after locking", () => {
    expect(toggleRest(start, 400_000)).toEqual(start);
    const added = adjustRest(start, 15, 400_497);
    expect(added.target).toBe(15);
    expect(restEnd(added)).toBe(415_497);
    expect(restLeft(added, 400_497)).toBe(15);
  });

  it("replaces the full duration while paused and keeps the same set", () => {
    const paused = toggleRest({ ...start, id: 8 }, 32_000);
    const fresh = restartRestClock(paused, 60, 400_000);
    expect(fresh).toEqual({
      id: 8,
      target: 60,
      startedAt: 400_000,
      pausedAt: 400_000,
    });
    expect(restLeft(fresh, 700_000)).toBe(60);
    expect(restEnd(toggleRest(fresh, 700_000))).toBe(760_000);
  });

  it("finishes a paused rest if subtracting its last seconds", () => {
    const paused = toggleRest(start, 99_000);
    const done = adjustRest(paused, -15, 410_000);
    expect(restLeft(done, 410_000)).toBe(0);
    expect(done.pausedAt).toBeUndefined();
  });
});

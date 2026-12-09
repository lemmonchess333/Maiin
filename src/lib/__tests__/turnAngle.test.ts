import { describe, it, expect } from "vitest";
import { nearestTurn } from "../turnAngle";

describe("nearestTurn", () => {
  it("starts at the target", () => {
    expect(nearestTurn(null, 42)).toBe(42);
  });

  it("turns the short way across north, both ways", () => {
    expect(nearestTurn(358, 3)).toBe(363);
    expect(nearestTurn(363, 357)).toBe(357);
    expect(nearestTurn(2, 359)).toBe(-1);
  });

  it("keeps counting past a full turn", () => {
    expect(nearestTurn(710, 5)).toBe(725);
  });

  it("never turns more than half a circle", () => {
    for (const [drawn, target] of [
      [0, 179],
      [0, 181],
      [90, 300],
      [-400, 10],
    ]) {
      const next = nearestTurn(drawn, target);
      expect(Math.abs(next - drawn)).toBeLessThanOrEqual(180);
      expect((((next % 360) + 360) % 360).toFixed(6)).toBe(
        (((target % 360) + 360) % 360).toFixed(6)
      );
    }
  });

  it("returns its own answer unchanged", () => {
    const a = nearestTurn(358, 3);
    expect(nearestTurn(a, 3)).toBe(a);
  });
});

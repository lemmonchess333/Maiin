import { describe, expect, it } from "vitest";
import {
  DT,
  calmest,
  peak,
  plateau,
  rateOf,
  readCurve,
  smoothed,
  smoother,
  turnBetween,
} from "../curves";
import { seeded } from "./flightRoutes";

const film = (seconds: number, at: (sec: number) => number) =>
  Float64Array.from({ length: Math.round(seconds / DT) + 1 }, (_, i) =>
    at(i * DT)
  );

describe("the curves a flight is planned on", () => {
  it("turns the short way round", () => {
    expect(turnBetween(350, 10)).toBeCloseTo(20, 9);
    expect(turnBetween(10, 350)).toBeCloseTo(-20, 9);
    expect(turnBetween(720, 10)).toBeCloseTo(10, 9);
  });

  it("rises, holds and falls where it is told to", () => {
    const at = (t: number) => plateau(t, 5, 1, 0.6, 0.7);
    expect(at(3.8)).toBe(0);
    for (const t of [4.5, 5, 5.5]) expect(at(t)).toBeCloseTo(1, 9);
    expect(at(6.3)).toBe(0);
  });

  it("smooths as a Gaussian would, and leaves a level curve alone", () => {
    const step = smoothed(
      film(6, (t) => (t < 3 ? 0 : 1)),
      0.5
    );
    // One sigma either side of the step: 16% and 84%.
    expect(step[Math.round(2.5 / DT)]).toBeCloseTo(0.16, 1);
    expect(step[Math.round(3.5 / DT)]).toBeCloseTo(0.84, 1);
    const level = smoothed(
      film(3, () => 7),
      0.4
    );
    expect(Math.max(...level.map((x) => Math.abs(x - 7)))).toBeLessThan(1e-9);
  });
});

describe("the calmest curve", () => {
  const corner = film(8, (t) => (t < 4 ? 0 : 90));
  const sure = film(8, () => 1);
  const still = film(8, () => 0);

  it("starts to turn before the corner, and is through it soon after", () => {
    const path = calmest(corner, sure, still, 0.3, 0.3);
    expect(path[Math.round(3.5 / DT)]).toBeGreaterThan(8);
    expect(Math.abs(path[Math.round(4 / DT)] - 45)).toBeLessThan(2);
    expect(path[Math.round(4.5 / DT)]).toBeLessThan(82);
    expect(Math.abs(path[0])).toBeLessThan(3);
    expect(Math.abs(path.at(-1)! - 90)).toBeLessThan(3);
  });

  it("turns more slowly the dearer turning is", () => {
    const quick = peak(rateOf(calmest(corner, sure, still, 0.1, 0.1)));
    const slow = peak(rateOf(calmest(corner, sure, still, 2, 2)));
    expect(slow).toBeLessThan(quick / 2);
  });

  it("goes on over a stretch it cannot trust, and drifts if asked to", () => {
    const lost = film(8, (t) => (t > 2 && t < 6 ? 0 : 1));
    const noise = film(8, (t) => (t > 2 && t < 6 ? 400 * Math.sin(9 * t) : 20));
    const path = calmest(noise, lost, still, 0.5, 0.5);
    expect(Math.max(...path.map((x) => Math.abs(x - 20)))).toBeLessThan(0.1);
    const nowhere = film(8, () => 0);
    const drifting = rateOf(
      calmest(
        nowhere,
        nowhere,
        film(8, () => 7),
        0.5,
        0.5
      )
    );
    expect(drifting[Math.round(4 / DT)]).toBeCloseTo(7, 1);
  });

  it("is the least there is: no change to it costs less", () => {
    const random = seeded(3);
    const target = film(2, () => random() * 90);
    const trust = film(2, () => random());
    const [turning, jerking] = [0.5, 0.2];
    const cost = (path: ArrayLike<number>) => {
      let sum = 0;
      for (let i = 0; i < path.length; i++) {
        sum += trust[i] * (path[i] - target[i]) ** 2;
        if (i + 1 < path.length)
          sum +=
            (turning + (i * DT < 0.1 ? 1e4 : 0)) *
            ((path[i + 1] - path[i]) / DT) ** 2;
        if (i + 2 < path.length)
          sum +=
            jerking *
            ((path[i + 2] - 2 * path[i + 1] + path[i]) / DT ** 2) ** 2;
      }
      return sum;
    };
    const none = film(2, () => 0);
    const best = calmest(target, trust, none, turning, jerking);
    const least = cost(best);
    for (let tries = 0; tries < 50; tries++) {
      const [centre, size] = [random() * 2, random() - 0.5];
      const other = best.map(
        (x, i) => x + size * Math.exp(-(((i * DT - centre) / 0.3) ** 2))
      );
      expect(cost(other)).toBeGreaterThan(least);
    }
  });
});

describe("a curve read at any moment", () => {
  const curve = film(3, (t) => 100 * smoother(t / 3));

  it("starts and ends on its own ends", () => {
    expect(readCurve(curve, 0)).toBeCloseTo(0, 9);
    expect(readCurve(curve, 3)).toBeCloseTo(100, 9);
    expect(readCurve(curve, -1)).toBeCloseTo(0, 9);
    expect(readCurve(curve, 9)).toBeCloseTo(100, 9);
  });

  it("never falls where its values do not, at 120 frames a second", () => {
    let before = -1;
    for (let sec = 0; sec <= 3; sec += 1 / 120) {
      const now = readCurve(curve, sec);
      expect(now).toBeGreaterThanOrEqual(before - 1e-9);
      before = now;
    }
  });

  it("has no steps in its speed between one value and the next", () => {
    const speed = (sec: number) =>
      (readCurve(curve, sec + 1e-4) - readCurve(curve, sec - 1e-4)) / 2e-4;
    for (let i = 5; i < 80; i += 7)
      expect(speed(i * DT - 1e-3)).toBeCloseTo(speed(i * DT + 1e-3), 0);
  });
});

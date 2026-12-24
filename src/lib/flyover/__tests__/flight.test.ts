import { describe, expect, it } from "vitest";
import { planFlight } from "../flight";
import { frameFor } from "../framing";
import { fixesOf, loop } from "./flightRoutes";

const PHONE = frameFor(393, 852, { headPx: 103, footPx: 180 });

function planned({ finish = false, still = false, speed = 1 } = {}) {
  const flight = planFlight(
    {
      points: fixesOf(loop(5_000)),
      distanceM: 5_000,
      durationSec: 1_500,
      avgPaceSecPerKm: 300,
      unit: "km",
      splits: [310, 305, 280, 300, 305].map((time, i) => ({ km: i + 1, time })),
    },
    { finish, still }
  )!;
  flight.layOut(PHONE, speed);
  return flight;
}

describe("one run's flight", () => {
  it("is not there for a route too short to fly", () => {
    expect(
      planFlight(
        {
          points: [],
          distanceM: 5_000,
          durationSec: 1_500,
          avgPaceSecPerKm: 300,
          unit: "km",
        },
        { finish: true, still: false }
      )
    ).toBeNull();
  });

  it("says the start until there is a film, and the end under Reduce Motion", () => {
    const run = {
      points: fixesOf(loop(5_000)),
      distanceM: 5_000,
      durationSec: 1_500,
      avgPaceSecPerKm: 300,
      unit: "km" as const,
    };
    expect(planFlight(run, { finish: true, still: false })!.now().distM).toBe(
      0
    );
    expect(planFlight(run, { finish: true, still: true })!.now().distM).toBe(
      5_000
    );
    const still = planned({ still: true });
    expect(still.clock.ms).toBe(still.shots.durationMs);
    expect(still.now().elapsedSec).toBe(1_500);
  });

  it("goes on from the same place at another speed, or on another screen", () => {
    const flight = planned();
    flight.clock.set(9_000);
    const { distM } = flight.now();
    expect(distM).toBeGreaterThan(500);
    flight.layOut(PHONE, 2);
    expect(flight.now().distM).toBeCloseTo(distM, 0);
    expect(flight.clock.ms).toBeLessThan(9_000);
    flight.layOut(frameFor(320, 568, { headPx: 95, footPx: 180 }), 0.5);
    expect(flight.now().distM).toBeCloseTo(distM, 0);
  });

  it("stays landed when the screen changes under it", () => {
    const flight = planned({ finish: true });
    flight.clock.set(flight.shots.durationMs + 5_000);
    flight.layOut(frameFor(320, 568, { headPx: 95, footPx: 180 }), 1);
    expect(flight.clock.ms).toBe(flight.shots.durationMs);
    expect(flight.now().distM).toBe(5_000);
  });

  it("names each lap for a moment, and the last one is the end's", () => {
    const flight = planned();
    const { shots, clock, lapPassed } = flight;
    expect(lapPassed()).toBeNull();
    clock.set(shots.msAtDistance(2_000) + 20);
    expect(lapPassed()).toBe(2);
    clock.set(shots.msAtDistance(2_000) + 1_450);
    expect(lapPassed()).toBeNull();
    clock.set(shots.landedMs);
    expect(lapPassed()).toBeNull();
  });

  it("slows at the fastest kilometre of the run's own table", () => {
    const { shots } = planned({ finish: true });
    const speedAt = (distM: number) => {
      const ms = shots.msAtDistance(distM);
      return shots.at(ms + 50).distM - shots.at(ms - 50).distM;
    };
    expect(speedAt(2_500) / speedAt(3_800)).toBeLessThan(0.6);
  });

  it("makes the same film of a run from either flight", () => {
    const fromPlayer = planned().film(PHONE);
    const fromFinish = planned({ finish: true }).film(PHONE);
    expect(fromPlayer.durationMs).toBe(fromFinish.durationMs);
    expect(fromPlayer.at(4_000)).toEqual(fromFinish.at(4_000));
  });

  it("puts one film away for another, with the clock's time read in it", () => {
    const flight = planned();
    const { shots } = flight;
    flight.clock.set(8_000);
    const { distM } = flight.now();
    const film = flight.film(PHONE);
    flight.show(film, PHONE, 8_000);
    expect(flight.now().distM).toBeCloseTo(film.at(8_000).distM, 6);
    expect(flight.now().distM).not.toBeCloseTo(distM, 0);
    flight.show(shots, PHONE, 8_000);
    expect(flight.now().distM).toBeCloseTo(distM, 6);
  });
});

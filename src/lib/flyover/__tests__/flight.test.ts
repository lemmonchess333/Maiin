import { describe, expect, it } from "vitest";
import { planFlight, type FlownRun } from "../flight";
import { frameFor } from "../framing";
import { fixesOf, loop } from "./flightRoutes";

const PHONE = frameFor(393, 852, { headPx: 103, footPx: 180 });

const RUN = {
  points: fixesOf(loop(5_000)),
  distanceM: 5_000,
  durationSec: 1_500,
  avgPaceSecPerKm: 300,
  climbM: 0,
  unit: "km" as const,
};
const splits = (...paces: number[]) =>
  paces.map((paceSeconds, i) => ({ km: i + 1, paceSeconds }));

function planned({
  finish = false,
  still = false,
  speed = 1,
  run = {} as Partial<FlownRun>,
} = {}) {
  const flight = planFlight(
    { ...RUN, splits: splits(310, 305, 280, 300, 305), ...run },
    { finish, still }
  )!;
  flight.layOut(PHONE, speed);
  return flight;
}

describe("one run's flight", () => {
  it("is not there for a route too short to fly", () => {
    expect(
      planFlight({ ...RUN, points: [] }, { finish: true, still: false })
    ).toBeNull();
  });

  it("says the start until there is a film, and the end under Reduce Motion", () => {
    expect(planFlight(RUN, { finish: true, still: false })!.now().distM).toBe(
      0
    );
    expect(planFlight(RUN, { finish: true, still: true })!.now().distM).toBe(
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

  it("says each lap's time for a moment, as it is passed", () => {
    const { shots, clock, caption } = planned();
    const said = () => {
      const now = caption(false);
      return now && `${now.label} ${now.figure}`;
    };
    expect(said()).toBeNull();
    clock.set(shots.msAtDistance(1_000) + 20);
    expect(said()).toBe("Km 1 5:10");
    // For long enough to read, and gone before the next is half way: one
    // that is always there is news to nobody.
    clock.set(shots.msAtDistance(1_000) + 850);
    expect(said()).toBe("Km 1 5:10");
    clock.set(shots.msAtDistance(1_500));
    expect(said()).toBeNull();
    // The fastest is called that at its own post too.
    clock.set(shots.msAtDistance(3_000) + 20);
    expect(said()).toBe("Fastest km 4:40");
  });

  it("names a moment from when it slows, over any lap", () => {
    const { shots, clock, caption } = planned({ finish: true });
    const [{ kind, fromMs, toMs }] = shots.moments;
    expect(kind).toBe("fastest");
    // They are in it for all of that time, and it is long enough to read.
    expect(shots.at(fromMs).distM).toBeGreaterThan(1_900);
    expect(shots.at(toMs).distM).toBeLessThan(3_000);
    expect(toMs - fromMs).toBeGreaterThan(1_200);
    clock.set(fromMs + 1);
    const first = caption(false);
    expect(first).toEqual({
      kind: "fastest",
      label: "Fastest km",
      figure: "4:40",
    });
    clock.set(toMs - 1);
    // The same thing said, and not one like it: nothing draws it again.
    expect(caption(false)).toBe(first);
  });

  it("names the fastest kilometre for as long as it is being flown", () => {
    const { shots, clock, caption } = planned({ finish: true });
    const said = (distM: number) => {
      clock.set(shots.msAtDistance(distM));
      return caption(false);
    };
    for (let distM = 2_010; distM < 3_000; distM += 90)
      expect(said(distM)?.kind).toBe("fastest");
    // Too near the finish for the flight to slow for it, and in a film that
    // has no time for the other laps: it is gold on the road all the same.
    const paces = Array.from({ length: 21 }, (_, i) => (i === 20 ? 270 : 300));
    const long = planned({
      finish: true,
      run: {
        points: fixesOf(loop(21_000)),
        distanceM: 21_000,
        splits: splits(...paces),
      },
    });
    expect(long.shots.moments).toEqual([]);
    long.clock.set(long.shots.msAtDistance(19_900));
    expect(long.caption(false)).toBeNull();
    long.clock.set(long.shots.msAtDistance(20_050));
    expect(long.caption(false)?.figure).toBe("4:30");
  });

  it("holds the best of the run where it has landed", () => {
    const { shots, clock, caption } = planned();
    clock.set(shots.landedMs);
    expect(caption(false)?.label).toBe("Fastest km");
    clock.set(shots.durationMs + 10_000);
    expect(caption(false)?.label).toBe("Fastest km");
    const even = planned({ run: { splits: splits(300, 300, 300, 300, 300) } });
    even.clock.set(even.shots.durationMs);
    expect(even.caption(false)).toBeNull();
  });

  it("says no lap in a film that passes them too fast to read", () => {
    const run = {
      points: fixesOf(loop(21_000)),
      distanceM: 21_000,
      splits: splits(...Array.from({ length: 21 }, () => 300)),
    };
    const fast = planned({ finish: true, run });
    fast.clock.set(fast.shots.msAtDistance(9_000) + 20);
    expect(fast.caption(false)).toBeNull();
    // At half the speed there is time for each.
    const slow = planned({ speed: 0.5, run });
    slow.clock.set(slow.shots.msAtDistance(9_000) + 20);
    expect(slow.caption(false)?.label).toBe("Km 9");
  });

  it("says the lap the runner stands in, while it is held", () => {
    const { shots, clock, caption } = planned();
    clock.set(shots.msAtDistance(3_700));
    expect(caption(false)).toBeNull();
    expect(caption(true)?.label).toBe("Km 4");
    clock.set(shots.msAtDistance(2_950));
    expect(caption(true)?.label).toBe("Fastest km");
    // The last few metres of a run are no whole lap, and have no time.
    const short = planned({
      run: { distanceM: 5_400, splits: splits(310, 305, 280, 300, 305) },
    });
    short.clock.set(short.shots.msAtDistance(5_300));
    expect(short.caption(true)).toBeNull();
  });

  it("says no lap's time where the page has none, and still has its posts", () => {
    const flight = planned({ run: { splits: undefined } });
    flight.clock.set(flight.shots.msAtDistance(2_000) + 20);
    expect(flight.caption(false)).toBeNull();
    expect(flight.best).toBeNull();
    expect(flight.posts.map((p) => p.text)).toEqual(["1", "2", "3", "4", "5"]);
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
    const fromPlayer = planned().film(PHONE).shots;
    const fromFinish = planned({ finish: true }).film(PHONE).shots;
    expect(fromPlayer.durationMs).toBe(fromFinish.durationMs);
    expect(fromPlayer.at(4_000)).toEqual(fromFinish.at(4_000));
  });

  it("films it by a clock of its own, and the screen stays where it was", () => {
    const flight = planned();
    flight.clock.set(8_000);
    const { distM } = flight.now();
    const { shots } = flight;
    const story = frameFor(360, 640, { headPx: 97, footPx: 230 });
    const film = flight.film(story);
    expect(film.now().distM).toBe(0);
    film.clock.set(8_000);
    expect(film.now().distM).toBeCloseTo(film.shots.at(8_000).distM, 6);
    expect(film.now().distM).not.toBeCloseTo(distM, 0);
    expect(film.frame).toBe(story);
    // Each says what it is at itself, and neither has moved the other.
    film.clock.set(film.shots.durationMs);
    expect(film.caption(false)?.label).toBe("Fastest km");
    expect(flight.shots).toBe(shots);
    expect(flight.frame).toBe(PHONE);
    expect(flight.now().distM).toBe(distM);
  });
});

/**
 * The ghost (Run32 step 1): which past runs are on the same route, which
 * one is raced, the run's page's line, and the race itself on the two
 * kept traces.
 */
import { describe, expect, it } from "vitest";
import { totalDistance, type GPSPoint } from "@/lib/gps";
import { mulberry32 } from "@/test/prng";
import {
  MIN_ROUTE_POINTS,
  canChooseGhost,
  gapWords,
  ghostOf,
  ghostRace,
  isRouteRun,
  isSameRoute,
  pointAtClock,
  routeDistanceBand,
  routeHistory,
  routeLine,
  type RouteRun,
} from "../runGhost";

const ORIGIN = { lat: 51.5, lon: -0.1 };
const M_PER_LAT = 110_540;
const M_PER_LON = 111_320 * Math.cos((ORIGIN.lat * Math.PI) / 180);
const DAY = 86_400_000;
const T0 = Date.UTC(2026, 9, 1, 7, 0, 0);

/** A place `x` metres east and `y` metres north of the origin. */
function place(x: number, y: number) {
  return { lat: ORIGIN.lat + y / M_PER_LAT, lon: ORIGIN.lon + x / M_PER_LON };
}

interface TraceOptions {
  /** Metres between points. */
  every?: number;
  /** Seconds per km. */
  pace?: number;
  startMs?: number;
  /** GPS wander: the line drawn up to this many metres off the road,
   *  slowly, as a smoothed trace wanders. */
  drift?: number;
  /** Most metres each point is thrown off on its own, either way. */
  jitter?: number;
  seed?: number;
  /** A hold of the clock (`pausedMs`) at this many metres. */
  pause?: { atM: number; ms: number };
}

/**
 * A run along `corners` (metres east and north of the origin): a point
 * every few metres, at a steady pace from `startMs`.
 */
function trace(
  corners: [number, number][],
  opts: TraceOptions = {}
): GPSPoint[] {
  const every = opts.every ?? 20;
  const pace = opts.pace ?? 300;
  const startMs = opts.startMs ?? T0;
  const seed = opts.seed ?? 1;
  const random = mulberry32(seed);
  const drift = opts.drift ?? 0;
  const jitter = opts.jitter ?? 0;
  const points: GPSPoint[] = [];
  let covered = 0;
  let paused = 0;
  const push = (x: number, y: number) => {
    if (opts.pause && paused === 0 && covered >= opts.pause.atM)
      paused = opts.pause.ms;
    const thrown = () => (random() * 2 - 1) * jitter;
    const phase = (2 * Math.PI * covered) / 400 + seed;
    const at = place(
      x + drift * Math.sin(phase) + thrown(),
      y + drift * Math.cos(phase) + thrown()
    );
    points.push({
      ...at,
      rawLat: at.lat,
      rawLon: at.lon,
      altitude: null,
      accuracy: 5,
      speed: null,
      timestamp: startMs + (covered / 1000) * pace * 1000 + paused,
      ...(paused > 0 ? { pausedMs: paused } : {}),
    });
  };
  push(corners[0][0], corners[0][1]);
  for (let c = 1; c < corners.length; c++) {
    const [ax, ay] = corners[c - 1];
    const [bx, by] = corners[c];
    const leg = Math.hypot(bx - ax, by - ay);
    const steps = Math.max(1, Math.round(leg / every));
    for (let s = 1; s <= steps; s++) {
      covered += leg / steps;
      push(ax + ((bx - ax) * s) / steps, ay + ((by - ay) * s) / steps);
    }
  }
  return points;
}

/** A saved run from a trace: its moving time from its pace unless given. */
function run(
  id: string,
  points: GPSPoint[],
  over: Partial<RouteRun> = {}
): RouteRun {
  const distance = totalDistance(points);
  const first = points[0].timestamp;
  const last = points[points.length - 1];
  const duration =
    over.duration ?? (last.timestamp - first - (last.pausedMs ?? 0)) / 1000;
  return {
    id,
    completedAt: new Date(last.timestamp),
    startedAt: new Date(first),
    distance,
    duration,
    avgPace: (duration / distance) * 1000,
    activityType: "freerun",
    isInvalid: false,
    savedAnyway: false,
    points,
    ...over,
  };
}

/* A 3.5 km loop from the corner of a park: north, east, south, west. */
const LOOP: [number, number][] = [
  [0, 0],
  [0, 1000],
  [750, 1000],
  [750, 0],
  [0, 0],
];
/* The same loop the other way round: east first. */
const LOOP_REVERSED: [number, number][] = [...LOOP].reverse();
/* Another 3.5 km loop from the same corner: further north, not as far
   east. It shares the first kilometre and the last 500 m. */
const OTHER_LOOP: [number, number][] = [
  [0, 0],
  [0, 1250],
  [500, 1250],
  [500, 0],
  [0, 0],
];
/* 2 km out along the river and back. */
const OUT_AND_BACK: [number, number][] = [
  [0, 0],
  [0, 1000],
  [400, 1700],
  [400, 2000],
  [400, 1700],
  [0, 1000],
  [0, 0],
];

const day = (n: number) => T0 + n * DAY;

describe("routeDistanceBand", () => {
  it("is a tenth of the shorter run either way", () => {
    const band = routeDistanceBand(10_000);
    expect(band.max).toBeCloseTo(11_000);
    expect(band.min).toBeCloseTo(10_000 / 1.1);
    // 10% shorter than 11 km is 9.9 km's tenth: the rule reads the same
    // from either run.
    expect(routeDistanceBand(band.max).min).toBeCloseTo(10_000);
  });
});

describe("isSameRoute", () => {
  const mine = run("mine", trace(LOOP, { startMs: day(10) }));

  it("finds the same loop run again, with GPS wander and other fixes", () => {
    const again = run(
      "again",
      trace([[30, -25], ...LOOP.slice(1, -1), [-20, 30]], {
        every: 13,
        drift: 15,
        jitter: 2,
        seed: 7,
        pace: 320,
        startMs: day(3),
      })
    );
    expect(isSameRoute(mine, again)).toBe(true);
    expect(isSameRoute(again, mine)).toBe(true);
  });

  it("does not take the same loop run the other way round", () => {
    const reversed = run("reversed", trace(LOOP_REVERSED, { startMs: day(3) }));
    // Same start, same finish, same distance, every point on the line.
    expect(Math.abs(reversed.distance / mine.distance - 1)).toBeLessThan(0.01);
    expect(isSameRoute(mine, reversed)).toBe(false);
    expect(isSameRoute(reversed, mine)).toBe(false);
  });

  it("does not take a loop from the same place that goes another way", () => {
    const other = run("other", trace(OTHER_LOOP, { startMs: day(3) }));
    expect(Math.abs(other.distance / mine.distance - 1)).toBeLessThan(0.01);
    expect(isSameRoute(mine, other)).toBe(false);
  });

  it("does not take a run 15% longer, though it starts and ends here", () => {
    // The loop with a spur off its far side, out and back.
    const longer = run(
      "longer",
      trace(
        [
          [0, 0],
          [0, 1000],
          [375, 1000],
          [375, 1262],
          [375, 1000],
          [750, 1000],
          [750, 0],
          [0, 0],
        ],
        { startMs: day(3) }
      )
    );
    expect(longer.distance / mine.distance).toBeCloseTo(1.15, 2);
    expect(isSameRoute(mine, longer)).toBe(false);
  });

  it("does not take a run that starts somewhere else on the loop", () => {
    const fromTheGate = run(
      "gate",
      trace(
        [
          [750, 500],
          [750, 0],
          [0, 0],
          [0, 1000],
          [750, 1000],
          [750, 500],
        ],
        { startMs: day(3) }
      )
    );
    expect(isSameRoute(mine, fromTheGate)).toBe(false);
  });

  it("follows an out-and-back through its turn", () => {
    const a = run("a", trace(OUT_AND_BACK, { startMs: day(10), drift: 10 }));
    const b = run(
      "b",
      trace(OUT_AND_BACK, { startMs: day(3), drift: 10, seed: 3, every: 15 })
    );
    expect(isSameRoute(a, b)).toBe(true);
  });

  it("does not compare a run with too few points", () => {
    const sparse = run("sparse", trace(LOOP, { every: 1000, startMs: day(3) }));
    expect(sparse.points.length).toBeLessThan(MIN_ROUTE_POINTS);
    expect(isRouteRun(sparse)).toBe(false);
    expect(isSameRoute(mine, sparse)).toBe(false);
  });

  it("does not compare a treadmill run or one saved despite its figures", () => {
    const treadmill = run("t", trace(LOOP, { startMs: day(3) }), {
      place: "treadmill",
    });
    const invalid = run("i", trace(LOOP, { startMs: day(3) }), {
      isInvalid: true,
    });
    expect(isSameRoute(mine, treadmill)).toBe(false);
    expect(isSameRoute(mine, invalid)).toBe(false);
  });

  it("does not compare a trace without times", () => {
    const untimed = run(
      "untimed",
      trace(LOOP, { startMs: day(3) }).map((p) => ({ ...p, timestamp: 0 }))
    );
    expect(isRouteRun(untimed)).toBe(false);
  });
});

describe("routeHistory", () => {
  const loop = (id: string, d: number, pace: number, over = {}) =>
    run(id, trace(LOOP, { startMs: day(d), pace, seed: d }), over);

  it("needs a run before this one on the route", () => {
    const first = loop("first", 1, 300);
    const later = loop("later", 5, 290);
    expect(routeHistory(first, [first, later])).toBeNull();
  });

  it("counts the runs before this one and finds the best and the last", () => {
    const viewed = loop("viewed", 10, 290);
    const history = routeHistory(viewed, [
      loop("a", 1, 310),
      loop("b", 3, 295),
      loop("c", 6, 305),
      viewed,
      // Run after it: not a past run of this one.
      loop("after", 12, 280),
      // Elsewhere.
      run("elsewhere", trace(OTHER_LOOP, { startMs: day(4) })),
    ]);
    expect(history?.times).toBe(4);
    expect(history?.best.id).toBe("b");
    expect(history?.last.id).toBe("c");
    expect(ghostOf(history!, "best").id).toBe("b");
    expect(ghostOf(history!, "last").id).toBe("c");
    expect(canChooseGhost(history!)).toBe(true);
  });

  it("keeps the one run first as the best of two the same", () => {
    const viewed = loop("viewed", 10, 300);
    const history = routeHistory(viewed, [
      loop("second", 6, 300, { duration: 1000 }),
      loop("first", 2, 300, { duration: 1000 }),
      viewed,
    ]);
    expect(history?.best.id).toBe("first");
    expect(history?.last.id).toBe("second");
  });

  it("races the best before this run when this run is the new best", () => {
    const viewed = loop("viewed", 10, 280);
    const history = routeHistory(viewed, [
      loop("a", 1, 300),
      loop("b", 3, 295),
      viewed,
    ])!;
    expect(history.best.id).toBe("b");
    expect(routeLine(history, viewed)).toBe(
      `3rd time on this route, ${Math.round(
        history.best.duration - viewed.duration
      )} s faster than your best`
    );
  });

  it("has no choice to make when the best is also last time", () => {
    const viewed = loop("viewed", 10, 300);
    const history = routeHistory(viewed, [
      loop("a", 1, 310),
      loop("b", 3, 295),
      viewed,
    ])!;
    expect(history.best.id).toBe("b");
    expect(history.last.id).toBe("b");
    expect(canChooseGhost(history)).toBe(false);
  });

  it("reads nothing for a run that cannot be compared", () => {
    const viewed = loop("viewed", 10, 300, { place: "treadmill" });
    expect(routeHistory(viewed, [loop("a", 1, 300), viewed])).toBeNull();
  });
});

describe("routeLine", () => {
  const points = trace(LOOP);
  const history = (times: number, bestSeconds: number) => ({
    times,
    best: run("best", points, { duration: bestSeconds }),
    last: run("last", points, { duration: bestSeconds + 30 }),
  });

  it("says the times run and the difference to your best", () => {
    expect(
      routeLine(history(4, 1100), run("v", points, { duration: 1082 }))
    ).toBe("4th time on this route, 18 s faster than your best");
    expect(
      routeLine(history(11, 1100), run("v", points, { duration: 1165 }))
    ).toBe("11th time on this route, 1 min 5 s slower than your best");
    expect(
      routeLine(history(3, 1100), run("v", points, { duration: 1100.4 }))
    ).toBe("3rd time on this route, level with your best");
  });

  it("compares a second time with last time", () => {
    expect(
      routeLine(history(2, 1100), run("v", points, { duration: 1118 }))
    ).toBe("2nd time on this route, 18 s slower than last time");
  });
});

describe("gapWords", () => {
  it("says ahead, behind or level, against the ghost raced", () => {
    expect(gapWords(-12.4, "best")).toBe("12 s ahead of your best");
    expect(gapWords(12.4, "best")).toBe("12 s behind your best");
    expect(gapWords(-64, "last")).toBe("1 min 4 s ahead of last time");
    expect(gapWords(0.4, "last")).toBe("Level with last time");
    expect(gapWords(-0.4, "best")).toBe("Level with your best");
  });
});

describe("ghostRace", () => {
  /* The same line at 300 and 310 s/km: this run 10 s a km ahead. */
  const mine = run("mine", trace(LOOP, { pace: 300, startMs: day(10) }));
  const theirs = run("theirs", trace(LOOP, { pace: 310, startMs: day(3) }));
  const clock0 = mine.points[0].timestamp;

  it("is null for a run that cannot be raced", () => {
    expect(ghostRace(mine, run("t", theirs.points.slice(0, 5)))).toBeNull();
  });

  it("is ahead by the seconds the ghost took longer to the same place", () => {
    const race = ghostRace(mine, theirs)!;
    // 2 km in at 300 s/km: 600 s. The ghost took 620 s to get there.
    const frame = race.at(clock0 + 600_000);
    expect(frame.gapSec).toBeCloseTo(-20, 6);
    expect(gapWords(frame.gapSec, "best")).toBe("20 s ahead of your best");
  });

  it("finishes on the difference of the two times", () => {
    const race = ghostRace(mine, theirs)!;
    const last = mine.points[mine.points.length - 1].timestamp;
    expect(race.at(last).gapSec).toBeCloseTo(
      Math.round(mine.duration) - Math.round(theirs.duration),
      6
    );
  });

  it("puts the ghost on this run's line, where it was at the same moment", () => {
    const race = ghostRace(mine, theirs)!;
    // 525 s in, the ghost had run 525 / 310 km, 1693.5 m: the first
    // kilometre north, then 693.5 m east along the top.
    const frame = race.at(clock0 + 525_000);
    const at = pointAtClock(mine.points, frame.ghostClockMs)!;
    const expected = place((525 / 310) * 1000 - 1000, 1000);
    expect(at.lat).toBeCloseTo(expected.lat, 4);
    expect(at.lon).toBeCloseTo(expected.lon, 4);
  });

  it("waits at the finish once the ghost is home", () => {
    const slower = run("slower", trace(LOOP, { pace: 330, startMs: day(10) }));
    const faster = run("faster", trace(LOOP, { pace: 300, startMs: day(3) }));
    const race = ghostRace(slower, faster)!;
    const nearlyHome = slower.points[slower.points.length - 2].timestamp;
    const frame = race.at(nearlyHome);
    expect(frame.gapSec).toBeGreaterThan(0);
    expect(gapWords(frame.gapSec, "last")).toMatch(/behind last time$/);
    const end = slower.points[slower.points.length - 1];
    expect(pointAtClock(slower.points, frame.ghostClockMs)).toEqual({
      lat: end.lat,
      lon: end.lon,
    });
  });

  it("races moving time, so a stop at a crossing does not cost the ghost", () => {
    // The ghost ran the same pace and stood 90 s at a crossing.
    const stopped = run(
      "stopped",
      trace(LOOP, {
        pace: 300,
        startMs: day(3),
        pause: { atM: 800, ms: 90_000 },
      })
    );
    expect(stopped.duration).toBeCloseTo(mine.duration, 6);
    const race = ghostRace(mine, stopped)!;
    for (const p of mine.points.filter((_, i) => i % 17 === 0)) {
      expect(Math.abs(race.at(p.timestamp).gapSec)).toBeLessThan(0.5);
    }
  });

  it("compares at the same share of the route when one trace measured longer", () => {
    // The ghost's GPS wandered: its line is a few per cent longer.
    const wandering = run(
      "wandering",
      trace(LOOP, {
        pace: 300,
        startMs: day(3),
        jitter: 4,
        every: 10,
        seed: 9,
      }),
      { duration: mine.duration + 20 }
    );
    expect(wandering.distance).toBeGreaterThan(mine.distance * 1.02);
    const race = ghostRace(mine, wandering)!;
    const last = mine.points[mine.points.length - 1].timestamp;
    expect(race.at(last).gapSec).toBeCloseTo(-20, 6);
    expect(race.at(clock0).gapSec).toBeCloseTo(0, 6);
  });
});

describe("pointAtClock", () => {
  const points = trace(
    [
      [0, 0],
      [0, 200],
    ],
    { every: 50, pace: 300 }
  );
  const t = (i: number) => points[i].timestamp;

  it("interpolates between two points by the moving clock", () => {
    const mid = pointAtClock(points, (t(1) + t(2)) / 2)!;
    expect(mid.lat).toBeCloseTo((points[1].lat + points[2].lat) / 2, 9);
  });

  it("is null before the first point and after the last", () => {
    expect(pointAtClock(points, t(0) - 1)).toBeNull();
    expect(pointAtClock(points, t(points.length - 1) + 1)).toBeNull();
  });

  it("is null inside a break, as a privacy zone leaves one", () => {
    const cut = points.map((p, i) =>
      i === 3 ? { ...p, breakBefore: true } : p
    );
    expect(pointAtClock(cut, (t(2) + t(3)) / 2)).toBeNull();
    expect(pointAtClock(cut, t(3))).toEqual({
      lat: points[3].lat,
      lon: points[3].lon,
    });
  });
});

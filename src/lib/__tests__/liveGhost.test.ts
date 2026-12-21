import { describe, it, expect } from "vitest";
import type { GPSPoint } from "../gps";
import type { RouteRun } from "../runGhost";
import {
  AUTO_GHOST_MIN_RUNS,
  canChooseLiveGhost,
  createLiveGhost,
  followRouteGhost,
  liveGhostAriaLabel,
  liveGhostRun,
  liveGhostShortLabel,
  liveGhostWatchLabel,
  nearbyRouteGhosts,
} from "../liveGhost";

const ORIGIN = { lat: 51.5074, lon: -0.1278 };
const M_PER_LAT = 110_540;
const M_PER_LON = 111_320 * Math.cos((ORIGIN.lat * Math.PI) / 180);

function xyToLatLon(x: number, y: number): { lat: number; lon: number } {
  return {
    lat: ORIGIN.lat + y / M_PER_LAT,
    lon: ORIGIN.lon + x / M_PER_LON,
  };
}

/** Build a straight or out-and-back trace with timestamps spaced uniformly over `durationSec`. */
function makeTrace(
  coords: { x: number; y: number }[],
  durationSec: number,
  startMs = 1_700_000_000_000,
  pauseAtIndex?: { index: number; pauseSec: number }
): GPSPoint[] {
  const n = coords.length;
  return coords.map((c, i) => {
    const { lat, lon } = xyToLatLon(c.x, c.y);
    const movingSec = (durationSec * i) / (n - 1);
    const pausedMs =
      pauseAtIndex && i >= pauseAtIndex.index
        ? pauseAtIndex.pauseSec * 1000
        : 0;
    return {
      lat,
      lon,
      altitude: null,
      accuracy: 5,
      speed: null,
      timestamp: startMs + movingSec * 1000 + pausedMs,
      rawLat: lat,
      rawLon: lon,
      pausedMs,
    };
  });
}

function makeLoopCoords(
  sideM: number,
  stepsPerSide = 12,
  direction: 1 | -1 = 1,
  offsetX = 0,
  offsetY = 0
): { x: number; y: number }[] {
  const pts: { x: number; y: number }[] = [];
  const corners =
    direction === 1
      ? [
          { x: 0, y: 0 },
          { x: sideM, y: 0 },
          { x: sideM, y: sideM },
          { x: 0, y: sideM },
          { x: 0, y: 0 },
        ]
      : [
          { x: 0, y: 0 },
          { x: 0, y: sideM },
          { x: sideM, y: sideM },
          { x: sideM, y: 0 },
          { x: 0, y: 0 },
        ];
  for (let s = 0; s < 4; s++) {
    const a = corners[s];
    const b = corners[s + 1];
    for (let k = 0; k < stepsPerSide; k++) {
      if (s > 0 && k === 0) continue;
      const t = k / stepsPerSide;
      pts.push({
        x: offsetX + a.x + (b.x - a.x) * t,
        y: offsetY + a.y + (b.y - a.y) * t,
      });
    }
  }
  pts.push({ x: offsetX, y: offsetY });
  return pts;
}

function makeRun(
  id: string,
  points: GPSPoint[],
  duration: number,
  distance: number,
  dayOffset: number,
  extra: Partial<RouteRun> = {}
): RouteRun {
  const startedAt = new Date(Date.UTC(2026, 5, 1 + dayOffset, 7, 0, 0));
  const completedAt = new Date(startedAt.getTime() + duration * 1000);
  return {
    id,
    startedAt,
    completedAt,
    distance,
    duration,
    avgPace: duration / (distance / 1000),
    activityType: "easy",
    points,
    ...extra,
  };
}

describe("nearbyRouteGhosts (Run32 step 2 pre-start auto-discovery)", () => {
  const loop5k = makeLoopCoords(1250);

  it("enforces Apple Watch's Race Route rule: 1 run at start is not offered, 2+ runs are", () => {
    const r1 = makeRun("r1", makeTrace(loop5k, 1500), 1500, 5000, 0);
    expect(AUTO_GHOST_MIN_RUNS).toBe(2);
    expect(nearbyRouteGhosts(ORIGIN, [r1])).toEqual([]);

    const r2 = makeRun("r2", makeTrace(loop5k, 1440), 1440, 5000, 2);
    const groups = nearbyRouteGhosts(ORIGIN, [r1, r2]);
    expect(groups).toHaveLength(1);
    expect(groups[0].times).toBe(2);
    expect(groups[0].best.id).toBe("r2");
    expect(groups[0].last.id).toBe("r2");
    expect(canChooseLiveGhost(groups[0])).toBe(false);
  });

  it("distinguishes best and last when a slower run followed the fastest", () => {
    const r1 = makeRun("r1", makeTrace(loop5k, 1500), 1500, 5000, 0);
    const r2 = makeRun("r2", makeTrace(loop5k, 1380), 1380, 5000, 2);
    const r3 = makeRun("r3", makeTrace(loop5k, 1440), 1440, 5000, 5);
    const groups = nearbyRouteGhosts(ORIGIN, [r3, r1, r2]);
    expect(groups).toHaveLength(1);
    expect(groups[0].times).toBe(3);
    expect(groups[0].best.id).toBe("r2");
    expect(groups[0].last.id).toBe("r3");
    expect(canChooseLiveGhost(groups[0])).toBe(true);
    expect(liveGhostRun(groups[0], "best").id).toBe("r2");
    expect(liveGhostRun(groups[0], "last").id).toBe("r3");
  });

  it("breaks ties on best time in favour of the earlier run", () => {
    const r1 = makeRun("r1", makeTrace(loop5k, 1400), 1400, 5000, 0);
    const r2 = makeRun("r2", makeTrace(loop5k, 1400), 1400, 5000, 3);
    const groups = nearbyRouteGhosts(ORIGIN, [r2, r1]);
    expect(groups[0].best.id).toBe("r1");
    expect(groups[0].last.id).toBe("r2");
  });

  it("clusters two distinct routes from the same start separately, most recent first", () => {
    const east5k = makeLoopCoords(1250, 12, 1);
    const west3k = makeLoopCoords(750, 12, -1);
    const e1 = makeRun("e1", makeTrace(east5k, 1500), 1500, 5000, 1);
    const e2 = makeRun("e2", makeTrace(east5k, 1460), 1460, 5000, 10);
    const w1 = makeRun("w1", makeTrace(west3k, 900), 900, 3000, 2);
    const w2 = makeRun("w2", makeTrace(west3k, 870), 870, 3000, 4);

    const groups = nearbyRouteGhosts(ORIGIN, [e1, w1, w2, e2]);
    expect(groups).toHaveLength(2);
    // East 5k was run most recently (day 10 vs day 4), so it comes first.
    expect(groups[0].best.id).toBe("e2");
    expect(groups[1].best.id).toBe("w2");
  });

  it("ignores runs starting more than 150 m away, reverse loops, treadmill, and invalid runs", () => {
    const farLoop = makeLoopCoords(1250, 12, 1, 500, 0);
    const revLoop = makeLoopCoords(1250, 12, -1);
    const far1 = makeRun("far1", makeTrace(farLoop, 1500), 1500, 5000, 0);
    const far2 = makeRun("far2", makeTrace(farLoop, 1480), 1480, 5000, 1);
    const fwd = makeRun("fwd", makeTrace(loop5k, 1500), 1500, 5000, 2);
    const rev = makeRun("rev", makeTrace(revLoop, 1480), 1480, 5000, 3);
    const tm = makeRun("tm", makeTrace(loop5k, 1450), 1450, 5000, 4, {
      place: "treadmill",
    });
    const inv = makeRun("inv", makeTrace(loop5k, 1400), 1400, 5000, 5, {
      isInvalid: true,
      savedAnyway: true,
    });

    expect(nearbyRouteGhosts(ORIGIN, [far1, far2, fwd, rev, tm, inv])).toEqual(
      []
    );
  });
});

describe("followRouteGhost (Run this route again)", () => {
  const loop5k = makeLoopCoords(1250);

  it("allows racing a 1-run route when opened from Run this route again", () => {
    const r1 = makeRun("r1", makeTrace(loop5k, 1500), 1500, 5000, 0);
    const group = followRouteGhost(r1, []);
    expect(group).not.toBeNull();
    expect(group!.times).toBe(1);
    expect(group!.best.id).toBe("r1");
    expect(canChooseLiveGhost(group!)).toBe(false);
  });

  it("pulls faster best and newer last across other runs on the same route", () => {
    const r1 = makeRun("r1", makeTrace(loop5k, 1500), 1500, 5000, 0);
    const r2 = makeRun("r2", makeTrace(loop5k, 1360), 1360, 5000, 3);
    const r3 = makeRun("r3", makeTrace(loop5k, 1440), 1440, 5000, 6);
    const group = followRouteGhost(r1, [r2, r3]);
    expect(group!.times).toBe(3);
    expect(group!.best.id).toBe("r2");
    expect(group!.last.id).toBe("r3");
    expect(canChooseLiveGhost(group!)).toBe(true);
  });
});

describe("createLiveGhost (live tracker)", () => {
  it("reports ahead/behind/level in seconds and advances the ghost dot along the line", () => {
    // 1000 m straight east in 300 s (3.333 m/s -> 30 s per 100 m)
    const coords = Array.from({ length: 21 }, (_, i) => ({
      x: i * 50,
      y: 0,
    }));
    const ghost = makeRun("g", makeTrace(coords, 300), 300, 1000, 0);
    const tracker = createLiveGhost(ghost)!;
    expect(tracker).not.toBeNull();

    // At 500 m (ghost took 150 s), we arrive at 138 s -> 12 s ahead (-12)
    const mid = tracker.evaluate(xyToLatLon(500, 0), 138);
    expect(mid.onRoute).toBe(true);
    expect(mid.gapSec).toBeCloseTo(-12, 1);
    expect(mid.coveredMeters).toBeCloseTo(500, 0);
    // At 138 s the ghost is at 460 m east
    expect(mid.ghostPoint).not.toBeNull();
    const expectedGhost = xyToLatLon(460, 0);
    expect(mid.ghostPoint!.lon).toBeCloseTo(expectedGhost.lon, 4);

    // At 800 m (ghost took 240 s), we arrive at 255 s -> 15 s behind (+15)
    const late = tracker.evaluate(xyToLatLon(800, 0), 255);
    expect(late.onRoute).toBe(true);
    expect(late.gapSec).toBeCloseTo(15, 1);
  });

  it("ignores pauses inside the ghost run using movingClockMs", () => {
    const coords = Array.from({ length: 21 }, (_, i) => ({
      x: i * 50,
      y: 0,
    }));
    // 300 s moving + 120 s pause at midpoint
    const ghost = makeRun(
      "g-paused",
      makeTrace(coords, 300, 1_700_000_000_000, { index: 10, pauseSec: 120 }),
      300,
      1000,
      0
    );
    const tracker = createLiveGhost(ghost)!;
    const atMid = tracker.evaluate(xyToLatLon(500, 0), 150);
    expect(atMid.onRoute).toBe(true);
    expect(atMid.gapSec).toBeCloseTo(0, 1);
  });

  it("tracks an out-and-back route monotonically without snapping to the return leg", () => {
    // 2000 m out east, 2000 m back west along the exact same line (4000 m in 1200 s)
    const out = Array.from({ length: 21 }, (_, i) => ({ x: i * 100, y: 0 }));
    const back = Array.from({ length: 20 }, (_, i) => ({
      x: 1900 - i * 100,
      y: 0,
    }));
    const ghost = makeRun(
      "oab",
      makeTrace([...out, ...back], 1200),
      1200,
      4000,
      0
    );
    const tracker = createLiveGhost(ghost)!;

    // Walk outbound: 0 -> 500 -> 1000 -> 1500 -> 2000 m
    for (const d of [0, 400, 800, 1200, 1600, 2000]) {
      const snap = tracker.evaluate(xyToLatLon(d, 0), (d / 4000) * 1200);
      expect(snap.onRoute).toBe(true);
      expect(snap.coveredMeters).toBeCloseTo(d, 0);
      expect(snap.gapSec).toBeCloseTo(0, 1);
    }
    // Walk return leg: x = 1600 -> 1200 -> 800 -> 400 (covered = 2400 -> 3600)
    for (const covered of [2400, 2800, 3200, 3600]) {
      const x = 4000 - covered;
      const snap = tracker.evaluate(
        xyToLatLon(x, 0),
        (covered / 4000) * 1200 - 10
      );
      expect(snap.onRoute).toBe(true);
      expect(snap.coveredMeters).toBeCloseTo(covered, 0);
      expect(snap.gapSec).toBeCloseTo(-10, 1);
    }
  });

  it("hides gap when more than 60 m off route and recovers when back on line", () => {
    const coords = Array.from({ length: 21 }, (_, i) => ({ x: i * 50, y: 0 }));
    const ghost = makeRun("g", makeTrace(coords, 300), 300, 1000, 0);
    const tracker = createLiveGhost(ghost)!;

    tracker.evaluate(xyToLatLon(200, 0), 60);
    const off = tracker.evaluate(xyToLatLon(250, 120), 75);
    expect(off.onRoute).toBe(false);
    expect(off.gapSec).toBeNull();
    expect(off.ghostPoint).not.toBeNull();

    const back = tracker.evaluate(xyToLatLon(300, 5), 85);
    expect(back.onRoute).toBe(true);
    expect(back.gapSec).toBeCloseTo(-5, 1);
  });
});

describe("live ghost labels", () => {
  it("formats short, accessible, and compact Watch labels consistently", () => {
    expect(liveGhostShortLabel(0)).toBe("Level");
    expect(liveGhostShortLabel(-2)).toBe("Level");
    expect(liveGhostShortLabel(2)).toBe("Level");
    expect(liveGhostShortLabel(-12)).toBe("12 s ahead");
    expect(liveGhostShortLabel(64)).toBe("1 min 4 s behind");

    expect(liveGhostAriaLabel(1, "best")).toBe("Level with your best");
    expect(liveGhostAriaLabel(-12, "best")).toBe("12 s ahead of your best");
    expect(liveGhostAriaLabel(64, "last")).toBe("1 min 4 s behind last time");

    expect(liveGhostWatchLabel(1)).toEqual({ label: "Level", ahead: null });
    expect(liveGhostWatchLabel(-12)).toEqual({
      label: "12 s ahead",
      ahead: true,
    });
    expect(liveGhostWatchLabel(64)).toEqual({
      label: "1:04 behind",
      ahead: false,
    });
  });
});

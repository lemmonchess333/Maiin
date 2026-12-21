import { describe, it, expect } from "vitest";
import type { GPSPoint } from "../gps";
import type { RouteRun } from "../runGhost";
import {
  canChooseRaceGhost,
  createLiveRaceGhost,
  isRaceGhostRun,
  raceGhostOf,
  raceGhostOffer,
  raceHistory,
  raceHistoryLine,
  raceSplitGhostRace,
  splitCurveOf,
  splitDistanceAtTime,
  splitTimeAtDistance,
  type RaceGhostRun,
} from "../raceGhost";

function makeRaceRun(
  id: string,
  day: string,
  splits: number[],
  opts: Partial<RaceGhostRun> = {}
): RaceGhostRun {
  const sum = splits.reduce((a, b) => a + b, 0);
  const distance = opts.distance ?? splits.length * 1000;
  const duration = opts.duration ?? sum;
  const startedAt = new Date(`${day}T09:00:00Z`);
  return {
    id,
    day,
    startedAt,
    completedAt: new Date(startedAt.getTime() + duration * 1000),
    distance,
    duration,
    avgPace: duration / (distance / 1000),
    activityType: "race",
    place: undefined,
    isInvalid: false,
    savedAnyway: false,
    kmSplitSeconds: splits,
    raceEventSpaceId: "london-marathon",
    ...opts,
  };
}

function makeRouteTrack(
  distanceM: number,
  durationSec: number,
  latOffset = 0
): GPSPoint[] {
  const n = 21;
  const startMs = 1_750_000_000_000;
  const mPerLat = 110_540;
  return Array.from({ length: n }, (_, i) => {
    const frac = i / (n - 1);
    const lat = 51.47 + latOffset + (distanceM * frac) / mPerLat;
    const lon = 0.005;
    return {
      lat,
      lon,
      altitude: null,
      accuracy: 5,
      speed: null,
      timestamp: startMs + durationSec * frac * 1000,
      rawLat: lat,
      rawLon: lon,
    };
  });
}

describe("splitCurveOf / splitTimeAtDistance / splitDistanceAtTime", () => {
  it("hits exact saved km split totals and interpolates cleanly between kms and through a partial finish", () => {
    // 5.2 km race: km splits 300, 310, 320, 300, 290 (sum = 1520 s) + 200 m in 58 s -> total 1578 s
    const run = makeRaceRun("r1", "2025-04-27", [300, 310, 320, 300, 290], {
      distance: 5200,
      duration: 1578,
    });
    const curve = splitCurveOf(run)!;
    expect(curve).not.toBeNull();
    expect(splitTimeAtDistance(curve, 0)).toBe(0);
    expect(splitTimeAtDistance(curve, 1000)).toBe(300);
    expect(splitTimeAtDistance(curve, 1500)).toBe(455); // 300 + 310/2
    expect(splitTimeAtDistance(curve, 5000)).toBe(1520);
    expect(splitTimeAtDistance(curve, 5200)).toBe(1578);
    // Past the ghost's recorded distance (urban GPS drift): extrapolates at last full km pace (290 s/km).
    expect(splitTimeAtDistance(curve, 5300)).toBeCloseTo(1578 + 29, 5);
    expect(splitDistanceAtTime(curve, 455)).toBeCloseTo(1500, 5);
    expect(splitDistanceAtTime(curve, 1578)).toBeCloseTo(5200, 5);
  });

  it("rejects runs without positive km splits or without a catalogue race id", () => {
    expect(isRaceGhostRun(makeRaceRun("no-splits", "2025-04-27", []))).toBe(
      false
    );
    expect(
      isRaceGhostRun(makeRaceRun("zero-split", "2025-04-27", [300, 0, 300]))
    ).toBe(false);
    expect(
      isRaceGhostRun(
        makeRaceRun("no-id", "2025-04-27", [300, 300], {
          raceEventSpaceId: undefined,
        })
      )
    ).toBe(false);
    expect(
      isRaceGhostRun(
        makeRaceRun("treadmill", "2025-04-27", [300, 300], {
          place: "treadmill",
        })
      )
    ).toBe(false);
    expect(
      isRaceGhostRun(
        makeRaceRun("invalid", "2025-04-27", [300, 300], {
          isInvalid: true,
          savedAnyway: true,
        })
      )
    ).toBe(false);
  });
});

describe("raceGhostOffer (Run32 step 3 pre-Start)", () => {
  it("offers last year's race from a single past edition and ignores other races", () => {
    const london25 = makeRaceRun(
      "l25",
      "2025-04-27",
      [300, 300, 300, 300, 300]
    );
    const berlin25 = makeRaceRun(
      "b25",
      "2025-09-21",
      [280, 280, 280, 280, 280],
      {
        raceEventSpaceId: "berlin-marathon",
      }
    );

    const offer = raceGhostOffer(
      "london-marathon",
      [london25, berlin25],
      "London Marathon"
    );
    expect(offer).not.toBeNull();
    expect(offer!.times).toBe(1);
    expect(offer!.best.id).toBe("l25");
    expect(offer!.last.id).toBe("l25");
    expect(canChooseRaceGhost(offer!)).toBe(false);
  });

  it("picks fastest as best (earliest wins ties) and most recent as last when multiple editions exist", () => {
    const y2024 = makeRaceRun("l24", "2024-04-21", [290, 290, 290, 290, 290]);
    const y2025 = makeRaceRun("l25", "2025-04-27", [290, 290, 290, 290, 290]);
    const y2026 = makeRaceRun("l26", "2026-04-26", [305, 305, 305, 305, 305]);

    const offer = raceGhostOffer(
      "london-marathon",
      [y2026, y2024, y2025],
      "London Marathon"
    )!;
    expect(offer.times).toBe(3);
    expect(offer.best.id).toBe("l24");
    expect(offer.last.id).toBe("l26");
    expect(canChooseRaceGhost(offer)).toBe(true);
    expect(raceGhostOf(offer, "best").id).toBe("l24");
    expect(raceGhostOf(offer, "last").id).toBe("l26");
  });
});

describe("createLiveRaceGhost (distance-split live comparison)", () => {
  it("compares strictly by covered distance regardless of GPS position, with negative gapSec = ahead", () => {
    const ghost = makeRaceRun("l25", "2025-04-27", [300, 310, 320, 300, 290]);
    const tracker = createLiveRaceGhost(ghost)!;

    // Before moving: hidden cleanly.
    expect(tracker.evaluate(0, 10)).toEqual({
      onRoute: false,
      gapSec: null,
      coveredMeters: 0,
      ghostPoint: null,
    });

    // At 2 km: ghost was at 300 + 310 = 610 s; runner at 596 s -> -14 s (14 s ahead).
    const ahead = tracker.evaluate(2000, 596);
    expect(ahead.onRoute).toBe(true);
    expect(ahead.gapSec).toBe(-14);
    expect(ahead.ghostPoint).toBeNull();

    // At 2.5 km: ghost was at 610 + 160 = 770 s; runner at 790 s -> +20 s (20 s behind).
    const behind = tracker.evaluate(2500, 790);
    expect(behind.onRoute).toBe(true);
    expect(behind.gapSec).toBe(20);
  });
});

describe("raceHistory / raceHistoryLine / raceSplitGhostRace (RunDetail)", () => {
  it("ranks a repeated catalogue race against earlier editions only and formats the line", () => {
    const y2025 = makeRaceRun("l25", "2025-04-27", [300, 300, 300, 300, 300]); // 1500 s
    const y2026 = makeRaceRun("l26", "2026-04-26", [285, 285, 285, 285, 285]); // 1425 s (75 s faster)
    const y2027 = makeRaceRun("l27", "2027-04-25", [295, 295, 295, 295, 295]); // 1475 s (50 s slower than best)

    const hist26 = raceHistory(
      y2026,
      [y2025, y2026, y2027],
      "London Marathon"
    )!;
    expect(hist26.times).toBe(2);
    expect(hist26.best.id).toBe("l25");
    expect(raceHistoryLine(hist26, y2026)).toBe(
      "2nd time at London Marathon, 1 min 15 s faster than last time"
    );

    const hist27 = raceHistory(
      y2027,
      [y2025, y2026, y2027],
      "London Marathon"
    )!;
    expect(hist27.times).toBe(3);
    expect(hist27.best.id).toBe("l26");
    expect(raceHistoryLine(hist27, y2027)).toBe(
      "3rd time at London Marathon, 50 s slower than your best"
    );

    // First edition has no earlier race ghost.
    expect(raceHistory(y2025, [y2025, y2026], "London Marathon")).toBeNull();
  });

  it("drives Replay / 3D Flyover by splits even when start waves differ geographically", () => {
    const ghost25 = makeRaceRun("l25", "2025-04-27", [300, 300, 300, 300, 300]);
    const points26 = makeRouteTrack(5000, 1450, 0.05); // ~5.5 km away — would fail GPS route match
    const run26: RouteRun = {
      ...makeRaceRun("l26", "2026-04-26", [290, 290, 290, 290, 290]),
      points: points26,
    };

    const race = raceSplitGhostRace(run26, ghost25)!;
    expect(race).not.toBeNull();
    const finishFrame = race.at(points26[points26.length - 1].timestamp);
    expect(finishFrame.gapSec).toBeCloseTo(-50, 1);
    const midFrame = race.at(points26[10].timestamp);
    expect(midFrame.gapSec).toBeCloseTo(-25, 1);
    expect(midFrame.ghostClockMs).toBeGreaterThanOrEqual(points26[0].timestamp);
    expect(midFrame.ghostClockMs).toBeLessThanOrEqual(
      points26[points26.length - 1].timestamp
    );
  });
});

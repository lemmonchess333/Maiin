import { describe, expect, it } from "vitest";
import { cropMarks, cropRun, type RunToCrop } from "../runCrop";
import { METRES_PER_MILE } from "../distanceUnits";
import {
  calculateSplits,
  detectBestEfforts,
  totalDistance,
  type GPSPoint,
} from "../gps";
import { applyPrivacyZones } from "../privacyZones";
import { KEPT_ROUTE_POINTS, sampleRoute } from "../routeSegments";

const START = 1_700_000_000_000;
const METRES_PER_DEGREE = 111_195;

/** A run at 3 m/s, a fix a second, along `path`: metres run to metres east
 *  and north of a start in London. */
function trace(
  seconds: number,
  path: (metres: number) => [east: number, north: number]
): GPSPoint[] {
  const perLon = METRES_PER_DEGREE * Math.cos((51.5 * Math.PI) / 180);
  return Array.from({ length: seconds + 1 }, (_, i) => {
    const [east, north] = path(i * 3);
    const lat = 51.5 + north / METRES_PER_DEGREE;
    const lon = -0.12 + east / perLon;
    return {
      lat,
      lon,
      rawLat: lat,
      rawLon: lon,
      altitude: 10,
      accuracy: 5,
      speed: 3,
      timestamp: START + i * 1000,
    };
  });
}

/** Out and back to the door the run began at. */
const outAndBack = (total: number) => (metres: number) =>
  [0, metres <= total / 2 ? metres : total - metres] as [number, number];

/** A street grid with a turn every 60 m, which a thinned route cuts. */
function grid(metres: number): [number, number] {
  const block = Math.floor(metres / 60);
  const into = metres - block * 60;
  const east = Math.ceil(block / 2) * 60;
  const north = Math.floor(block / 2) * 60;
  return block % 2 === 0 ? [east + into, north] : [east, north + into];
}

const HOME = {
  id: "home",
  name: "Home",
  lat: 51.5,
  lon: -0.12,
  radiusMeters: 200,
};

/** The run the finish saves from a trace: its figures from all of it, its
 *  route cut at the zones and thinned. */
function saved(
  points: GPSPoint[],
  zones: Parameters<typeof applyPrivacyZones>[1] = []
): RunToCrop {
  const distance = Math.round(totalDistance(points));
  return {
    points: sampleRoute(applyPrivacyZones(points, zones), KEPT_ROUTE_POINTS),
    distance,
    duration: (points[points.length - 1].timestamp - START) / 1000,
    elevationGain: 0,
    calories: Math.round(distance * 0.07),
    splits: calculateSplits(points),
    mileSplits: calculateSplits(points, METRES_PER_MILE),
    bestEfforts: detectBestEfforts(points, distance),
    recordingStartedAtMs: START,
  };
}

function crop(run: RunToCrop, from: number, to: number) {
  const result = cropRun(run, from, to, 70);
  if (!result.ok) throw new Error(result.reason);
  return result.data;
}

/* Cropped from the route the run keeps, a 5 km run past a home zone came
   back as about 4.1 km for two points off its end, and a half marathon on a
   street grid lost over a kilometre. */
describe("cropRun takes off only what was trimmed", () => {
  it("keeps a run past a privacy zone, less the two points off its end", () => {
    const run = saved(trace(1667, outAndBack(5001)), [HOME]);
    const last = run.points.length - 1;
    const cropped = crop(run, 0, last - 2);
    // The zone took both ends of the route it keeps.
    expect(totalDistance([...run.points])).toBeLessThan(4600);
    expect(run.distance).toBeGreaterThan(4990);
    expect(run.distance - cropped.distance).toBeGreaterThan(5);
    expect(run.distance - cropped.distance).toBeLessThan(40);
    const trimmed =
      (run.points[last].timestamp - run.points[last - 2].timestamp) / 1000;
    expect(run.duration - cropped.duration).toBeCloseTo(trimmed, 0);
    expect(cropped.avgPace).toBeGreaterThan(325);
    expect(cropped.avgPace).toBeLessThan(342);
  });

  it("keeps a half marathon’s distance on a street grid, and its bests", () => {
    const run = saved(trace(7033, grid));
    expect(run.distance).toBeGreaterThan(21_000);
    // The route it keeps is well short of it.
    expect(totalDistance([...run.points])).toBeLessThan(run.distance - 500);
    const last = run.points.length - 1;
    const cropped = crop(run, 0, last - 2);
    const trimmedSeconds =
      (run.points[last].timestamp - run.points[last - 2].timestamp) / 1000;
    expect(
      Math.abs(run.distance - cropped.distance - trimmedSeconds * 3)
    ).toBeLessThan(15);
    expect(cropped.bestEfforts).toEqual(run.bestEfforts);
    expect(cropped.splits).toEqual(run.splits!.slice(0, cropped.splits.length));
    expect(cropped.splits.length).toBe(Math.floor(cropped.distance / 1000));
    expect(cropped.mileSplits!.length).toBe(
      Math.floor(cropped.distance / METRES_PER_MILE)
    );
  });

  /* A race is timed from the run's start to its end, so a walk to the car
     trimmed off has to come off that too. */
  it("moves the run’s start and end in by the wall time trimmed", () => {
    // Six minutes of it paused, in the part trimmed off the front.
    const points = trace(3000, outAndBack(9000)).map((p, i) =>
      i < 400
        ? p
        : { ...p, timestamp: p.timestamp + 360_000, pausedMs: 360_000 }
    );
    const ended = points[points.length - 1].timestamp + 4000;
    const run = {
      ...saved(points),
      duration: 3000,
      recordingEndedAtMs: ended,
    };
    const last = run.points.length - 1;
    const cropped = crop(run, 150, last - 20);
    expect(cropped.recordingStartedAtMs).toBe(run.points[150].timestamp);
    expect(cropped.recordingEndedAtMs).toBe(
      ended - (run.points[last].timestamp - run.points[last - 20].timestamp)
    );
    const elapsed =
      (cropped.recordingEndedAtMs! - cropped.recordingStartedAtMs!) / 1000;
    // The pause went with the front: what is left is moving time.
    expect(Math.abs(elapsed - cropped.duration)).toBeLessThanOrEqual(5);
    expect(crop(run, 0, last)).toMatchObject({
      recordingStartedAtMs: START,
      recordingEndedAtMs: ended,
    });
  });

  it("gives no start or end to a run saved without them", () => {
    const run = saved(trace(1667, outAndBack(5001)));
    const cropped = crop({ ...run, recordingStartedAtMs: null }, 10, 300);
    expect(cropped).not.toHaveProperty("recordingStartedAtMs");
    expect(cropped).not.toHaveProperty("recordingEndedAtMs");
  });

  it("takes half of a thinned run for half of its distance", () => {
    const run = saved(trace(7000, grid));
    const half = Math.round((run.points.length - 1) / 2);
    const cropped = crop(run, 0, half);
    const seconds = (run.points[half].timestamp - START) / 1000;
    expect(Math.abs(cropped.duration - seconds)).toBeLessThanOrEqual(1);
    expect(Math.abs(cropped.distance - seconds * 3)).toBeLessThan(150);
  });

  it("changes nothing when nothing is trimmed", () => {
    const run = saved(trace(1667, outAndBack(5001)), [HOME]);
    const cropped = crop(run, 0, run.points.length - 1);
    expect(cropped).toMatchObject({
      points: run.points,
      distance: run.distance,
      duration: run.duration,
      calories: run.calories,
      elevationGain: run.elevationGain,
      splits: run.splits,
      mileSplits: run.mileSplits,
      bestEfforts: run.bestEfforts,
    });
  });

  it("says where the ends are along the run’s own distance", () => {
    const run = saved(trace(1667, outAndBack(5001)), [HOME]);
    const last = run.points.length - 1;
    expect(cropMarks(run, 0, last)).toEqual({ start: 0, end: run.distance });
    const marks = cropMarks(run, 4, last - 2);
    expect(Math.round(marks.end - marks.start)).toBe(
      crop(run, 4, last - 2).distance
    );
  });
});

describe("cropRun keeps the splits and bests outside the trimmed ends", () => {
  /** A fast second kilometre in a 6 km run, on a street grid so its kept
   *  route is thinned. */
  const paced = (() => {
    let at = START;
    return trace(2000, grid).map((p, i) => {
      const metres = i * 3;
      at += metres > 1000 && metres <= 2000 ? 800 : 1000;
      return { ...p, timestamp: at };
    });
  })();
  const run = {
    ...saved(paced),
    duration: (paced[paced.length - 1].timestamp - START) / 1000,
  };
  const pointAt = (metres: number) =>
    run.points.findIndex(
      (p) => p.timestamp >= paced[Math.round(metres / 3)].timestamp
    );

  it("keeps a best effort that lies in the part kept", () => {
    const cropped = crop(run, pointAt(700), run.points.length - 1);
    expect(cropped.bestEfforts.find((e) => e.label === "1K")).toEqual(
      run.bestEfforts!.find((e) => e.label === "1K")
    );
  });

  it("drops a best effort that was in the part trimmed off", () => {
    const cropped = crop(run, pointAt(1500), run.points.length - 1);
    expect(run.bestEfforts!.map((e) => e.label)).toEqual(["1K", "5K"]);
    expect(cropped.bestEfforts).toEqual([]);
  });

  it("drops a best effort longer than the run now is", () => {
    const cropped = crop(run, 0, pointAt(4500));
    expect(cropped.bestEfforts.map((e) => e.label)).toEqual(["1K"]);
  });

  it("keeps the whole kilometres left, numbered from the first", () => {
    const cropped = crop(run, pointAt(700), pointAt(5400));
    // The first was cut into and the last is short: 2 to 5 are left.
    expect(cropped.splits.map((s) => [s.km, Math.round(s.time)])).toEqual(
      run.splits!.slice(1, 5).map((s, i) => [i + 1, Math.round(s.time)])
    );
    expect(cropped.mileSplits!.map((s) => s.time)).toEqual(
      run.mileSplits!.slice(1, 3).map((s) => s.time)
    );
  });

  it("measures a short run again, its route being kept whole", () => {
    // 1.4 km, a fix every 3 m: nothing was thinned or cut.
    const points = trace(466, (m) => [0, m]);
    const short = saved(points);
    expect(short.points).toHaveLength(467);
    const cropped = crop(short, 60, 466);
    expect(cropped.distance).toBe(1218);
    expect(cropped.splits).toEqual(calculateSplits(points.slice(60)));
    expect(cropped.bestEfforts).toEqual(
      detectBestEfforts(points.slice(60), 1218)
    );
  });

  it("takes the climb of the trimmed end off, and keeps the rest", () => {
    // Up 60 m over the first half, then flat: all of it saved.
    const hill = trace(2000, grid).map((p, i) => ({
      ...p,
      altitude: 10 + Math.min(60, i * 0.06),
    }));
    const climbed = { ...saved(hill), elevationGain: 58 };
    const last = climbed.points.length - 1;
    expect(crop(climbed, 0, last - 100).elevationGain).toBe(58);
    const secondHalf = crop(climbed, Math.round(last * 0.6), last);
    expect(secondHalf.elevationGain).toBeLessThanOrEqual(3);
  });
});

describe("cropRun refuses what is not a run", () => {
  it("clears a leading break when the crop starts on it", () => {
    const run = saved(trace(300, (m) => [0, m]));
    const points = run.points.map((p, i) =>
      i === 5 ? { ...p, breakBefore: true } : p
    );
    expect(crop({ ...run, points }, 5, 200).points[0].breakBefore).toBe(false);
  });

  it("refuses a crop shorter than 50 m or with fewer than 2 points", () => {
    const run = saved(trace(300, (m) => [0, m]));
    expect(cropRun(run, 3, 3, 70).ok).toBe(false);
    expect(cropRun(run, 0, 10, 70).ok).toBe(false); // about 30 m
  });

  it("counts no distance carried across a pause", () => {
    // 500 m walked during a pause that took no moving time.
    const points = trace(600, (m) => [0, m <= 900 ? m : m + 500]).map((p, i) =>
      i > 300 ? { ...p, timestamp: p.timestamp + 60_000, pausedMs: 60_999 } : p
    );
    const run = { ...saved(points), duration: 600 };
    const cropped = crop(run, 0, 299);
    // Trimmed: 300 s at 3 m/s, not the 500 m walked.
    expect(run.distance - cropped.distance).toBeLessThan(920);
  });
});

/* A crop moves everything the run derived from its track, the laps and the
   work portion included (the 28 November audit, #3593: a crop left the old
   lap splits). Laps are placed on the route by the run's moving clock, and
   lose what the crop trims from them. */
describe("cropRun — laps", () => {
  // Ten minutes at 3 m/s: 1.8 km, two laps of five minutes.
  const run = saved(trace(600, (m) => [0, m]));
  /** The kept route's point nearest a time into the run. */
  const at = (seconds: number) =>
    run.points.findIndex((p) => p.timestamp >= START + seconds * 1000);

  const manual = [
    {
      index: 1,
      label: "Lap 1",
      kind: "manual" as const,
      distanceMeters: 900,
      durationSeconds: 300,
      paceSecondsPerKm: 333,
    },
    {
      index: 2,
      label: "Lap 2",
      kind: "manual" as const,
      distanceMeters: 900,
      durationSeconds: 300,
      paceSecondsPerKm: 333,
    },
  ];

  it("drops a lap cropped off, cuts the lap the crop goes through, and renumbers", () => {
    // Start at 6:40 in: lap 1 is gone, lap 2 keeps 3:20 of its 5:00.
    const cropped = crop({ ...run, lapSplits: manual }, at(400), 1000);
    expect(cropped.lapSplits).toHaveLength(1);
    const [lap] = cropped.lapSplits;
    expect(lap).toMatchObject({ index: 1, label: "Lap 1", kind: "manual" });
    expect(Math.abs(lap.durationSeconds - 200)).toBeLessThanOrEqual(1);
    // The laps add up to the run.
    expect(Math.abs(lap.distanceMeters - cropped.distance)).toBeLessThanOrEqual(
      1
    );
    expect(lap.paceSecondsPerKm).toBe(
      Math.round(lap.durationSeconds / (lap.distanceMeters / 1000))
    );
    expect(cropped.workPortion).toBeUndefined();
  });

  it("keeps a lap the crop does not reach at what it was measured at", () => {
    const cropped = crop({ ...run, lapSplits: manual }, 0, at(500));
    expect(cropped.lapSplits[0]).toEqual(manual[0]);
    const total = cropped.lapSplits.reduce((s, l) => s + l.distanceMeters, 0);
    expect(Math.abs(total - cropped.distance)).toBeLessThanOrEqual(1);
  });

  it("recomputes the work portion from the work laps left", () => {
    const planned = [
      {
        index: 1,
        label: "Warm up",
        kind: "warmup" as const,
        distanceMeters: 540,
        durationSeconds: 180,
        paceSecondsPerKm: 333,
      },
      {
        index: 2,
        label: "Tempo",
        kind: "work" as const,
        distanceMeters: 900,
        durationSeconds: 300,
        paceSecondsPerKm: 333,
      },
      {
        index: 3,
        label: "Cool down",
        kind: "cooldown" as const,
        distanceMeters: 360,
        durationSeconds: 120,
        paceSecondsPerKm: 333,
      },
    ];
    // End at 6:00: the cool-down is gone, the tempo loses its last minute.
    const cropped = crop({ ...run, lapSplits: planned }, 0, at(360));
    expect(cropped.lapSplits.map((l) => l.label)).toEqual(["Warm up", "Tempo"]);
    const [warmUp, tempo] = cropped.lapSplits;
    expect(warmUp).toEqual(planned[0]);
    expect(Math.abs(tempo.durationSeconds - 180)).toBeLessThanOrEqual(1);
    expect(cropped.workPortion).toEqual({
      seconds: tempo.durationSeconds,
      meters: tempo.distanceMeters,
    });
  });

  it("writes no laps for a run that kept none", () => {
    const cropped = crop(run, 10, 400);
    expect(cropped.lapSplits).toEqual([]);
    expect("workPortion" in cropped).toBe(false);
  });
});

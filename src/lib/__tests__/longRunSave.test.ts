// @vitest-environment jsdom — the point is a real store that runs out.
/**
 * A 100 km run against a store that holds 5 MB and throws past it, as the
 * iPhone's web view does (jsdom's own limit is the same). The run's backup
 * was written in full precision, filled the store at about 80 km, and then
 * the finished run could not be queued: Save failed on every try, online or
 * off, and freeing space on the phone changed nothing.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("firebase/firestore");
vi.mock("@/lib/firebase", () => ({ db: {}, auth: { currentUser: null } }));

import { completeRun, type FinishedRun } from "../runCompletion";
import { pendingDocumentWrites } from "../offlineQueue";
import { calculateSplits, totalDistance, type GPSPoint } from "../gps";
import {
  readStoredRun,
  RUN_RESUME_SCHEMA_VERSION,
  writeStoredRun,
  type StoredRun,
} from "../runResumeStorage";
import { DEFAULT_CONFIG } from "@/components/run/runConfigDefaults";

const UID = "ultra";
const RUN_ID = "ultra-run";
const START = Date.UTC(2026, 9, 3, 6, 0);
const FULL = 5_000_000;

/** A trace as the phone records one: a point every four metres or so, each
 *  figure in full precision. */
function trailOf(metres: number): GPSPoint[] {
  const points: GPSPoint[] = [];
  let seed = 7;
  const noise = () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647 - 0.5;
  };
  const step = 3.83;
  for (let m = 0, i = 0; m <= metres; m += step, i++) {
    const lat = 51.501234567891 + Math.sin(m / 900) * 0.0015;
    const lon = -0.123456789123 + m / 69_200;
    points.push({
      lat,
      lon,
      rawLat: lat + noise() * 4e-5,
      rawLon: lon + noise() * 4e-5,
      accuracy: 4.7381923 + noise(),
      altitude: 41.2839475 + Math.sin(m / 700) * 20 + noise(),
      speed: 2.01938475 + noise() / 4,
      timestamp: START + i * 1903,
    });
  }
  return points;
}

function backupOf(points: GPSPoint[], extra: Partial<StoredRun> = {}) {
  return {
    v: RUN_RESUME_SCHEMA_VERSION,
    config: { ...DEFAULT_CONFIG, activityType: "long" as const },
    identity: identity(),
    startedAt: START,
    accumulatedSeconds: points.length * 1.9,
    isRunning: true,
    points,
    lastWriteAt: Date.now(),
    phase: "active" as const,
    ...extra,
  } satisfies StoredRun;
}

const identity = (runId = RUN_ID) => ({
  uid: UID,
  sessionId: runId,
  runId,
  scheduledRunId: null,
  startedAt: START,
  startLocalDate: "2026-10-03",
  originTimeZone: "UTC",
});

function finished(points: GPSPoint[]): FinishedRun {
  const distance = totalDistance(points);
  return {
    identity: identity(),
    points,
    distance,
    elapsed: points.length * 2,
    avgPaceSeconds: 500,
    calories: 7000,
    elevationGain: 900,
    splits: calculateSplits(points),
    mileSplits: calculateSplits(points, 1609.344),
    runConfig: { ...DEFAULT_CONFIG, activityType: "long" },
    notes: "",
    relativeEffort: null,
    paceVerdictTone: null,
    isInvalid: false,
    invalidReason: null,
    routeQuality: null,
    shoeId: null,
    bestEfforts: [],
  } as FinishedRun;
}

const save = (points: GPSPoint[]) =>
  completeRun({
    uid: UID,
    author: {},
    runId: RUN_ID,
    alreadySaved: false,
    run: finished(points),
    route: { points: [], note: undefined } as never,
    unit: "km",
  });

const queued = () => pendingDocumentWrites(UID, `users/${UID}/runs`);

/** Fills what is left of the store, as a phone's other data might. */
function fillStore(leaving: number) {
  let used = 0;
  for (let i = 0; i < localStorage.length; i++) {
    const key = localStorage.key(i)!;
    used += key.length + localStorage.getItem(key)!.length;
  }
  localStorage.setItem("filler", "x".repeat(FULL - used - leaving - 6));
}

const storeCopy = () =>
  Object.fromEntries(
    Array.from({ length: localStorage.length }, (_, i) => {
      const key = localStorage.key(i)!;
      return [key, localStorage.getItem(key)!];
    })
  );

beforeEach(() => {
  localStorage.clear();
  vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
});

describe("a very long run on a 5 MB store", () => {
  it("runs out for real", () => {
    expect(() => localStorage.setItem("big", "x".repeat(FULL + 1))).toThrow();
  });

  it("keeps the whole of a 100 km run's backup, finish and all", () => {
    const points = trailOf(100_000);
    expect(writeStoredRun(UID, backupOf(points))).toBe(true);
    const distance = totalDistance(points);
    expect(
      writeStoredRun(
        UID,
        backupOf(points, {
          phase: "finished",
          isRunning: false,
          finish: {
            finishedAt: Date.now(),
            distance,
            elapsed: 1,
            splits: [],
            mileSplits: [],
            elevationGain: 0,
            routeQuality: null,
            workPortion: null,
          },
        })
      )
    ).toBe(true);
    // Rounded, it is still the same run, to well under a metre in a
    // kilometre.
    const kept = readStoredRun(UID)!.points;
    expect(kept).toHaveLength(points.length);
    expect(Math.abs(totalDistance(kept) - distance) / distance).toBeLessThan(
      0.0002
    );
    const splits = calculateSplits(points);
    expect(splits.length).toBeGreaterThanOrEqual(100);
    calculateSplits(kept).forEach((split, i) =>
      expect(Math.abs(split.time - splits[i].time)).toBeLessThan(1)
    );
  });

  it("saves the run when its own backup has filled the store", () => {
    const points = trailOf(100_000);
    expect(writeStoredRun(UID, backupOf(points))).toBe(true);
    fillStore(2_000);
    save(points);
    expect(queued()).toHaveLength(1);
    expect(queued()[0].id).toBe(RUN_ID);
    expect(queued()[0].data.distance).toBeCloseTo(totalDistance(points), 3);
    expect(readStoredRun(UID)).toBeNull();
  });

  it("puts the backup back as it was when the save fails all the same", () => {
    const points = trailOf(2_000);
    expect(writeStoredRun(UID, backupOf(points))).toBe(true);
    fillStore(100);
    const before = storeCopy();
    // Two kilometres of backup is less room than the run needs.
    expect(() => save(trailOf(60_000))).toThrow(/Couldn’t save on this phone/);
    expect(storeCopy()).toEqual(before);
    expect(queued()).toHaveLength(0);
  });

  it("never drops another run's backup to make room", () => {
    const other = backupOf(trailOf(60_000), { identity: identity("another") });
    expect(writeStoredRun(UID, other)).toBe(true);
    fillStore(100);
    expect(() => save(trailOf(5_000))).toThrow(/Couldn’t save on this phone/);
    expect(readStoredRun(UID)?.identity?.runId).toBe("another");
  });
});

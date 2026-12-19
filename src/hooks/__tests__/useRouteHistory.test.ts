/**
 * useRouteHistory — a saved run's place on its route (Run32): the runs
 * before it on the same route, read once, only those of about its
 * distance, and only for a run that can be raced.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { renderHook, waitFor } from "@testing-library/react";

vi.mock("firebase/firestore");
vi.mock("@/lib/firebase", () => ({ db: {}, functions: {} }));
vi.mock("@/lib/logger", () => ({
  logger: { error: vi.fn(), warn: vi.fn(), log: vi.fn(), info: vi.fn() },
}));

import { useRouteHistory } from "../useRouteHistory";
import { totalDistance, type GPSPoint } from "@/lib/gps";
import { readRunTraces } from "@/lib/savedRuns";
import type { RouteRun } from "@/lib/runGhost";
import {
  failNextFirestore,
  readsAt,
  resetFirestore,
  seedFirestore,
} from "@/test/firestoreHarness";

const DAY = 86_400_000;
const NOW = Date.now();
const M_PER_LAT = 110_540;
const M_PER_LON = 111_320 * Math.cos((51.5 * Math.PI) / 180);

/** A 2 km square from the same corner, clockwise, a point every 20 m, at
 *  `pace` seconds a kilometre. */
function square(startMs: number, pace: number, side = 500): GPSPoint[] {
  const corners: [number, number][] = [
    [0, 0],
    [0, side],
    [side, side],
    [side, 0],
    [0, 0],
  ];
  const points: GPSPoint[] = [];
  let covered = 0;
  for (let i = 0; i < corners.length - 1; i++) {
    const [ax, ay] = corners[i];
    const [bx, by] = corners[i + 1];
    const length = Math.hypot(bx - ax, by - ay);
    for (let d = 0; d < length; d += 20) {
      const x = ax + ((bx - ax) * d) / length;
      const y = ay + ((by - ay) * d) / length;
      const lat = 51.5 + y / M_PER_LAT;
      const lon = -0.1 + x / M_PER_LON;
      points.push({
        lat,
        lon,
        rawLat: lat,
        rawLon: lon,
        altitude: null,
        accuracy: 5,
        speed: null,
        timestamp: startMs + ((covered + d) / 1000) * pace * 1000,
      });
    }
    covered += length;
  }
  const lat = 51.5;
  const lon = -0.1;
  points.push({
    lat,
    lon,
    rawLat: lat,
    rawLon: lon,
    altitude: null,
    accuracy: 5,
    speed: null,
    timestamp: startMs + (covered / 1000) * pace * 1000,
  });
  return points;
}

/** A run as the finish screen saves it, with its kept trace. */
function stored(daysAgo: number, pace: number, extra = {}) {
  const startMs = NOW - daysAgo * DAY;
  const points = square(startMs, pace);
  const distance = totalDistance(points);
  const duration = Math.round((distance / 1000) * pace);
  return {
    completedAt: startMs + duration * 1000,
    startedAt: startMs,
    distance,
    duration,
    avgPace: pace,
    activityType: "freerun",
    isInvalid: false,
    points,
    ...extra,
  };
}

/** The run on the page, as `RunDetail` hands it to the hook. */
function subject(daysAgo: number, pace: number, over = {}): RouteRun {
  const doc = stored(daysAgo, pace);
  return {
    id: "this",
    completedAt: new Date(doc.completedAt),
    startedAt: new Date(doc.startedAt),
    distance: doc.distance,
    duration: doc.duration,
    avgPace: pace,
    activityType: "freerun",
    isInvalid: false,
    savedAnyway: false,
    points: doc.points,
    ...over,
  };
}

beforeEach(() => {
  resetFirestore();
  vi.clearAllMocks();
});
afterEach(() => {
  vi.restoreAllMocks();
});

describe("useRouteHistory", () => {
  it("finds the runs before this one on its route, the best and the last", async () => {
    seedFirestore({
      "users/u1/runs/a": stored(30, 290),
      "users/u1/runs/b": stored(20, 310),
      "users/u1/runs/this": stored(5, 300),
      // Later and faster: not before this run.
      "users/u1/runs/later": stored(2, 280),
      // Twice as far: not read at all.
      "users/u1/runs/long": {
        ...stored(10, 300),
        distance: 4000,
      },
    });
    const run = subject(5, 300);
    const { result } = renderHook(() => useRouteHistory("u1", run));
    await waitFor(() => expect(result.current).not.toBeNull());
    expect(result.current?.times).toBe(3);
    expect(result.current?.best?.id).toBe("a");
    expect(result.current?.last?.id).toBe("b");
    expect(readsAt("users/u1/runs")).toHaveLength(1);
  });

  it("reads only the runs within a tenth of the run's distance", async () => {
    const near = stored(30, 290);
    seedFirestore({
      "users/u1/runs/a": near,
      "users/u1/runs/short": { ...stored(20, 300), distance: 1500 },
      "users/u1/runs/long": { ...stored(10, 300), distance: 2500 },
    });
    const { runs, known } = await readRunTraces("u1", {
      min: near.distance / 1.1,
      max: near.distance * 1.1,
    });
    expect(known).toBe(true);
    expect(runs.map((r) => r.id)).toEqual(["a"]);
    expect(runs[0].points).toHaveLength(near.points.length);
  });

  it("has nothing for the first run on a route", async () => {
    seedFirestore({ "users/u1/runs/this": stored(5, 300) });
    const run = subject(5, 300);
    const { result } = renderHook(() => useRouteHistory("u1", run));
    await waitFor(() =>
      expect(readsAt("users/u1/runs").length).toBeGreaterThan(0)
    );
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(result.current).toBeNull();
  });

  it("reads nothing for a treadmill run, which has no route", async () => {
    seedFirestore({ "users/u1/runs/a": stored(30, 290) });
    const run = subject(5, 300, { place: "treadmill" });
    const { result } = renderHook(() => useRouteHistory("u1", run));
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(result.current).toBeNull();
    expect(readsAt("users/u1/runs")).toHaveLength(0);
  });

  it("shows nothing offline, when the count may be short", async () => {
    seedFirestore({
      "users/u1/runs/a": stored(30, 290),
      "users/u1/runs/this": stored(5, 300),
    });
    vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    const run = subject(5, 300);
    const { result } = renderHook(() => useRouteHistory("u1", run));
    // POSITIVE anchor: the read was made and came back.
    await waitFor(() =>
      expect(readsAt("users/u1/runs").length).toBeGreaterThan(0)
    );
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(result.current).toBeNull();
  });

  it("shows nothing when the runs could not be read", async () => {
    seedFirestore({ "users/u1/runs/a": stored(30, 290) });
    failNextFirestore("getDocs", { path: "users/u1/runs" });
    const run = subject(5, 300);
    const { result } = renderHook(() => useRouteHistory("u1", run));
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(result.current).toBeNull();
  });

  it("keeps the line while the same run is read again", async () => {
    seedFirestore({
      "users/u1/runs/a": stored(30, 290),
      "users/u1/runs/this": stored(5, 300),
    });
    const { result, rerender } = renderHook(
      ({ run }) => useRouteHistory("u1", run),
      { initialProps: { run: subject(5, 300) } }
    );
    await waitFor(() => expect(result.current?.times).toBe(2));
    // The page's run read anew (renamed, say), now offline.
    vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    rerender({ run: subject(5, 300) });
    expect(result.current?.times).toBe(2);
    await waitFor(() => expect(readsAt("users/u1/runs")).toHaveLength(2));
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(result.current?.times).toBe(2);
  });

  it("keeps one account's history to that account", async () => {
    seedFirestore({
      "users/u1/runs/a": stored(30, 290),
      "users/u1/runs/this": stored(5, 300),
    });
    const run = subject(5, 300);
    const { result, rerender } = renderHook(
      ({ uid }) => useRouteHistory(uid, run),
      { initialProps: { uid: "u1" } }
    );
    await waitFor(() => expect(result.current).not.toBeNull());
    rerender({ uid: "u2" });
    expect(result.current).toBeNull();
    await waitFor(() => expect(readsAt("users/u2/runs")).toHaveLength(1));
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(result.current).toBeNull();
  });
});

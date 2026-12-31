// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("firebase/firestore");
vi.mock("@/lib/firebase", () => ({ db: {} }));

import type { GPSPoint } from "../gps";
import { keepRunRoute, readRunRoute } from "../runRouteKept";
import { clearStoredRun, runResumeRouteKey } from "../runResumeStorage";

const pt = (lat: number, lon: number, breakBefore = false): GPSPoint => ({
  lat,
  lon,
  rawLat: lat,
  rawLon: lon,
  altitude: null,
  accuracy: 0,
  speed: null,
  timestamp: 0,
  ...(breakBefore ? { breakBefore } : {}),
});
const ROUTE = [
  pt(51.5, -0.1),
  pt(51.51, -0.1),
  pt(51.6, 0.1, true),
  pt(51.61, 0.1),
];

beforeEach(() => localStorage.clear());

describe("the route a run follows, kept for a resume", () => {
  it("comes back for its own run, its gap included", () => {
    keepRunRoute("u1", "s1", { points: ROUTE, source: "gpx" });
    const kept = readRunRoute("u1", "s1");
    expect(kept?.source).toBe("gpx");
    expect(kept?.points.map((p) => [p.lat, p.lon])).toEqual(
      ROUTE.map((p) => [p.lat, p.lon])
    );
    expect(kept?.points[2].breakBefore).toBe(true);
  });

  it("answers for no other run or account", () => {
    keepRunRoute("u1", "s1", { points: ROUTE, source: "run" });
    expect(readRunRoute("u1", "s2")).toBeNull();
    expect(readRunRoute("u2", "s1")).toBeNull();
  });

  it("goes when the run starts with no route, and with the run", () => {
    keepRunRoute("u1", "s1", { points: ROUTE, source: "run" });
    keepRunRoute("u1", "s2", null);
    expect(localStorage.getItem(runResumeRouteKey("u1"))).toBeNull();
    keepRunRoute("u1", "s3", { points: ROUTE, source: "run" });
    clearStoredRun("u1");
    expect(localStorage.getItem(runResumeRouteKey("u1"))).toBeNull();
  });

  it("reads a damaged one as none", () => {
    localStorage.setItem(
      runResumeRouteKey("u1"),
      JSON.stringify({ sessionId: "s1", source: "run", coords: ["a"] })
    );
    expect(readRunRoute("u1", "s1")).toBeNull();
    localStorage.setItem(runResumeRouteKey("u1"), "{");
    expect(readRunRoute("u1", "s1")).toBeNull();
  });
});

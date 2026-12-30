/**
 * What the chips over the run's map say aloud.
 *
 * Each was a live region, and what each shows moves all through a run: the
 * way back to the start every 10 m, a route's distance to go the same, a
 * ghost's gap by the second, the time since the last fix every second.
 * VoiceOver was handed a new sentence each time, over the coach and
 * whatever else was being read. Now a chip is read when it is touched, and
 * only what has changed for good is said: off the route and back on it, the
 * signal lost and found, once each.
 */
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { GPSPoint } from "@/lib/gps";

vi.mock("@/hooks/useDistanceUnit", () => ({
  useDistanceUnit: () => "km" as const,
}));
vi.mock("@/lib/haptic", () => ({ haptic: vi.fn() }));

import BackToStartChip from "../BackToStartChip";
import GhostDeltaChip from "../GhostDeltaChip";
import GpsLossNotice from "../GpsLossNotice";
import RouteFollowChip from "../RouteFollowChip";

afterEach(() => cleanup());

/** A place `north` metres up a meridian and `east` metres off it. */
function at(north: number, east = 0): GPSPoint {
  const lat = 51.5 + north / 110_540;
  const lon = -0.12 + east / (111_320 * Math.cos((51.5 * Math.PI) / 180));
  return { lat, lon, rawLat: lat, rawLon: lon, timestamp: north } as GPSPoint;
}

const LIVE = '[role="status"], [role="alert"], [aria-live]';
const live = () =>
  [...document.querySelectorAll(LIVE)].map((region) => region.textContent);

/** Every line the live regions held, in the order they came. */
function heard(steps: (() => void)[]): string[] {
  const lines: string[] = [];
  for (const step of steps) {
    step();
    const now = live().join(" ");
    if (now !== (lines.at(-1) ?? "")) lines.push(now);
  }
  return lines;
}

describe("the way back to the start", () => {
  it("is read when touched, and never by itself", () => {
    const trail = [at(0), at(200)];
    const { rerender } = render(
      <BackToStartChip points={trail} currentPoint={at(210)} />
    );
    expect(screen.getByRole("img")).toHaveAccessibleName(
      "210 m to start, bearing 180 degrees"
    );
    expect(live()).toEqual([]);
    rerender(
      <BackToStartChip points={[...trail, at(320)]} currentPoint={at(320)} />
    );
    expect(screen.getByRole("img")).toHaveAccessibleName(/^320 m to start/);
    expect(live()).toEqual([]);
  });
});

describe("a ghost's gap", () => {
  it("is read when touched, and never by itself", () => {
    render(
      <GhostDeltaChip
        currentPoint={at(0)}
        elapsedSec={60}
        liveGhost={{ onRoute: true, gapSec: -14, choice: "best" }}
      />
    );
    expect(screen.getByRole("img")).toHaveAccessibleName(
      "14 s ahead of your best"
    );
    expect(live()).toEqual([]);
  });
});

describe("a route being followed", () => {
  const route = [at(0), at(1000)];
  const chip = (north: number, east: number) => (
    <RouteFollowChip targetRoute={route} currentPoint={at(north, east)} />
  );

  it("says nothing as the distance to go comes down", () => {
    const { rerender } = render(chip(0, 0));
    expect(screen.getByRole("img")).toHaveAccessibleName(
      "On route, 1.0 km to go, 0 percent complete"
    );
    expect(
      heard([100, 200, 300].map((north) => () => rerender(chip(north, 5))))
    ).toEqual([]);
    expect(screen.getByRole("img")).toHaveAccessibleName(
      /^On route, 700 m to go/
    );
  });

  it("says it is left and found once each, however far off and however long", () => {
    const { rerender } = render(chip(0, 0));
    const steps = [
      [100, 0],
      [110, 40],
      [120, 55],
      [130, 80],
      // Wandering either side of 35 m is still off it.
      [140, 34],
      [150, 37],
      [160, 33],
      [170, 10],
      [180, 5],
      [190, 34],
      [200, 60],
    ].map(
      ([north, east]) =>
        () =>
          rerender(chip(north, east))
    );
    expect(heard(steps)).toEqual(["Off route", "Back on route", "Off route"]);
    expect(screen.getByRole("img")).toHaveAccessibleName(
      "Off route by 60 metres"
    );
  });
});

describe("GPS lost in a run", () => {
  const T = 1_700_000_000_000;
  const after = (lastFixAt: number | null, now: number) => (
    <GpsLossNotice lastFixAt={lastFixAt} now={T + now * 1000} />
  );

  it("counts on the screen, and is said lost once and found once", () => {
    const { rerender } = render(after(T, 0));
    const seconds = Array.from({ length: 30 }, (_, i) => i + 1);
    expect(heard(seconds.map((s) => () => rerender(after(T, s))))).toEqual([
      "GPS signal lost",
    ]);
    // The count, outside every live region.
    const count = screen.getByText("30 s");
    expect(count.closest("p")).toHaveTextContent(
      "GPS recovering · last fix 30 s ago"
    );
    expect(count.closest(LIVE)).toBeNull();
    // Found, and lost again later: each is said.
    expect(
      heard([
        () => rerender(after(T + 31_000, 31)),
        () => rerender(after(T + 31_000, 32)),
        () => rerender(after(T + 31_000, 40)),
      ])
    ).toEqual(["GPS signal found", "GPS signal lost"]);
  });

  it("is not said to be found by a pause", () => {
    const { rerender } = render(after(T, 12));
    expect(live()).toEqual(["GPS signal lost"]);
    rerender(after(null, 13));
    expect(live()).toEqual(["GPS signal lost"]);
    expect(screen.queryByText(/GPS recovering/)).toBeNull();
  });

  it("has its region on the page before there is anything to say", () => {
    render(after(T, 1));
    expect(live()).toEqual([""]);
  });
});

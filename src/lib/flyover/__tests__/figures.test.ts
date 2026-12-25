import { describe, expect, it } from "vitest";
import { sampleFlyover } from "@/lib/runFlyover";
import {
  flightFigures,
  placeInWords,
  saidDay,
  saidWhen,
  type RunTotals,
} from "../figures";
import { loop, trackOf } from "./flightRoutes";

const run: RunTotals = {
  distanceM: 10_000,
  avgPaceSecPerKm: 301.4,
  climbM: 64,
  unit: "km",
};
/** Quicker as it goes, and uphill in its first half. */
const track = trackOf(loop(10_000), 10_000, {
  paceAt: (d) => 330 - d / 170,
  heightAt: (d) => 20 + Math.min(d, 5_000) / 80,
});
const said = (progress: number, pace: "average" | "now", of = run) =>
  flightFigures(of, pace).map(
    ({ say, label }) => `${say(sampleFlyover(track, progress))} ${label}`
  );

describe("when it was run", () => {
  const from = (at: Date) => [{ timestamp: at.getTime() }];
  const year = new Date().getFullYear();

  it("is the time for a run just finished, and the day for a saved one", () => {
    const run = from(new Date(year, 2, 7, 9, 5));
    expect(saidWhen(run, true)).toBe("09:05");
    expect(saidWhen(run, false)).toBe("7 March, 09:05");
    expect(saidWhen(from(new Date(year - 1, 11, 20, 17, 42)), false)).toBe(
      `20 December ${year - 1}, 17:42`
    );
  });

  it("is the day alone in a video, which may be sent to anyone", () => {
    expect(saidDay(from(new Date(year, 2, 7, 9, 5)))).toBe("7 March");
    expect(saidDay([{ timestamp: 0 }])).toBeNull();
  });

  it("is left out where the points only count from their start", () => {
    expect(saidWhen([{ timestamp: 0 }], false)).toBeNull();
    expect(saidWhen([{ timestamp: NaN }], false)).toBeNull();
    expect(saidWhen([], false)).toBeNull();
  });
});

describe("the flight's figures", () => {
  it("end on the run's own totals", () => {
    expect(said(1, "average")).toEqual(["50:00 time", "5:01 /km", "64 m up"]);
  });

  it("start with the time alone, and the rest once there is some to say", () => {
    const shown = (progress: number, pace: "average" | "now" = "average") =>
      flightFigures(run, pace).map((figure) =>
        figure.shown(sampleFlyover(track, progress))
      );
    expect(shown(0)).toEqual([1, 0, 0]);
    expect(shown(0.0099)).toEqual([1, 0, expect.any(Number)]);
    expect(shown(0.02)[1]).toBe(1);
    expect(shown(0.05)).toEqual([1, 1, 1]);
    expect(shown(1)).toEqual([1, 1, 1]);
    // The pace there and then is one from the first step.
    expect(shown(0, "now")[1]).toBe(1);
    // Their room is that of a figure, and no figure is ever dashes.
    expect(said(0, "average")).toEqual(["0:00 time", "5:01 /km", "0 m up"]);
    // A run that hardly climbs still ends on what it climbed.
    const flat = { ...run, climbM: 1 };
    expect(
      flightFigures(flat, "average")[2].shown(sampleFlyover(track, 1))
    ).toBe(1);
  });

  it("say the pace so far in a finish, and the pace there in the player", () => {
    const [, soFar] = said(0.5, "average");
    const [, there] = said(0.5, "now");
    expect(there).toMatch(/ \/km now$/);
    const seconds = (text: string) => {
      const [min, sec] = text.split(" ")[0].split(":").map(Number);
      return min * 60 + sec;
    };
    // It only ever got quicker, so the average trails.
    expect(seconds(soFar)).toBeGreaterThan(seconds(there) + 5);
    expect(said(0.5, "average")[2]).toBe("64 m up");
  });

  it("leave out what the run does not say", () => {
    expect(
      flightFigures({ ...run, climbM: 0, avgPaceSecPerKm: 0 }, "now").map(
        ({ label }) => label
      )
    ).toEqual(["time"]);
  });

  it("say where it is in words, in the reader's units", () => {
    const half = sampleFlyover(track, 0.5);
    expect(placeInWords(run, half)).toMatch(
      /^5\.0 km of 10\.0 km, \d\d:\d\d, 64 m up$/
    );
    expect(placeInWords({ ...run, unit: "mi" }, half)).toMatch(
      /^3\.1 mi of 6\.2 mi, \d\d:\d\d, 210 ft up$/
    );
    expect(placeInWords({ ...run, climbM: 0 }, half)).toMatch(/\d\d:\d\d$/);
  });
});

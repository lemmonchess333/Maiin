import { describe, expect, it } from "vitest";
import { METRES_PER_MILE } from "@/lib/distanceUnits";
import {
  captionsFor,
  fastestLap,
  highestPoint,
  momentsOf,
  postsFor,
} from "../moments";
import { loop, trackOf } from "./flightRoutes";

const laps = (...times: number[]) =>
  times.map((paceSeconds, i) => ({ km: i + 1, paceSeconds }));

describe("the fastest kilometre", () => {
  it("is the quickest whole lap of the run's own table", () => {
    expect(fastestLap(laps(310, 300, 281, 305))).toEqual({
      km: 3,
      paceSeconds: 281,
    });
  });

  it("is the first of two the same", () => {
    expect(fastestLap(laps(310, 280, 280, 305))?.km).toBe(2);
  });

  it("is not named for two laps, or for an even run", () => {
    expect(fastestLap(laps(310, 250))).toBeNull();
    expect(fastestLap(undefined)).toBeNull();
    expect(fastestLap(laps(300, 299, 298, 300))).toBeNull();
    // 2% quicker than the average lap, and no less.
    expect(fastestLap(laps(303, 303, 294))?.km).toBe(3);
    expect(fastestLap(laps(302, 302, 296))).toBeNull();
  });
});

describe("the highest point", () => {
  const hill = (topM: number, heightM = 80) =>
    trackOf(loop(10_000), 10_000, {
      heightAt: (d) => 100 + heightM * Math.exp(-(((d - topM) / 1_200) ** 2)),
    });

  it("is where the hill is, to within the road it is smoothed over", () => {
    const { points, reliefM } = hill(5_000);
    expect(reliefM).toBeGreaterThan(60);
    const { distM, altitude } = highestPoint(points, reliefM)!;
    expect(Math.abs(distM - 5_000)).toBeLessThan(120);
    expect(altitude).toBeCloseTo(180, 0);
  });

  it("is not named on a flat run, or too near either end", () => {
    const flat = hill(5_000, 40);
    expect(highestPoint(flat.points, flat.reliefM)).toBeNull();
    const early = hill(900);
    expect(highestPoint(early.points, early.reliefM)).toBeNull();
    const late = hill(9_300);
    expect(highestPoint(late.points, late.reliefM)).toBeNull();
  });

  it("is not one stray reading", () => {
    const { points, reliefM } = hill(5_000);
    const stray = points.map((p, i) =>
      i === 300 ? { ...p, altitude: 190 } : p
    );
    expect(Math.abs(highestPoint(stray, reliefM)!.distM - 5_000)).toBeLessThan(
      120
    );
  });

  it("does without the heights a phone did not have", () => {
    const { points } = hill(5_000);
    const none = points.map((p) => ({ ...p, altitude: null }));
    expect(highestPoint(none, 0)).toBeNull();
  });
});

describe("a run's moments", () => {
  it("puts the fastest lap first, at its middle, in the reader's unit", () => {
    const track = trackOf(loop(10_000), 10_000, {
      heightAt: (d) => 100 + 80 * Math.exp(-(((d - 6_000) / 1_200) ** 2)),
    });
    const splits = laps(310, 300, 281, 305);
    expect(momentsOf(track, splits, "km")).toEqual([
      {
        kind: "fastest",
        distM: 2_500,
        caption: { kind: "fastest", label: "Fastest km", figure: "4:41" },
      },
      {
        kind: "summit",
        distM: expect.closeTo(6_000, -3),
        caption: { kind: "summit", label: "Highest point", figure: "180 m" },
      },
    ]);
    const [mile] = momentsOf(track, splits, "mi");
    expect(mile.distM).toBeCloseTo(2.5 * METRES_PER_MILE, 6);
    // Its own time for the mile, as the table of miles has it.
    expect(mile.caption).toMatchObject({
      label: "Fastest mile",
      figure: "7:32",
    });
  });
});

describe("the captions of the laps", () => {
  const track = trackOf(loop(5_000), 5_000);

  it("say each lap's own time, and call the fastest what it is", () => {
    const splits = laps(310, 300, 281, 305, 302.4);
    expect(captionsFor(splits, "km")).toEqual([
      { kind: "lap", label: "Km 1", figure: "5:10" },
      { kind: "lap", label: "Km 2", figure: "5:00" },
      { kind: "fastest", label: "Fastest km", figure: "4:41" },
      { kind: "lap", label: "Km 4", figure: "5:05" },
      { kind: "lap", label: "Km 5", figure: "5:02" },
    ]);
    expect(captionsFor(laps(310), "mi")[0]?.label).toBe("Mile 1");
    expect(momentsOf(track, splits, "km")[0].caption).toEqual(
      captionsFor(splits, "km")[2]
    );
  });

  it("say nothing of a lap with no time, or of a run with no table", () => {
    expect(captionsFor(laps(310, 0, 300), "km").map((c) => c?.label)).toEqual([
      "Km 1",
      undefined,
      "Km 3",
    ]);
    expect(captionsFor(undefined, "km")).toEqual([]);
  });
});

describe("the kilometre posts", () => {
  const at = (km: number) => postsFor(km * 1_000, "km", null);

  it("stand at every kilometre, or no more than twelve of them", () => {
    expect(at(0.9)).toEqual([]);
    expect(at(1).map((p) => p.text)).toEqual(["1"]);
    expect(at(1)[0].distM).toBe(1_000);
    expect(at(12).map((p) => p.text)).toHaveLength(12);
    expect(at(13).map((p) => p.text)).toEqual(["2", "4", "6", "8", "10", "12"]);
    expect(at(21.1).map((p) => p.text)).toHaveLength(10);
    expect(at(42.2).map((p) => p.text)).toEqual([
      "5",
      "10",
      "15",
      "20",
      "25",
      "30",
      "35",
      "40",
    ]);
    expect(at(161).length).toBeLessThanOrEqual(12);
    expect(at(161)[0].text).toBe("20");
  });

  it("stand at miles for someone who reads miles", () => {
    const posts = postsFor(5_000, "mi", null);
    expect(posts.map((p) => p.text)).toEqual(["1", "2", "3"]);
    expect(posts[2].distM).toBeCloseTo(3 * METRES_PER_MILE, 6);
  });

  const golds = (posts: ReturnType<typeof postsFor>) =>
    posts.filter((p) => p.best).map((p) => p.text);

  it("mark the one the fastest kilometre ends at", () => {
    expect(golds(postsFor(5_000, "km", { fromM: 2_000, toM: 3_000 }))).toEqual([
      "3",
    ]);
  });

  it("have one there whatever the others count by", () => {
    // A half marathon's stand every second kilometre, and its best was 17.
    const posts = postsFor(21_100, "km", { fromM: 16_000, toM: 17_000 });
    expect(golds(posts)).toEqual(["17"]);
    expect(posts.map((p) => p.text)).toEqual([
      "2",
      "4",
      "6",
      "8",
      "10",
      "12",
      "14",
      "17",
      "20",
    ]);
  });

  it("leave five at most when the camera has landed, the gold one of them", () => {
    for (const km of [1, 3, 8, 10, 12, 21.1, 42.2, 161]) {
      const best = { fromM: 0, toM: 1_000 };
      const posts = postsFor(km * 1_000, "km", best);
      const rest = posts.filter((p) => p.rests);
      expect(rest.length, `${km} km`).toBeLessThanOrEqual(5);
      expect(rest.length, `${km} km`).toBeGreaterThan(0);
      expect(golds(rest), `${km} km`).toEqual(["1"]);
    }
  });
});

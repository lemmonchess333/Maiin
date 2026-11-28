/**
 * Easy and hard run minutes, measured from the runs (owner, 28 November:
 * the 80/20 card becomes the split of the person's minutes, with no
 * verdict). The 80/20 card called a 3-run week of easy 35, tempo 40 and
 * long 70 minutes "too hard" at 72 / 28, counting the tempo's warm-up and
 * cool-down as hard (the 28 November audit, Appendix D).
 */
import { describe, expect, it } from "vitest";
import {
  runIntensitySplit,
  type IntensitySplitRun,
} from "../runIntensitySplit";

const min = (m: number) => m * 60;
/** A run measured by heart rate: seconds in zones 1 to 5. */
const byHr = (zones: number[], extra: Partial<IntensitySplitRun> = {}) => ({
  distance: 8000,
  duration: zones.reduce((a, b) => a + b, 0),
  heartRate: { coverage: 0.9, zoneSeconds: zones },
  ...extra,
});
/** A run with no heart rate: each kilometre's time. */
const byKm = (kmSeconds: number[]) => ({
  distance: kmSeconds.length * 1000,
  duration: kmSeconds.reduce((a, b) => a + b, 0),
  kmSplitSeconds: kmSeconds,
});
/** An easy band whose fast end is 5:30 /km. */
const EASY = { easyFastestPace: 330 };

describe("runIntensitySplit", () => {
  it("counts a tempo's easy warm-up and cool-down as easy, by heart rate", () => {
    // Zones 1 to 3 are easy, 4 and 5 hard.
    const tempo = byHr([0, min(25), min(5), min(15), 0]);
    expect(runIntensitySplit([tempo], EASY)).toEqual({
      easySeconds: min(30),
      hardSeconds: min(15),
      measuredRuns: 1,
      unmeasuredRuns: 0,
    });
  });

  it("measures a run without heart rate by its kilometres against easy pace", () => {
    // Two easy kilometres, two at 4:40, one easy.
    const run = byKm([360, 355, 280, 280, 365]);
    expect(runIntensitySplit([run], EASY)).toMatchObject({
      easySeconds: 360 + 355 + 365,
      hardSeconds: 560,
      measuredRuns: 1,
    });
  });

  it("measures the audit's three-run week as it was run", () => {
    const week = [
      byHr([min(5), min(30), 0, 0, 0]),
      byHr([0, min(25), min(5), min(10), min(5)]),
      byHr([min(10), min(60), 0, 0, 0]),
    ];
    const split = runIntensitySplit(week, EASY);
    expect(split.easySeconds / 60).toBe(135);
    expect(split.hardSeconds / 60).toBe(15);
  });

  it("prefers heart rate, and falls to pace only under half coverage", () => {
    // Two kilometres at 5:00, faster than easy, read under half by a strap.
    const partial = {
      ...byKm([300, 300]),
      heartRate: { coverage: 0.3, zoneSeconds: [0, 120, 0, 0, 0] },
    };
    expect(runIntensitySplit([partial], EASY)).toMatchObject({
      easySeconds: 0,
      hardSeconds: 600,
    });
    // Read for most of it, the heart rate says easy, and is believed.
    const covered = {
      ...partial,
      heartRate: { coverage: 0.8, zoneSeconds: [0, 300, 300, 0, 0] },
    };
    expect(runIntensitySplit([covered], EASY)).toMatchObject({
      easySeconds: 600,
      hardSeconds: 0,
    });
  });

  it("leaves out and counts a run with nothing to measure by", () => {
    const noBenchmark = runIntensitySplit([byKm([300, 300])], {
      easyFastestPace: null,
    });
    expect(noBenchmark).toEqual({
      easySeconds: 0,
      hardSeconds: 0,
      measuredRuns: 0,
      unmeasuredRuns: 1,
    });
    // A run that does not count toward distance is not counted at all.
    expect(
      runIntensitySplit([{ ...byKm([300]), isInvalid: true }], EASY)
    ).toMatchObject({ measuredRuns: 0, unmeasuredRuns: 0 });
  });
});

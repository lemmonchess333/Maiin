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
import { paceTableFromFitness } from "../runPaces";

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
/** A tempo band whose slow end is 4:50 /km. */
const TEMPO = { tempoSlowestPace: 290 };

describe("runIntensitySplit", () => {
  it("counts a tempo's easy warm-up and cool-down as easy, by heart rate", () => {
    // Zones 1 to 3 are easy, 4 and 5 hard.
    const tempo = byHr([0, min(25), min(5), min(15), 0]);
    expect(runIntensitySplit([tempo], TEMPO)).toEqual({
      easySeconds: min(30),
      hardSeconds: min(15),
      measuredRuns: 1,
      unmeasuredRuns: 0,
    });
  });

  it("measures a run without heart rate by its kilometres against tempo pace", () => {
    // Two easy kilometres, two at 4:40, one easy.
    const run = byKm([360, 355, 280, 280, 365]);
    expect(runIntensitySplit([run], TEMPO)).toMatchObject({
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
    const split = runIntensitySplit(week, TEMPO);
    expect(split.easySeconds / 60).toBe(135);
    expect(split.hardSeconds / 60).toBe(15);
  });

  /* Owner, 28 November: without heart rate a kilometre is hard only at
     tempo pace or faster, as zones 4 and 5 are by heart rate, so a quick
     easy run stays easy. The capture seed's athlete (a 10.05 km race in
     48:48, VDOT 41.4) has an easy band of 5:49 to 6:33 and a tempo band of
     4:57 to 5:03, and runs many easy kilometres at 5:40 to 5:48: the card
     read "Easy 289 min, Hard 318 min" when anything quicker than easy
     counted as hard. */
  it("keeps a quick easy run easy: the seed athlete's 5:40 kilometres", () => {
    const table = paceTableFromFitness({
      benchmark: { distanceM: 10050, timeS: 2928 },
      vdot: 41.4,
    })!;
    const quickEasy = byKm([345, 340, 342, 348, 344, 346]);
    // Every kilometre quicker than the fast end of their easy band, and
    // slower than their tempo.
    for (const km of quickEasy.kmSplitSeconds) {
      expect(km).toBeLessThan(table.easy[0]);
      expect(km).toBeGreaterThan(table.threshold[1]);
    }
    const tempoSlowestPace = table.threshold[1];
    expect(runIntensitySplit([quickEasy], { tempoSlowestPace })).toMatchObject({
      easySeconds: 2065,
      hardSeconds: 0,
      measuredRuns: 1,
    });
    // Their tempo kilometres, at the slow end of the band or quicker, are hard.
    const tempo = byKm([360, tempoSlowestPace, tempoSlowestPace - 5, 360]);
    expect(runIntensitySplit([tempo], { tempoSlowestPace })).toMatchObject({
      easySeconds: 720,
      hardSeconds: 2 * tempoSlowestPace - 5,
    });
  });

  it("prefers heart rate, and falls to pace only under half coverage", () => {
    // Two kilometres at 4:40, tempo or faster, read under half by a strap.
    const partial = {
      ...byKm([280, 280]),
      heartRate: { coverage: 0.3, zoneSeconds: [0, 120, 0, 0, 0] },
    };
    expect(runIntensitySplit([partial], TEMPO)).toMatchObject({
      easySeconds: 0,
      hardSeconds: 560,
    });
    // Read for most of it, the heart rate says easy, and is believed.
    const covered = {
      ...partial,
      heartRate: { coverage: 0.8, zoneSeconds: [0, 300, 300, 0, 0] },
    };
    expect(runIntensitySplit([covered], TEMPO)).toMatchObject({
      easySeconds: 600,
      hardSeconds: 0,
    });
  });

  it("leaves out and counts a run with nothing to measure by", () => {
    const noBenchmark = runIntensitySplit([byKm([300, 300])], {
      tempoSlowestPace: null,
    });
    expect(noBenchmark).toEqual({
      easySeconds: 0,
      hardSeconds: 0,
      measuredRuns: 0,
      unmeasuredRuns: 1,
    });
    // A run that does not count toward distance is not counted at all.
    expect(
      runIntensitySplit([{ ...byKm([300]), isInvalid: true }], TEMPO)
    ).toMatchObject({ measuredRuns: 0, unmeasuredRuns: 0 });
  });
});

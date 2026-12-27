/**
 * A saved run's pace verdict tone, as the reader hands it to the easier-week
 * nudge: every tone the summary saves, "heat" for a run started on a hot day
 * (Pgm8 (E8)) and "hills" for one its route slowed (F3), and nothing for
 * anything else.
 */
import { describe, expect, it } from "vitest";
import { PACE_VERDICT_TONES } from "../paceVerdict";
import { parseSavedRun } from "../savedRuns";

const completedAt = new Date();

describe("parseSavedRun — pace verdict tone", () => {
  it("reads each tone the summary saves, the hot day's and the hills' among them", () => {
    expect(PACE_VERDICT_TONES).toEqual(
      expect.arrayContaining(["heat", "hills"])
    );
    for (const tone of PACE_VERDICT_TONES) {
      expect(
        parseSavedRun("r1", { completedAt, paceVerdictTone: tone })
          ?.paceVerdictTone
      ).toBe(tone);
    }
  });

  it("reads no tone from anything else", () => {
    for (const tone of [undefined, null, "hot", "", 3]) {
      expect(
        parseSavedRun("r2", { completedAt, paceVerdictTone: tone })
          ?.paceVerdictTone
      ).toBeNull();
    }
  });
});

/**
 * Holds the recordings (`src/assets/coach/`) to the words the app says: a
 * cue changed in the code and not recorded again would be said by the
 * phone's own voice in the middle of a coached run.
 */
import { readFileSync, statSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { clipsForCue } from "../../src/lib/coachLines";
import { COACHES, coachSampleCue } from "../../src/lib/coachVoice";
import { coachCues } from "./coachScript";

const PACKS = "src/assets/coach";

describe.each(COACHES)("$name's recordings", ({ id }) => {
  const index = JSON.parse(
    readFileSync(`${PACKS}/${id}.json`, "utf8")
  ) as Record<string, number>;

  it("hold every cue the app can say", () => {
    const missing = [
      ...coachCues(),
      coachSampleCue("km"),
      coachSampleCue("mi"),
    ].filter((cue) => !clipsForCue(cue, (clip) => clip in index));
    expect(missing).toEqual([]);
  });

  it("add up to the file they are cut from", () => {
    const lengths = Object.values(index);
    expect(lengths.every((n) => Number.isInteger(n) && n > 0)).toBe(true);
    expect(lengths.reduce((a, b) => a + b, 0)).toBe(
      statSync(`${PACKS}/${id}.mp3`).size
    );
  });
});

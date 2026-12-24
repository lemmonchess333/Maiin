/**
 * Holds the recordings (`src/assets/coach/`) to the words the app says: a
 * cue changed in the code and not recorded again would be said by the
 * phone's own voice in the middle of a coached run.
 */
import { readFileSync, statSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { clipsForCue } from "../../src/lib/coachLines";
import { COACHED_RUNS } from "../../src/lib/coachedRun";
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

  const runs = JSON.parse(
    readFileSync(`${PACKS}/${id}-runs.json`, "utf8")
  ) as Record<string, number>;

  it("hold no guided run's line that nobody says any more", () => {
    const said = new Set(
      COACHED_RUNS.flatMap((run) => run.lines.map((line) => line.say))
    );
    expect(Object.keys(runs).filter((line) => !said.has(line))).toEqual([]);
  });

  it.each([
    ["cues", id, index],
    ["guided runs", `${id}-runs`, runs],
  ])("add up to the file they are cut from: %s", (_, file, clips) => {
    const lengths = Object.values(clips);
    expect(lengths.every((n) => Number.isInteger(n) && n > 0)).toBe(true);
    expect(lengths.reduce((a, b) => a + b, 0)).toBe(
      statSync(`${PACKS}/${file}.mp3`).size
    );
  });
});

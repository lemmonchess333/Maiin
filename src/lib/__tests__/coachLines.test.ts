import { describe, expect, it } from "vitest";
import { clipsForCue, sentencesOf } from "../coachLines";

const clips = new Set([
  "3K.",
  "1.5K.",
  "Pace",
  "5:44.",
  "Rep 3 of 5.",
  "Rep 14",
  "of 20.",
  "1 minute",
  "2 minutes",
  "4 seconds ahead.",
  "Halfway.",
]);
const played = (cue: string) => clipsForCue(cue, (c) => clips.has(c));

describe("a cue as recorded clips", () => {
  it("is cut into its sentences, never inside a number", () => {
    expect(sentencesOf("1.5K. Pace 5:44. Halfway.")).toEqual([
      "1.5K.",
      "Pace 5:44.",
      "Halfway.",
    ]);
  });

  it("joins the word Pace to its figures", () => {
    expect(played("3K. Pace 5:44.")).toEqual(["3K.", "Pace", "5:44."]);
  });

  it("joins a gap past a minute, and a repeat in a long session", () => {
    expect(played("2 minutes 4 seconds ahead.")).toEqual([
      "2 minutes",
      "4 seconds ahead.",
    ]);
    expect(played("Rep 14 of 20.")).toEqual(["Rep 14", "of 20."]);
    expect(played("Rep 3 of 5.")).toEqual(["Rep 3 of 5."]);
  });

  it("is nothing when any part was never recorded, so no cue is half a coach", () => {
    expect(played("3K. Pace 25:44.")).toBeNull();
    expect(played("First up, Kennedy shuffle.")).toBeNull();
    expect(played("")).toBeNull();
  });
});

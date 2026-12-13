// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  readAllPinnedCues,
  readPinnedCue,
  writePinnedCue,
} from "../exercisePinnedNotes";

describe("exercisePinnedNotes", () => {
  beforeEach(() => window.localStorage.clear());
  afterEach(() => window.localStorage.clear());

  it("writes, reads, updates, and clears pinned cues per exercise", () => {
    writePinnedCue("u1", "leg-press", "Seat notch 4, feet low and narrow");
    expect(readPinnedCue("u1", "leg-press")).toBe(
      "Seat notch 4, feet low and narrow"
    );

    writePinnedCue("u1", "leg-press", "Seat notch 5, 2s pause");
    expect(readPinnedCue("u1", "leg-press")).toBe("Seat notch 5, 2s pause");

    writePinnedCue("u1", "leg-press", "   ");
    expect(readPinnedCue("u1", "leg-press")).toBe("");
    expect(readAllPinnedCues("u1")).toEqual({});
  });

  it("isolates pinned cues per uid and caps cue length", () => {
    const longCue = "x".repeat(250);
    writePinnedCue("u1", "bench-press", longCue);
    expect(readPinnedCue("u1", "bench-press")).toHaveLength(180);
    expect(readPinnedCue("u2", "bench-press")).toBe("");
  });
});

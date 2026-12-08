import { describe, it, expect } from "vitest";
import { swipeCommitsRepeat, swipeSettlesOpen } from "../foodRowSwipe";

const OPEN = -52;
const REPEAT = 72;

describe("swipeSettlesOpen", () => {
  it("closes a slow short drag instead of leaving it part-open", () => {
    expect(swipeSettlesOpen(-40, -50, OPEN)).toBe(false);
  });

  it("opens a slow drag past the threshold", () => {
    expect(swipeSettlesOpen(-70, 0, OPEN)).toBe(true);
  });

  it("opens on a light leftward flick, whatever the distance", () => {
    expect(swipeSettlesOpen(-20, -900, OPEN)).toBe(true);
  });

  it("closes on a rightward flick, whatever the position", () => {
    expect(swipeSettlesOpen(-90, 900, OPEN)).toBe(false);
  });

  it("keeps an open row open when it is nudged further left", () => {
    // Open sits at -96; a nudge to -126 is still open, not closed.
    expect(swipeSettlesOpen(-126, -100, OPEN)).toBe(true);
  });

  it("goes where the row would coast", () => {
    // -45 moving left at 200 px/s coasts to -75: open.
    expect(swipeSettlesOpen(-45, -200, OPEN)).toBe(true);
  });
});

describe("swipeCommitsRepeat", () => {
  it("commits when dragged past the threshold", () => {
    expect(swipeCommitsRepeat(72, 0, REPEAT)).toBe(true);
    expect(swipeCommitsRepeat(90, 50, REPEAT)).toBe(true);
  });

  it("commits on a brisk rightward flick past half the threshold", () => {
    expect(swipeCommitsRepeat(40, 650, REPEAT)).toBe(true);
  });

  it("does not commit on a tiny jitter or a slow short pull", () => {
    expect(swipeCommitsRepeat(20, 700, REPEAT)).toBe(false);
    expect(swipeCommitsRepeat(50, 120, REPEAT)).toBe(false);
    expect(swipeCommitsRepeat(0, 0, REPEAT)).toBe(false);
    expect(swipeCommitsRepeat(-40, 600, REPEAT)).toBe(false);
  });
});

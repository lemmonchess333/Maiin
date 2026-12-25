// @vitest-environment node
import { describe, expect, it } from "vitest";
import { QualityWatch } from "../quality";

const SIXTY = 1000 / 60;
const THIRTY = 1000 / 30;

/** Feeds it frames and returns how often it let something go. */
const fly = (watch: QualityWatch, frames: number, gap: (i: number) => number) =>
  Array.from({ length: frames }, (_, i) => watch.fly(gap(i))).filter(Boolean)
    .length;
const rest = (watch: QualityWatch, gap: (i: number) => number) => {
  for (let i = 0; i < 20; i++) watch.rest(gap(i));
};

describe("QualityWatch", () => {
  it("starts with everything, and keeps it on a phone that keeps up", () => {
    const watch = new QualityWatch();
    rest(watch, () => SIXTY);
    expect(fly(watch, 600, () => SIXTY)).toBe(0);
    expect(watch.quality).toBe("full");
  });

  it("does not count one late frame, or a few", () => {
    const watch = new QualityWatch();
    expect(fly(watch, 600, (i) => (i % 5 === 0 ? 90 : SIXTY))).toBe(0);
  });

  it("lets go of one thing at a time, and never takes it back", () => {
    const watch = new QualityWatch();
    expect(fly(watch, 30, () => THIRTY)).toBe(1);
    expect(watch.quality).toBe("lean");
    expect(fly(watch, 300, () => SIXTY)).toBe(0);
    expect(watch.quality).toBe("lean");
    expect(fly(watch, 30, () => THIRTY)).toBe(1);
    expect(watch.quality).toBe("least");
    expect(fly(watch, 300, () => THIRTY)).toBe(0);
  });

  it("takes Low Power Mode's 30 frames as this phone's usual", () => {
    const watch = new QualityWatch();
    rest(watch, () => THIRTY);
    expect(watch.quality).toBe("lean");
    expect(fly(watch, 300, () => THIRTY)).toBe(0);
    expect(fly(watch, 30, () => 60)).toBe(1);
  });

  it("watches the landing by the sway's own thirty, and lets go once", () => {
    const land = (watch: QualityWatch, frames: number, gap: number) =>
      Array.from({ length: frames }, () => watch.land(gap)).filter(Boolean)
        .length;
    const watch = new QualityWatch();
    expect(land(watch, 300, THIRTY)).toBe(0);
    expect(watch.quality).toBe("full");
    // The whole route is more than it can draw.
    expect(land(watch, 300, 90)).toBe(1);
    expect(watch.quality).toBe("lean");
  });

  it("does not take a page busy loading a map for Low Power Mode", () => {
    const watch = new QualityWatch();
    rest(watch, (i) => (i % 3 === 0 ? SIXTY : 80));
    expect(watch.quality).toBe("full");
  });
});

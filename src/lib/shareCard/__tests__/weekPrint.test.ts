import { describe, expect, it } from "vitest";
import {
  FULL_MINUTES,
  printLabels,
  printStrokes,
  printTitle,
  printWords,
  type PrintSession,
} from "../weekPrint";

const SIZE = { width: 920, height: 850 };
const INKS = { base: "#777777", lift: "#9484F6", run: "#EF8197" };
const lift = (day: number, minutes: number | null = 50): PrintSession => ({
  day,
  sport: "lift",
  minutes,
});
const run = (day: number, minutes: number | null = 30): PrintSession => ({
  day,
  sport: "run",
  minutes,
});

/** Every point of the print, with its colour. */
const points = (sessions: PrintSession[], top = true) =>
  printStrokes(sessions, SIZE, INKS)
    .filter((stroke) => stroke.top === top)
    .flatMap((stroke) =>
      [...stroke.d.matchAll(/[ML]([\d.]+) (-?[\d.]+)/g)].map((m) => ({
        x: Number(m[1]),
        y: Number(m[2]),
        colour: stroke.colour,
      }))
    );
const middle = (day: number) => ((day + 0.5) * SIZE.width) / 7;
/** How far the back line stands over the ground at a place. */
const heightAt = (sessions: PrintSession[], x: number) => {
  const at = (list: PrintSession[]) =>
    Math.min(
      ...points(list)
        .filter((p) => Math.abs(p.x - x) < 10)
        .map((p) => p.y)
    );
  return at([]) - at(sessions);
};

describe("the print's peaks", () => {
  it("stand as tall as their minutes, on the day they were done", () => {
    const week = [lift(0, 40), run(5, 80)];
    const short = heightAt(week, middle(0));
    expect(heightAt(week, middle(5)) / short).toBeCloseTo(2, 1);
    expect(Math.abs(heightAt(week, middle(3)))).toBeLessThan(1);
  });

  it("keep one scale from week to week", () => {
    const alone = heightAt([lift(1, 45)], middle(1));
    const busy = heightAt([lift(1, 45), run(4, FULL_MINUTES)], middle(1));
    expect(busy).toBeCloseTo(alone, 0);
  });

  it("make room for a session longer than the scale, still in proportion", () => {
    const week = [lift(0, 50), run(6, 200)];
    const ratio = heightAt(week, middle(6)) / heightAt(week, middle(0));
    expect(ratio).toBeGreaterThan(3.7);
    expect(ratio).toBeLessThan(4.3);
    // Under the room kept for its minutes, so never off the picture.
    expect(Math.min(...points(week).map((p) => p.y))).toBeGreaterThan(60);
  });

  it("wear their sport's colour, and nothing's on a rest day", () => {
    const week = [lift(0), run(4)];
    const colourAt = (x: number) =>
      points(week).reduce((a, b) =>
        Math.abs(b.x - x) < Math.abs(a.x - x) ? b : a
      ).colour;
    expect(colourAt(middle(0))).toBe("rgb(148, 132, 246)");
    expect(colourAt(middle(4))).toBe("rgb(239, 129, 151)");
    expect(colourAt(middle(2))).toBe("rgb(119, 119, 119)");
  });

  it("stand side by side on a double", () => {
    const labels = printLabels([lift(4, 52), run(4, 33)], SIZE);
    expect(labels[0].x).toBeLessThan(middle(4));
    expect(labels[1].x).toBeGreaterThan(middle(4));
    expect(labels[1].x - labels[0].x).toBeLessThan(SIZE.width / 7);
  });
});

describe("the print's lines", () => {
  /* The picture is made by copying the DOM, and a shape found by its id
     (a mask, a gradient) may not survive that. */
  it("leave out what a nearer line stands before, as plain path data", () => {
    const strokes = printStrokes([lift(2, 90)], SIZE, INKS);
    for (const stroke of strokes) {
      expect(stroke.d).toMatch(/^[ML\d. -]+$/);
      expect(stroke.colour).toMatch(/^rgb\(\d+, \d+, \d+\)$/);
    }
    /* A line in front of the back one is hidden wherever it would cross a
       nearer one, so at any place the drawn lines come in order. Each is
       drawn once, so no two sit at the same height there. */
    const at = points([lift(2, 90)], false)
      .filter((p) => Math.abs(p.x - middle(2)) < 0.6)
      .map((p) => p.y);
    expect(new Set(at).size).toBeGreaterThan(20);
  });

  it("stay few enough to draw twice on a phone", () => {
    const week = [0, 1, 2, 3, 4, 5, 6].flatMap((day) => [lift(day), run(day)]);
    const strokes = printStrokes(week, SIZE, INKS);
    expect(strokes.length).toBeLessThan(260);
    expect(strokes.reduce((n, s) => n + s.d.length, 0)).toBeLessThan(160_000);
  });
});

describe("the print's minutes", () => {
  it("are written over each peak, and not for a session without a time", () => {
    const week = [lift(0, 52), run(2, null), lift(5, 48)];
    expect(printLabels(week, SIZE).map((l) => l.minutes)).toEqual([52, 48]);
    // A small peak all the same: the session happened.
    expect(heightAt(week, middle(2))).toBeGreaterThan(20);
  });

  it("never sit on one another", () => {
    const weeks = [
      [lift(2, 105), run(2, 102)],
      [lift(2, 30), run(2, 25), run(2, 20)],
      [lift(3, 60), lift(3, 60), run(3, 60), run(3, 60)],
      [lift(4, 100), run(4, 100), run(5, 100)],
    ];
    for (const week of weeks) {
      const labels = printLabels(week, SIZE);
      expect(labels).toHaveLength(week.length);
      labels.forEach((a, i) =>
        labels.slice(i + 1).forEach((b) => {
          const wide = 22 * String(a.minutes).length;
          const apart =
            Math.abs(a.x - b.x) >= wide || Math.abs(a.y - b.y) >= 40;
          expect(apart, `${JSON.stringify(a)} ${JSON.stringify(b)}`).toBe(true);
        })
      );
    }
  });
});

describe("the print's words", () => {
  it("head the week by its one double", () => {
    expect(printTitle([lift(0), lift(4), run(4)], 3)).toEqual([
      "A double",
      "on Friday",
    ]);
  });

  it("head any other week by its sessions", () => {
    expect(printTitle([lift(0)], 1)).toEqual(["One", "session"]);
    expect(printTitle([lift(0), run(3)], 2)).toEqual(["Two", "sessions"]);
    // Two doubles, and three on a day, are neither of them "a double".
    const two = [lift(0), run(0), lift(4), run(4)];
    expect(printTitle(two, 4)).toEqual(["Four", "sessions"]);
    expect(printTitle([lift(0), run(0), run(0)], 3)).toEqual([
      "Three",
      "sessions",
    ]);
    expect(printTitle([lift(0), run(1)], 13)).toEqual(["13", "sessions"]);
  });

  it("read the week out, without the minutes when they are hidden", () => {
    const week = [lift(0, 52), run(5, null)];
    expect(printWords(week)).toBe("Monday, 52-minute lift. Saturday, run.");
    expect(printWords(week, false)).toBe("Monday, lift. Saturday, run.");
  });
});

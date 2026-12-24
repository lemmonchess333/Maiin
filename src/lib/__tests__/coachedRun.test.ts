/**
 * The guided runs' scripts, held to the rules at the top of `coachedRun.ts`,
 * and which line is said when.
 */
import { describe, expect, it } from "vitest";
import {
  COACHED_RUNS,
  coachedRunOf,
  lineReached,
  nextCoachedLine,
} from "../coachedRun";
import { coachRecorded } from "../coachPlayer";
import { coachCues } from "../../../scripts/voice/coachScript";

const everyLine = COACHED_RUNS.flatMap((run) => run.lines.map((l) => l.say));

describe.each(COACHED_RUNS)("$name", (run) => {
  it("starts at once, ends on its length, and is never silent for long", () => {
    const at = run.lines.map((l) => l.at);
    expect(at[0]).toBe(10);
    expect(at.at(-1)).toBe(run.minutes * 60);
    const gaps = at.slice(1).map((t, i) => t - at[i]);
    expect(Math.min(...gaps)).toBeGreaterThanOrEqual(50);
    expect(Math.max(...gaps)).toBeLessThanOrEqual(200);
  });

  it("keeps each line short, and to two things at most", () => {
    for (const { say } of run.lines) {
      expect(say.length, say).toBeLessThanOrEqual(80);
      expect(
        say.split(/[.!?](?:\s|$)/).filter(Boolean).length,
        say
      ).toBeLessThan(3);
    }
  });

  it("claims nothing about the pace, the place, the weather or a body", () => {
    for (const { say } of run.lines)
      expect(say).not.toMatch(
        /\bkm\b|kilomet|\bmile|\/km|hill|road|path|trail|park|belt|treadmill|\bsun|rain|wind|\bhot\b|\bcold\b|pain|hurt|injur|heart|doctor|calorie|\bfat\b|please|!/i
      );
  });

  it("gives a line that tells the time little room to be late", () => {
    for (const { say, within } of run.lines)
      if (/\b(minutes left|to go|until|more minute|Last|Push now)\b/i.test(say))
        expect(within, say).toBeLessThanOrEqual(25);
  });
});

it("says nothing twice, in a run, between them, or that another cue says", () => {
  expect(new Set(everyLine).size).toBe(everyLine.length);
  const cues = new Set(coachCues());
  expect(everyLine.filter((line) => cues.has(line))).toEqual([]);
});

/* Changing a line of a recorded run sends it to the phone's voice. Record
   it again (src/assets/coach/README.md), and add a run here once it is. */
it("holds every line of the runs both coaches recorded", () => {
  const recorded = (coach: "bright" | "warm") =>
    COACHED_RUNS.filter((run) => coachRecorded(coach, run)).map((r) => r.id);
  const all = ["gentle-start", "easy-half-hour", "steady-push"];
  expect(recorded("bright")).toEqual(all);
  expect(recorded("warm")).toEqual(all);
});

describe("nextCoachedLine", () => {
  const run = coachedRunOf("easy-half-hour")!;
  const [first, second, third] = run.lines;

  it("says each line once, when the clock reaches it", () => {
    const said: [number, string][] = [];
    let passed = lineReached(run, 0);
    for (let t = 0; t <= run.minutes * 60 + 300; t++) {
      const next = nextCoachedLine(run, t, passed, true);
      passed = next.passed;
      if (next.say) said.push([t, next.say]);
    }
    expect(said).toEqual(run.lines.map((l) => [l.at, l.say]));
  });

  it("waits while something else is being said, then says it", () => {
    const waiting = nextCoachedLine(run, second.at, 0, false);
    expect(waiting).toEqual({ say: null, passed: 0 });
    expect(nextCoachedLine(run, second.at + 12, 0, true).say).toBe(second.say);
  });

  it("drops a line that is too late to be true, and never says two to catch up", () => {
    const halfway = run.lines.findIndex((l) => l.say.startsWith("15 minutes"));
    const at = run.lines[halfway].at;
    expect(nextCoachedLine(run, at + 26, halfway - 1, true)).toEqual({
      say: null,
      passed: halfway,
    });
    // The phone was asleep over two lines: the later one alone.
    expect(nextCoachedLine(run, third.at, 0, true)).toEqual({
      say: third.say,
      passed: 2,
    });
  });

  it("does not go back over what was said before the app was closed", () => {
    const passed = lineReached(run, second.at + 5);
    expect(nextCoachedLine(run, second.at + 5, passed, true).say).toBeNull();
    expect(first.at).toBeLessThan(second.at);
  });
});

it("reads an id it does not know as no guided run", () => {
  expect(coachedRunOf("gone")).toBeNull();
  expect(coachedRunOf(undefined)).toBeNull();
});

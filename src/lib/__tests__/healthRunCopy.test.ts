/**
 * Runs from Apple Health (Run31): the words. The question is the lock's
 * own; the rest is held to the house voice.
 */
import { describe, expect, it } from "vitest";
import {
  addedTitle,
  addedToast,
  addLabel,
  foundTitle,
  HEALTH_RUNS_COPY,
  runLine,
  runMeta,
  sourceLine,
} from "../healthRunCopy";
import { HEALTH_RUN_LOOK_BACK_DAYS } from "../healthRunRecord";

/** Tuesday 15 December 2026, 07:10 on this machine's clock. */
const tuesday = new Date(2026, 11, 15, 7, 10).getTime();
const run = { distance: 5000, startedAt: tuesday };

describe("the question", () => {
  it("names what was found, in the lock's words", () => {
    expect(foundTitle(3)).toBe("Found 3 runs. Add them?");
    expect(foundTitle(1)).toBe("Found 1 run. Add it?");
  });

  it("its yes says how many, within a button's 20 characters", () => {
    expect(addLabel(1)).toBe("Add 1 run");
    expect(addLabel(12)).toBe("Add 12 runs");
    for (let count = 1; count <= 999; count++)
      expect(addLabel(count).length).toBeLessThanOrEqual(20);
    expect(addedToast(1)).toBe("1 run added");
    expect(addedToast(3)).toBe("3 runs added");
  });

  it("says how far back it looked, from the same number the read uses", () => {
    expect(HEALTH_RUNS_COPY.foundBody).toContain(
      `the last ${HEALTH_RUN_LOOK_BACK_DAYS} days`
    );
    expect(HEALTH_RUNS_COPY.noneYet).toContain(
      `the last ${HEALTH_RUN_LOOK_BACK_DAYS} days`
    );
  });
});

describe("which run", () => {
  it("is its distance in the person's unit and its day, day before month", () => {
    expect(runLine(run, "km")).toBe("5.0 km run · Tue 15 Dec");
    expect(runLine(run, "mi")).toBe("3.1 mi run · Tue 15 Dec");
  });

  it("Home's line names the run when it is one, and counts them when more", () => {
    expect(addedTitle([run], "km")).toBe("5.0 km run · Tue 15 Dec");
    expect(addedTitle([run, run, run], "km")).toBe("3 runs");
  });

  it("says how long it took and what recorded it", () => {
    expect(
      runMeta({
        duration: 1500,
        sourceName: "Ana’s Apple Watch",
        recordedByDevice: true,
      })
    ).toBe("25:00 · Ana’s Apple Watch");
    // A run already added keeps no time on Home's list.
    expect(runMeta({ sourceName: "Apple Watch", recordedByDevice: true })).toBe(
      "Apple Watch"
    );
  });

  it("says so when no Apple Watch or iPhone recorded it", () => {
    expect(
      runMeta({ duration: 1500, sourceName: "Health", recordedByDevice: false })
    ).toBe("25:00 · Health · Counts for you only");
  });

  it("a run's page says where it came from, with or without a source name", () => {
    expect(sourceLine("Ana’s Apple Watch")).toBe(
      "From Apple Health · Ana’s Apple Watch"
    );
    expect(sourceLine("  ")).toBe("From Apple Health");
    // Typed into the Health app: its source is "Health", said once.
    expect(sourceLine("Health")).toBe("From Apple Health");
  });
});

describe("the house voice", () => {
  it.each(Object.entries(HEALTH_RUNS_COPY))("%s", (_key, words) => {
    expect(words).not.toMatch(/[!—]|\.\.\.|'/);
    expect(words.trim()).toBe(words);
  });
});

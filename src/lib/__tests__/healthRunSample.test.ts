// @vitest-environment jsdom
/**
 * The web's sample of runs from Apple Health (Run31): made-up workouts
 * that go through the same rules as real ones, shown only where a person
 * is looking and never to a spec that did not ask.
 */
import { beforeEach, describe, expect, it } from "vitest";
import {
  markSampleSeen,
  sampleAllowed,
  sampleHealthSource,
  sampleSeenHere,
  sampleWorkouts,
} from "../healthRunSample";
import { isTroposWorkout, newHealthRuns } from "../healthRunImport";
import { HEALTH_RUN_LOOK_BACK_DAYS } from "../healthRunRecord";

const DAY = 86_400_000;

beforeEach(() => localStorage.clear());

describe("who sees the sample", () => {
  it("a person does; an automated browser only when it asks", () => {
    expect(sampleAllowed(undefined, null)).toBe(true);
    expect(sampleAllowed({ webdriver: false }, null)).toBe(true);
    expect(sampleAllowed({ webdriver: true }, null)).toBe(false);
    expect(sampleAllowed({ webdriver: true }, "off")).toBe(false);
    expect(sampleAllowed({ webdriver: true }, "on")).toBe(true);
  });

  it("is remembered as seen for the one account", () => {
    expect(sampleSeenHere("ana")).toBe(false);
    markSampleSeen("ana");
    expect(sampleSeenHere("ana")).toBe(true);
    expect(sampleSeenHere("ben")).toBe(false);
  });
});

describe("the sample's runs", () => {
  const now = Date.now();
  const workouts = sampleWorkouts(now);

  it("are three runs the real rules would add, oldest first", () => {
    const runs = newHealthRuns(workouts, { saved: [], removed: new Set() });
    expect(runs).toHaveLength(3);
    expect(workouts.some(isTroposWorkout)).toBe(false);
    const starts = runs.map((run) => run.startedAt);
    expect([...starts].sort((a, b) => a - b)).toEqual(starts);
    for (const run of runs) {
      expect(run.finishedAt).toBeLessThan(now);
      expect(run.startedAt).toBeGreaterThan(
        now - HEALTH_RUN_LOOK_BACK_DAYS * DAY
      );
    }
  });

  it("include one typed into Health, so the note about what counts where shows", () => {
    const runs = newHealthRuns(workouts, { saved: [], removed: new Set() });
    expect(runs.map((run) => run.recordedByDevice)).toEqual([
      false,
      true,
      true,
    ]);
    expect(runs[0].typedByHand).toBe(true);
  });

  it("come from a source that is always there and never asks iOS anything", async () => {
    const source = sampleHealthSource();
    expect(await source.available()).toBe(true);
    expect(await source.ask()).toBe("granted");
    expect(await source.read(new Date(now), new Date(now))).toHaveLength(3);
  });
});

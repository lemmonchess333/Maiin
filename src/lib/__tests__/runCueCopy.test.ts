/**
 * What the run coach says. The rule under test: say the useful thing, then
 * stop. A middle repeat is its number, a split is its facts, and the lines
 * that change how the next stretch is run keep theirs.
 */
import { describe, it, expect } from "vitest";
import {
  BACK_TO_EASY_CUE,
  FLOAT_CUE,
  PACE_RESOLVED_CUE,
  START_CUE,
  blockCue,
  climbCue,
  cooldownCue,
  downhillCue,
  easyCeilingCue,
  finalStretchCue,
  ghostMarkCue,
  halfwayCue,
  hillDownCue,
  hillRepCue,
  intervalRecoveryCue,
  intervalRepCue,
  paceAlertCue,
  pickUpCue,
  pickUpEaseCue,
  runWalkCooldownCue,
  runWalkRunCue,
  runWalkWalkCue,
  runWalkWarmupCue,
  sessionCompleteCue,
  splitCue,
  spokenDuration,
  spokenGhostGap,
  strideRepCue,
  timeCue,
  walkBackCue,
  walkUpCue,
  warmupCue,
} from "../runCueCopy";

const reps = (n: number) => Array.from({ length: n }, (_, i) => i + 1);

describe("splits", () => {
  it("say the marker and its pace, and nothing about them", () => {
    expect(splitCue(3, "km", "5:44")).toBe("3K. Pace 5:44.");
    expect(splitCue(3, "mi", "8:12")).toBe("Mile 3. Pace 8:12.");
  });

  it("name the half markers in words a runner says", () => {
    expect(splitCue(0.5, "km", "5:44")).toBe("500 metres. Pace 5:44.");
    expect(splitCue(1.5, "km", "5:44")).toBe("1.5K. Pace 5:44.");
    expect(splitCue(0.5, "mi", "8:12")).toBe("Half mile. Pace 8:12.");
    expect(splitCue(1.5, "mi", "8:12")).toBe("1.5 miles. Pace 8:12.");
  });

  it("keep the word Pace: a bare 5:44 could be the clock", () => {
    for (const unit of ["km", "mi"] as const)
      expect(splitCue(1, unit, "5:44")).toMatch(/Pace 5:44\.$/);
  });

  it("read the time and the distance, converted, on the five minutes", () => {
    expect(timeCue(10, 1800, "km")).toBe("10 minutes. 1.8K.");
    expect(timeCue(10, 2000, "km")).toBe("10 minutes. 2K.");
    expect(timeCue(15, 5000, "mi")).toBe("15 minutes. 3.1 miles.");
    expect(timeCue(10, 1609.344, "mi")).toBe("10 minutes. 1 mile.");
  });
});

describe("the ghost's gap", () => {
  it("is ahead, behind or level, never up or down", () => {
    expect(spokenGhostGap(-12, null)).toBe("12 seconds ahead.");
    expect(spokenGhostGap(12, null)).toBe("12 seconds behind.");
    expect(spokenGhostGap(2, null)).toBe("Level.");
    expect(spokenGhostGap(-64, null)).toBe("1 minute 4 seconds ahead.");
    expect(spokenGhostGap(61, null)).toBe("1 minute 1 second behind.");
    expect(spokenGhostGap(-120, null)).toBe("2 minutes ahead.");
  });

  it("names the run it is when asked to", () => {
    expect(spokenGhostGap(-12, "best")).toBe("12 seconds ahead of your best.");
    expect(spokenGhostGap(12, "last")).toBe("12 seconds behind last time.");
    expect(spokenGhostGap(0, "best")).toBe("Level with your best.");
  });

  it("stands beside its marker when splits are by time", () => {
    expect(ghostMarkCue(3, "km", -12, null)).toBe("3K. 12 seconds ahead.");
    expect(ghostMarkCue(1, "mi", 12, "last")).toBe(
      "Mile 1. 12 seconds behind last time."
    );
  });
});

describe("pace and effort", () => {
  it("says what is off and what to do, and takes turns", () => {
    expect([0, 1].map((v) => paceAlertCue("behind", v))).toEqual([
      "A touch slow. Lift it slightly.",
      "Slightly behind. Build it back.",
    ]);
    expect([0, 1].map((v) => paceAlertCue("ahead", v))).toEqual([
      "A touch fast. Ease off.",
      "Running hot. Hold it back.",
    ]);
    expect([0, 1].map(easyCeilingCue)).toEqual([
      "Faster than easy. Back off.",
      "Easy day. Settle back.",
    ]);
  });

  it("closes a stretch without another instruction", () => {
    expect(PACE_RESOLVED_CUE).toBe("Back on pace.");
  });
});

describe("milestones and the finish", () => {
  it("drops the advice at halfway when something else is judging the pace", () => {
    expect(halfwayCue(false)).toBe("Halfway. Hold it steady.");
    expect(halfwayCue(true)).toBe("Halfway.");
  });

  it("names a landmark the listener is running to", () => {
    expect(finalStretchCue("km")).toBe("500 metres to go. Finish strong.");
    expect(finalStretchCue("mi")).toBe("Quarter mile to go. Finish strong.");
  });

  it("opens, cools down and finishes differently across runs", () => {
    expect(new Set([0, 1].map(warmupCue)).size).toBe(2);
    expect(new Set([0, 1].map(cooldownCue)).size).toBe(2);
    expect(new Set([0, 1, 2].map(sessionCompleteCue)).size).toBe(3);
  });
});

describe("repeats", () => {
  const kinds = [
    ["Rep", (r: number, n: number) => intervalRepCue(r, n, 0)],
    ["Stride", strideRepCue],
    ["Hill", hillRepCue],
    ["Climb", climbCue],
    ["Descent", downhillCue],
    ["Pick-up", pickUpCue],
    ["Block", (r: number, n: number) => blockCue(r, n, "Comfortably hard.")],
  ] as const;

  it.each(kinds)(
    "%s: a line on the first and the last, a number between",
    (name, cue) => {
      const said = reps(6).map((rep) => cue(rep, 6));
      expect(said[0].startsWith(`${name} 1 of 6. `)).toBe(true);
      expect(said[0].length).toBeGreaterThan(`${name} 1 of 6. `.length);
      expect(said.slice(1, 5)).toEqual(
        [2, 3, 4, 5].map((rep) => `${name} ${rep} of 6.`)
      );
      expect(said[5]).toMatch(/^(Last|Final) /);
      // The first names itself by its number; "first" again is silly aloud.
      expect(said[0]).not.toMatch(/first/i);
    }
  );

  it("never counts one of one", () => {
    expect(intervalRepCue(1, 1, 1)).toBe("One rep. Find the rhythm.");
    expect(blockCue(1, 1, "Into marathon pace.")).toBe("Into marathon pace.");
  });

  it("turns the first and the last rep's line with the seed", () => {
    expect(intervalRepCue(1, 5, 0)).not.toBe(intervalRepCue(1, 5, 1));
    expect(intervalRepCue(5, 5, 0)).not.toBe(intervalRepCue(5, 5, 1));
    expect(intervalRepCue(3, 5, 0)).toBe(intervalRepCue(3, 5, 1));
  });
});

describe("rests", () => {
  it.each([
    ["Recover.", intervalRecoveryCue],
    ["Walk it back.", walkBackCue],
    ["Jog back down.", hillDownCue],
    ["Walk back up.", walkUpCue],
    ["Back to easy.", pickUpEaseCue],
  ] as const)(
    "%s says what to do, and that one is left before the last",
    (line, cue) => {
      expect([1, 2, 3].map((rep) => cue(rep, 5))).toEqual([line, line, line]);
      expect(cue(4, 5)).toBe(`${line} One left.`);
      // Strides end on a walk back too.
      expect(cue(5, 5)).toBe(line);
    }
  );

  it("never says recovery twice in one breath", () => {
    // "Recovery. 4 reps left. Recovery. Shake it out." was a real line.
    for (const n of [3, 5, 10])
      for (const rep of reps(n - 1))
        expect(
          intervalRecoveryCue(rep, n).match(/recover/gi)?.length
        ).toBeLessThanOrEqual(1);
  });
});

describe("run-walk cues (Run20 (5))", () => {
  it("speak a duration in full, for the ear", () => {
    expect(spokenDuration(45)).toBe("45 seconds");
    expect(spokenDuration(60)).toBe("1 minute");
    expect(spokenDuration(90)).toBe("90 seconds");
    expect(spokenDuration(150)).toBe("2 and a half minutes");
    expect(spokenDuration(200)).toBe("3 minutes 20 seconds");
    expect(spokenDuration(1200)).toBe("20 minutes");
  });

  it("tell a beginner the two things they do not know, once each", () => {
    expect(reps(4).map((r) => runWalkRunCue(r, 4, 60))).toEqual([
      "Run 1 of 4. 1 minute. Easy enough to talk.",
      "Run 2 of 4. 1 minute.",
      "Run 3 of 4. 1 minute.",
      "Last run. 1 minute. Easy to the end.",
    ]);
    expect(reps(3).map((r) => runWalkWalkCue(r, 4, 90))).toEqual([
      "Walk 90 seconds. Walking is part of the plan.",
      "Walk 90 seconds.",
      "Walk 90 seconds. One run left.",
    ]);
    // Two runs have one walk, and it is the one before the last run.
    expect(runWalkWalkCue(1, 2, 120)).toBe("Walk 2 minutes. One run left.");
  });

  it("open, close and run without a break", () => {
    expect(runWalkWarmupCue(300)).toBe(
      "Walk 5 minutes to warm up. Brisk, but easy."
    );
    expect(runWalkRunCue(1, 1, 1200)).toBe(
      "Run 20 minutes, no breaks. Easy enough to talk."
    );
    expect(runWalkCooldownCue(330)).toBe(
      "Running done. Walk 5 and a half minutes to cool down."
    );
  });
});

describe("every line", () => {
  const all = [
    START_CUE,
    FLOAT_CUE,
    BACK_TO_EASY_CUE,
    PACE_RESOLVED_CUE,
    splitCue(12, "km", "5:44"),
    splitCue(12, "mi", "8:12"),
    timeCue(25, 4300, "km"),
    ghostMarkCue(12, "km", -64, "best"),
    halfwayCue(false),
    finalStretchCue("km"),
    finalStretchCue("mi"),
    runWalkWarmupCue(300),
    runWalkRunCue(1, 1, 1200),
    runWalkCooldownCue(330),
    ...[0, 1, 2].flatMap((v) => [
      warmupCue(v),
      cooldownCue(v),
      sessionCompleteCue(v),
      paceAlertCue("behind", v),
      paceAlertCue("ahead", v),
      easyCeilingCue(v),
      intervalRepCue(1, 8, v),
      intervalRepCue(8, 8, v),
    ]),
    ...[1, 4, 7, 8].flatMap((rep) => [
      strideRepCue(rep, 8),
      hillRepCue(rep, 8),
      climbCue(rep, 8),
      downhillCue(rep, 8),
      pickUpCue(rep, 8),
      intervalRecoveryCue(rep, 8),
      walkBackCue(rep, 8),
      runWalkRunCue(rep, 8, 60),
      runWalkWalkCue(rep, 8, 90),
    ]),
  ];

  it("is eleven words at the longest", () => {
    for (const line of all)
      expect(line.split(/\s+/).length, line).toBeLessThanOrEqual(11);
  });

  it("is whole sentences, calm, with nothing a voice would mangle", () => {
    for (const line of all) {
      expect(line, line).toMatch(/^[A-Z0-9].*\.$/);
      expect(line, line).not.toMatch(/[!—]/);
      expect(line, line).not.toMatch(/\b(km|mi|min|s)\b/);
    }
  });
});

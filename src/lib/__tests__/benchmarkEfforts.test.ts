// @vitest-environment jsdom
/**
 * Pgm8 R1: the runs a benchmark may be derived from, efforts only. jsdom for
 * the one case that reads this phone's offline queue.
 */
import { afterEach, describe, expect, it } from "vitest";
import {
  benchmarkEffortOf,
  benchmarkEfforts,
  effortsSinceBreak,
  type EffortRun,
} from "../benchmarkEfforts";
import { parseSavedRun, withQueuedRuns } from "../savedRuns";
import {
  bestEffort,
  effortVdot,
  resolvePaceInsight,
  trainingBands,
} from "../runPaces";
import { queueDurableWrite } from "../offlineQueue";

const at = new Date("2026-10-01T08:00:00Z");

const run = (over: Partial<EffortRun> = {}): EffortRun => ({
  id: "r",
  distance: 5000,
  duration: 1500,
  avgPace: 300,
  activityType: "race",
  isInvalid: false,
  savedAnyway: false,
  completedAt: at,
  ...over,
});

const tempo = (over: Partial<EffortRun> = {}) =>
  run({
    activityType: "tempo",
    distance: 5500,
    duration: 1800,
    avgPace: 327,
    workPortion: { seconds: 1200, meters: 4000 },
    ...over,
  });

describe("benchmarkEffortOf", () => {
  it("reads every race on its elapsed time: the goal race and any other Race effort (Run28 call 4, its STATUS)", () => {
    // 25:00 moving, 26:10 from the clock's start to the finish.
    const stamped = { duration: 1500, elapsedSeconds: 1570 };
    expect(benchmarkEffortOf(run({ ...stamped, goalRace: true }))?.timeS).toBe(
      1570
    );
    // A parkrun started as "Race effort", not the goal race: elapsed too.
    expect(benchmarkEffortOf(run(stamped))?.timeS).toBe(1570);
    // A race saved without both stamps: its duration.
    expect(benchmarkEffortOf(run({ goalRace: true }))?.timeS).toBe(1500);
    expect(benchmarkEffortOf(run())?.timeS).toBe(1500);
    // So a race with stops sets a slower benchmark than its moving time would.
    expect(effortVdot(benchmarkEffortOf(run(stamped))!)).toBeLessThan(
      effortVdot(benchmarkEffortOf(run())!)
    );
  });

  it("reads the goal race and its elapsed time from the saved run", () => {
    const parsed = parseSavedRun("race", {
      completedAt: at,
      distance: 5000,
      duration: 1500,
      avgPace: 300,
      activityType: "race",
      recordingStartedAt: { seconds: 1_790_000_000, nanoseconds: 0 },
      recordingEndedAt: { seconds: 1_790_001_570, nanoseconds: 0 },
      racePrediction: { v: 1, distance: "5k", targetDate: "2026-10-01" },
    })!;
    expect(parsed.elapsedSeconds).toBe(1570);
    expect(parsed.goalRace).toBe(true);
    expect(benchmarkEffortOf(parsed)?.timeS).toBe(1570);
  });

  it("reads a race whole, with the run it came from", () => {
    expect(benchmarkEffortOf(run())).toEqual({
      kind: "race",
      distanceM: 5000,
      timeS: 1500,
      id: "r",
      completedAt: at,
    });
  });

  it("reads no race under 2 km", () => {
    expect(
      benchmarkEffortOf(run({ distance: 1600, duration: 400 }))
    ).toBeNull();
    expect(
      benchmarkEffortOf(run({ distance: 2000, duration: 500 }))
    ).not.toBeNull();
  });

  it("reads a tempo by its work segments, not the whole run", () => {
    expect(benchmarkEffortOf(tempo())).toMatchObject({
      kind: "tempo",
      distanceM: 4000,
      timeS: 1200,
    });
  });

  it("reads no tempo without its work recorded, cut short, or pinned to a goal pace", () => {
    expect(benchmarkEffortOf(tempo({ workPortion: null }))).toBeNull();
    expect(
      benchmarkEffortOf(tempo({ workPortion: { seconds: 300, meters: 1000 } }))
    ).toBeNull();
    expect(benchmarkEffortOf(tempo({ workPacePinned: true }))).toBeNull();
    // Ten minutes of work is enough.
    expect(
      benchmarkEffortOf(tempo({ workPortion: { seconds: 600, meters: 2000 } }))
    ).not.toBeNull();
  });

  it("never reads an easy, long, free or guided run, work segments or not", () => {
    for (const activityType of ["easy", "long", "freerun", "guided"]) {
      expect(
        benchmarkEffortOf(
          run({
            activityType,
            workPortion: { seconds: 1200, meters: 4000 },
          })
        )
      ).toBeNull();
    }
    expect(benchmarkEffortOf(run())).not.toBeNull();
  });

  // Run24 (4), deep dive D4: an interval session by its repeats.
  it("reads an interval session by its repeats, at interval pace", () => {
    const reps = (workPortion: { seconds: number; meters: number }) =>
      benchmarkEffortOf(run({ activityType: "intervals", workPortion }));
    expect(reps({ seconds: 960, meters: 4000 })).toMatchObject({
      kind: "intervals",
      distanceM: 4000,
      timeS: 960,
    });
    // Under twelve minutes of repeats reads as nothing.
    expect(reps({ seconds: 600, meters: 2500 })).toBeNull();
    expect(
      benchmarkEffortOf(
        run({
          activityType: "intervals",
          workPortion: { seconds: 960, meters: 4000 },
          workPacePinned: true,
        })
      )
    ).toBeNull();
  });

  it("gives repeats at a VDOT's interval pace that VDOT back", () => {
    const pace = (vdot: number) => {
      const band = trainingBands(vdot).interval;
      return (band[0] + band[1]) / 2;
    };
    for (const vdot of [35, 45, 55])
      expect(
        effortVdot({
          kind: "intervals",
          distanceM: 4000,
          timeS: 4 * pace(vdot),
        })
      ).toBeCloseTo(vdot, 0);
  });

  it("reads nothing the figures can't vouch for: a typed distance, an invalid run", () => {
    expect(benchmarkEffortOf(run({ activityType: "treadmill" }))).toBeNull();
    expect(benchmarkEffortOf(run({ activityType: "manual" }))).toBeNull();
    expect(benchmarkEffortOf(run({ isInvalid: true }))).toBeNull();
    expect(benchmarkEffortOf(run({ savedAnyway: true }))).toBeNull();
    expect(benchmarkEffortOf(run())).not.toBeNull();
  });
});

describe("benchmarkEfforts", () => {
  it("keeps the efforts, in order", () => {
    const efforts = benchmarkEfforts([
      run({ id: "easy", activityType: "easy" }),
      tempo({ id: "tempo" }),
      run({ id: "race" }),
    ]);
    expect(efforts.map((e) => e.id)).toEqual(["tempo", "race"]);
  });

  /* Eng3 call 5 (running 13): a time trial on the second run back set the
     paces from a runner not yet back. Wednesday 11 March 2026 is in the
     week of Monday 9 March. */
  describe("in the first weeks back from a break", () => {
    const on = (day: string, over: Partial<EffortRun> = {}) =>
      run({ id: day, day, ...over });
    // Easy runs to 1 March, then nine days away, then a 5K race in 21:00.
    const easyBefore = ["2026-02-25", "2026-02-27", "2026-03-01"].map((day) =>
      on(day, { activityType: "easy" })
    );
    const slowRace = on("2026-03-11", { duration: 1260, avgPace: 252 });

    it("marks the effort, and no other", () => {
      // Back on Wednesday the 11th, running every few days: the 24th is
      // in the second full week back, the 7th of April past the third.
      const efforts = benchmarkEfforts([
        ...easyBefore,
        slowRace,
        on("2026-03-15", { activityType: "easy" }),
        on("2026-03-20", { activityType: "easy" }),
        on("2026-03-24"),
        on("2026-03-29", { activityType: "easy" }),
        on("2026-04-03", { activityType: "easy" }),
        on("2026-04-07"),
      ]);
      expect(efforts.map((e) => `${e.id}:${e.backFromBreak === true}`)).toEqual(
        ["2026-03-11:true", "2026-03-24:true", "2026-04-07:false"]
      );
    });

    it("marks one after five weeks off as well", () => {
      const efforts = benchmarkEfforts([
        on("2026-02-04", { activityType: "easy" }),
        slowRace,
      ]);
      expect(efforts[0].backFromBreak).toBe(true);
    });

    it("never lowers the paces, and can raise them", () => {
      // A 20:00 5K benchmark (VDOT 49.8).
      const fitness = {
        benchmark: { distanceM: 5000, timeS: 1200 },
        vdot: null,
      };
      expect(
        resolvePaceInsight(fitness, benchmarkEfforts([...easyBefore, slowRace]))
      ).toBeNull();
      // The same run with no break before it would lower them.
      expect(
        resolvePaceInsight(
          fitness,
          benchmarkEfforts([
            on("2026-03-09", { activityType: "easy" }),
            slowRace,
          ])
        )?.direction
      ).toBe("slower");
      // A faster one back from the break still raises them.
      const fastRace = on("2026-03-11", { duration: 1110, avgPace: 222 });
      const efforts = benchmarkEfforts([...easyBefore, fastRace]);
      expect(bestEffort(efforts)?.effort.backFromBreak).toBe(true);
      expect(resolvePaceInsight(fitness, efforts)?.direction).toBe("faster");
    });
  });
});

/* What decides an effort is read from the saved run as `runDocument`
   writes it. */
describe("the saved run, read back", () => {
  const stored = (over: Record<string, unknown> = {}) => ({
    completedAt: at,
    date: "2026-10-01",
    distance: 5500,
    duration: 1800,
    avgPace: 327,
    activityType: "tempo",
    isInvalid: false,
    savedAnyway: false,
    workPortion: { seconds: 1200, meters: 4000 },
    runConfig: {
      activityType: "tempo",
      segments: [
        { type: "warmup", target: { kind: "duration", seconds: 300 } },
        {
          type: "moderate",
          target: { kind: "duration", seconds: 1200 },
          paceTarget: 300,
          pacePinned: true,
        },
      ],
    },
    ...over,
  });

  it("carries the work portion and whether its pace was pinned", () => {
    const saved = parseSavedRun("t", stored())!;
    expect(saved.workPortion).toEqual({ seconds: 1200, meters: 4000 });
    expect(saved.workPacePinned).toBe(true);
    expect(benchmarkEffortOf(saved)).toBeNull();

    const unpinned = parseSavedRun(
      "t",
      stored({
        runConfig: {
          activityType: "tempo",
          segments: [
            { type: "moderate", target: { kind: "duration", seconds: 1200 } },
          ],
        },
      })
    )!;
    expect(unpinned.workPacePinned).toBe(false);
    expect(benchmarkEffortOf(unpinned)).toMatchObject({ kind: "tempo" });
  });

  it("reads a missing or malformed work portion as none", () => {
    expect(parseSavedRun("a", stored({ workPortion: null }))!.workPortion).toBe(
      null
    );
    expect(
      parseSavedRun("b", stored({ workPortion: { seconds: "1200" } }))!
        .workPortion
    ).toBeNull();
    const old = stored();
    delete (old as Record<string, unknown>).workPortion;
    delete (old as Record<string, unknown>).runConfig;
    const legacy = parseSavedRun("c", old)!;
    expect(legacy.workPortion).toBeNull();
    expect(legacy.workPacePinned).toBe(false);
  });

  describe("with a write queued on this phone", () => {
    afterEach(() => window.localStorage.clear());

    it("keeps a pinned tempo pinned when the write didn't touch its config", () => {
      const loaded = parseSavedRun("t", stored())!;
      queueDurableWrite(
        "runner",
        "users/runner/runs",
        "t",
        { relativeEffort: "harder" },
        true
      );
      const [merged] = withQueuedRuns("runner", [loaded], { all: true });
      expect(merged.relativeEffort).toBe("harder");
      expect(merged.workPortion).toEqual({ seconds: 1200, meters: 4000 });
      expect(merged.workPacePinned).toBe(true);
      expect(benchmarkEffortOf(merged)).toBeNull();
    });

    it("keeps a hot day when the write didn't touch its config (Run27 (14))", () => {
      const loaded = parseSavedRun(
        "h",
        stored({ runConfig: { activityType: "tempo", hotDay: true } })
      )!;
      expect(loaded.hotDay).toBe(true);
      queueDurableWrite(
        "runner",
        "users/runner/runs",
        "h",
        { relativeEffort: "harder" },
        true
      );
      const [merged] = withQueuedRuns("runner", [loaded], { all: true });
      expect(merged.relativeEffort).toBe("harder");
      expect(merged.hotDay).toBe(true);
      expect(benchmarkEffortOf(merged)).toMatchObject({
        kind: "tempo",
        hotDay: true,
      });
    });
  });
});

describe("effortsSinceBreak (F3)", () => {
  const on = (day: string, over: Partial<EffortRun> = {}) =>
    run({ id: day, completedAt: new Date(`${day}T08:00:00`), ...over });
  const easy = (day: string) => on(day, { activityType: "easy" });
  const kept = (runs: EffortRun[]) =>
    effortsSinceBreak(runs, benchmarkEfforts(runs)).map((effort) =>
      effort.completedAt?.getDate()
    );
  const old = on("2026-07-01");

  it("leaves out the efforts from before three weeks off", () => {
    // 22 days off, then back; a race five weeks on.
    const runs = [old, easy("2026-07-23"), easy("2026-08-08")];
    expect(kept([...runs, on("2026-08-25")])).toEqual([25]);
    expect(kept(runs)).toEqual([]);
  });

  it("keeps them all after a shorter break", () => {
    expect(
      kept([old, easy("2026-07-20"), easy("2026-08-08"), on("2026-08-25")])
    ).toEqual([1, 25]);
  });

  it("offers slower paces a race from before the break stood in the way of", () => {
    // A VDOT of 38 from a 25:00 5K in July; back from the break, two at
    // 27:30, past the first weeks back.
    const slow = { duration: 1650, avgPace: 330 };
    const runs = [
      old,
      // Back to running every four days, with no gap that reads as a break.
      ...["07-23", "07-27", "07-31", "08-04", "08-08", "08-12", "08-16"].map(
        (day) => easy(`2026-${day}`)
      ),
      on("2026-08-20", slow),
      on("2026-08-24", slow),
    ];
    const fitness = {
      benchmark: { distanceM: 5000, timeS: 1500 },
      vdot: null,
    };
    const all = benchmarkEfforts(runs);
    expect(resolvePaceInsight(fitness, all)).toBeNull();
    expect(
      resolvePaceInsight(fitness, effortsSinceBreak(runs, all))?.direction
    ).toBe("slower");
  });
});

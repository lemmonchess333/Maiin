/**
 * runConfigDefaults — the shared config-from-type builders (run fast-launch
 * arc). These pin the "identical config" invariant: the launch card, tile
 * picker, and modal all produce a RunConfig through the SAME functions, so
 * they can't drift. See scratchpad spec `spec-run-fast-launch.md` §3, §10.3.
 */
import { describe, it, expect } from "vitest";
import {
  ACTIVITY_TYPES,
  DEFAULT_CONFIG,
  buildLaunchConfig,
  buildTileConfig,
  pacePatchForType,
  chooserPaceFor,
  heatLongSwapConfig,
  heatSwapConfig,
  withoutPaceTargets,
  configForChosenType,
  configForCoachedRun,
  withoutCoachedRun,
  type RunConfig,
} from "../runConfigDefaults";
import {
  computePlanMetadata,
  freeformPlanMetadata,
} from "@/lib/runPlanMetadata";
import { coachedRunOf } from "@/lib/coachedRun";
import { paceTableFromFitness } from "@/lib/runPaces";

const meta = freeformPlanMetadata("freeform");

describe("buildLaunchConfig", () => {
  it("merges DEFAULT_CONFIG + prefill + metadata and honours audioCues/autoPause", () => {
    const prefill = {
      activityType: "tempo" as const,
      target: { type: "distance" as const, value: 5500 },
    };
    const cfg = buildLaunchConfig({ prefill, metadata: meta }, true);
    expect(cfg.activityType).toBe("tempo");
    expect(cfg.target).toEqual({ type: "distance", value: 5500 });
    expect(cfg.planMetadata).toBe(meta);
    expect(cfg.audioCues).toBe(true);
    expect(cfg.autoPause).toBe(true);
    expect(cfg.shoeId).toBeUndefined();
  });

  it("respects audioCues=false", () => {
    const cfg = buildLaunchConfig({ prefill: {}, metadata: meta }, false);
    expect(cfg.audioCues).toBe(false);
  });

  it("empty prefill falls back to the DEFAULT_CONFIG shape", () => {
    const cfg = buildLaunchConfig({ prefill: {}, metadata: meta }, true);
    expect(cfg.activityType).toBe(DEFAULT_CONFIG.activityType);
    expect(cfg.displayStats).toEqual(DEFAULT_CONFIG.displayStats);
    expect(cfg.target).toEqual(DEFAULT_CONFIG.target);
  });

  it("applies shoeId when provided and omits the key when null", () => {
    expect(
      buildLaunchConfig({ prefill: {}, metadata: meta }, true, "shoe-1").shoeId
    ).toBe("shoe-1");
    const noShoe = buildLaunchConfig(
      { prefill: {}, metadata: meta },
      true,
      null
    );
    expect("shoeId" in noShoe).toBe(false);
  });

  it("carries an intervals prefill through unchanged", () => {
    const prefill = {
      activityType: "intervals" as const,
      intervals: {
        reps: 5,
        workDistance: 1000,
        workPace: 270,
        restDuration: 90,
      },
    };
    const cfg = buildLaunchConfig({ prefill, metadata: meta }, true);
    expect(cfg.intervals).toEqual(prefill.intervals);
  });
});

describe("buildTileConfig", () => {
  it("no benchmark → activityType only + threaded metadata", () => {
    const cfg = buildTileConfig("easy", null, meta, true);
    expect(cfg.activityType).toBe("easy");
    expect(cfg.planMetadata).toBe(meta);
    expect(cfg.target).toEqual({ type: "none" });
  });

  it("tempo with a benchmark personalises the pace target", () => {
    const table = paceTableFromFitness({ vdot: 50, benchmark: null });
    expect(table).not.toBeNull();
    const cfg = buildTileConfig("tempo", table, meta, true);
    expect(cfg.activityType).toBe("tempo");
    expect(cfg.target.type).toBe("pace");
    expect(typeof cfg.target.value).toBe("number");
  });

  it("shoeId flows through", () => {
    expect(buildTileConfig("long", null, meta, true, "s2").shoeId).toBe("s2");
  });
});

describe("pacePatchForType / chooserPaceFor", () => {
  it("null table → activityType only, no personalisation", () => {
    expect(pacePatchForType("tempo", null)).toEqual({ activityType: "tempo" });
    expect(pacePatchForType("intervals", null)).toEqual({
      activityType: "intervals",
    });
    expect(chooserPaceFor("tempo", null, "km")).toBeNull();
  });

  it("chooserPaceFor speaks the reader's unit", () => {
    const table = paceTableFromFitness({ vdot: 50, benchmark: null });
    expect(chooserPaceFor("easy", table, "km")).toMatch(/\/km$/);
    expect(chooserPaceFor("easy", table, "mi")).toMatch(/\/mi$/);
    /* And the miles band really is the slower pair of numbers, not the
       same string with a different suffix. */
    expect(chooserPaceFor("easy", table, "mi")).not.toBe(
      chooserPaceFor("easy", table, "km")
    );
  });

  it("chooserPaceFor returns a band for pace types, null for others", () => {
    const table = paceTableFromFitness({ vdot: 50, benchmark: null });
    expect(chooserPaceFor("easy", table, "km")).not.toBeNull();
    expect(chooserPaceFor("freerun", table, "km")).toBeNull();
    expect(chooserPaceFor("guided", table, "km")).toBeNull();
  });

  it("lists run types only: the treadmill is where a run is done (Pgm8), and the guided run is gone (Trim1 call 8)", () => {
    expect(ACTIVITY_TYPES.map((t) => t.type)).toEqual([
      "freerun",
      "easy",
      "tempo",
      "intervals",
      "long",
      "race",
    ]);
  });
});

/* RUN-04 — the "Repeat <type>" decision rule. The RunFast1 lock deferred
 * last-used-type memory; this un-deferral pins the rule: offer a repeat
 * ONLY when the two most recent volume-eligible runs share the same
 * DIRECT-launch type. */
import { resolveRepeatType } from "../runConfigDefaults";

describe("resolveRepeatType", () => {
  const run = (activityType: string, over: Record<string, unknown> = {}) => ({
    activityType,
    distance: 5000,
    duration: 1800,
    ...over,
  });

  it("two most recent eligible runs share a direct type → that type", () => {
    expect(resolveRepeatType([run("easy"), run("easy"), run("tempo")])).toBe(
      "easy"
    );
  });

  it("mixed recent types → null", () => {
    expect(resolveRepeatType([run("easy"), run("tempo")])).toBeNull();
  });

  it("fewer than two eligible runs → null", () => {
    expect(resolveRepeatType([run("easy")])).toBeNull();
    expect(resolveRepeatType([])).toBeNull();
  });

  it("ineligible runs are skipped, not counted", () => {
    // Newest is invalid; the two eligible ones beneath still match.
    expect(
      resolveRepeatType([
        run("tempo", { isInvalid: true }),
        run("long"),
        run("long"),
      ])
    ).toBe("long");
    // savedAnyway and sub-threshold runs are equally ineligible.
    expect(
      resolveRepeatType([
        run("easy", { savedAnyway: true }),
        run("easy", { distance: 10 }),
        run("easy"),
      ])
    ).toBeNull(); // only ONE eligible run remains
  });

  it("a recurring STRUCTURED type (needs the modal) → null", () => {
    expect(resolveRepeatType([run("intervals"), run("intervals")])).toBeNull();
    // A treadmill run saved before Pgm8, as its type.
    expect(resolveRepeatType([run("treadmill"), run("treadmill")])).toBeNull();
  });

  it("a treadmill habit → null: a tile would start it outdoors (Pgm8)", () => {
    const onTreadmill = { place: "treadmill" };
    // Two easy runs, both on the treadmill: their type is a tile's, but
    // the tile starts an outdoor run.
    expect(
      resolveRepeatType([run("easy", onTreadmill), run("easy", onTreadmill)])
    ).toBeNull();
    // Either of the two on the treadmill is no outdoor habit either.
    expect(resolveRepeatType([run("easy", onTreadmill), run("easy")])).toBe(
      null
    );
    expect(resolveRepeatType([run("easy"), run("easy", onTreadmill)])).toBe(
      null
    );
    // Outdoors, the same two are one.
    expect(resolveRepeatType([run("easy", { place: null }), run("easy")])).toBe(
      "easy"
    );
  });

  it("missing activityType → null", () => {
    expect(
      resolveRepeatType([
        { distance: 5000, duration: 1800 },
        { distance: 5000, duration: 1800 },
      ])
    ).toBeNull();
  });
});

/* Pgm8 (E8): a hot day's swap, the run being set up as an easy run of the
   session's minutes. */
describe("heatSwapConfig", () => {
  const tempoLaunch = buildLaunchConfig(
    {
      prefill: {
        activityType: "intervals",
        intervals: {
          reps: 5,
          workDistance: 1000,
          workPace: 270,
          restDuration: 90,
        },
        segments: [
          {
            type: "hard",
            label: "1 km hard",
            instruction: "Hard",
            target: { kind: "distance", meters: 1000 },
          },
        ],
      },
      metadata: meta,
    },
    false,
    "shoe-1"
  );

  it("is an easy run of the minutes, set up as a planned easy run of that length is", () => {
    const swapped = heatSwapConfig({ ...tempoLaunch, byFeel: true }, 40);
    // F3: the easy run has its own easy pace, judged as on any day.
    expect(swapped.byFeel).toBeUndefined();
    expect(swapped.activityType).toBe("easy");
    expect(swapped.target).toEqual({ type: "time", value: 2400 });
    expect(swapped.segments).toEqual([
      {
        type: "easy",
        label: "Easy 40 min",
        instruction: "Conversational pace",
        target: { kind: "duration", seconds: 2400 },
        cue: "40 minutes easy. Slow enough to talk.",
      },
    ]);
  });

  it("drops the session's own shape and keeps how and where it is recorded", () => {
    const swapped = heatSwapConfig({ ...tempoLaunch, place: "treadmill" }, 40);
    expect(swapped).not.toHaveProperty("intervals");
    expect(swapped).not.toHaveProperty("guidedWorkout");
    expect(swapped.shoeId).toBe("shoe-1");
    expect(swapped.place).toBe("treadmill");
    expect(swapped.audioCues).toBe(false);
    expect(swapped.planMetadata).toBe(meta);
  });

  it("is a whole number of minutes, one at the least", () => {
    expect(heatSwapConfig(tempoLaunch, 37.6).target.value).toBe(38 * 60);
    expect(heatSwapConfig(tempoLaunch, 0).target.value).toBe(60);
  });
});

/* A hot day's other swap, and the extreme day's effort-only run
   (heatAdjustment.ts). */
describe("heatLongSwapConfig / withoutPaceTargets", () => {
  it("takes a long run's race-pace finish off, keeping its distance", () => {
    const long = buildLaunchConfig(
      {
        prefill: {
          activityType: "long",
          target: { type: "distance", value: 16000 },
          segments: [
            {
              type: "easy",
              label: "Easy 12 km",
              instruction: "Easy",
              target: { kind: "distance", meters: 12000 },
            },
          ],
        },
        metadata: meta,
      },
      true
    );
    const swapped = heatLongSwapConfig(long);
    expect(swapped.activityType).toBe("long");
    expect(swapped.target).toEqual({ type: "distance", value: 16000 });
    expect(swapped).not.toHaveProperty("segments");
    expect(swapped.planMetadata).toBe(meta);
  });

  it("drops every pace from a prefill and keeps its shape", () => {
    const stripped = withoutPaceTargets({
      activityType: "intervals",
      target: { type: "pace", value: 300 },
      intervals: {
        reps: 5,
        workDistance: 1000,
        workPace: 270,
        restDuration: 90,
      },
      segments: [
        {
          type: "hard",
          label: "1 km",
          instruction: "Hard",
          target: { kind: "distance", meters: 1000 },
          paceTarget: 270,
          pacePinned: true,
        },
      ],
    });
    expect(stripped.target).toEqual({ type: "none" });
    expect(stripped.intervals).toEqual({
      reps: 5,
      workDistance: 1000,
      restDuration: 90,
    });
    expect(stripped.segments).toEqual([
      {
        type: "hard",
        label: "1 km",
        instruction: "Hard",
        target: { kind: "distance", meters: 1000 },
      },
    ]);
    // A time or distance target is not a pace, and stays.
    expect(
      withoutPaceTargets({ target: { type: "time", value: 1800 } }).target
    ).toEqual({ type: "time", value: 1800 });
  });
});

/* Engine audit, 1 December 2026, H12: the run chooser merged the type
   picked into the plan's session and kept its steps, which the run screen
   plays: a time-trial day switched to Easy ran, and saved, the 5 km trial
   step, read as an all-out 5K. */
describe("configForChosenType", () => {
  const trial = computePlanMetadata({
    displayUnit: "km",
    profileRunMode: "race_prep",
    todayDayIndex: 1,
    runPlan: {
      mode: "race_prep",
      raceGoal: { distance: "10k", targetDate: "2099-06-06" },
      totalWeeks: 12,
      currentWeek: 1,
    },
    runDays: [
      {
        dayIndex: 1,
        templateId: "time_trial_5k",
        type: "intervals",
        completed: false,
      },
    ],
    urlTemplateId: null,
    urlType: null,
  }).prefill as Partial<RunConfig>;
  const planned: RunConfig = { ...DEFAULT_CONFIG, ...trial };
  const table = paceTableFromFitness({ benchmark: null, vdot: 40 });

  it("drops the plan's steps when another type is picked", () => {
    expect(planned.activityType).toBe("intervals");
    expect(planned.segments?.length).toBeGreaterThan(0);
    for (const type of ["easy", "tempo", "race", "freerun"] as const) {
      const chosen = configForChosenType(planned, type, table, trial);
      expect(chosen.activityType).toBe(type);
      expect(chosen.segments, type).toBeUndefined();
    }
  });

  it("gives the session back when its own type is picked again", () => {
    const easy = configForChosenType(planned, "easy", table, trial);
    const back = configForChosenType(easy, "intervals", table, trial);
    expect(back.segments).toEqual(trial.segments);
    expect(back.intervals).toEqual(trial.intervals);
    expect(back.target).toEqual(planned.target);
  });

  it("keeps the steps when the type picked is the one the run has", () => {
    const tempo = { ...DEFAULT_CONFIG, activityType: "tempo" as const };
    const same = configForChosenType(
      { ...tempo, segments: planned.segments },
      "tempo",
      table,
      null
    );
    expect(same.segments).toEqual(planned.segments);
  });
  it("sets a guided run up as its type and length, with none of the plan's steps", () => {
    const guide = coachedRunOf("steady-push")!;
    const chosen = configForCoachedRun(
      { ...planned, audioCues: false, shoeId: "s1" },
      guide
    );
    expect(chosen).toMatchObject({
      coachedRun: "steady-push",
      activityType: "freerun",
      target: { type: "time", value: 1500 },
      audioCues: true,
      shoeId: "s1",
    });
    expect(chosen.segments).toBeUndefined();
    expect(chosen.intervals).toBeUndefined();
    expect(withoutCoachedRun(chosen)).not.toHaveProperty("coachedRun");
    // Another type, or the plan's own back again, ends it.
    for (const type of ["easy", "intervals"] as const)
      expect(
        configForChosenType(chosen, type, table, trial)
      ).not.toHaveProperty("coachedRun");
  });
});

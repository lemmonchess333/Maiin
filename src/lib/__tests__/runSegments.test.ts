/**
 * STRUCT-SESS-01 — the canonical segment model.
 *
 * The load-bearing pin is CONSERVATION: every tempo template's segments sum
 * to exactly its estimatedDuration, and a strided easy run's segments sum to
 * its stated duration — structure REPLACES minutes, never extends the
 * session. That is what keeps the scheduler's volume math (and the RUN-EV-11
 * share pins) true after structure becomes real.
 */
import { describe, it, expect } from "vitest";
import {
  isWorkSegment,
  judgesEasyNow,
  judgesPaceNow,
  livePaceTarget,
  pinnedWorkPace,
  segmentsFromEasy,
  segmentsFromEasyWithPickUps,
  segmentsFromEasyWithStrides,
  segmentsFromGuided,
  segmentsFromIntervals,
  segmentsFromLongWithRacePaceBlocks,
  segmentsFromProgression,
  segmentsFromRunWalk,
  segmentsFromTempo,
  segmentsFromTimeTrial,
  segmentsDurationSeconds,
  segmentTargetLabel,
  speaksSplitsNow,
  stepHeadline,
  STRIDE_RECOVERY_SECONDS,
  type SessionSegment,
} from "../runSegments";
import { paceTableFromFitness, resolveSessionPaces } from "../runPaces";
import {
  RUN_TEMPLATES,
  RUN_WALK_TEMPLATE_IDS,
  STARTER_NONSTOP_TEMPLATE_IDS,
  type RunTemplate,
} from "../workoutTemplates";
import type { GuidedRunWorkout } from "../guidedRun";

describe("segmentsFromIntervals", () => {
  it("orders warmup → (work, rest)×N → cooldown, no trailing rest", () => {
    const segs = segmentsFromIntervals(
      {
        reps: 3,
        workDistance: 1000,
        restDuration: 90,
        warmupDuration: 600,
        cooldownDuration: 300,
      },
      "km"
    );
    expect(segs.map((s) => s.type)).toEqual([
      "warmup",
      "hard",
      "recovery",
      "hard",
      "recovery",
      "hard",
      "cooldown",
    ]);
    // Work reps are distance-based; rests duration-based.
    expect(segs[1].target).toEqual({ kind: "distance", meters: 1000 });
    expect(segs[2].target).toEqual({ kind: "duration", seconds: 90 });
    expect(segs[1].rep).toBe(1);
    expect(segs[1].totalReps).toBe(3);
  });

  it("carries the personalized work pace into label and paceTarget", () => {
    const segs = segmentsFromIntervals(
      {
        reps: 2,
        workDistance: 400,
        workPace: 250,
        restDuration: 60,
      },
      "km"
    );
    expect(segs[0].label).toMatch(/@ 4:10 \/km/);
    expect(segs[0].paceTarget).toBe(250);
  });
});

describe("segmentsFromTempo — the promoted prose", () => {
  it("every tempo template's segments sum EXACTLY to its estimatedDuration", () => {
    const tempos = RUN_TEMPLATES.filter((t) => t.config.tempo);
    expect(tempos.length).toBeGreaterThanOrEqual(3);
    for (const t of tempos) {
      const segs = segmentsFromTempo(t.config.tempo!, "km");
      expect(
        segmentsDurationSeconds(segs),
        `${t.id} structure must equal its stated duration`
      ).toBe(t.estimatedDuration * 60);
    }
  });

  it("tempo_40 renders the 2-block float structure the description promised", () => {
    const t = RUN_TEMPLATES.find((x) => x.id === "tempo_40")!;
    const segs = segmentsFromTempo(t.config.tempo!, "km", 270);
    expect(segs.map((s) => s.type)).toEqual([
      "warmup",
      "moderate",
      "recovery",
      "moderate",
      "cooldown",
    ]);
    expect(segs[1].label).toBe("20 min tempo @ 4:30 /km");
    expect(segs[2].label).toBe("Float");
    expect(segs[1].rep).toBe(1);
    expect(segs[3].rep).toBe(2);
  });

  it("single-block tempo carries no rep counters", () => {
    const t = RUN_TEMPLATES.find((x) => x.id === "tempo_20")!;
    const segs = segmentsFromTempo(t.config.tempo!, "km");
    const work = segs.find((s) => s.type === "moderate")!;
    expect(work.rep).toBeUndefined();
  });
});

describe("segmentsFromEasyWithStrides", () => {
  it("conserves the stated duration exactly", () => {
    for (const id of [
      "easy_30_strides",
      "easy_40_strides",
      "easy_50_strides",
    ]) {
      const t = RUN_TEMPLATES.find((x) => x.id === id)!;
      const segs = segmentsFromEasyWithStrides(
        t.estimatedDuration,
        t.config.strides!
      );
      expect(segmentsDurationSeconds(segs), id).toBe(t.estimatedDuration * 60);
    }
  });

  it("easy block first, then alternating stride/walk-back per rep", () => {
    const segs = segmentsFromEasyWithStrides(30, { reps: 4, workSeconds: 20 });
    expect(segs[0].type).toBe("easy");
    expect(segs.filter((s) => s.type === "hard")).toHaveLength(4);
    expect(segs.filter((s) => s.type === "recovery")).toHaveLength(4);
    // 30min − 4×(20+60)s strides block = 24:40 easy.
    expect(segs[0].target).toEqual({
      kind: "duration",
      seconds: 30 * 60 - 4 * (20 + STRIDE_RECOVERY_SECONDS),
    });
    expect(segs[1].instruction).toMatch(/not sprinting/i);
  });
});

describe("A2 — segmentsFromTempo at goal pace", () => {
  it("pins the pace, renames the effort, and keeps duration conservation", () => {
    const t = RUN_TEMPLATES.find((x) => x.id === "tempo_40")!;
    const segs = segmentsFromTempo(t.config.tempo!, "km", 300, {
      atGoalPace: true,
    });
    // Same shape and the same total — goal pace changes the register,
    // never the dose.
    expect(segmentsDurationSeconds(segs)).toBe(t.estimatedDuration * 60);
    const blocks = segs.filter((s) => s.type === "moderate");
    expect(blocks).toHaveLength(2);
    expect(blocks.map((b) => b.cue)).toEqual([
      "Block 1 of 2. Into goal race pace.",
      "Last block. Hold it to the end.",
    ]);
    for (const b of blocks) {
      expect(b.paceTarget).toBe(300);
      expect(b.pacePinned).toBe(true);
      // One "@", as a tempo block reads ("20 min tempo @ 5:20 /km").
      expect(b.label).toBe("20 min goal pace @ 5:00 /km");
    }
    // Warmup/cooldown stay unpinned.
    expect(segs[0].pacePinned).toBeUndefined();
  });

  it("without the flag, blocks stay tempo-registered and unpinned", () => {
    const t = RUN_TEMPLATES.find((x) => x.id === "tempo_20")!;
    const segs = segmentsFromTempo(t.config.tempo!, "km", 270);
    const work = segs.find((s) => s.type === "moderate")!;
    expect(work.pacePinned).toBeUndefined();
    expect(work.label).toContain("min tempo");
  });
});

/** A half's race-pace long run (Run24 (5)), its blocks at a goal pace: the
 *  one long run that runs race pace (Eng1 call 12). */
const halfBlocks = (goalPaceS: number) => {
  const t = RUN_TEMPLATES.find((x) => x.id === "long_16k_hmp")!;
  return segmentsFromLongWithRacePaceBlocks(
    t.config.targetDistanceKm!,
    t.config.racePaceBlocks!,
    "km",
    { goalPaceS, marathonBand: false }
  );
};

/* Run24 (4): no pace on a time trial; the run is how it is found. The
   plan's prefill drops its target, and the step said the same only while
   the runner had no benchmark: with one, the interval band was added to
   its headline (audit H7). */
describe("Run24 (4): a time trial's step carries no pace", () => {
  // A VDOT 40 runner's interval band, 4:36–4:43 /km, faster than the 4:49
  // they would race 5 km at.
  const band = resolveSessionPaces(
    "intervals",
    paceTableFromFitness({ benchmark: null, vdot: 40 })!
  ).band!;

  it.each(["time_trial_3k", "time_trial_5k"])(
    "%s: the trial reads its distance alone, band or not",
    (id) => {
      const t = RUN_TEMPLATES.find((x) => x.id === id)!;
      const [warmup, trial, cooldown] = segmentsFromTimeTrial(
        t.config.timeTrial!
      );
      const km = `${t.config.timeTrial!.distanceKm} km`;
      expect(band).toBeDefined();
      expect(stepHeadline(trial, "km", band)).toBe(`${km} time trial`);
      expect(stepHeadline(trial, "mi", band)).toBe(`${km} time trial`);
      expect(trial.paceTarget).toBeUndefined();
      expect(trial.noPace).toBe(true);
      expect(warmup.noPace).toBeUndefined();
      expect(cooldown.noPace).toBeUndefined();
    }
  );

  it("a step that carries no pace is never given the band", () => {
    const step = {
      type: "hard" as const,
      label: "5 km time trial",
      instruction: "",
      target: { kind: "distance" as const, meters: 5000 },
      effort: "5 km time trial",
      noPace: true,
    };
    expect(stepHeadline(step, "km", band)).toBe("5 km time trial");
    // The same step without it takes the band, as an interval rep does.
    expect(stepHeadline({ ...step, noPace: undefined }, "km", band)).toMatch(
      /^5 km time trial at \d:\d\d–\d:\d\d \/km$/
    );
  });
});

describe("step headings in Run21's effort words (E1)", () => {
  // The Run screen's step shell heads each step with its effort: Easy,
  // Comfortably hard, Hard, or Quick and relaxed (Run21 (1)), with its
  // place in the session where it has one. The type keys ("WARMUP",
  // "MODERATE", "COOLDOWN") were what it showed before.
  const eyebrows = (segs: { eyebrow?: string }[]) => segs.map((s) => s.eyebrow);

  it("intervals: easy around hard repeats, or quick and relaxed short ones", () => {
    const shape = {
      reps: 2,
      restDuration: 90,
      warmupDuration: 600,
      cooldownDuration: 300,
    };
    expect(
      eyebrows(segmentsFromIntervals({ ...shape, workDistance: 1000 }, "km"))
    ).toEqual([
      "EASY",
      "HARD · REP 1/2",
      "EASY · AFTER REP 1/2",
      "HARD · REP 2/2",
      "EASY",
    ]);
    expect(
      eyebrows(segmentsFromIntervals({ ...shape, workDistance: 400 }, "km"))[1]
    ).toBe("QUICK AND RELAXED · REP 1/2");
    expect(
      eyebrows(segmentsFromIntervals({ ...shape, workDuration: 180 }, "km"))[1]
    ).toBe("HARD · REP 1/2");
  });

  it("tempo: comfortably hard blocks, or race pace at a goal pace", () => {
    const one = RUN_TEMPLATES.find((x) => x.id === "tempo_20")!;
    const two = RUN_TEMPLATES.find((x) => x.id === "tempo_40")!;
    expect(eyebrows(segmentsFromTempo(one.config.tempo!, "km"))).toEqual([
      "EASY",
      "COMFORTABLY HARD",
      "EASY",
    ]);
    expect(eyebrows(segmentsFromTempo(two.config.tempo!, "km"))).toEqual([
      "EASY",
      "COMFORTABLY HARD · BLOCK 1/2",
      "EASY",
      "COMFORTABLY HARD · BLOCK 2/2",
      "EASY",
    ]);
    expect(
      eyebrows(
        segmentsFromTempo(two.config.tempo!, "km", 330, { atGoalPace: true })
      )[1]
    ).toBe("RACE PACE · BLOCK 1/2");
  });

  it("strides: quick and relaxed, with a walk back", () => {
    expect(
      eyebrows(segmentsFromEasyWithStrides(30, { reps: 2, workSeconds: 20 }))
    ).toEqual([
      "EASY",
      "QUICK AND RELAXED",
      "WALK",
      "QUICK AND RELAXED",
      "WALK",
    ]);
  });

  it("no step is headed by its type key", () => {
    const all = [
      ...segmentsFromIntervals(
        {
          reps: 3,
          workDistance: 1000,
          restDuration: 90,
          warmupDuration: 600,
          cooldownDuration: 300,
        },
        "km"
      ),
      ...RUN_TEMPLATES.filter((t) => t.config.tempo).flatMap((t) =>
        segmentsFromTempo(t.config.tempo!, "km")
      ),
      ...segmentsFromEasyWithStrides(30, { reps: 4, workSeconds: 20 }),
      ...halfBlocks(330),
    ];
    for (const seg of all) {
      expect(seg.eyebrow, seg.label).toBeTruthy();
      expect(seg.eyebrow, seg.label).not.toMatch(
        /WARMUP|MODERATE|COOLDOWN|RECOVERY/
      );
    }
  });
});

describe("segmentsFromGuided", () => {
  /* The three fixed workouts left the app in Trim1 call 8. A run saved or
     in flight from one still carries its workout, in this shape. */
  const stored: GuidedRunWorkout = {
    id: "easy-30",
    name: "Easy 30",
    description: "A gentle 30-minute run to build your endurance",
    totalMinutes: 30,
    difficulty: "easy",
    color: "#22b558",
    segments: [
      {
        type: "warmup",
        durationSeconds: 300,
        label: "Warm Up",
        instruction: "Start with a brisk walk or easy jog",
      },
      {
        type: "easy",
        durationSeconds: 1200,
        label: "Easy Run",
        instruction: "Settle into a pace you could hold a conversation at",
      },
      {
        type: "cooldown",
        durationSeconds: 300,
        label: "Cool Down",
        instruction: "Ease back to a walk",
      },
    ],
  };

  it("is an identity mapping over a stored workout's segments", () => {
    const w = stored;
    const segs = segmentsFromGuided(w);
    expect(segs).toHaveLength(w.segments.length);
    segs.forEach((s, i) => {
      expect(s.type).toBe(w.segments[i].type);
      expect(s.label).toBe(w.segments[i].label);
      expect(s.target).toEqual({
        kind: "duration",
        seconds: w.segments[i].durationSeconds,
      });
    });
  });
});

describe("cross-run cue rotation (seed)", () => {
  const shape = {
    reps: 5,
    workDistance: 1000,
    restDuration: 90,
    warmupDuration: 600,
    cooldownDuration: 300,
  };

  it("same seed → identical spoken script (reproducible runs)", () => {
    const a = segmentsFromIntervals(shape, "km", 7).map((s) => s.cue);
    const b = segmentsFromIntervals(shape, "km", 7).map((s) => s.cue);
    expect(a).toEqual(b);
  });

  it("different seeds → a different script, same structure", () => {
    // The whole point: a 5×1K on Tuesday must not open with the same
    // sentence as the 5×1K last Tuesday. Structure (labels, targets)
    // must not move — only the phrasing.
    const a = segmentsFromIntervals(shape, "km", 0);
    const b = segmentsFromIntervals(shape, "km", 1);
    expect(a.map((s) => s.label)).toEqual(b.map((s) => s.label));
    expect(a.map((s) => s.cue)).not.toEqual(b.map((s) => s.cue));
    expect(a[0].cue).not.toBe(b[0].cue); // the warm-up opener itself
  });

  it("says a 5 × 1K in full: a line where it changes the run, numbers between", () => {
    expect(segmentsFromIntervals(shape, "km").map((s) => s.cue)).toEqual([
      "Warm up easy.",
      "Rep 1 of 5. Settle in, don't over-cook it.",
      "Recover.",
      "Rep 2 of 5.",
      "Recover.",
      "Rep 3 of 5.",
      "Recover.",
      "Rep 4 of 5.",
      "Recover. One left.",
      "Last rep. Make it count.",
      "Cool down. Nice and easy.",
    ]);
  });

  it("walks a stride back each time, and says when one is left", () => {
    const said = segmentsFromEasyWithStrides(30, {
      reps: 4,
      workSeconds: 20,
    }).map((s) => s.cue);
    expect(said).toEqual([
      "Easy running. Strides at the end.",
      "Stride 1 of 4. Quick and relaxed.",
      "Walk it back.",
      "Stride 2 of 4.",
      "Walk it back.",
      "Stride 3 of 4.",
      "Walk it back. One left.",
      "Last stride. Smooth and quick.",
      "Walk it back.",
    ]);
  });
});

describe("isWorkSegment — where a session's pace is judged", () => {
  it("is a tempo block or an interval rep, never the easy parts around them", () => {
    const tempo = segmentsFromTempo(
      { warmupSec: 600, workSecs: [600, 600], floatSec: 120, cooldownSec: 300 },
      "km"
    );
    expect(tempo.map((s) => isWorkSegment(s))).toEqual([
      false, // warm-up
      true,
      false, // float
      true,
      false, // cool-down
    ]);
    const reps = segmentsFromIntervals(
      {
        reps: 2,
        workDistance: 400,
        restDuration: 60,
        warmupDuration: 300,
        cooldownDuration: 120,
      },
      "km"
    );
    expect(reps.filter((s) => isWorkSegment(s))).toHaveLength(2);
    expect(isWorkSegment(null)).toBe(false);
  });
});

/* Run20 (1): the live pace bar showed with no pace to judge against, at a
   5:00 /km it made up (and, for a session whose target was a distance, read
   the metres as a pace). It shows only for a real pace. */
describe("livePaceTarget — the pace the Run screen's bar judges against", () => {
  it("an interval session's work pace", () => {
    expect(
      livePaceTarget({
        intervals: {
          reps: 5,
          workDistance: 1000,
          restDuration: 90,
          workPace: 285,
        },
        target: { type: "none" },
      })
    ).toBe(285);
  });

  it("a pace target", () => {
    expect(livePaceTarget({ target: { type: "pace", value: 320 } })).toBe(320);
  });

  it("none with no pace: no 5:00, and never a distance or a time read as one", () => {
    expect(livePaceTarget({ target: { type: "none" } })).toBeNull();
    expect(
      livePaceTarget({
        intervals: { reps: 5, workDistance: 1000, restDuration: 90 },
        target: { type: "none" },
      })
    ).toBeNull();
    expect(
      livePaceTarget({ target: { type: "distance", value: 5000 } })
    ).toBeNull();
    expect(
      livePaceTarget({ target: { type: "time", value: 1800 } })
    ).toBeNull();
    expect(livePaceTarget({})).toBeNull();
  });
});

describe("judgesPaceNow — where the Run screen judges a pace target", () => {
  const tempo = segmentsFromTempo(
    { warmupSec: 600, workSecs: [1200], cooldownSec: 300 },
    "km",
    270
  );
  const easyWithStrides = segmentsFromEasyWithStrides(30, {
    reps: 4,
    workSeconds: 20,
  });

  it("judges a tempo in its blocks only, never its warm-up or cool-down", () => {
    expect(tempo.map((s) => judgesPaceNow("tempo", tempo, s))).toEqual([
      false,
      true,
      false,
    ]);
    // Past the cool-down's end, the session is over.
    expect(judgesPaceNow("tempo", tempo, null)).toBe(false);
  });

  it("judges an interval session in its reps only", () => {
    const reps = segmentsFromIntervals(
      {
        reps: 2,
        workDistance: 400,
        restDuration: 60,
        warmupDuration: 300,
        cooldownDuration: 120,
      },
      "km"
    );
    expect(
      reps.filter((s) => judgesPaceNow("intervals", reps, s)).map((s) => s.type)
    ).toEqual(["hard", "hard"]);
  });

  it("judges any other run's pace goal throughout, its strides included", () => {
    for (const s of easyWithStrides)
      expect(judgesPaceNow("easy", easyWithStrides, s)).toBe(true);
    expect(judgesPaceNow("long", [], null)).toBe(true);
  });

  it("judges a tempo with no structure throughout", () => {
    expect(judgesPaceNow("tempo", [], null)).toBe(true);
  });
});

describe("pinnedWorkPace — the goal pace a session prescribes", () => {
  it("is the goal pace of a goal-pace tempo or a long run's race-pace blocks", () => {
    expect(
      pinnedWorkPace(
        segmentsFromTempo(
          { warmupSec: 600, workSecs: [1200], cooldownSec: 300 },
          "km",
          330,
          { atGoalPace: true }
        )
      )
    ).toBe(330);
    expect(pinnedWorkPace(halfBlocks(330))).toBe(330);
  });

  it("is none for a threshold tempo, or a run with no segments", () => {
    expect(
      pinnedWorkPace(
        segmentsFromTempo(
          { warmupSec: 600, workSecs: [1200], cooldownSec: 300 },
          "km",
          300
        )
      )
    ).toBeNull();
    expect(pinnedWorkPace(undefined)).toBeNull();
    expect(pinnedWorkPace([])).toBeNull();
  });
});

/* Run20 (5): a new runner's first six weeks run as run-walk, building to
   continuous running (NHS Couch to 5K). */
describe("segmentsFromRunWalk", () => {
  const ladder = RUN_WALK_TEMPLATE_IDS.map((id) =>
    RUN_TEMPLATES.find((t) => t.id === id)!
  );
  // Run9's starter goal goes on from the ladder: 20, 25 and 30 minutes
  // non-stop, in the same shape.
  const nonStop = STARTER_NONSTOP_TEMPLATE_IDS.map((id) =>
    RUN_TEMPLATES.find((t) => t.id === id)!
  );
  const shape = (t: RunTemplate) => t.config.runWalk!;
  const minutes = (seconds: number[]) =>
    seconds.reduce((a, b) => a + b, 0) / 60;

  it("is a template for each of the six weeks and the starter's non-stop runs, each conserving its stated time", () => {
    expect(RUN_TEMPLATES.filter((t) => t.config.runWalk)).toEqual([
      ...ladder,
      ...nonStop,
    ]);
    for (const t of [...ladder, ...nonStop]) {
      expect(t.type, t.id).toBe("easy");
      expect(t.config.targetDurationMinutes, t.id).toBe(t.estimatedDuration);
      expect(segmentsDurationSeconds(segmentsFromRunWalk(shape(t))), t.id).toBe(
        t.estimatedDuration * 60
      );
    }
  });

  it("starts at Couch to 5K's week 1 and builds to 20 minutes non-stop", () => {
    // Week 1 as the NHS plan has it: a 5-minute walk, then 1 minute
    // running and 90 seconds walking seven times, and a last minute.
    expect(shape(ladder[0])).toMatchObject({
      warmupWalkSec: 300,
      runSecs: Array(8).fill(60),
      walkSecs: Array(7).fill(90),
    });
    // Minutes of running near Couch to 5K's own for each week.
    expect(ladder.map((t) => minutes(shape(t).runSecs))).toEqual([
      8, 9, 9, 15, 18, 20,
    ]);
    const longest = ladder.map((t) => Math.max(...shape(t).runSecs) / 60);
    expect(longest).toEqual([1, 1.5, 3, 5, 10, 20]);
    // The longest run never more than doubles from one week to the next.
    longest
      .slice(1)
      .forEach((m, i) => expect(m).toBeLessThanOrEqual(2 * longest[i]));
    for (const t of ladder) {
      expect(shape(t).walkSecs, t.id).toHaveLength(shape(t).runSecs.length - 1);
    }
  });

  it("walks to warm up, runs and walks in turn, walks to finish, with no pace", () => {
    const segs = segmentsFromRunWalk(shape(ladder[0]));
    expect(segs.map((s) => s.label)).toEqual([
      "Walk",
      ...Array(7).fill(["Run", "Walk"]).flat(),
      "Run",
      "Walk",
    ]);
    expect(segs.map((s) => s.type)).toEqual([
      "warmup",
      ...Array(7).fill(["easy", "recovery"]).flat(),
      "easy",
      "cooldown",
    ]);
    expect(segs.map((s) => s.eyebrow).slice(0, 4)).toEqual([
      "WARM-UP",
      "RUN 1/8",
      "WALK",
      "RUN 2/8",
    ]);
    expect(segs.at(-1)?.eyebrow).toBe("COOL-DOWN");
    for (const s of segs) {
      expect(s.paceTarget).toBeUndefined();
      expect(s.effort).toBeUndefined();
    }
  });

  it("says each piece of advice once, past the numbers", () => {
    // Phrase by phrase, whatever the case and punctuation. Short and
    // numbered phrases ("Walk 90 seconds") are the steps' own names.
    const phrases = (cue: string) =>
      cue
        .toLowerCase()
        .split(/[.,]/)
        .map((p) => p.trim())
        .filter((p) => p && !/\d/.test(p) && p.split(/\s+/).length >= 3);
    for (const t of ladder) {
      const said = segmentsFromRunWalk(shape(t)).flatMap((s) =>
        phrases(s.cue!)
      );
      expect(said.length, t.id).toBeGreaterThan(0);
      expect(
        said.filter((p, i) => said.indexOf(p) !== i),
        t.id
      ).toEqual([]);
    }
  });

  it("makes a single run the whole session", () => {
    const segs = segmentsFromRunWalk(shape(ladder[5]));
    expect(segs.map((s) => s.label)).toEqual(["Walk", "Run", "Walk"]);
    expect(segs[1]).toMatchObject({
      eyebrow: "RUN",
      target: { kind: "duration", seconds: 1200 },
      cue: "Run 20 minutes, no breaks. Easy enough to talk.",
    });
    expect(segs[1].rep).toBeUndefined();
  });
});

describe("segmentTargetLabel", () => {
  it("spells out a part minute rather than rounding it", () => {
    const label = (seconds: number) =>
      segmentTargetLabel({ kind: "duration", seconds });
    expect(label(45)).toBe("45 s");
    expect(label(60)).toBe("1 min");
    // A 90-second walk read "2 min", and so did an interval's 90s rest.
    expect(label(90)).toBe("90 s");
    expect(label(150)).toBe("2 min 30 s");
    expect(label(330)).toBe("5 min 30 s");
    expect(label(1200)).toBe("20 min");
    expect(segmentTargetLabel({ kind: "distance", meters: 1000 })).toBe("1K");
  });
});

/* Run24 (12), deep dive D17: the easy cue judges an easy or a long run in
   its easy running only. */
describe("judgesEasyNow — where the Run screen holds easy running to easy", () => {
  const strides = segmentsFromEasyWithStrides(30, {
    reps: 4,
    workSeconds: 20,
  });
  const raceBlocks = halfBlocks(300);

  it("judges an easy or a long run with no steps throughout", () => {
    expect(judgesEasyNow("easy", [], null)).toBe(true);
    expect(judgesEasyNow("long", [], null)).toBe(true);
  });

  it("leaves the strides and a long run's race-pace blocks alone", () => {
    expect(
      strides
        .filter((s) => judgesEasyNow("easy", strides, s))
        .map((s) => s.type)
    ).toEqual(strides.filter((s) => s.type === "easy").map((s) => s.type));
    expect(
      strides.some(
        (s) => s.type !== "easy" && judgesEasyNow("easy", strides, s)
      )
    ).toBe(false);
    expect(raceBlocks.map((s) => judgesEasyNow("long", raceBlocks, s))).toEqual(
      raceBlocks.map((s) => s.type === "easy")
    );
  });

  it("never judges a tempo, intervals or a race", () => {
    for (const type of ["tempo", "intervals", "race", undefined])
      expect(judgesEasyNow(type, [], null)).toBe(false);
  });
});

/* The owner, 23 December 2026: a kilometre with a rest jog in it was told
   "Bit slower, find your rhythm again". */
describe("speaksSplitsNow — where a kilometre is worth saying", () => {
  const heard = (type: string, segs: SessionSegment[]) =>
    segs.map((_, i) => speaksSplitsNow(type, segs, i));
  const of = (id: string) => {
    const t = RUN_TEMPLATES.find((x) => x.id === id)!;
    return { type: t.type as string, config: t.config };
  };

  it("is quiet through intervals, hills, climbs, descents and a fartlek", () => {
    for (const id of [
      "5x1k",
      "hills_8x60s",
      "climbs_4x6min",
      "downhill_6x90s",
      "fartlek_30",
    ]) {
      const { type, config } = of(id);
      const segs = segmentsFromIntervals(config.intervals!, "km", 0, config);
      expect(heard(type, segs), id).toEqual(segs.map(() => false));
      // The run home after the last step, too.
      expect(speaksSplitsNow(type, segs, segs.length), id).toBe(false);
    }
  });

  it("keeps a time trial's, though it is typed as intervals", () => {
    const { type, config } = of("time_trial_5k");
    expect(type).toBe("intervals");
    const segs = segmentsFromTimeTrial(config.timeTrial!);
    expect(heard(type, segs)).toEqual([true, true, true]);
  });

  it("keeps an easy run's until its strides or pick-ups begin", () => {
    const strides = segmentsFromEasyWithStrides(30, {
      reps: 4,
      workSeconds: 20,
    });
    expect(heard("easy", strides)).toEqual(strides.map((_, i) => i === 0));
    const pickUps = segmentsFromEasyWithPickUps(
      40,
      of("easy_40_pickups").config.pickUps!
    );
    expect(heard("easy", pickUps)).toEqual(pickUps.map((_, i) => i === 0));
  });

  it("keeps continuous running's: easy, tempo, progression, race-pace blocks", () => {
    const tempo = segmentsFromTempo(of("cruise_3x8").config.tempo!, "km");
    const progression = segmentsFromProgression(
      of("progression_40").config.progression!,
      "km"
    );
    const long = halfBlocks(300);
    const easy = segmentsFromEasy(40);
    for (const [type, segs] of [
      ["tempo", tempo],
      ["tempo", progression],
      ["long", long],
      ["easy", easy],
    ] as const)
      expect(heard(type, segs), type).toEqual(segs.map(() => true));
    expect(speaksSplitsNow("race", [], -1)).toBe(true);
  });
});

describe("Run24 (5): segmentsFromLongWithRacePaceBlocks", () => {
  const twins = RUN_TEMPLATES.filter((t) => t.config.racePaceBlocks);
  const metres = (
    segs: ReturnType<typeof segmentsFromLongWithRacePaceBlocks>
  ) =>
    segs.reduce(
      (sum, s) => sum + (s.target.kind === "distance" ? s.target.meters : 0),
      0
    );

  it("sums to the long run's distance, every segment by distance", () => {
    expect(twins.length).toBeGreaterThan(0);
    for (const t of twins) {
      const segs = segmentsFromLongWithRacePaceBlocks(
        t.config.targetDistanceKm!,
        t.config.racePaceBlocks!,
        "km"
      );
      expect(metres(segs), t.id).toBe(t.config.targetDistanceKm! * 1000);
      expect(segs.every((s) => s.target.kind === "distance")).toBe(true);
      expect(segs[0].type).toBe("easy");
      expect(segs.at(-1)!.type).toBe("easy");
      expect(segs.filter((s) => s.type === "moderate")).toHaveLength(
        t.config.racePaceBlocks!.reps
      );
    }
  });

  it("pins the goal pace on the blocks, and names a marathon band for what it is", () => {
    const goal = segmentsFromLongWithRacePaceBlocks(
      24,
      { race: "marathon", reps: 3, blockKm: 3, floatKm: 1, finishKm: 2 },
      "km",
      { goalPaceS: 341 }
    ).filter((s) => s.type === "moderate");
    for (const block of goal) {
      expect(block.paceTarget).toBe(341);
      expect(block.pacePinned).toBe(true);
      expect(block.eyebrow).toMatch(/^MARATHON PACE · BLOCK \d\/3$/);
      expect(block.label).toBe("3 km @ 5:41 /km");
    }
    expect(goal[0].cue).toMatch(/your goal pace/);
    const band = segmentsFromLongWithRacePaceBlocks(
      24,
      { race: "marathon", reps: 3, blockKm: 3, floatKm: 1, finishKm: 2 },
      "km",
      { goalPaceS: 341, marathonBand: true }
    );
    expect(band.find((s) => s.type === "moderate")!.cue).toBe(
      "Block 1 of 3. Into marathon pace."
    );
  });

  it("runs by effort, named for the race, with no pace", () => {
    const segs = segmentsFromLongWithRacePaceBlocks(
      18,
      { race: "half", reps: 2, blockKm: 3, floatKm: 1, finishKm: 2 },
      "mi"
    );
    for (const s of segs) expect(s.paceTarget).toBeUndefined();
    const block = segs.find((s) => s.type === "moderate")!;
    expect(block.eyebrow).toBe("HALF MARATHON EFFORT · BLOCK 1/2");
    expect(block.label).toBe("1.9 mi at half marathon effort");
    // Labels in miles, targets in metres.
    expect(block.target).toEqual({ kind: "distance", meters: 3000 });
  });
});

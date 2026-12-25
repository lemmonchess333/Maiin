import { describe, expect, it } from "vitest";
import { plannedRunVerdict, workPaceSeconds } from "@/lib/plannedRunVerdict";
import {
  paceTableFromFitness,
  resolveSessionPaces,
  trainingBands,
} from "@/lib/runPaces";
import { heatEasedPaceTable } from "@/lib/heatAdjustment";
import type { RunPlanMetadata } from "@/lib/runPlanMetadata";
import {
  RUN_WALK_TEMPLATE_IDS,
  backToBackId,
  timeOnFeetLongId,
} from "@/lib/workoutTemplates";

/** A 25-minute 5K. */
const FITNESS = {
  benchmark: { distanceM: 5000, timeS: 1500 },
  vdot: null,
};
const TABLE = paceTableFromFitness(FITNESS)!;

/** A run that did its planned session. */
function planned(templateId: string): RunPlanMetadata {
  return {
    planMode: "race_prep",
    planSource: "today_plan",
    plannedRunDayIndex: 2,
    plannedTemplateId: templateId,
    plannedTemplateType: null,
    actualTemplateId: templateId,
    matchedPlanExact: true,
    matchedPlanType: true,
    offPlan: false,
    planWeekIndex: 3,
    planTotalWeeks: 12,
    scheduledRunId: "run-day-1",
  };
}

const verdict = (
  planMetadata: RunPlanMetadata | null,
  avgPaceSeconds: number,
  distance = 6000,
  runFitness: typeof FITNESS | null = FITNESS
) =>
  plannedRunVerdict({
    planMetadata,
    avgPaceSeconds,
    distance,
    runFitness,
    unit: "km",
  });

describe("plannedRunVerdict", () => {
  const easy = resolveSessionPaces("easy", TABLE).band!;
  const tempo = resolveSessionPaces("tempo", TABLE);
  const tempoTarget = tempo.targetPace ?? tempo.workPace!;

  it("calls an easy run inside its window on target, and says nothing", () => {
    const v = verdict(planned("easy_30"), (easy[0] + easy[1]) / 2);
    expect(v?.tone).toBe("on");
    expect(v?.speaks).toBe(false);
  });

  it("tells an easy run well under its window that easy running works best slower", () => {
    const v = verdict(planned("easy_30"), easy[0] - 30);
    expect(v?.tone).toBe("easy-too-fast");
    expect(v?.speaks).toBe(true);
  });

  it("judges no long run or back-to-back held by effort (Run26 (2))", () => {
    // Sized in time on feet on ground like the race's, where the hills
    // set the pace: well under easy or well over, no verdict.
    for (const id of [timeOnFeetLongId(180), backToBackId(90)])
      for (const pace of [easy[0] - 60, easy[1] + 120])
        expect(verdict(planned(id), pace, 20000), id).toBeNull();
    // Anchor: the same paces on a long run sized in km are judged.
    expect(verdict(planned("long_16k"), easy[0] - 60, 16000)).not.toBeNull();
  });

  it("never calls running too fast where the easy window could only be walked (F2)", () => {
    const from5k = (minutes: number, paceS: number, id = "easy_30") =>
      verdict(planned(id), paceS, 6000, {
        benchmark: { distanceM: 5000, timeS: minutes * 60 },
        vdot: null,
      });
    // 9:00 /km, their own running speed.
    expect(from5k(43, 540)).toBeNull();
    expect(from5k(45, 540)).toBeNull();
    expect(from5k(45, 540, "long_10k")).toBeNull();
    // Right for a faster runner: a 35:00 5K out at 7:30 /km, and one of
    // 34:00, who is offered walk breaks and keeps the verdict.
    expect(from5k(35, 450)?.tone).toBe("easy-too-fast");
    expect(from5k(34, 450)?.tone).toBe("easy-too-fast");
  });

  it("calls a tempo well over its pace slow, and says so", () => {
    const v = verdict(planned("tempo_20"), tempoTarget + 30);
    expect(v?.tone).toBe("slow");
    expect(v?.speaks).toBe(true);
  });

  it("judges no run on the treadmill: it is the planned run (Pgm8), but its pace was typed in", () => {
    // A tempo's average there carries its warm-up and cool-down, with no
    // record of its blocks: judged, it reads slow and feeds A6's nudge.
    const onTreadmill = (templateId: string, pace: number) =>
      plannedRunVerdict({
        planMetadata: planned(templateId),
        place: "treadmill",
        avgPaceSeconds: pace,
        distance: 6000,
        runFitness: FITNESS,
        unit: "km",
      });
    expect(onTreadmill("tempo_20", tempoTarget + 30)).toBeNull();
    expect(onTreadmill("easy_30", easy[0] - 30)).toBeNull();
    // The same runs outdoors are judged.
    expect(verdict(planned("tempo_20"), tempoTarget + 30)?.tone).toBe("slow");
    expect(verdict(planned("easy_30"), easy[0] - 30)?.tone).toBe(
      "easy-too-fast"
    );
  });

  it("Run21 (6): keeps quiet about an easy run slower than its window", () => {
    const v = verdict(planned("easy_30"), easy[1] + 60);
    expect(v?.tone).toBe("slow");
    expect(v?.speaks).toBe(false);
  });

  it("judges only a run that did its planned session", () => {
    const pace = (easy[0] + easy[1]) / 2;
    expect(
      verdict({ ...planned("easy_30"), matchedPlanExact: false }, pace)
    ).toBeNull();
    expect(verdict({ ...planned("easy_30"), offPlan: true }, pace)).toBeNull();
    expect(verdict(null, pace)).toBeNull();
  });

  it("leaves intervals unjudged: their average mixes work and rest", () => {
    expect(verdict(planned("4x1k"), 300)).toBeNull();
  });

  it("leaves a run-walk session unjudged: its average mixes runs and walks", () => {
    // Run20 (5). Its template is an easy run, so it would otherwise be
    // read against the easy window and called slow for its walks.
    for (const id of RUN_WALK_TEMPLATE_IDS)
      expect(verdict(planned(id), easy[1] + 120), id).toBeNull();
  });

  it("says nothing without a pace to judge against or a run to judge", () => {
    const pace = (easy[0] + easy[1]) / 2;
    expect(verdict(planned("easy_30"), pace, 6000, null)).toBeNull();
    expect(verdict(planned("easy_30"), pace, 400)).toBeNull();
    expect(verdict(planned("easy_30"), 0)).toBeNull();
  });
});

/* Phase 5a: a tempo is judged by its blocks. The whole run's average
   carries the warm-up and cool-down, so a tempo held at its pace read
   slow, and the slow tones fed the "Take this week easier?" nudge. */
describe("plannedRunVerdict — a tempo judged by its work", () => {
  const tempo = resolveSessionPaces("tempo", TABLE);
  const tempoTarget = tempo.targetPace ?? tempo.workPace!;
  const easy = resolveSessionPaces("easy", TABLE).band!;
  const judge = (
    templateId: string,
    avgPaceSeconds: number,
    work: number | null
  ) =>
    plannedRunVerdict({
      planMetadata: planned(templateId),
      avgPaceSeconds,
      workPaceSeconds: work,
      distance: 7000,
      runFitness: FITNESS,
      unit: "km",
    });

  it("calls a tempo held at its pace on target, however slow the whole run", () => {
    // The warm-up and cool-down make the whole run 40 s a km slower.
    expect(judge("tempo_20", tempoTarget + 40, null)?.tone).toBe("slow");
    expect(judge("tempo_20", tempoTarget + 40, tempoTarget)?.tone).toBe("on");
  });

  it("still calls a tempo slow when the blocks were slow", () => {
    expect(judge("tempo_20", tempoTarget + 60, tempoTarget + 30)?.tone).toBe(
      "slow"
    );
  });

  it("judges an easy run by the whole run, whatever its strides ran", () => {
    const mid = (easy[0] + easy[1]) / 2;
    expect(judge("easy_30", mid, easy[0] - 90)?.tone).toBe("on");
  });
});

/* A goal-pace tempo (race build and taper) runs its blocks at the goal
   race pace, which for a marathoner sits well past the threshold window:
   this 25-minute 5K runner's marathon pace is 20-odd s a km slower. */
describe("plannedRunVerdict — a goal-pace tempo judged against its goal", () => {
  const goalPace = TABLE.race.marathon;
  const judge = (work: number, pinned: number | null) =>
    plannedRunVerdict({
      planMetadata: planned("tempo_30"),
      avgPaceSeconds: work + 30,
      workPaceSeconds: work,
      pinnedPaceSeconds: pinned,
      distance: 8000,
      runFitness: FITNESS,
      unit: "km",
    });

  it("calls a goal-pace tempo held at the goal pace on target", () => {
    expect(goalPace - TABLE.threshold[1]).toBeGreaterThan(10);
    // Against the threshold window, as before, it read slow.
    expect(judge(goalPace, null)?.tone).toBe("slow");
    expect(judge(goalPace, goalPace)?.tone).toBe("on");
  });

  it("still calls it slow or fast off the goal pace", () => {
    expect(judge(goalPace + 20, goalPace)?.tone).toBe("slow");
    expect(judge(goalPace - 20, goalPace)?.tone).toBe("fast");
  });

  it("leaves every other session to its own target", () => {
    const easy = resolveSessionPaces("easy", TABLE).band!;
    const mid = (easy[0] + easy[1]) / 2;
    expect(
      plannedRunVerdict({
        planMetadata: planned("easy_30"),
        avgPaceSeconds: mid,
        pinnedPaceSeconds: mid - 60,
        distance: 5000,
        runFitness: FITNESS,
        unit: "km",
      })?.tone
    ).toBe("on");
  });
});

/* RUN-EV-08 and Run20 (1): a benchmark the app derived and the runner has
   not accepted sets no paces, so the plan gave its sessions their effort
   words. The verdict judges a run against what the plan prescribed, so it
   says nothing of such a run, as it says nothing with no benchmark. The
   simulator's new marathoner: the app derives VDOT 32.4 from their time
   trial, the runner is 30.9, and their tempos, held at their own tempo
   pace, read slow against the derived one. */
describe("plannedRunVerdict — a benchmark the runner never accepted", () => {
  const derived = { benchmark: null, vdot: 32.4 };
  const pending = { ...derived, pendingConfirmation: true };
  const accepted = { ...derived, pendingConfirmation: false };
  const own = trainingBands(30.9);
  const ownTempo = (own.threshold[0] + own.threshold[1]) / 2;
  const ownEasy = (own.easy[0] + own.easy[1]) / 2;
  const judge = (
    runFitness: typeof pending | typeof accepted,
    templateId: string,
    pace: number
  ) => {
    // A tempo's whole run carries its warm-up and cool-down.
    const tempo = templateId.startsWith("tempo");
    return plannedRunVerdict({
      planMetadata: planned(templateId),
      avgPaceSeconds: tempo ? pace + 30 : pace,
      workPaceSeconds: tempo ? pace : null,
      distance: 8000,
      runFitness,
      unit: "km",
    });
  };

  it("never calls a tempo slow against it", () => {
    expect(judge(pending, "tempo_20", ownTempo)).toBeNull();
    expect(judge(pending, "tempo_20", ownTempo + 60)).toBeNull();
  });

  it("judges no other session against it either", () => {
    expect(judge(pending, "easy_30", ownEasy)).toBeNull();
    expect(judge(pending, "easy_30", ownEasy - 90)).toBeNull();
  });

  it("judges against it once the runner accepts it", () => {
    // Anchor: the same tempo against the accepted benchmark is slow, so
    // the cases above are judged by the gate, not by the pace.
    expect(judge(accepted, "tempo_20", ownTempo)?.tone).toBe("slow");
    // A derived benchmark from before the flag is confirmed by default.
    expect(judge(derived as typeof accepted, "tempo_20", ownTempo)?.tone).toBe(
      "slow"
    );
  });
});

describe("workPaceSeconds", () => {
  it("is the work's pace a km", () => {
    expect(workPaceSeconds({ seconds: 1200, meters: 4000 })).toBe(300);
  });

  it("is none for too little work to judge, or none recorded", () => {
    expect(workPaceSeconds({ seconds: 59, meters: 1000 })).toBeNull();
    expect(workPaceSeconds({ seconds: 300, meters: 399 })).toBeNull();
    expect(workPaceSeconds(null)).toBeNull();
    expect(workPaceSeconds(undefined)).toBeNull();
  });
});

describe("plannedRunVerdict on a hot day (heatAdjustment.ts)", () => {
  const easy = resolveSessionPaces("easy", TABLE).band!;
  const tempo = resolveSessionPaces("tempo", TABLE);
  const tempoTarget = tempo.targetPace ?? tempo.workPace!;
  const hot = (
    templateId: string,
    avgPaceSeconds: number,
    extra: Partial<Parameters<typeof plannedRunVerdict>[0]> = {}
  ) =>
    plannedRunVerdict({
      planMetadata: planned(templateId),
      avgPaceSeconds,
      distance: 6000,
      runFitness: FITNESS,
      unit: "km",
      hotDay: true,
      ...extra,
    });

  it("never calls a tempo slower than its pace slow: slower is expected", () => {
    // The same run on a cooler day is "slow", and two of those in a
    // fortnight offer "Take this week easier?" (A6).
    expect(verdict(planned("tempo_20"), tempoTarget + 30)?.tone).toBe("slow");
    const v = hot("tempo_20", tempoTarget + 30);
    expect(v?.tone).toBe("heat");
    expect(v?.line).toMatch(
      /^Slower in the heat today: \d+:\d{2} \/km\. That’s expected, and it still counts\.$/
    );
    // It speaks where the cooler day's judgement would have.
    expect(v?.speaks).toBe(true);
  });

  it("keeps an easy run slower than its window quiet, as on any day", () => {
    const v = hot("easy_30", easy[1] + 40);
    expect(v?.tone).toBe("heat");
    expect(v?.speaks).toBe(false);
  });

  it("still names running quick in the heat, and an on-target run stays quiet", () => {
    expect(hot("easy_30", easy[0] - 30)?.tone).toBe("easy-too-fast");
    expect(hot("tempo_20", tempoTarget - 30)?.tone).toBe("fast");
    const on = hot("tempo_20", tempoTarget);
    expect(on?.tone).toBe("on");
    expect(on?.speaks).toBe(false);
  });

  it("judges a run adjusted for heat against the eased paces it was set", () => {
    const adjustment = { from: 0.04, to: 0.06 };
    const eased = heatEasedPaceTable(TABLE, adjustment)!;
    const easedTempo = resolveSessionPaces("tempo", eased);
    // At the eased pace: on target, where the plain pace would call it slow.
    const atEased = easedTempo.targetPace!;
    expect(
      verdict(planned("tempo_20"), atEased)?.tone,
      "unadjusted, this is past the plain window"
    ).toBe("slow");
    expect(hot("tempo_20", atEased, { heatAdjustment: adjustment })?.tone).toBe(
      "on"
    );
    // An easy run at the plain window's fast edge is now quicker than the
    // eased easy window.
    expect(
      hot("easy_30", easy[0] - 5, { heatAdjustment: adjustment })?.tone
    ).toBe("easy-too-fast");
  });

  it("does not judge the pace of a run adjusted to effort only", () => {
    const v = hot("tempo_20", tempoTarget + 60, {
      heatAdjustment: { from: 0.08, to: 0.1, effortOnly: true },
    });
    expect(v).toEqual({
      tone: "heat",
      line: "Run by feel in the heat, so its pace isn’t judged.",
      speaks: false,
    });
  });

  it("judges only what it judged before: no plan, a treadmill or intervals stay unjudged", () => {
    expect(
      hot("tempo_20", tempoTarget + 30, { planMetadata: null })
    ).toBeNull();
    expect(
      hot("tempo_20", tempoTarget + 30, { place: "treadmill" })
    ).toBeNull();
    expect(hot("5x1k", 300)).toBeNull();
  });

  it("judges the pace as before on a day that was not hot", () => {
    expect(hot("tempo_20", tempoTarget + 30, { hotDay: false })?.tone).toBe(
      "slow"
    );
  });
});

describe("plannedRunVerdict over hills (F3)", () => {
  const easy = resolveSessionPaces("easy", TABLE).band!;
  const tempo = resolveSessionPaces("tempo", TABLE);
  const tempoTarget = tempo.targetPace ?? tempo.workPace!;
  const over = (
    templateId: string,
    avgPaceSeconds: number,
    extra: Partial<Parameters<typeof plannedRunVerdict>[0]>
  ) =>
    plannedRunVerdict({
      planMetadata: planned(templateId),
      avgPaceSeconds,
      distance: 6000,
      runFitness: FITNESS,
      unit: "km",
      ...extra,
    });

  it("says a slow tempo that climbs 32 m a km is expected to be slower", () => {
    expect(over("tempo_20", tempoTarget + 30, { workClimbPerKm: 32 })).toEqual({
      tone: "hills",
      line: "Hilly route. Slower is expected at the same effort.",
      speaks: true,
    });
  });

  it("judges one that climbs 10 m a km, or whose climb is not known, as before", () => {
    const flat = verdict(planned("tempo_20"), tempoTarget + 30);
    expect(flat?.tone).toBe("slow");
    for (const workClimbPerKm of [10, 29, null])
      expect(over("tempo_20", tempoTarget + 30, { workClimbPerKm })).toEqual(
        flat
      );
  });

  it("asks 40 m a km of a runner with a VDOT of 50 or more", () => {
    const quick = { benchmark: { distanceM: 5000, timeS: 1140 }, vdot: null };
    const table = paceTableFromFitness(quick)!;
    expect(table.vdot).toBeGreaterThanOrEqual(50);
    const slow = resolveSessionPaces("tempo", table).targetPace! + 30;
    const at = (workClimbPerKm: number) =>
      over("tempo_20", slow, { runFitness: quick, workClimbPerKm })?.tone;
    expect([at(35), at(40)]).toEqual(["slow", "hills"]);
  });

  it("never makes a run too fast, or one on target anything else", () => {
    expect(over("tempo_20", tempoTarget, { workClimbPerKm: 60 })?.tone).toBe(
      "on"
    );
    expect(
      over("tempo_20", tempoTarget - 30, { workClimbPerKm: 60 })?.tone
    ).toBe("fast");
  });

  it("never calls a run too fast that came down more than it climbed", () => {
    for (const [id, pace] of [
      ["tempo_20", tempoTarget - 30],
      ["easy_30", easy[0] - 30],
    ] as const) {
      const v = over(id, pace, { workDropPerKm: 25 });
      expect(v?.tone, id).toBe("hills");
      expect(v?.speaks, id).toBe(false);
      expect(over(id, pace, { workDropPerKm: 5 })?.tone, id).not.toBe("hills");
    }
  });

  it("says the heat's line where both slowed it", () => {
    expect(
      over("tempo_20", tempoTarget + 30, { workClimbPerKm: 40, hotDay: true })
        ?.tone
    ).toBe("heat");
  });

  it("does not judge the first hard session back, which had no pace", () => {
    for (const pace of [tempoTarget - 40, tempoTarget + 40])
      expect(over("tempo_20", pace, { byFeel: true })).toBeNull();
  });
});

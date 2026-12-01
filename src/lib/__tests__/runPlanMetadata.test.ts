/**
 * Unit tests for the pure plan-metadata helpers. Pins every prefill
 * decision branch + the start-time finalisation rule against the
 * Phase B1 brief's 15 manual scenarios.
 *
 * No React, no Firestore, no `Date.now()` in production paths beyond
 * what the helper itself reads — tests pass `todayDayIndex` and
 * `runPlan.raceGoal.targetDate` explicitly so the day-of-week and
 * elapsed-plan checks are deterministic.
 */
import { describe, it, expect } from "vitest";
import { paceTableFromFitness } from "../runPaces";
import { raceTargetVerdict } from "../raceGoalPlanner";
import {
  computePlanMetadata,
  finalisePlanMetadata,
  freeformPlanMetadata,
  getAdherenceLabel,
  type RunPlanMetadata,
} from "../runPlanMetadata";
import {
  racePaceWorkFor,
  raceTargetFromProfile,
  type RaceTargetProfile,
} from "../racePace";
import { RUN_TEMPLATES } from "../workoutTemplates";
import { heatEasedPaceTable, heatEasedRaceTarget } from "../heatAdjustment";
import { isWorkSegment, pinnedWorkPace } from "../runSegments";
import type { ScheduledRunDay, RunPlan } from "@/features/program/runScheduler";

// Pin a "today" so the tests don't drift across the calendar.
const MONDAY = 1;
const TUESDAY = 2;
const WEDNESDAY = 3;

function farFutureDate(daysAhead = 90): string {
  const d = new Date();
  d.setDate(d.getDate() + daysAhead);
  return d.toISOString();
}

function farPastDate(daysAgo = 30): string {
  const d = new Date();
  d.setDate(d.getDate() - daysAgo);
  return d.toISOString();
}

const racePlan: RunPlan = {
  mode: "race_prep",
  raceGoal: { distance: "10k", targetDate: farFutureDate(60) },
  totalWeeks: 8,
  currentWeek: 2,
};

/** A plan with run days and no race: the starter goal's. */
const starterPlan: RunPlan = {
  mode: "starter",
  stage: 1,
  stageWeekKey: "2026-09-07",
};

function makeRunDay(
  dayIndex: number,
  templateId: string,
  type: string,
  completed = false,
  userOverride?: string
): ScheduledRunDay {
  return {
    dayIndex,
    templateId,
    type,
    completed,
    ...(userOverride ? { userOverride } : {}),
  };
}

describe("freeformPlanMetadata", () => {
  it("returns sane defaults for every planMode", () => {
    for (const mode of ["freeform", "starter", "race_prep"] as const) {
      const m = freeformPlanMetadata(mode);
      expect(m.planMode).toBe(mode);
      expect(m.planSource).toBe("manual");
      expect(m.plannedRunDayIndex).toBeNull();
      expect(m.plannedTemplateId).toBeNull();
      expect(m.plannedTemplateType).toBeNull();
      expect(m.actualTemplateId).toBeNull();
      expect(m.matchedPlanExact).toBeNull();
      expect(m.matchedPlanType).toBeNull();
      expect(m.offPlan).toBe(false);
      expect(m.planWeekIndex).toBeNull();
      expect(m.planTotalWeeks).toBeNull();
    }
  });
});

describe("computePlanMetadata — programme today_plan", () => {
  it.each(["planned", "completed_exact"] as const)(
    "does not treat the preserved prior Sunday (%s) as today",
    (status) => {
      const day: ScheduledRunDay = {
        ...makeRunDay(0, "easy_30", "easy", status === "completed_exact"),
        id: "runday_2026-09-06_0_easy_30",
        date: "2026-09-06",
        weekKey: "2026-09-07",
        status,
      };
      const inputs = {
        displayUnit: "km" as const,
        profileRunMode: "starter" as const,
        todayDayIndex: 0,
        todayDate: "2026-09-13",
        runPlan: starterPlan,
        runDays: [day],
        urlTemplateId: null,
        urlType: null,
      };
      const result = computePlanMetadata(inputs);
      expect(result.metadata.planSource).toBe("rest_day");
      expect(result.metadata.scheduledRunId).toBeNull();

      // An explicit saved link still identifies that exact run, even
      // though the automatic today path must not select it.
      const pinned = computePlanMetadata({
        ...inputs,
        urlScheduledRunId: day.id,
      });
      expect(pinned.metadata.scheduledRunId).toBe(day.id);
    }
  );

  // Scenario 4: a planned day with an incomplete planned run → strip
  // shows the plan, prefill applies.
  it("race-prep scheduled day prefills from the planned template", () => {
    // Mon: long_10k.
    const days = [makeRunDay(MONDAY, "long_10k", "long")];
    const { metadata, prefill } = computePlanMetadata({
      displayUnit: "km",
      profileRunMode: "race_prep",
      todayDayIndex: MONDAY,
      runPlan: racePlan,
      runDays: days,
      urlTemplateId: null,
      urlType: null,
    });
    expect(metadata.planMode).toBe("race_prep");
    expect(metadata.planSource).toBe("today_plan");
    expect(metadata.plannedRunDayIndex).toBe(MONDAY);
    expect(metadata.plannedTemplateId).toBe("long_10k");
    expect(metadata.plannedTemplateType).toBe("long");
    expect(metadata.actualTemplateId).toBe("long_10k");
    expect(metadata.matchedPlanExact).toBe(true);
    expect(metadata.matchedPlanType).toBe(true);
    expect(metadata.offPlan).toBe(false);
    expect(metadata.planWeekIndex).toBe(2);
    expect(metadata.planTotalWeeks).toBe(8);
    expect(prefill.activityType).toBe("long");
    // PR-0a: distance prefill is metres (10km → 10000), not km.
    // The RUN_TEMPLATES author in km but the RunConfig contract
    // requires m — templateToPrefill bridges.
    expect(prefill.target).toEqual({ type: "distance", value: 10000 });
  });

  it("STRUCT-SESS-01: tempo and strides prefills carry canonical segments", () => {
    // Tempo: the promoted structure rides the prefill, with the resolved
    // target pace on the work blocks.
    const tempoDay = [makeRunDay(MONDAY, "tempo_20", "tempo")];
    const tempo = computePlanMetadata({
      displayUnit: "km",
      profileRunMode: "race_prep",
      todayDayIndex: MONDAY,
      runPlan: racePlan,
      runDays: tempoDay,
      urlTemplateId: null,
      urlType: null,
    });
    const tempoSegs = tempo.prefill.segments!;
    expect(tempoSegs.map((seg) => seg.type)).toEqual([
      "warmup",
      "moderate",
      "cooldown",
    ]);
    expect(tempoSegs[1].paceTarget).toBe(tempo.prefill.target?.value);

    // Strides: the easy variant decomposes into easy + stride/walk pairs.
    const strideDay = [makeRunDay(MONDAY, "easy_40_strides", "easy")];
    const strides = computePlanMetadata({
      displayUnit: "km",
      profileRunMode: "race_prep",
      todayDayIndex: MONDAY,
      runPlan: racePlan,
      runDays: strideDay,
      urlTemplateId: null,
      urlType: null,
    });
    const strideSegs = strides.prefill.segments!;
    expect(strideSegs[0].type).toBe("easy");
    expect(strideSegs.filter((seg) => seg.type === "hard")).toHaveLength(4);
  });

  /* RUN-EV-09's dose loss: a plain easy run, and the medium-long run that is
     an easy run too, reached the run screen with no time at all, so the
     runner had no countdown and no "that's it" (running-engine-audit §2.3).
     A run with no distance is set for its own length, as the timed easy
     runs already were. */
  it.each([
    ["easy_30", 30, "Easy 30 min"],
    ["easy_60", 60, "Easy 60 min"],
    ["easy_75", 75, "Easy 75 min"],
    ["easy_90", 90, "Easy 90 min"],
  ])(
    "a plain %s reaches the run screen timed by its length",
    (templateId, minutes, label) => {
      const { prefill } = computePlanMetadata({
        displayUnit: "km",
        profileRunMode: "race_prep",
        todayDayIndex: MONDAY,
        runPlan: racePlan,
        runDays: [makeRunDay(MONDAY, templateId, "easy")],
        urlTemplateId: null,
        urlType: null,
      });
      expect(prefill.target).toEqual({ type: "time", value: minutes * 60 });
      expect(prefill.segments).toHaveLength(1);
      expect(prefill.segments![0]).toMatchObject({
        type: "easy",
        label,
        target: { kind: "duration", seconds: minutes * 60 },
      });
    }
  );

  it("a timed easy run with a benchmark is still timed, with no pace to chase", () => {
    const paceTable = paceTableFromFitness({
      benchmark: { distanceM: 5000, timeS: 25 * 60 },
      vdot: null,
    });
    expect(paceTable).not.toBeNull();
    const { prefill } = computePlanMetadata({
      displayUnit: "km",
      profileRunMode: "race_prep",
      todayDayIndex: MONDAY,
      runPlan: racePlan,
      runDays: [makeRunDay(MONDAY, "easy_40", "easy")],
      urlTemplateId: null,
      urlType: null,
      paceTable,
    });
    expect(prefill.target).toEqual({ type: "time", value: 40 * 60 });
    expect(prefill.segments![0].paceTarget).toBeUndefined();
  });

  it("strides and long runs keep their own targets", () => {
    const strides = computePlanMetadata({
      displayUnit: "km",
      profileRunMode: "race_prep",
      todayDayIndex: MONDAY,
      runPlan: racePlan,
      runDays: [makeRunDay(MONDAY, "easy_30_strides", "easy")],
      urlTemplateId: null,
      urlType: null,
    });
    // The strides session's segments carry its 30 minutes between them.
    expect(strides.prefill.target).toBeUndefined();
    expect(strides.prefill.segments!.length).toBeGreaterThan(1);

    const long = computePlanMetadata({
      displayUnit: "km",
      profileRunMode: "race_prep",
      todayDayIndex: MONDAY,
      runPlan: racePlan,
      runDays: [makeRunDay(MONDAY, "long_12k", "long")],
      urlTemplateId: null,
      urlType: null,
    });
    expect(long.prefill.target).toEqual({ type: "distance", value: 12000 });
  });

  it("a starter plan's user gets prefill from the planned day", () => {
    const days = [makeRunDay(TUESDAY, "tempo_20", "tempo")];
    const { metadata, prefill } = computePlanMetadata({
      displayUnit: "km",
      profileRunMode: "starter",
      todayDayIndex: TUESDAY,
      runPlan: starterPlan,
      runDays: days,
      urlTemplateId: null,
      urlType: null,
    });
    expect(metadata.planMode).toBe("starter");
    expect(metadata.planSource).toBe("today_plan");
    expect(metadata.plannedTemplateId).toBe("tempo_20");
    expect(prefill.activityType).toBe("tempo");
    // No benchmark: the tempo carries its effort, not a pace (Run20).
    expect(prefill.target).toBeUndefined();
  });

  it("userOverride wins over the scheduled templateId", () => {
    const days = [makeRunDay(MONDAY, "long_10k", "long", false, "tempo_20")];
    const { metadata, prefill } = computePlanMetadata({
      displayUnit: "km",
      profileRunMode: "race_prep",
      todayDayIndex: MONDAY,
      runPlan: racePlan,
      runDays: days,
      urlTemplateId: null,
      urlType: null,
    });
    expect(metadata.plannedTemplateId).toBe("tempo_20");
    expect(metadata.plannedTemplateType).toBe("tempo");
    expect(prefill.activityType).toBe("tempo");
  });
});

describe("computePlanMetadata — programme rest_day", () => {
  // Scenario 3: race-prep user on a rest day → rest-day strip, no
  // prefill, offPlan = true.
  it("returns rest_day metadata when today has no matching runDay", () => {
    const days = [makeRunDay(MONDAY, "long_10k", "long")];
    const { metadata, prefill } = computePlanMetadata({
      displayUnit: "km",
      profileRunMode: "race_prep",
      todayDayIndex: WEDNESDAY, // not Monday
      runPlan: racePlan,
      runDays: days,
      urlTemplateId: null,
      urlType: null,
    });
    expect(metadata.planSource).toBe("rest_day");
    expect(metadata.plannedRunDayIndex).toBeNull();
    expect(metadata.plannedTemplateId).toBeNull();
    expect(metadata.offPlan).toBe(true);
    expect(metadata.matchedPlanExact).toBeNull();
    expect(metadata.matchedPlanType).toBeNull();
    expect(prefill).toEqual({});
  });
});

describe("computePlanMetadata — programme completed_day", () => {
  // Scenario 15: extra run on a day already marked complete.
  it("returns completed_day metadata when today's planned run is done", () => {
    const days = [makeRunDay(MONDAY, "long_10k", "long", /*completed*/ true)];
    const { metadata, prefill } = computePlanMetadata({
      displayUnit: "km",
      profileRunMode: "race_prep",
      todayDayIndex: MONDAY,
      runPlan: racePlan,
      runDays: days,
      urlTemplateId: null,
      urlType: null,
    });
    expect(metadata.planSource).toBe("completed_day");
    expect(metadata.plannedRunDayIndex).toBe(MONDAY);
    expect(metadata.plannedTemplateId).toBeNull();
    expect(metadata.offPlan).toBe(true);
    expect(metadata.matchedPlanExact).toBeNull();
    expect(prefill).toEqual({});
  });
});

describe("computePlanMetadata — URL ?template= override", () => {
  // Scenario 2: race-prep user opens /run?template=easy_30, URL wins.
  it("URL template wins absolutely over programme prefill", () => {
    const days = [makeRunDay(MONDAY, "long_10k", "long")];
    const { metadata, prefill } = computePlanMetadata({
      displayUnit: "km",
      profileRunMode: "race_prep",
      todayDayIndex: MONDAY,
      runPlan: racePlan,
      runDays: days,
      urlTemplateId: "easy_30",
      urlType: null,
    });
    expect(metadata.planSource).toBe("url_template");
    expect(metadata.plannedRunDayIndex).toBe(MONDAY); // plan still applies
    expect(metadata.plannedTemplateId).toBe("long_10k");
    expect(metadata.plannedTemplateType).toBe("long");
    expect(metadata.actualTemplateId).toBe("easy_30");
    expect(metadata.matchedPlanExact).toBe(false);
    expect(metadata.matchedPlanType).toBe(false);
    expect(metadata.offPlan).toBe(true);
    expect(prefill.activityType).toBe("easy");
  });

  it("URL template with no planned day today → plannedTemplateId stays null", () => {
    const days = [makeRunDay(TUESDAY, "tempo_20", "tempo")];
    const { metadata } = computePlanMetadata({
      displayUnit: "km",
      profileRunMode: "race_prep",
      todayDayIndex: WEDNESDAY,
      runPlan: racePlan,
      runDays: days,
      urlTemplateId: "easy_30",
      urlType: null,
    });
    expect(metadata.planSource).toBe("url_template");
    expect(metadata.actualTemplateId).toBe("easy_30");
    expect(metadata.plannedRunDayIndex).toBeNull();
    expect(metadata.plannedTemplateId).toBeNull();
    expect(metadata.matchedPlanExact).toBeNull();
  });

  // Scenario 13: ?template=foo&type=bar — template wins.
  it("?template= beats ?type= when both are present", () => {
    const { metadata, prefill } = computePlanMetadata({
      displayUnit: "km",
      profileRunMode: "freeform",
      todayDayIndex: MONDAY,
      runPlan: undefined,
      runDays: undefined,
      urlTemplateId: "5x1k",
      urlType: "tempo",
    });
    expect(metadata.planSource).toBe("url_template");
    expect(metadata.actualTemplateId).toBe("5x1k");
    expect(prefill.activityType).toBe("intervals");
  });

  it("missing URL template ID falls through to freeform (no fake fallback)", () => {
    const { metadata, prefill } = computePlanMetadata({
      displayUnit: "km",
      profileRunMode: "freeform",
      todayDayIndex: MONDAY,
      runPlan: undefined,
      runDays: undefined,
      urlTemplateId: "does_not_exist",
      urlType: null,
    });
    // The helper returns freeform metadata; the call site
    // (Run.tsx) is responsible for logging the missing ID.
    expect(metadata.planSource).toBe("manual");
    expect(metadata.actualTemplateId).toBeNull();
    expect(prefill).toEqual({});
  });
});

describe("computePlanMetadata — URL ?type= override", () => {
  it("?type= overrides programme but actualTemplateId stays null", () => {
    const days = [makeRunDay(MONDAY, "long_10k", "long")];
    const { metadata, prefill } = computePlanMetadata({
      displayUnit: "km",
      profileRunMode: "race_prep",
      todayDayIndex: MONDAY,
      runPlan: racePlan,
      runDays: days,
      urlTemplateId: null,
      urlType: "easy",
    });
    expect(metadata.planSource).toBe("url_template");
    expect(metadata.actualTemplateId).toBeNull();
    expect(metadata.plannedTemplateId).toBe("long_10k");
    expect(metadata.matchedPlanExact).toBe(false);
    expect(metadata.matchedPlanType).toBe(false); // easy !== long
    expect(prefill.activityType).toBe("easy");
  });
});

describe("computePlanMetadata — freeform", () => {
  // Scenario 10: freeform user, no plan strip, existing behaviour.
  it("returns freeform metadata for a freeform user with no URL", () => {
    const { metadata, prefill } = computePlanMetadata({
      displayUnit: "km",
      profileRunMode: "freeform",
      todayDayIndex: MONDAY,
      runPlan: undefined,
      runDays: undefined,
      urlTemplateId: null,
      urlType: null,
    });
    expect(metadata.planMode).toBe("freeform");
    expect(metadata.planSource).toBe("manual");
    expect(metadata.offPlan).toBe(false);
    expect(prefill).toEqual({});
  });

  it("undefined profileRunMode defaults to freeform", () => {
    const { metadata } = computePlanMetadata({
      displayUnit: "km",
      profileRunMode: undefined,
      todayDayIndex: MONDAY,
      runPlan: undefined,
      runDays: undefined,
      urlTemplateId: null,
      urlType: null,
    });
    expect(metadata.planMode).toBe("freeform");
  });
});

describe("computePlanMetadata — race-prep elapsed", () => {
  // Scenario 14: race plan elapsed → fall back to freeform prefill
  // but snapshot planMode = race_prep.
  it("plan with currentWeek >= totalWeeks falls back to freeform prefill", () => {
    const elapsedPlan: RunPlan = {
      mode: "race_prep",
      raceGoal: { distance: "10k", targetDate: farFutureDate(60) },
      totalWeeks: 8,
      currentWeek: 8, // elapsed
    };
    const days = [makeRunDay(MONDAY, "long_10k", "long")];
    const { metadata, prefill } = computePlanMetadata({
      displayUnit: "km",
      profileRunMode: "race_prep",
      todayDayIndex: MONDAY,
      runPlan: elapsedPlan,
      runDays: days,
      urlTemplateId: null,
      urlType: null,
    });
    expect(metadata.planMode).toBe("race_prep"); // snapshot continuity
    expect(metadata.planSource).toBe("manual");
    expect(metadata.plannedTemplateId).toBeNull();
    expect(prefill).toEqual({});
  });

  it("plan with targetDate in the past falls back to freeform prefill", () => {
    const elapsedPlan: RunPlan = {
      mode: "race_prep",
      raceGoal: { distance: "10k", targetDate: farPastDate(7) },
      totalWeeks: 8,
      currentWeek: 4,
    };
    const days = [makeRunDay(MONDAY, "long_10k", "long")];
    const { metadata } = computePlanMetadata({
      displayUnit: "km",
      profileRunMode: "race_prep",
      todayDayIndex: MONDAY,
      runPlan: elapsedPlan,
      runDays: days,
      urlTemplateId: null,
      urlType: null,
    });
    expect(metadata.planMode).toBe("race_prep");
    expect(metadata.planSource).toBe("manual");
  });
});

describe("computePlanMetadata — missing template in registry", () => {
  // Scenario 8: scheduled templateId missing → no fake fallback.
  it("missing programme templateId returns freeform metadata, no prefill", () => {
    const days = [makeRunDay(MONDAY, "does_not_exist", "long")];
    const { metadata, prefill } = computePlanMetadata({
      displayUnit: "km",
      profileRunMode: "race_prep",
      todayDayIndex: MONDAY,
      runPlan: racePlan,
      runDays: days,
      urlTemplateId: null,
      urlType: null,
    });
    expect(metadata.planSource).toBe("manual");
    expect(metadata.plannedTemplateId).toBeNull();
    expect(prefill).toEqual({});
  });
});

describe("finalisePlanMetadata — user diverges via chooser", () => {
  // Scenario 5: user changes type before Start → offPlan: true,
  // matchedPlanExact: false; planned day stays open.
  it("user changes type away from prefilled template → actualTemplateId clears", () => {
    const start: RunPlanMetadata = {
      planMode: "race_prep",
      planSource: "today_plan",
      plannedRunDayIndex: MONDAY,
      plannedTemplateId: "5x1k",
      plannedTemplateType: "intervals",
      actualTemplateId: "5x1k",
      matchedPlanExact: true,
      matchedPlanType: true,
      offPlan: false,
      planWeekIndex: 2,
      planTotalWeeks: 8,
      scheduledRunId: null,
    };
    // User chose Easy via the chooser instead of Intervals.
    const final = finalisePlanMetadata(start, "easy");
    expect(final.actualTemplateId).toBeNull();
    expect(final.matchedPlanExact).toBe(false);
    expect(final.matchedPlanType).toBe(false);
    expect(final.offPlan).toBe(true);
    // Snapshot fields unchanged
    expect(final.planMode).toBe("race_prep");
    expect(final.plannedTemplateId).toBe("5x1k");
    expect(final.planSource).toBe("today_plan");
  });

  it("user keeps prefilled type → metadata unchanged", () => {
    const start: RunPlanMetadata = {
      planMode: "race_prep",
      planSource: "today_plan",
      plannedRunDayIndex: MONDAY,
      plannedTemplateId: "tempo_20",
      plannedTemplateType: "tempo",
      actualTemplateId: "tempo_20",
      matchedPlanExact: true,
      matchedPlanType: true,
      offPlan: false,
      planWeekIndex: 2,
      planTotalWeeks: 8,
      scheduledRunId: null,
    };
    const final = finalisePlanMetadata(start, "tempo");
    expect(final).toEqual(start);
  });

  it("freeform user finalisation is a no-op (no plan to compare)", () => {
    const start = freeformPlanMetadata("freeform");
    const final = finalisePlanMetadata(start, "easy");
    expect(final).toEqual(start);
  });

  it("URL-template + planned day, user diverges → matchedPlanExact stays false", () => {
    const start: RunPlanMetadata = {
      planMode: "race_prep",
      planSource: "url_template",
      plannedRunDayIndex: MONDAY,
      plannedTemplateId: "long_10k",
      plannedTemplateType: "long",
      actualTemplateId: "easy_30",
      matchedPlanExact: false,
      matchedPlanType: false,
      offPlan: true,
      planWeekIndex: 2,
      planTotalWeeks: 8,
      scheduledRunId: null,
    };
    // User leaves the URL prefill alone — actualTemplateId stays
    // 'easy_30', match fields stay false.
    const final = finalisePlanMetadata(start, "easy");
    expect(final.actualTemplateId).toBe("easy_30");
    expect(final.matchedPlanExact).toBe(false);
    expect(final.offPlan).toBe(true);
  });

  it("URL-template, user changes type → actualTemplateId clears", () => {
    const start: RunPlanMetadata = {
      planMode: "freeform",
      planSource: "url_template",
      plannedRunDayIndex: null,
      plannedTemplateId: null,
      plannedTemplateType: null,
      actualTemplateId: "5x1k",
      matchedPlanExact: null,
      matchedPlanType: null,
      offPlan: false,
      planWeekIndex: null,
      planTotalWeeks: null,
      scheduledRunId: null,
    };
    // User picked Easy from the chooser, abandoning the 5x1k prefill.
    const final = finalisePlanMetadata(start, "easy");
    expect(final.actualTemplateId).toBeNull();
    // No plan → match fields stay null
    expect(final.matchedPlanExact).toBeNull();
    expect(final.matchedPlanType).toBeNull();
    expect(final.offPlan).toBe(false); // freeform never goes offPlan
  });
});

// ────────────────────────────────────────────────────────────────────
// P0-6: ?scheduledRunId= URL pin
// ────────────────────────────────────────────────────────────────────

/** v2-shape runDay constructor — adds the id + status fields. */
function makeRunDayV2(args: {
  id: string;
  dayIndex: number;
  templateId: string;
  type: string;
  completed?: boolean;
  status?: ScheduledRunDay["status"];
  userOverride?: string;
}): ScheduledRunDay {
  return {
    id: args.id,
    dayIndex: args.dayIndex,
    templateId: args.templateId,
    type: args.type,
    completed: args.completed ?? false,
    status: args.status ?? "planned",
    ...(args.userOverride ? { userOverride: args.userOverride } : {}),
  };
}

describe("computePlanMetadata — ?scheduledRunId=<id> URL pin", () => {
  it("freeform metadata exposes scheduledRunId: null", () => {
    // Establishes the additive contract — every returned metadata
    // shape now carries the scheduledRunId field, defaulting to null
    // on freeform / rest-day / completed-day / mismatch paths.
    const m = freeformPlanMetadata("freeform");
    expect(m.scheduledRunId).toBeNull();
  });

  it("today_plan branch captures the resolved runDay's id when v2", () => {
    // Even without a URL pin, the prefill from today's runDay
    // should surface that day's id so RunSummary can complete by ID.
    const days = [
      makeRunDayV2({
        id: "runday_2026-05-10_1_tempo_20",
        dayIndex: MONDAY,
        templateId: "tempo_20",
        type: "tempo",
      }),
    ];
    const { metadata } = computePlanMetadata({
      displayUnit: "km",
      profileRunMode: "starter",
      todayDayIndex: MONDAY,
      runPlan: starterPlan,
      runDays: days,
      urlTemplateId: null,
      urlType: null,
    });
    expect(metadata.scheduledRunId).toBe("runday_2026-05-10_1_tempo_20");
    expect(metadata.planSource).toBe("today_plan");
  });

  it("URL pin overrides today's day — resolves the pinned id even when not today", () => {
    // Missed-day pickup: today is Wednesday, user opens a missed
    // Monday run via ?scheduledRunId=. The pinned day becomes the
    // planned context for the entire metadata.
    const days = [
      makeRunDayV2({
        id: "runday_2026-05-10_1_long_10k",
        dayIndex: MONDAY,
        templateId: "long_10k",
        type: "long",
      }),
      makeRunDayV2({
        id: "runday_2026-05-10_3_tempo_20",
        dayIndex: WEDNESDAY,
        templateId: "tempo_20",
        type: "tempo",
      }),
    ];
    const { metadata, prefill } = computePlanMetadata({
      displayUnit: "km",
      profileRunMode: "race_prep",
      todayDayIndex: WEDNESDAY,
      runPlan: racePlan,
      runDays: days,
      urlTemplateId: null,
      urlType: null,
      urlScheduledRunId: "runday_2026-05-10_1_long_10k",
    });
    expect(metadata.planSource).toBe("today_plan");
    expect(metadata.plannedRunDayIndex).toBe(MONDAY);
    expect(metadata.plannedTemplateId).toBe("long_10k");
    expect(metadata.scheduledRunId).toBe("runday_2026-05-10_1_long_10k");
    expect(prefill.activityType).toBe("long");
  });

  it("URL pin that doesn't resolve falls back to today's day", () => {
    // Defensive: a stale URL with an unknown id shouldn't strand
    // the user. Falls through to the existing today-resolution path.
    const days = [
      makeRunDayV2({
        id: "runday_2026-05-10_1_tempo_20",
        dayIndex: MONDAY,
        templateId: "tempo_20",
        type: "tempo",
      }),
    ];
    const { metadata } = computePlanMetadata({
      displayUnit: "km",
      profileRunMode: "starter",
      todayDayIndex: MONDAY,
      runPlan: starterPlan,
      runDays: days,
      urlTemplateId: null,
      urlType: null,
      urlScheduledRunId: "runday_does_not_exist",
    });
    expect(metadata.planSource).toBe("today_plan");
    expect(metadata.scheduledRunId).toBe("runday_2026-05-10_1_tempo_20");
  });

  it("URL pin is preserved through the ?template= override branch", () => {
    // Stacking: user pinned a scheduled run AND overrode the template
    // (e.g. wanted to swap a tempo for an easy run that day). The
    // metadata should carry both the runDay id AND the actual
    // template id, with matchedPlanExact reflecting the mismatch.
    const days = [
      makeRunDayV2({
        id: "runday_2026-05-10_1_tempo_20",
        dayIndex: MONDAY,
        templateId: "tempo_20",
        type: "tempo",
      }),
    ];
    const { metadata } = computePlanMetadata({
      displayUnit: "km",
      profileRunMode: "starter",
      todayDayIndex: MONDAY,
      runPlan: starterPlan,
      runDays: days,
      urlTemplateId: "easy_30",
      urlType: null,
      urlScheduledRunId: "runday_2026-05-10_1_tempo_20",
    });
    expect(metadata.planSource).toBe("url_template");
    expect(metadata.plannedTemplateId).toBe("tempo_20");
    expect(metadata.actualTemplateId).toBe("easy_30");
    expect(metadata.matchedPlanExact).toBe(false);
    expect(metadata.scheduledRunId).toBe("runday_2026-05-10_1_tempo_20");
  });

  it("URL pin onto a completed runDay surfaces completed_day with the pinned id", () => {
    // User taps a tile for a day they've already finished — should
    // route into the completed_day branch (extra-run state) with
    // the scheduledRunId preserved so analytics can attribute the
    // extra activity to that slot.
    const days = [
      makeRunDayV2({
        id: "runday_2026-05-10_1_tempo_20",
        dayIndex: MONDAY,
        templateId: "tempo_20",
        type: "tempo",
        completed: true,
        status: "completed_exact",
      }),
    ];
    const { metadata } = computePlanMetadata({
      displayUnit: "km",
      profileRunMode: "starter",
      todayDayIndex: WEDNESDAY,
      runPlan: starterPlan,
      runDays: days,
      urlTemplateId: null,
      urlType: null,
      urlScheduledRunId: "runday_2026-05-10_1_tempo_20",
    });
    expect(metadata.planSource).toBe("completed_day");
    expect(metadata.offPlan).toBe(true);
    expect(metadata.scheduledRunId).toBe("runday_2026-05-10_1_tempo_20");
  });
});

// ────────────────────────────────────────────────────────────────────
// Spec v7 required tests #8 + #9 — full-chain completion semantics
// ────────────────────────────────────────────────────────────────────
//
// These mirror the high-level RunSummary save flow:
//   1. compute metadata from URL + plan context
//   2. finalise against the user's actual activityType
//
// Pinned end-to-end so a future refactor on either step (URL parsing,
// finalisation rule) can't silently regress the metadata a saved run
// carries. Whether the run then completes its scheduled slot is the
// claims' call (useClaimMap, scheduledRunCompletion.test.ts): the
// save-time completion this used to drive was removed in PR-J.

describe("spec v7 #8 — scheduledRunId completes only that scheduled run", () => {
  it("user launches Monday's tempo via ?scheduledRunId= + does the planned tempo → completes Monday's slot", () => {
    // Setup: today is Wednesday. Monday's tempo run is still
    // open in the plan. User opens it via the explicit URL pin
    // from RunCTACard / Week tab / Today tab.
    const days = [
      makeRunDayV2({
        id: "runday_2026-05-10_1_tempo_20",
        dayIndex: MONDAY,
        templateId: "tempo_20",
        type: "tempo",
      }),
    ];
    const { metadata } = computePlanMetadata({
      displayUnit: "km",
      profileRunMode: "starter",
      todayDayIndex: WEDNESDAY,
      runPlan: starterPlan,
      runDays: days,
      urlTemplateId: null,
      urlType: null,
      urlScheduledRunId: "runday_2026-05-10_1_tempo_20",
    });
    // User does a tempo (same type as planned).
    const final = finalisePlanMetadata(metadata, "tempo");

    // Pin: this is the scheduled run we're fulfilling, not "today".
    expect(final.scheduledRunId).toBe("runday_2026-05-10_1_tempo_20");
    expect(final.plannedRunDayIndex).toBe(MONDAY);
    expect(final.planSource).toBe("today_plan");
    // Pin: match is exact (user did the planned template).
    expect(final.matchedPlanExact).toBe(true);
    expect(final.offPlan).toBe(false);
  });

  it("scheduledRunId without ?template=, user picks a DIFFERENT template → the run is off-plan for THAT slot", () => {
    // Edge case: URL pins the slot but user changes the template
    // from the chooser. The off-plan metadata persists on the saved
    // run, which is what raises the P3-1 reconciliation card.
    const days = [
      makeRunDayV2({
        id: "runday_2026-05-10_1_tempo_20",
        dayIndex: MONDAY,
        templateId: "tempo_20",
        type: "tempo",
      }),
    ];
    const { metadata } = computePlanMetadata({
      displayUnit: "km",
      profileRunMode: "starter",
      todayDayIndex: MONDAY,
      runPlan: starterPlan,
      runDays: days,
      urlTemplateId: null,
      urlType: null,
      urlScheduledRunId: "runday_2026-05-10_1_tempo_20",
    });
    // User picked easy from the chooser, abandoning the prefill.
    const final = finalisePlanMetadata(metadata, "easy");
    expect(final.scheduledRunId).toBe("runday_2026-05-10_1_tempo_20");
    expect(final.matchedPlanExact).toBe(false);
    expect(final.offPlan).toBe(true);
  });
});

describe("spec v7 #9 — ?template= fallback never completes the WRONG scheduled run", () => {
  it("user opens ?template=easy_30 on a Tuesday with a planned tempo → today_plan with mismatch, no completion", () => {
    // Setup: today is Tuesday, planned tempo. User opens Run via
    // ?template=easy_30 (a different template) without any
    // scheduledRunId pin.
    const days = [
      makeRunDayV2({
        id: "runday_2026-05-10_2_tempo_20",
        dayIndex: TUESDAY,
        templateId: "tempo_20",
        type: "tempo",
      }),
    ];
    const { metadata } = computePlanMetadata({
      displayUnit: "km",
      profileRunMode: "starter",
      todayDayIndex: TUESDAY,
      runPlan: starterPlan,
      runDays: days,
      urlTemplateId: "easy_30",
      urlType: null,
    });
    // User runs the easy_30 they explicitly picked.
    const final = finalisePlanMetadata(metadata, "easy");

    // Pin: planned context still reflects Tuesday's tempo slot.
    expect(final.planSource).toBe("url_template");
    expect(final.plannedTemplateId).toBe("tempo_20");
    expect(final.scheduledRunId).toBe("runday_2026-05-10_2_tempo_20");
    // Pin: actual differs from planned.
    expect(final.actualTemplateId).toBe("easy_30");
    expect(final.matchedPlanExact).toBe(false);
    expect(final.offPlan).toBe(true);
  });

  it("user opens ?template=tempo_20 on a Tuesday with a planned long_10k → both same-type & exact mismatch, no completion", () => {
    // Same shape, harder edge: the URL template matches NEITHER
    // exact ID nor type of the planned slot. Both match fields
    // come back false and the gate stays shut.
    const days = [
      makeRunDayV2({
        id: "runday_2026-05-10_2_long_10k",
        dayIndex: TUESDAY,
        templateId: "long_10k",
        type: "long",
      }),
    ];
    const { metadata } = computePlanMetadata({
      displayUnit: "km",
      profileRunMode: "race_prep",
      todayDayIndex: TUESDAY,
      runPlan: racePlan,
      runDays: days,
      urlTemplateId: "tempo_20",
      urlType: null,
    });
    const final = finalisePlanMetadata(metadata, "tempo");
    expect(final.matchedPlanExact).toBe(false);
    expect(final.matchedPlanType).toBe(false);
    expect(final.offPlan).toBe(true);
  });
});

// ────────────────────────────────────────────────────────────────────
// PR-0a — Prefill distance unit (metres)
// ────────────────────────────────────────────────────────────────────
//
// Pins the km→m conversion in templateToPrefill against the user
// path. Pre-PR-0a long_10k.config.targetDistanceKm (10) flowed
// through unchanged, hitting RunSetupModal's value/1000 display
// as 0.01km. After the fix, every distance template emits metres
// via the prefill so the RunConfig contract is honoured end-to-end.
//
// We test through computePlanMetadata (public surface) rather than
// importing templateToPrefill directly — it's private to
// runPlanMetadata.ts and the public path is what the user actually
// hits.

describe("PR-0a — prefill distance unit (metres)", () => {
  function prefillForTemplate(templateId: string) {
    const type = templateId.startsWith("long_") ? "long" : "race";
    const days = [makeRunDay(MONDAY, templateId, type)];
    const { prefill } = computePlanMetadata({
      displayUnit: "km",
      profileRunMode: "race_prep",
      todayDayIndex: MONDAY,
      runPlan: racePlan,
      runDays: days,
      urlTemplateId: null,
      urlType: null,
    });
    return prefill;
  }

  it("long_10k prefill emits 10000 metres", () => {
    expect(prefillForTemplate("long_10k").target).toEqual({
      type: "distance",
      value: 10000,
    });
  });

  it("long_15k prefill emits 15000 metres", () => {
    expect(prefillForTemplate("long_15k").target).toEqual({
      type: "distance",
      value: 15000,
    });
  });

  it("5k_race prefill emits 5000 metres", () => {
    expect(prefillForTemplate("5k_race").target).toEqual({
      type: "distance",
      value: 5000,
    });
  });

  it("10k_race prefill emits 10000 metres", () => {
    expect(prefillForTemplate("10k_race").target).toEqual({
      type: "distance",
      value: 10000,
    });
  });

  it("half_race prefill emits 21100 metres (half-marathon rounded)", () => {
    expect(prefillForTemplate("half_race").target).toEqual({
      type: "distance",
      value: 21100,
    });
  });

  it("marathon_race prefill emits 42200 metres (marathon rounded)", () => {
    expect(prefillForTemplate("marathon_race").target).toEqual({
      type: "distance",
      value: 42200,
    });
  });
});

// ─── Run8-Vocab adherence label ─────────────────────────────────────
//
// Locked vocab: Planned / Custom / Extra (see plan file row
// `Run8-Vocab`). Pin every branch so a vocab drift renaming any
// of the three strings — or flipping the mapping from
// matchedPlanExact / offPlan inputs — fails CI loudly.

describe("getAdherenceLabel", () => {
  function basePlanMetadata(
    overrides: Partial<RunPlanMetadata> = {}
  ): RunPlanMetadata {
    return {
      planMode: "starter",
      planSource: "today_plan",
      plannedRunDayIndex: 2,
      plannedTemplateId: "easy_30",
      plannedTemplateType: "easy",
      actualTemplateId: "easy_30",
      matchedPlanExact: true,
      matchedPlanType: true,
      offPlan: false,
      planWeekIndex: 0,
      planTotalWeeks: 8,
      scheduledRunId: "runday-tue-easy",
      ...overrides,
    };
  }

  it("returns 'Planned' when matchedPlanExact is true (and not off-plan)", () => {
    expect(getAdherenceLabel(basePlanMetadata())).toBe("Planned");
  });

  it("returns 'Custom' when matchedPlanExact is false but planned slot existed (not off-plan)", () => {
    // User did the Tuesday tempo template but tweaked the interval count.
    expect(
      getAdherenceLabel(
        basePlanMetadata({ matchedPlanExact: false, offPlan: false })
      )
    ).toBe("Custom");
  });

  it("returns 'Extra' when offPlan is true (regardless of matchedPlanExact)", () => {
    // No planned slot for this day — user did a bonus run.
    expect(
      getAdherenceLabel(
        basePlanMetadata({
          offPlan: true,
          plannedRunDayIndex: null,
          plannedTemplateId: null,
          matchedPlanExact: null,
        })
      )
    ).toBe("Extra");
  });

  it("returns 'Extra' even when matchedPlanExact is false (offPlan overrides)", () => {
    // Belt-and-braces: the offPlan branch takes precedence in the
    // (theoretically impossible but defensively handled) case where
    // both flags coexist.
    expect(
      getAdherenceLabel(
        basePlanMetadata({ offPlan: true, matchedPlanExact: false })
      )
    ).toBe("Extra");
  });

  it("returns null when matchedPlanExact is null (freeform — no plan to grade against)", () => {
    expect(getAdherenceLabel(freeformPlanMetadata("freeform"))).toBeNull();
  });

  it("returns null when matchedPlanExact is null even if planMode is race_prep (elapsed plan)", () => {
    // Race-prep user post-elapsed-plan with a manual run carries
    // planMode='race_prep' for analytics continuity but no
    // matchedPlanExact comparison is possible.
    expect(getAdherenceLabel(freeformPlanMetadata("race_prep"))).toBeNull();
  });

  it("returns null for null / undefined planMetadata (legacy or missing field)", () => {
    expect(getAdherenceLabel(null)).toBeNull();
    expect(getAdherenceLabel(undefined)).toBeNull();
  });
});

describe("Adaptive Paces — prescribed pace personalization", () => {
  const fastTable = paceTableFromFitness({
    benchmark: { distanceM: 5000, timeS: 20 * 60 }, // VDOT ~49.8
    vdot: null,
  });

  it("Run20 (5): a run-walk is a timed session of runs and walks, with no pace", () => {
    // Even with a pace table: the running is by feel, and an average over
    // runs and walks is no one's running pace.
    const { prefill } = computePlanMetadata({
      displayUnit: "km",
      profileRunMode: "race_prep",
      todayDayIndex: MONDAY,
      runPlan: racePlan,
      runDays: [makeRunDay(MONDAY, "run_walk_1", "easy")],
      urlTemplateId: null,
      urlType: null,
      paceTable: fastTable,
    });
    expect(prefill.activityType).toBe("easy");
    expect(prefill.target).toEqual({ type: "time", value: 29 * 60 });
    expect(prefill.intervals).toBeUndefined();
    const segs = prefill.segments!;
    expect(segs.filter((seg) => seg.label === "Run")).toHaveLength(8);
    expect(segs.filter((seg) => seg.label === "Walk")).toHaveLength(9);
    expect(segs.some((seg) => seg.paceTarget !== undefined)).toBe(false);
  });

  it("personalizes a tempo target pace from the user's pace table", () => {
    const { prefill } = computePlanMetadata({
      displayUnit: "km",
      profileRunMode: "race_prep",
      todayDayIndex: 1,
      runPlan: undefined,
      runDays: undefined,
      urlTemplateId: "tempo_20",
      urlType: null,
      paceTable: fastTable,
    });
    expect(prefill.target?.type).toBe("pace");
    // tempo_20's hardcoded fallback is 270; a 20:00-5K runner's threshold is
    // faster (smaller sec/km), so the personalized value must differ from 270.
    expect(prefill.target?.value).toBeLessThan(270);
    expect(prefill.target?.value).toBeGreaterThan(230);
  });

  /* Run20 (1): with no pace to prescribe (no benchmark, or one still
     pending), a tempo carries its effort, not a pace. Every such tempo
     targeted 4:30 /km, faster than a 25:00 5K runner's race pace
     (running-engine-audit §0 item 2). */
  it("with no pace table, a tempo carries its effort and no pace", () => {
    const { prefill } = computePlanMetadata({
      displayUnit: "km",
      profileRunMode: "race_prep",
      todayDayIndex: 1,
      runPlan: undefined,
      runDays: undefined,
      urlTemplateId: "tempo_20",
      urlType: null,
      // no paceTable
    });
    expect(prefill.target).toBeUndefined();
    const block = prefill.segments!.find((seg) => seg.type === "moderate")!;
    expect(block.label).toBe("20 min tempo");
    expect(block.paceTarget).toBeUndefined();
    expect(block.instruction).toMatch(/Comfortably hard/);
  });

  it("leaves distance-based templates (long/race) untouched by personalization", () => {
    const { prefill } = computePlanMetadata({
      displayUnit: "km",
      profileRunMode: "race_prep",
      todayDayIndex: 1,
      runPlan: undefined,
      runDays: undefined,
      urlTemplateId: "long_10k",
      urlType: null,
      paceTable: fastTable,
    });
    expect(prefill.target).toEqual({ type: "distance", value: 10000 });
  });
});

describe("Adaptive Paces — interval work-pace personalization", () => {
  const fastTable = paceTableFromFitness({
    benchmark: { distanceM: 5000, timeS: 20 * 60 },
    vdot: null,
  });

  it("personalizes interval work pace from the pace table", () => {
    const { prefill } = computePlanMetadata({
      displayUnit: "km",
      profileRunMode: "race_prep",
      todayDayIndex: 1,
      runPlan: undefined,
      runDays: undefined,
      urlTemplateId: "5x1k",
      urlType: null,
      paceTable: fastTable,
    });
    expect(prefill.intervals?.reps).toBe(5);
    expect(prefill.intervals?.workPace).toBeGreaterThan(0);
  });

  // Deep dive D15: the rest the run plays is a share of the repeat at the
  // runner's own pace, and its recoveries carry it.
  it("rests between repeats for the runner's own repeat time", () => {
    const { prefill } = computePlanMetadata({
      displayUnit: "km",
      profileRunMode: "race_prep",
      todayDayIndex: 1,
      runPlan: undefined,
      runDays: undefined,
      urlTemplateId: "5x1k",
      urlType: null,
      paceTable: fastTable,
    });
    const workPace = prefill.intervals!.workPace!;
    const rest = prefill.intervals!.restDuration;
    expect(rest).toBe(Math.max(60, Math.round((workPace * 0.7) / 30) * 30));
    expect(rest).not.toBe(90);
    const recoveries = (prefill.segments ?? []).filter(
      (segment) => segment.type === "recovery"
    );
    expect(recoveries).toHaveLength(4);
    for (const recovery of recoveries) {
      expect(recovery.target).toEqual({ kind: "duration", seconds: rest });
    }
  });

  it("leaves interval work pace undefined with no pace table", () => {
    const { prefill } = computePlanMetadata({
      displayUnit: "km",
      profileRunMode: "race_prep",
      todayDayIndex: 1,
      runPlan: undefined,
      runDays: undefined,
      urlTemplateId: "5x1k",
      urlType: null,
    });
    expect(prefill.intervals?.reps).toBe(5);
    expect(prefill.intervals?.workPace).toBeUndefined();
    expect(prefill.intervals?.restDuration).toBe(90);
  });
});

describe("A2 — the goal time turns into training", () => {
  // Half plan, 10 weeks: taperWeeks(half)=2 → race=w9, taper=w7-8,
  // base=w0-2, build=w3-6 (getPhaseForWeek).
  const halfPlan = (currentWeek: number): RunPlan => ({
    mode: "race_prep",
    raceGoal: { distance: "half", targetDate: farFutureDate(70) },
    totalWeeks: 10,
    currentWeek,
  });
  // 1:45:30 half → 6330 / 21.0975 ≈ 300.04 s/km goal pace.
  const halfTarget = { distance: "half" as const, targetTimeS: 6330 };

  /* Eng1 call 12 (owner, 28 November 2026): race pace in a long run is the
     plan's alone, its race-pace blocks; a plain long run stays easy. A
     plain build long run of 12 km or more used to close with a pinned
     race-pace block at launch, the peak and the step-back weeks too. */
  it("a build-phase plain long run stays a plain long; the plan's race-pace long run carries the goal pace (Eng1 call 12)", () => {
    const launch = (id: string) =>
      computePlanMetadata({
        displayUnit: "km",
        profileRunMode: "race_prep",
        todayDayIndex: MONDAY,
        runPlan: halfPlan(5),
        runDays: [makeRunDay(MONDAY, id, "long")],
        urlTemplateId: null,
        urlType: null,
        raceTarget: halfTarget,
      }).prefill;
    const plain = launch("long_16k");
    expect(plain.target).toEqual({ type: "distance", value: 16000 });
    expect(plain.segments).toBeUndefined();
    const blocks = (launch("long_16k_hmp").segments ?? []).filter(
      (s) => s.pacePinned === true
    );
    expect(blocks.length).toBeGreaterThan(0);
    for (const block of blocks) {
      expect(block.paceTarget).toBeCloseTo(300.04, 1);
      expect(block.pacePinned).toBe(true);
    }
  });

  it("base-phase long run stays a plain unstructured long", () => {
    const { prefill } = computePlanMetadata({
      displayUnit: "km",
      profileRunMode: "race_prep",
      todayDayIndex: MONDAY,
      runPlan: halfPlan(1),
      runDays: [makeRunDay(MONDAY, "long_15k", "long")],
      urlTemplateId: null,
      urlType: null,
      raceTarget: halfTarget,
    });
    expect(prefill.segments).toBeUndefined();
  });

  it("taper-phase long run stays easy; taper tempo runs at goal pace", () => {
    const long = computePlanMetadata({
      displayUnit: "km",
      profileRunMode: "race_prep",
      todayDayIndex: MONDAY,
      runPlan: halfPlan(7),
      runDays: [makeRunDay(MONDAY, "long_12k", "long")],
      urlTemplateId: null,
      urlType: null,
      raceTarget: halfTarget,
    });
    expect(long.prefill.segments).toBeUndefined();

    const tempo = computePlanMetadata({
      displayUnit: "km",
      profileRunMode: "race_prep",
      todayDayIndex: MONDAY,
      runPlan: halfPlan(7),
      runDays: [makeRunDay(MONDAY, "tempo_20", "tempo")],
      urlTemplateId: null,
      urlType: null,
      raceTarget: halfTarget,
    });
    expect(tempo.prefill.target).toEqual({ type: "pace", value: 300 });
    const block = tempo.prefill.segments!.find((s) => s.type === "moderate")!;
    expect(block.pacePinned).toBe(true);
    expect(block.cue).toMatch(/goal race pace/i);
  });

  it("build-phase goal-pace tempo overrides the benchmark threshold", () => {
    const fastTable = paceTableFromFitness({
      benchmark: { distanceM: 5000, timeS: 20 * 60 },
      vdot: null,
    });
    const { prefill } = computePlanMetadata({
      displayUnit: "km",
      profileRunMode: "race_prep",
      todayDayIndex: MONDAY,
      runPlan: halfPlan(4),
      runDays: [makeRunDay(MONDAY, "tempo_20", "tempo")],
      urlTemplateId: null,
      urlType: null,
      paceTable: fastTable,
      raceTarget: halfTarget,
    });
    // The goal pace (300) wins over the threshold the table would resolve —
    // during build/taper the session's job is race rhythm.
    expect(prefill.target).toEqual({ type: "pace", value: 300 });
  });

  it("a 5k/10k goal never enriches — goal pace belongs in intervals there", () => {
    const fivekPlan: RunPlan = {
      mode: "race_prep",
      raceGoal: { distance: "5k", targetDate: farFutureDate(40) },
      totalWeeks: 6,
      currentWeek: 3,
    };
    const long = computePlanMetadata({
      displayUnit: "km",
      profileRunMode: "race_prep",
      todayDayIndex: MONDAY,
      runPlan: fivekPlan,
      runDays: [makeRunDay(MONDAY, "long_12k", "long")],
      urlTemplateId: null,
      urlType: null,
      raceTarget: { distance: "5k", targetTimeS: 1200 },
    });
    expect(long.prefill.segments).toBeUndefined();

    const tempo = computePlanMetadata({
      displayUnit: "km",
      profileRunMode: "race_prep",
      todayDayIndex: MONDAY,
      runPlan: fivekPlan,
      runDays: [makeRunDay(MONDAY, "tempo_20", "tempo")],
      urlTemplateId: null,
      urlType: null,
      raceTarget: { distance: "5k", targetTimeS: 1200 },
    });
    // Not 5K goal pace; and with no benchmark, no pace at all (Run20).
    expect(tempo.prefill.target).toBeUndefined();
  });

  it("no target time → the pre-A2 prefill, unchanged", () => {
    const { prefill } = computePlanMetadata({
      displayUnit: "km",
      profileRunMode: "race_prep",
      todayDayIndex: MONDAY,
      runPlan: halfPlan(5),
      runDays: [makeRunDay(MONDAY, "long_15k", "long")],
      urlTemplateId: null,
      urlType: null,
      // no raceTarget
    });
    expect(prefill.segments).toBeUndefined();
    expect(prefill.target).toEqual({ type: "distance", value: 15000 });
  });

  it("build-phase long run under 12K carries no block", () => {
    const { prefill } = computePlanMetadata({
      displayUnit: "km",
      profileRunMode: "race_prep",
      todayDayIndex: MONDAY,
      runPlan: halfPlan(5),
      runDays: [makeRunDay(MONDAY, "long_10k", "long")],
      urlTemplateId: null,
      urlType: null,
      raceTarget: halfTarget,
    });
    expect(prefill.segments).toBeUndefined();
  });

  it("recovery phase suppresses all goal-pace enrichment", () => {
    const { prefill } = computePlanMetadata({
      displayUnit: "km",
      profileRunMode: "race_prep",
      todayDayIndex: MONDAY,
      runPlan: { ...halfPlan(5), phase: "recovery" },
      runDays: [makeRunDay(MONDAY, "tempo_20", "tempo")],
      urlTemplateId: null,
      urlType: null,
      raceTarget: halfTarget,
    });
    // No goal pace in recovery, and with no benchmark no pace (Run20).
    expect(prefill.target).toBeUndefined();
  });

  it("the URL-template path enriches the same as today_plan", () => {
    const launch = (runDays: ScheduledRunDay[], urlTemplateId: string | null) =>
      computePlanMetadata({
        displayUnit: "km",
        profileRunMode: "race_prep",
        todayDayIndex: MONDAY,
        runPlan: halfPlan(5),
        runDays,
        urlTemplateId,
        urlType: null,
        raceTarget: halfTarget,
      }).prefill.segments;
    expect(launch([], "long_20k_hmp")).toEqual(
      launch([makeRunDay(MONDAY, "long_20k_hmp", "long")], null)
    );
    expect(launch([], "long_20k")).toBeUndefined();
  });
});

describe("a long run's race-pace finish: the launch's gate, for the plan's surfaces (Run21 (2))", () => {
  // The A2 block above, read by the surfaces that name a run before it
  // starts. Half plan, 10 weeks: base w0-2, build w3-6, taper w7-8.
  const halfPlan = (currentWeek: number): RunPlan => ({
    mode: "race_prep",
    raceGoal: { distance: "half", targetDate: farFutureDate(70) },
    totalWeeks: 10,
    currentWeek,
  });
  const runner = (
    over: Partial<RaceTargetProfile> = {}
  ): RaceTargetProfile => ({
    runMode: "race_prep",
    // 1:45:30 → about 300 s/km.
    raceGoal: { distance: "half", targetTimeS: 6330 },
    runFitness: null,
    ...over,
  });
  const template = (id: string) => RUN_TEMPLATES.find((t) => t.id === id)!;
  const launch = (id: string, week: number, profile: RaceTargetProfile) =>
    computePlanMetadata({
      displayUnit: "km",
      profileRunMode:
        profile.runMode === "race_prep" ? "race_prep" : "freeform",
      todayDayIndex: MONDAY,
      runPlan: halfPlan(week),
      runDays: [makeRunDay(MONDAY, id, template(id).type)],
      urlTemplateId: null,
      urlType: null,
      raceTarget: raceTargetFromProfile(profile),
    }).prefill.segments?.find((s) => s.eyebrow === "RACE PACE");

  it("finds no finish on a plain build long run, and the goal pace on the plan's race-pace one (Eng1 call 12)", () => {
    expect(
      racePaceWorkFor(template("long_15k"), runner(), halfPlan(5))
    ).toBeNull();
    const blocks = racePaceWorkFor(
      template("long_16k_hmp"),
      runner(),
      halfPlan(5)
    );
    expect(blocks).toMatchObject({ kind: "blocks" });
    expect(blocks?.goalPaceS).toBeCloseTo(300.04, 1);
  });

  it("finds none where the launch plays none", () => {
    const long15 = template("long_15k");
    expect(racePaceWorkFor(long15, runner(), halfPlan(1))).toBeNull(); // base
    expect(racePaceWorkFor(long15, runner(), halfPlan(7))).toBeNull(); // taper
    expect(
      racePaceWorkFor(template("long_10k"), runner(), halfPlan(5))
    ).toBeNull(); // under 12 km
    expect(
      racePaceWorkFor(
        long15,
        runner({ raceGoal: { distance: "half" } }),
        halfPlan(5)
      )
    ).toBeNull(); // no goal time
    expect(
      racePaceWorkFor(
        long15,
        runner({ raceGoal: { distance: "10k", targetTimeS: 2700 } }),
        halfPlan(5)
      )
    ).toBeNull();
    expect(
      racePaceWorkFor(long15, runner({ runMode: "freeform" }), halfPlan(5))
    ).toBeNull();
    expect(racePaceWorkFor(null, runner(), halfPlan(5))).toBeNull();
  });

  it("finds a tempo at the goal pace through the build and the taper", () => {
    // A2: the goal pace in place of the one fitness would set.
    const tempo = template("tempo_20");
    expect(racePaceWorkFor(tempo, runner(), halfPlan(5))).toMatchObject({
      kind: "tempo",
    });
    expect(racePaceWorkFor(tempo, runner(), halfPlan(7))).toMatchObject({
      kind: "tempo",
    });
    expect(racePaceWorkFor(tempo, runner(), halfPlan(1))).toBeNull(); // base
    expect(
      racePaceWorkFor(tempo, runner({ runMode: "freeform" }), halfPlan(5))
    ).toBeNull();
  });

  it("agrees with the launch for every tempo in every week", () => {
    for (const t of RUN_TEMPLATES.filter((x) => x.type === "tempo")) {
      for (let week = 0; week < 10; week++) {
        const { prefill } = computePlanMetadata({
          displayUnit: "km",
          profileRunMode: "race_prep",
          todayDayIndex: MONDAY,
          runPlan: halfPlan(week),
          runDays: [makeRunDay(MONDAY, t.id, "tempo")],
          urlTemplateId: null,
          urlType: null,
          raceTarget: raceTargetFromProfile(runner()),
        });
        const atGoal = prefill.segments?.some((s) => s.pacePinned) ?? false;
        const work = racePaceWorkFor(t, runner(), halfPlan(week));
        expect(atGoal, `${t.id}, week ${week + 1}`).toBe(
          work?.kind === "tempo"
        );
      }
    }
  });

  it("agrees with the launch for every long run in every week: a plain one carries no race pace (Eng1 call 12)", () => {
    // The plain long runs: one with race-pace blocks (Run24 (5)) has its
    // own case below.
    const longs = RUN_TEMPLATES.filter(
      (t) => t.type === "long" && !t.config.racePaceBlocks
    );
    for (const t of longs) {
      for (let week = 0; week < 10; week++) {
        expect(
          launch(t.id, week, runner()),
          `${t.id}, week ${week + 1}`
        ).toBeUndefined();
        expect(
          racePaceWorkFor(t, runner(), halfPlan(week)),
          `${t.id}, week ${week + 1}`
        ).toBeNull();
      }
    }
  });

  it("plays a long run's race-pace blocks at the goal pace, its own race's only (Run24 (5))", () => {
    const blocksOf = (id: string, week: number) => {
      const { prefill } = computePlanMetadata({
        displayUnit: "km",
        profileRunMode: "race_prep",
        todayDayIndex: MONDAY,
        runPlan: halfPlan(week),
        runDays: [makeRunDay(MONDAY, id, "long")],
        urlTemplateId: null,
        urlType: null,
        raceTarget: raceTargetFromProfile(runner()),
      });
      return (prefill.segments ?? []).filter((s) => s.type === "moderate");
    };
    for (const t of RUN_TEMPLATES.filter((x) => x.config.racePaceBlocks)) {
      for (let week = 0; week < 10; week++) {
        const work = racePaceWorkFor(t, runner(), halfPlan(week));
        const blocks = blocksOf(t.id, week);
        const own = t.config.racePaceBlocks!.race === "half";
        // The half's at its goal pace in every week; never a finish.
        expect(work?.kind ?? null, `${t.id}, week ${week + 1}`).toBe(
          own ? "blocks" : null
        );
        expect(blocks).toHaveLength(t.config.racePaceBlocks!.reps);
        for (const block of blocks) {
          expect(block.pacePinned ?? false).toBe(own);
          if (own) expect(block.paceTarget).toBeCloseTo(300.04, 1);
        }
        // A marathon's twin on a half's plan is run by effort.
        if (!own) expect(blocks[0].eyebrow).toMatch(/^MARATHON EFFORT/);
      }
    }
  });

  it("finds none for a long-shot goal, as the launch does", () => {
    // A 35-minute 5K is far from a 1:45 half: the goal sets no paces.
    const slow = runner({
      runFitness: {
        benchmark: { distanceM: 5000, timeS: 35 * 60 },
        vdot: null,
      },
    });
    expect(racePaceWorkFor(template("long_15k"), slow, halfPlan(5))).toBeNull();
    expect(launch("long_15k", 5, slow)).toBeUndefined();
  });
});

describe("A2 — the long-shot feasibility gate", () => {
  // 20:00 5K benchmark ≈ VDOT 49.8; the FULL table's vdot is what Run.tsx
  // feeds as currentVdot.
  const fitness = { benchmark: { distanceM: 5000, timeS: 1200 }, vdot: null };
  const currentVdot = paceTableFromFitness(fitness)!.vdot;
  const halfPlan: RunPlan = {
    mode: "race_prep",
    raceGoal: { distance: "half", targetDate: farFutureDate(70) },
    totalWeeks: 10,
    currentWeek: 5, // build
  };
  // Eng1 call 12: the plan's race-pace long run, the one long run that
  // takes the goal pace.
  const buildLong = [makeRunDay(MONDAY, "long_16k_hmp", "long")];
  const buildTempo = [makeRunDay(MONDAY, "tempo_20", "tempo")];
  const compute = (
    runDays: ScheduledRunDay[],
    targetTimeS: number,
    vdot: number | null
  ) =>
    computePlanMetadata({
      displayUnit: "km",
      profileRunMode: "race_prep",
      todayDayIndex: MONDAY,
      runPlan: halfPlan,
      runDays,
      urlTemplateId: null,
      urlType: null,
      raceTarget: { distance: "half", targetTimeS, currentVdot: vdot },
    });

  it("a long-shot goal is never prescribed — sessions keep fitness paces", () => {
    // 1:20 half for a 20:00-5K runner. The ORACLE for "this fixture is a
    // long shot" is the verdict itself (its bands are pinned against
    // literals elsewhere) — not the gate's own math, so this is not a
    // tautology.
    const LONG_SHOT_HALF = 80 * 60;
    expect(
      raceTargetVerdict({
        unit: "km",
        distance: "half",
        targetTimeS: LONG_SHOT_HALF,
        runFitness: fitness,
      })!.band
    ).toBe("long_shot");

    const long = compute(buildLong, LONG_SHOT_HALF, currentVdot);
    // Its blocks are run by effort, with no goal pace pinned.
    expect(
      (long.prefill.segments ?? []).some((s) => s.pacePinned === true)
    ).toBe(false);
    const tempo = compute(buildTempo, LONG_SHOT_HALF, currentVdot);
    // Threshold pace from the template fallback path, NOT 1:20-half pace
    // (~227 s/km).
    expect(tempo.prefill.target?.value).not.toBe(227);
    const block = tempo.prefill.segments!.find((s) => s.type === "moderate")!;
    expect(block.pacePinned).toBeUndefined();
  });

  it("an achievable goal still enriches (oracle-checked not long_shot)", () => {
    // 1:35 half (~4:30/km) is at/near what the benchmark already implies.
    const FAIR_HALF = 95 * 60;
    expect(
      raceTargetVerdict({
        unit: "km",
        distance: "half",
        targetTimeS: FAIR_HALF,
        runFitness: fitness,
      })!.band
    ).not.toBe("long_shot");

    const long = compute(buildLong, FAIR_HALF, currentVdot);
    expect(
      (long.prefill.segments ?? []).some((s) => s.pacePinned === true)
    ).toBe(true);
  });

  it("a stretch half whose pace is past threshold is not prescribed either (running 5)", () => {
    // 1:27 half (4:07 /km) for a runner whose threshold is 4:16 to 4:21: a
    // tempo cannot be held there, and its slow verdicts fed "Take this week
    // easier?". The oracle for the band is the verdict.
    const STRETCH_HALF = 87 * 60;
    expect(
      raceTargetVerdict({
        unit: "km",
        distance: "half",
        targetTimeS: STRETCH_HALF,
        runFitness: fitness,
      })!.band
    ).toBe("stretch");

    const tempo = compute(buildTempo, STRETCH_HALF, currentVdot);
    const block = tempo.prefill.segments!.find((s) => s.type === "moderate")!;
    expect(block.pacePinned).toBeUndefined();
    const long = compute(buildLong, STRETCH_HALF, currentVdot);
    expect(
      (long.prefill.segments ?? []).some((s) => s.pacePinned === true)
    ).toBe(false);
  });

  it("with no benchmark there is nothing to judge against — the goal stands", () => {
    const long = compute(buildLong, 80 * 60, null);
    expect(
      (long.prefill.segments ?? []).some((s) => s.pacePinned === true)
    ).toBe(true);
  });
});

/* Engine audit, 1 December 2026, H8: "Adjust for heat" eased the goal time
   and judged it against the runner's cool-day VDOT, so a hotter day made a
   long shot look closer. A 1:42 half for a runner of VDOT 40 (a long shot)
   became a stretch in 2–3% heat, with tempos pinned at 4:57 /km against a
   cool threshold of 5:06 to 5:11; in 4.5–6% it was within reach, and a
   3:25 marathon held race-pace blocks at 5:07 against a hot marathon band
   of 5:20 to 5:37. The goal is judged as on a cool day, and only the pace
   it sets is eased, so the adjustment can only slow a session. */
describe("A2 — the feasibility gate on a hot day (H8)", () => {
  const fitness = { benchmark: null, vdot: 40 };
  const table = paceTableFromFitness(fitness)!;
  const currentVdot = table.vdot;
  const plan = (distance: "half" | "marathon"): RunPlan => ({
    mode: "race_prep",
    raceGoal: { distance, targetDate: farFutureDate(70) },
    totalWeeks: distance === "half" ? 10 : 18,
    currentWeek: distance === "half" ? 5 : 8, // build, a race-pace week
  });
  const twoToThree = { from: 0.02, to: 0.03 };
  const fourAndAHalfToSix = { from: 0.045, to: 0.06 };
  const launch = (
    distance: "half" | "marathon",
    templateId: string,
    type: string,
    targetTimeS: number,
    heat: { from: number; to: number } | null
  ) => {
    const target = { distance, targetTimeS, currentVdot };
    return computePlanMetadata({
      displayUnit: "km",
      profileRunMode: "race_prep",
      todayDayIndex: MONDAY,
      runPlan: plan(distance),
      runDays: [makeRunDay(MONDAY, templateId, type)],
      urlTemplateId: null,
      urlType: null,
      // As the run screen's adjusted run (`heatPrefill`, Run.tsx).
      paceTable: heat ? heatEasedPaceTable(table, heat) : table,
      raceTarget: heat ? heatEasedRaceTarget(target, heat) : target,
    }).prefill;
  };
  const workPace = (prefill: ReturnType<typeof launch>) =>
    prefill.segments?.find((s) => isWorkSegment(s) && (s.paceTarget ?? 0) > 0)
      ?.paceTarget ?? null;
  const LONG_SHOT_HALF = 102 * 60;
  const LONG_SHOT_MARATHON = 3 * 3600 + 25 * 60;

  it("keeps a long-shot half's tempo at threshold, eased, in any heat", () => {
    expect(
      raceTargetVerdict({
        unit: "km",
        distance: "half",
        targetTimeS: LONG_SHOT_HALF,
        runFitness: fitness,
      })!.band
    ).toBe("long_shot");
    for (const heat of [twoToThree, fourAndAHalfToSix]) {
      const tempo = launch("half", "tempo_20", "tempo", LONG_SHOT_HALF, heat);
      expect(pinnedWorkPace(tempo.segments)).toBeNull();
      const hotThreshold = heatEasedPaceTable(table, heat)!.threshold;
      expect(workPace(tempo)).toBeGreaterThanOrEqual(hotThreshold[0]);
    }
  });

  it("runs a hot long-shot marathon's race-pace blocks by effort", () => {
    expect(
      raceTargetVerdict({
        unit: "km",
        distance: "marathon",
        targetTimeS: LONG_SHOT_MARATHON,
        runFitness: fitness,
      })!.band
    ).toBe("long_shot");
    for (const heat of [twoToThree, fourAndAHalfToSix]) {
      const long = launch(
        "marathon",
        "long_24k_mp",
        "long",
        LONG_SHOT_MARATHON,
        heat
      );
      expect((long.segments ?? []).some((s) => s.pacePinned === true)).toBe(
        false
      );
    }
  });

  it("only ever slows a session: never a goal pace the cool day holds back, never faster", () => {
    const heats = [twoToThree, { from: 0.03, to: 0.045 }, fourAndAHalfToSix];
    const sessions: ["half" | "marathon", string, string, number[]][] = [
      ["half", "tempo_20", "tempo", [95, 100, 102, 105, 110, 115]],
      ["half", "long_16k_hmp", "long", [95, 100, 102, 105, 110, 115]],
      ["marathon", "tempo_20", "tempo", [200, 205, 210, 215, 225, 235]],
      ["marathon", "long_24k_mp", "long", [200, 205, 210, 215, 225, 235]],
    ];
    for (const [distance, id, type, minutes] of sessions)
      for (const goal of minutes.map((m) => m * 60)) {
        const cool = launch(distance, id, type, goal, null);
        for (const heat of heats) {
          const hot = launch(distance, id, type, goal, heat);
          const label = `${distance} ${id} ${String(goal / 60)} min, ${String(heat.from)}`;
          if (pinnedWorkPace(cool.segments) === null)
            expect(pinnedWorkPace(hot.segments), label).toBeNull();
          const coolPace = workPace(cool);
          const hotPace = workPace(hot);
          if (coolPace !== null && hotPace !== null)
            expect(hotPace, label).toBeGreaterThanOrEqual(coolPace);
        }
      }
  });
});

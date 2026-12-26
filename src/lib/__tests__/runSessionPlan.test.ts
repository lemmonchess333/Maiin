/**
 * A planned run in its parts, on its own page. The parts are read from the
 * steps the run screen plays, so each case starts from a real template and
 * the launch's own segments (`plannedSessionSegments`).
 */
import { describe, expect, it } from "vitest";
import type { DistanceUnit } from "../distanceUnits";
import { plannedRunPace } from "../plannedRunPace";
import { resolveRaceEnrichment, racePaceWorkFor } from "../racePace";
import { plannedSessionSegments } from "../runPlanMetadata";
import { prescriptivePaceTableFromFitness } from "../runPaces";
import { isWorkSegment } from "../runSegments";
import { runSessionPlan, type PlanPart } from "../runSessionPlan";
import { RUN_TEMPLATES } from "../workoutTemplates";
import type { RunPlan } from "@/features/program/runScheduler";

/** A 5K in 25:00, confirmed. */
const FITNESS = {
  benchmark: { distanceM: 5000, timeS: 1500 },
  vdot: 38.3,
  pendingConfirmation: false,
};
const HEART_RATE = "Z5 167–185 bpm";

const templateOf = (id: string) => RUN_TEMPLATES.find((t) => t.id === id)!;

function steps(
  id: string,
  {
    unit = "km",
    fitness = FITNESS,
    race = null,
  }: {
    unit?: DistanceUnit;
    fitness?: typeof FITNESS | null;
    race?: Parameters<typeof plannedSessionSegments>[3];
  } = {}
) {
  return plannedSessionSegments(
    templateOf(id),
    unit,
    prescriptivePaceTableFromFitness(fitness),
    race
  );
}

function plan(
  id: string,
  options: Parameters<typeof steps>[1] & { byFeel?: boolean } = {}
): PlanPart[] | null {
  const template = templateOf(id);
  const { unit = "km", fitness = FITNESS, byFeel } = options;
  return runSessionPlan(steps(id, options), {
    type: template.type,
    estimatedMinutes: template.estimatedDuration,
    unit,
    pace: plannedRunPace(template, { fitness, byFeel }, unit),
    heartRate: HEART_RATE,
    byFeel,
  });
}

const repeatOf = (parts: PlanPart[] | null) =>
  parts!.find((part) => part.kind === "repeat")!;

describe("an interval session", () => {
  it("is its warm-up, one card for the repeats, and its cool-down", () => {
    const parts = plan("6x1k")!;
    expect(parts.map((part) => part.kind)).toEqual(["step", "repeat", "step"]);
    expect(parts[0]).toMatchObject({
      at: "warmup",
      name: "Warm-up",
      amounts: ["10 min"],
      pace: null,
      heartRate: null,
    });
    expect(parts[1]).toMatchObject({
      times: 6,
      alike: true,
      work: {
        name: "Hard",
        amounts: ["1 km"],
        // The band the cards give, and the heart rate, on the hard part.
        pace: plannedRunPace(templateOf("6x1k"), { fitness: FITNESS }, "km"),
        heartRate: HEART_RATE,
      },
      rest: { name: "Easy jog", pace: null, heartRate: null },
    });
    expect(parts[2]).toMatchObject({ at: "cooldown", amounts: ["5 min"] });
  });

  it("gives the rest this runner's repeats get, not the template's", () => {
    const rest = steps("6x1k").find((s) => s.type === "recovery")!.target;
    expect(rest).toEqual({ kind: "duration", seconds: 210 });
    expect(repeatOf(plan("6x1k"))).toMatchObject({
      rest: { amounts: ["3 min 30 s"] },
    });
    // With no benchmark there is no pace to share the rest out by.
    expect(repeatOf(plan("6x1k", { fitness: null }))).toMatchObject({
      work: { pace: null },
      rest: { amounts: ["90 s"] },
    });
  });

  it("draws each bar as long as its part takes", () => {
    const { bars } = repeatOf(plan("6x1k")) as PlanPart & { kind: "repeat" };
    expect(bars.map((bar) => bar.work)).toEqual(
      Array.from({ length: 11 }, (_, i) => i % 2 === 0)
    );
    const pace = steps("6x1k").find((s) => s.paceTarget)!.paceTarget;
    expect(bars[0].seconds).toBe(pace);
    expect(bars[1].seconds).toBe(210);
    // Without a pace, what the session's own minutes leave the repeats.
    const { bars: untimed } = repeatOf(
      plan("6x1k", { fitness: null })
    ) as PlanPart & { kind: "repeat" };
    const { estimatedDuration, config } = templateOf("6x1k");
    const { warmupDuration = 0, cooldownDuration = 0 } = config.intervals!;
    expect(untimed[0].seconds * 6).toBeCloseTo(
      estimatedDuration * 60 - warmupDuration - cooldownDuration - 5 * 90
    );
  });

  it("gives race-pace and quick repeats their own pace, not the interval band", () => {
    for (const id of ["5k_pace_4x800", "10k_pace_3x2k", "8x200"]) {
      const own = steps(id).find(isWorkSegment)!;
      expect(own.pacePinned, id).toBe(true);
      const { work } = repeatOf(plan(id)) as PlanPart & { kind: "repeat" };
      expect(work.pace, id).toMatch(/^\d:\d\d \/km$/);
      expect(work.pace, id).not.toContain("–");
    }
    expect(repeatOf(plan("5k_pace_4x800"))).toMatchObject({
      work: { name: "5K pace", amounts: ["800 m"] },
    });
    expect(repeatOf(plan("5k_pace_4x800", { fitness: null }))).toMatchObject({
      work: { name: "5K effort", pace: null },
    });
  });

  it("gives hills and pick-ups no pace, and says what they are", () => {
    expect(repeatOf(plan("hills_6x30s"))).toMatchObject({
      work: { name: "Uphill", amounts: ["30 s"], pace: null },
      rest: { name: "Jog down" },
    });
    expect(repeatOf(plan("downhill_4x60s"))).toMatchObject({
      work: { name: "Downhill", amounts: ["1 min"], pace: null },
      rest: { name: "Walk up" },
    });
    expect(repeatOf(plan("fartlek_30"))).toMatchObject({
      work: { name: "Pick-up", pace: null },
      rest: { name: "Easy running" },
    });
  });

  it("asks for no pace and no heart rate on the first hard run back", () => {
    const { work } = repeatOf(plan("6x1k", { byFeel: true })) as PlanPart & {
      kind: "repeat";
    };
    expect(work).toMatchObject({
      amounts: ["1 km"],
      pace: null,
      heartRate: null,
    });
  });
});

describe("in miles", () => {
  it("gives paces per mile, and a track repeat keeps its name", () => {
    const { work } = repeatOf(plan("6x1k", { unit: "mi" })) as PlanPart & {
      kind: "repeat";
    };
    expect(work.amounts).toEqual(["1K"]);
    expect(work.pace).toMatch(/\/mi$/);
  });

  it("gives a long run's parts in miles", () => {
    const parts = plan("long_24k_mp", { unit: "mi" })!;
    for (const part of parts)
      for (const amount of part.kind === "repeat"
        ? [...part.work.amounts, ...part.rest!.amounts]
        : part.amounts)
        expect(amount).toMatch(/^\d+\.\d mi$/);
  });
});

describe("other sessions with parts", () => {
  it("a tempo in one block is that block between two easy ends", () => {
    const parts = plan("tempo_20")!;
    expect(parts.map((part) => part.kind)).toEqual(["step", "work", "step"]);
    expect(parts[1]).toMatchObject({
      name: "Comfortably hard",
      how: "Hold the rhythm",
      amounts: ["20 min"],
      pace: plannedRunPace(templateOf("tempo_20"), { fitness: FITNESS }, "km"),
      heartRate: HEART_RATE,
    });
  });

  it("a tempo in blocks repeats them", () => {
    expect(repeatOf(plan("cruise_3x8"))).toMatchObject({
      times: 3,
      work: { amounts: ["8 min"] },
      rest: { name: "Easy running", amounts: ["1 min"] },
    });
  });

  it("a long run's blocks carry the race's pace, and its easy running the easy one", () => {
    const profile = {
      runMode: "race_prep",
      raceGoal: { distance: "marathon" as const, targetTimeS: 4 * 3600 },
      runFitness: null,
    };
    const runPlan = {
      currentWeek: 8,
      totalWeeks: 16,
    } as unknown as RunPlan;
    const template = templateOf("long_24k_mp");
    const goal = racePaceWorkFor(template, profile, runPlan);
    expect(goal?.kind).toBe("blocks");
    const parts = plan("long_24k_mp", {
      race: resolveRaceEnrichment(
        "race_prep",
        { distance: "marathon", targetTimeS: 4 * 3600 },
        runPlan
      ),
    })!;
    expect(parts.map((part) => part.kind)).toEqual(["step", "repeat", "step"]);
    expect(parts[1]).toMatchObject({
      times: 3,
      work: {
        name: "Marathon pace",
        amounts: ["3 km"],
        pace: "5:41 /km",
        heartRate: null,
      },
      rest: { name: "Easy running", amounts: ["1 km"] },
    });
    expect(parts[0]).toMatchObject({
      name: "Easy running",
      heartRate: HEART_RATE,
      pace: plannedRunPace(template, { fitness: FITNESS }, "km"),
    });
  });

  it("an easy run with strides keeps its easy minutes and repeats the strides", () => {
    const parts = plan("easy_40_strides")!;
    expect(parts.map((part) => part.kind)).toEqual(["step", "repeat"]);
    expect(parts[1]).toMatchObject({
      times: 4,
      work: { name: "Stride", amounts: ["20 s"], pace: null, heartRate: null },
      rest: { name: "Walk back", amounts: ["1 min"] },
    });
  });

  it("a run-walk whose runs differ lists them", () => {
    expect(repeatOf(plan("run_walk_3"))).toMatchObject({
      times: 4,
      alike: false,
      work: { name: "Run", amounts: ["90 s", "3 min", "90 s", "3 min"] },
    });
    expect(plan("run_nonstop_25")![1]).toMatchObject({
      kind: "work",
      name: "Run",
      amounts: ["25 min"],
      pace: null,
    });
  });

  it("a time trial has no pace: the run is how it is found", () => {
    expect(plan("time_trial_5k")![1]).toMatchObject({
      kind: "work",
      name: "Time trial",
      amounts: ["5 km"],
      pace: null,
    });
  });
});

describe("a run that is one effort", () => {
  it("has no parts to make up", () => {
    for (const id of ["easy_40", "long_12k", "10k_race"])
      expect(plan(id), id).toBeNull();
  });
});

describe("every session in the app", () => {
  it.each(RUN_TEMPLATES.map((t) => t.id))(
    "%s: nothing the run plays is left out or added",
    (id) => {
      for (const unit of ["km", "mi"] as const)
        for (const fitness of [FITNESS, null]) {
          const segments = steps(id, { unit, fitness });
          const parts = plan(id, { unit, fitness });
          if (segments.length < 2) {
            expect(parts).toBeNull();
            continue;
          }
          const played = parts!.reduce(
            (n, part) => n + (part.kind === "repeat" ? part.bars.length : 1),
            0
          );
          expect(played).toBe(segments.length);
          for (const part of parts!) {
            const pieces =
              part.kind === "repeat"
                ? [part.work, ...(part.rest ? [part.rest] : [])]
                : [part];
            for (const piece of pieces) {
              expect(piece.name).toMatch(/^(\d+K|[A-Z])/);
              expect(piece.name).not.toMatch(/ · |[A-Z]{3}/);
              expect(piece.amounts.length).toBeGreaterThan(0);
              for (const amount of piece.amounts)
                expect(amount).toMatch(/^[\d.]+ ?(min|s|km|mi|m|K)( \d+ s)?$/);
            }
            if (part.kind === "repeat")
              for (const bar of part.bars)
                expect(bar.seconds).toBeGreaterThan(0);
          }
        }
    }
  );
});

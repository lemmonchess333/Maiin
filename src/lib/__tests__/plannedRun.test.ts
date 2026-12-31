import { describe, expect, it } from "vitest";
import type { ScheduledRunDay } from "@/features/program/programTypes";
import { countQuestion, plannedRunWords, sessionBars } from "@/lib/plannedRun";
import {
  freeformPlanMetadata,
  templateSegments,
  type RunPlanMetadata,
} from "@/lib/runPlanMetadata";
import { RUN_TEMPLATES } from "@/lib/workoutTemplates";

const template = (id: string) => RUN_TEMPLATES.find((t) => t.id === id)!;
const TODAY = "2026-12-26"; // a Saturday

function ask(
  templateId: string,
  day: Partial<ScheduledRunDay> = {},
  over: Partial<RunPlanMetadata> = {},
  left: ReadonlySet<string> | null = new Set(["rd-1"])
) {
  const { type } = template(templateId);
  return countQuestion({
    metadata: {
      ...freeformPlanMetadata("race_prep"),
      planSource: "today_plan",
      plannedTemplateId: templateId,
      plannedTemplateType: type,
      offPlan: true,
      scheduledRunId: "rd-1",
      ...over,
    },
    runDays: [
      {
        id: "rd-1",
        date: TODAY,
        dayIndex: 6,
        templateId,
        type,
        status: "planned",
        ...day,
      },
    ],
    left,
    today: TODAY,
    unit: "km",
  });
}

describe("countQuestion", () => {
  it("asks in the planned session's own words", () => {
    expect(ask("sharpener_5k")).toMatchObject({
      title: "Count it as today’s intervals?",
      planned: { name: "Intervals", detail: "6 × 400 m" },
      yes: {
        title: "Yes, count it",
        sub: "Today’s intervals are ticked off.",
      },
      no: {
        title: "No, skip the intervals",
        sub: "They come off today’s plan.",
      },
      later: { title: "Decide later", sub: "They stay on your plan." },
      counted: "Intervals ticked off",
      skipped: "Intervals skipped",
    });
    expect(ask("cruise_3x8")).toMatchObject({
      title: "Count it as today’s tempo run?",
      yes: { sub: "Today’s tempo run is ticked off." },
      no: { sub: "It comes off today’s plan." },
      later: { sub: "It stays on your plan." },
    });
  });

  it("names another day's run by its day, and takes it off the plan, not today's", () => {
    expect(ask("sharpener_5k", { date: "2026-12-24" })).toMatchObject({
      title: "Count it as Thursday’s intervals?",
      yes: { sub: "Thursday’s intervals are ticked off." },
      no: { sub: "They come off your plan." },
    });
  });

  it("never offers to tick off a race, which only the race itself does", () => {
    const question = ask("10k_race");
    expect(question).toMatchObject({
      title: "Is today’s race still on?",
      yes: null,
      later: { title: "Yes, keep the race" },
      no: { title: "No, skip the race" },
    });
    // Still the race when its session was swapped for an easy run.
    expect(ask("easy_30", { type: "race" })?.yes).toBeNull();
  });

  it("asks nothing when there is nothing left to answer", () => {
    // It matched, or there is no plan.
    expect(ask("sharpener_5k", {}, { offPlan: false })).toBeNull();
    expect(ask("sharpener_5k", {}, { planMode: "freeform" })).toBeNull();
    expect(ask("sharpener_5k", {}, { scheduledRunId: null })).toBeNull();
    // Done or skipped already, by this run or another.
    expect(ask("sharpener_5k", {}, {}, new Set())).toBeNull();
    // Not known yet.
    expect(ask("sharpener_5k", {}, {}, null)).toBeNull();
    // Not in the plan this phone holds.
    expect(ask("sharpener_5k", { id: "rd-2" })).toBeNull();
  });

  it("finds a day with no id by its place, as the skip does", () => {
    const over = { scheduledRunId: null, plannedRunDayIndex: 6 };
    expect(ask("sharpener_5k", { id: undefined }, over)).toMatchObject({
      refKey: 6,
      runDayId: null,
    });
    expect(
      ask("sharpener_5k", { id: undefined, status: "skipped" }, over)
    ).toBeNull();
  });
});

describe("plannedRunWords", () => {
  it.each([
    ["easy_30", "Easy run", "30 min"],
    ["long_12k", "Long run", "12 km"],
    ["cruise_3x8", "Tempo run", "3 × 8 min"],
    ["tempo_20", "Tempo run", "20 min hard"],
    ["4x1k", "Intervals", "4 × 1K"],
    ["time_trial_3k", "Time trial", "3 km"],
    ["run_walk_1", "Run-walk", null],
  ])("%s", (id, name, detail) => {
    const words = plannedRunWords(template(id), template(id).type, "km");
    expect(words.name).toBe(name);
    if (detail) expect(words.detail).toBe(detail);
    else expect(words.detail).toMatch(/^\d+ min$/);
  });

  it("still names a session whose template it does not know", () => {
    expect(plannedRunWords(null, "tempo", "km")).toEqual({
      name: "Tempo run",
      detail: null,
    });
    expect(plannedRunWords(null, null, "km").name).toBe("Planned run");
  });
});

describe("sessionBars", () => {
  const bars = (id: string) =>
    sessionBars(templateSegments(template(id), "km"));

  it("draws repeats tall with short rests between them", () => {
    const [work, rest] = bars("sharpener_5k");
    expect(work).toBe(1);
    expect(rest).toBeLessThan(0.5);
    // Six repeats and the five rests between them, and no warm-up.
    expect(bars("sharpener_5k").filter((b) => b === 1)).toHaveLength(6);
    expect(bars("sharpener_5k")).toHaveLength(11);
  });

  it("draws a steady run level", () => {
    expect(new Set(bars("easy_30")).size).toBe(1);
    expect(new Set(bars("long_12k")).size).toBe(1);
  });

  it("gives every session in the library a picture of a few bars", () => {
    for (const { id } of RUN_TEMPLATES) {
      const drawn = bars(id);
      expect(drawn.length, id).toBeGreaterThanOrEqual(5);
      expect(drawn.length, id).toBeLessThanOrEqual(12);
      for (const bar of drawn) {
        expect(bar, id).toBeGreaterThan(0);
        expect(bar, id).toBeLessThanOrEqual(1);
      }
    }
  });
});

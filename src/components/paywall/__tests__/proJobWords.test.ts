/** What the offer says of each job, with the person's own number and
 *  without one. */
import { describe, expect, it } from "vitest";
import { DAILY_AI_LIMITS } from "@/lib/dailyAiLimits";
import { NO_EXAMPLES, type ProExamples } from "@/lib/proExamples";
import { group } from "@/test/localeGrouping";
import { PRO_JOB_LINES, type ProJob } from "../proIncludesCopy";
import {
  PRO_JOB_WORDS,
  SCORE_WORDS,
  jobForFeature,
  jobForSource,
  proJobLine,
} from "../proJobWords";

const JOBS = Object.keys(PRO_JOB_LINES) as ProJob[];
const plain = (text: string) => text.replace(/\u00A0/g, " ");

const OWN: ProExamples = {
  target: { now: 2350, personal: 2180, weeks: [2200, 2180], gathered: 1 },
  macros: {
    training: { carbs: 312, fat: 60 },
    rest: { carbs: 268, fat: 80 },
  },
  lift: {
    name: "Deadlift",
    first: { weight: 120, reps: 5, date: "2026-01-12", e1rm: 140 },
    latest: { weight: 145, reps: 5, date: "2026-09-20", e1rm: 169 },
    points: [],
    freeFrom: "2026-06-30",
  },
  race: {
    race: "half marathon",
    eventName: null,
    targetDate: null,
    week: 3,
    totalWeeks: 14,
  },
  reading: new Set(),
};

describe("proJobLine", () => {
  it("says the person's own number where there is one", () => {
    const line = (job: ProJob) => plain(proJobLine(job, OWN));
    expect(line("adaptive_target")).toBe(
      `Your meals and weigh-ins point to ${group(2180)} kcal. Your target now is ${group(2350)} kcal.`
    );
    expect(line("training_macros")).toBe(
      "312g carbs on your hardest day, 268g at rest, at the same calories."
    );
    expect(line("long_charts")).toBe(
      "Your Deadlift since 12 Jan, plus your score’s 12-week trend and breakdown."
    );
    expect(line("race_plan")).toBe(
      "You’re in week 3 of 14 of your half marathon plan."
    );
  });

  it("claims nothing of the person where there is none", () => {
    for (const job of JOBS) {
      const line = proJobLine(job, NO_EXAMPLES);
      expect(line.length, job).toBeGreaterThan(0);
      expect(line, job).not.toMatch(/point to|You’re in|since/);
    }
  });
});

describe("the words", () => {
  const all = [
    ...Object.values(SCORE_WORDS),
    ...JOBS.flatMap((job) => [
      ...Object.values(PRO_JOB_WORDS[job]),
      proJobLine(job, NO_EXAMPLES),
      proJobLine(job, OWN),
      PRO_JOB_LINES[job],
    ]),
  ].join("\n");

  it("name the daily cap, and never say unlimited", () => {
    expect(all).toContain(`up to ${DAILY_AI_LIMITS.pro}\u00A0a\u00A0day`);
    expect(all).not.toMatch(/unlimited/i);
  });

  it("sell nothing that is free, and name no exception to a payment", () => {
    // Faster paces, race-week food, the long-run refuel and the steps offer
    // are free (owner, 24 December 2026), and the easing-off weeks a lapsed
    // runner keeps are a quiet kindness no paywall mentions.
    expect(all).not.toMatch(/pace|taper|refuel|steps|race week/i);
  });

  it("keep the house voice", () => {
    expect(all).not.toMatch(/[!—]|unlock|elevate/i);
  });
});

describe("what a lock was asking for", () => {
  it("by where the offer opened from, or the feature a sheet names", () => {
    expect(jobForSource("history")).toBe("long_charts");
    expect(jobForSource("score")).toBe("long_charts");
    expect(jobForSource("race_plan")).toBe("race_plan");
    expect(jobForSource("personal_target")).toBe("adaptive_target");
    expect(jobForSource("food_page")).toBe("ai_meals");
    expect(jobForSource("settings")).toBeNull();
    expect(jobForFeature("adaptive_macros")).toBe("training_macros");
    expect(jobForFeature("adaptive_tdee")).toBe("adaptive_target");
    expect(jobForFeature("ai_food_logging")).toBe("ai_meals");
    expect(jobForFeature(undefined)).toBeNull();
  });
});

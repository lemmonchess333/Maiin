/**
 * What the offer says of each of Pro's jobs: the heading and line when it
 * leads, and the title and line of its row under the lead. A row says the
 * person's own number where the app has one (`proExamples.ts`), and what
 * the job does where it does not.
 *
 * Plain functions, so every wording is tested without drawing a screen.
 */
import { DAILY_AI_LIMITS } from "@/lib/subscription";
import { parseLocalDate } from "@/lib/dateHelpers";
import type { ProExamples } from "@/lib/proExamples";
import type { ProFeatureKey } from "@/lib/proFeatures";
import type { PaywallSource } from "@/lib/paywallAnalytics";
import { CALORIE_UNIT, formatCalories } from "@/utils/formatNutrition";
import { formatDayMonth, keepTogether } from "@/utils/formatters";
import type { ProJob } from "./proIncludesCopy";

/** Whole when the line wraps: "a day." stood alone under it. */
const SCANS_A_DAY = keepTogether(`${DAILY_AI_LIMITS.pro} a day`);

interface JobWords {
  /** The screen's heading when this job leads. */
  heading: string;
  /** The sentence under it. */
  sub: string;
  /** The job's name on its own row. */
  title: string;
}

export const PRO_JOB_WORDS: Record<ProJob, JobWords> = {
  ai_meals: {
    heading: "Log a meal from a photo",
    sub: `Pro reads a meal from a photo, a label or your own words, up to ${SCANS_A_DAY}.`,
    title: "Log a meal from a photo",
  },
  adaptive_target: {
    heading: "Your calorie target, kept up to date",
    sub: "Pro works out what you burn from your meals and weigh-ins, and updates your target each week.",
    title: "A calorie target that adapts",
  },
  race_plan: {
    heading: "Every week of your race plan",
    sub: "Pro continues your half marathon, marathon or ultra plan past week 1. Race day and recovery are free.",
    title: "Long race plans",
  },
  training_macros: {
    heading: "Macros that shift with your training",
    sub: "Pro moves fat to carbs on the days you train, at the same calories.",
    title: "Macros that shift",
  },
  race_times: {
    heading: "See your time for every race",
    sub: "Your predicted 5K is free. Pro adds your 10K, half marathon and marathon, from the same runs.",
    title: "Predicted race times",
  },
  live_ghost: {
    heading: "Race your best run, live",
    sub: "On a route or in a race you’ve run before, Pro shows how far ahead or behind your best you are as you run.",
    title: "Race your best run, live",
  },
  long_charts: {
    heading: "See your charts past 3 months",
    sub: "Free charts go back 3 months. Pro draws the rest, with your score’s 12-week trend and breakdown.",
    title: "Charts beyond 3 months",
  },
  readiness: {
    heading: "Readiness from your sleep and heart",
    sub: "Pro reads your sleep and heart rate from Apple Health.",
    title: "Readiness from your sleep",
  },
};

/** The score's own heading and line, for its lock on Progress: a person who
 *  tapped "Score details" asked for the score, and met a lift's chart. */
export const SCORE_WORDS = {
  heading: "Your score, week by week",
  sub: "Your score is free. Pro adds its last 12 weeks, your average and what it is made of.",
} as const;

/** The line under a job's title on its row. */
export function proJobLine(job: ProJob, examples: ProExamples): string {
  switch (job) {
    case "ai_meals":
      return `A photo, a label or your own words, up to ${SCANS_A_DAY}.`;
    case "adaptive_target": {
      const target = examples.target;
      if (target?.personal != null)
        return `Your meals and weigh-ins point to ${kcal(target.personal)}. Your target now is ${kcal(target.now)}.`;
      return "Worked out from about two weeks of your meals and weigh-ins.";
    }
    case "race_plan":
      return examples.race
        ? `You’re in week ${examples.race.week} of ${examples.race.totalWeeks} of your ${examples.race.race} plan.`
        : "Half marathon, marathon and ultra plans beyond week 1.";
    case "training_macros": {
      const macros = examples.macros;
      return macros
        ? `${macros.training.carbs}g carbs on your hardest day, ${macros.rest.carbs}g at rest, at the same calories.`
        : "More carbs on the days you train, at the same calories.";
    }
    case "race_times":
      return "Your likely 10K, half marathon and marathon, from your own running.";
    case "live_ghost":
      return "Seconds ahead or behind your best, as you run a route again.";
    case "long_charts":
      return examples.lift
        ? `Your ${examples.lift.name} since ${since(examples.lift.first.date)}, plus your score’s 12-week trend and breakdown.`
        : "Plus your score’s 12-week trend and breakdown.";
    case "readiness":
      return "Your sleep and heart rate, read from Apple Health.";
  }
}

const kcal = (value: number) =>
  keepTogether(`${formatCalories(value)} ${CALORIE_UNIT}`);

const since = (key: string) =>
  keepTogether(formatDayMonth(parseLocalDate(key)));

/** The job a locked place in the app was asking for, by where the offer was
 *  opened from. Null where nobody asked for one job. */
export function jobForSource(source: PaywallSource): ProJob | null {
  switch (source) {
    case "food_page":
      return "ai_meals";
    case "personal_target":
      return "adaptive_target";
    case "history":
    case "score":
      return "long_charts";
    case "race_plan":
      return "race_plan";
    case "race_times":
      return "race_times";
    case "live_ghost":
      return "live_ghost";
    default:
      return null;
  }
}

/** The same, by the feature a sheet was opened for. */
export function jobForFeature(key: ProFeatureKey | undefined): ProJob | null {
  switch (key) {
    case "ai_food_logging":
      return "ai_meals";
    case "adaptive_tdee":
      return "adaptive_target";
    case "adaptive_macros":
      return "training_macros";
    default:
      return null;
  }
}

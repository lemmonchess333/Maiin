/** What Pro changes, for the example runner, from the code that does it. */
import { createRequire } from "node:module";
import { applyWeeklyCap, type CapState } from "@/lib/adaptiveTarget";
import {
  ADAPTIVE_TDEE_DEFAULTS,
  estimateAdaptiveTDEE,
} from "@/lib/adaptiveTdee";
import { parseLocalDate } from "@/lib/dateHelpers";
import { classifyDayIntensity } from "@/lib/dayIntensity";
import { getAdjustedTargets, programForNutrition } from "@/lib/phaseNutrition";
import { FREE_CHART_DAYS } from "@/lib/proExamples";
import { TRIAL_DAYS } from "@/lib/proPlans";
import type { SiteWeek } from "@/website/data/types";
import { DAY_NAMES, dayAfter, dayKeyOf } from "./dates";
import { START } from "./runner";
import type { PrintedSeason } from "./season";

const require = createRequire(import.meta.url);
const trial = require("../../../functions/lib/trialReminder.js") as {
  cancelByMs: (endsAtMs: number) => number;
  reminderAtMs: (t: {
    endsAtMs: number;
    startedAtMs: number;
    timeZone: string;
  }) => number;
  REMINDER_HOUR: number;
};

/** Carbs and fat across the week, as Pro moves them; free holds the rest
 *  day's split all week (`phaseNutrition`). */
export function carbsThroughTheWeek(
  season: PrintedSeason,
  week: SiteWeek,
  targetCalories: number
) {
  return week.days.map((day) => {
    const morning = season.mornings.get(day.date);
    if (!morning) throw new Error(`no morning for ${day.date}`);
    const { state } = morning;
    const profile = { ...morning.profile, targetCalories };
    const program = programForNutrition(state, profile);
    const tier = classifyDayIntensity({
      date: parseLocalDate(day.date),
      program,
      weekSchedule: profile.weekSchedule,
    });
    const at = (t: typeof tier) =>
      getAdjustedTargets(profile, "rest", program, t);
    const pro = at(tier);
    const free = at("REST");
    return {
      key: day.key,
      kcal: pro.calories,
      protein: pro.protein,
      carbs: pro.carbs,
      fat: pro.fat,
      freeCarbs: free.carbs,
      freeFat: free.fat,
    };
  });
}

/** The person the adaptive line is drawn for: they eat what the target says
 *  and in truth burn this much more than the formula allows. */
const TRUE_MAINTENANCE_OVER_FORMULA = 210;

/** Ten weeks of the target, reset weekly from meals and weigh-ins. Water
 *  moves the scales by a few hundred grams a day, the same few each time. */
export function adaptiveLine(formula: number) {
  const wobble = [0, 3, -2, 4, 1, -3, 2, -1, 3, -4, 1, 2, -2, 0];
  const burns = formula + TRUE_MAINTENANCE_OVER_FORMULA;
  const eaten: { dateKey: string; kcal: number }[] = [];
  const weighed: { dateKey: string; weightKg: number }[] = [];
  let kg = 65;
  let target = formula;
  let cap: CapState | null = null;
  const weeks: { week: number; free: number; pro: number }[] = [];
  const weigh = (n: number) =>
    weighed.push({
      dateKey: dayAfter(START, n),
      weightKg: Math.round((kg + wobble[(n * 3) % 14] / 10) * 10) / 10,
    });
  for (let week = 1; week <= 10; week += 1) {
    const from = dayAfter(START, (week - 1) * 7);
    // On the scales first thing, then the day's target.
    weigh((week - 1) * 7);
    const recent = <T extends { dateKey: string }>(rows: T[]) =>
      rows.filter(
        (r) => r.dateKey >= dayAfter(from, -ADAPTIVE_TDEE_DEFAULTS.windowDays)
      );
    const learned = estimateAdaptiveTDEE({
      intakeByDay: recent(eaten),
      weighIns: recent(weighed),
    });
    if (learned.ready && learned.learnedTDEE !== null) {
      const step = applyWeeklyCap({
        rawLearned: learned.learnedTDEE,
        formulaTarget: formula,
        prev: cap,
        now: parseLocalDate(from),
      });
      cap = step.capState;
      target = step.applied;
    }
    weeks.push({ week, free: formula, pro: target });
    for (let d = 0; d < 7; d += 1) {
      const dateKey = dayAfter(from, d);
      const n = (week - 1) * 7 + d;
      eaten.push({ dateKey, kcal: target });
      if (d > 0) weigh(n);
      kg += (target - burns) / 7700;
    }
  }
  return { burns, weeks };
}

/** The squat's heaviest set each week it was trained, and the first day a
 *  free account's charts show. */
export function squatHistory(season: PrintedSeason) {
  const points = season.weeks.flatMap((week) => {
    const end = dayAfter(week.start, 6);
    const kg = season.sessions
      .filter((s) => s.date >= week.start && s.date <= end)
      .flatMap((s) => s.lifts)
      .filter((l) => l.exerciseId === "squat")
      .map((l) => l.weight);
    return kg.length > 0 ? [{ date: week.start, kg: Math.max(...kg) }] : [];
  });
  const last = season.sessions.at(-1);
  if (!last || points.length === 0) throw new Error("the year has no squats");
  return { freeFrom: dayAfter(last.date, -FREE_CHART_DAYS), points };
}

/** The free week's days, for a trial begun on a Monday at 18:00, from the
 *  function that sends the email. */
export function trialWeek() {
  const zone = "Europe/London";
  const startedAtMs = Date.UTC(2027, 0, 4, 18);
  const endsAtMs = startedAtMs + TRIAL_DAYS * 86_400_000;
  const at = (ms: number) => {
    const [date, time] = new Date(ms)
      .toLocaleString("sv-SE", { timeZone: zone })
      .split(" ");
    const day = dayKeyOf(date);
    return { day, name: DAY_NAMES[day], time: time.slice(0, 5) };
  };
  return {
    days: TRIAL_DAYS,
    starts: at(startedAtMs),
    email: at(trial.reminderAtMs({ endsAtMs, startedAtMs, timeZone: zone })),
    cancelBy: at(trial.cancelByMs(endsAtMs)),
    paysFrom: at(endsAtMs),
  };
}

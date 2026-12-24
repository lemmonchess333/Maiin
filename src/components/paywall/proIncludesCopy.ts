import { DAILY_AI_LIMITS } from "@/lib/dailyAiLimits";

/** Each job Pro does, by name. `proJobs.ts` puts them in the order that
 *  suits the person looking; `PRO_INCLUDES` is the order for nobody in
 *  particular. */
export type ProJob =
  | "ai_meals"
  | "adaptive_target"
  | "race_plan"
  | "training_macros"
  | "long_charts"
  | "readiness";

/** What Pro includes, one line a job, strongest first and six at most
 *  (owner, 24 December 2026): a Pro member's card on the Pro page, the
 *  website and the store's text all say these. Each line is a runtime Pro
 *  gate: the AI reads, the target and the macros are in `proFeatures.ts`;
 *  race plans are `racePlanAccess.ts`, charts and the score's details
 *  `historyAccess.ts`, and sleep and heart `useBodySignals`. Faster running
 *  paces and the activity level offer from a week of steps are free, so
 *  neither is here. The server caps Pro's AI reads (`DAILY_AI_LIMITS`), so
 *  the first line names the cap, not "unlimited", and names every kind of
 *  read, since photos, labels and typed meals share the one count. */
export const PRO_JOB_LINES: Record<ProJob, string> = {
  ai_meals: `Meals read from a photo, a label or your own words, up to ${DAILY_AI_LIMITS.pro} a day`,
  adaptive_target: "A calorie target that adapts to you",
  race_plan: "Half marathon, marathon and ultra plans beyond week 1",
  training_macros: "Macros that shift with your training",
  long_charts:
    "Charts beyond 3 months, plus your score’s 12-week trend and breakdown",
  readiness: "Readiness from your sleep and heart rate in Apple Health",
};

export const PRO_INCLUDES: readonly string[] = Object.values(PRO_JOB_LINES);

/** What Pro does from the first day, for the trial offer that ends setup
 *  (A6): Pro gates that need no history. The calorie target adapts from 14
 *  days of weigh-ins and meals (Q87), past a 7-day trial; readiness needs
 *  7 earlier nights in Apple Health (`MIN_BASELINE_DAYS`, `bodySignals.ts`);
 *  old charts wait on old data. A typed meal is read by Gemini for Pro alone (`Food.tsx`'s `handleNLParse`,
 *  the server's `analyzeFoodText`), from the first meal; a free account's
 *  is read on the phone. */
export const PRO_FROM_DAY_ONE: readonly ProJob[] = [
  "ai_meals",
  "training_macros",
];

/** What stays free, said once under the plans on every offer. Each is
 *  ungated: lifting plans and the run tracker read no tier (a plan for a
 *  half marathon or longer past its first week is the one exception, Q85
 *  and Run27 (18), so the line says "lifting plan", not "training plan"), a
 *  typed meal goes to the on-device parser when there is no Pro
 *  (`Food.tsx`), and the barcode scanner is free on every tier (F2b). Every
 *  session logged stays, at any age; only its charts past 3 months are Pro.
 *  Tropos shows no adverts to anybody, so that is said of Tropos and never
 *  as something Pro takes away (owner, 24 December 2026). */
export const FREE_KEEPS =
  "Free keeps your lifting plan, 5K and 10K race plans, run tracking, food search, barcode scanning and every session you log. Tropos has no adverts on any plan.";

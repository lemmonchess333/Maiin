import { DAILY_AI_LIMITS } from "@/lib/dailyAiLimits";

/** What Pro includes, in the words the Pro page lists it, both for
 *  someone deciding (under the demo, before Continue) and for a Pro
 *  member (on their Pro card). One list, so the two cannot drift, six
 *  lines at most and strongest first (owner, 24 December 2026). Each line
 *  is a runtime Pro gate: the AI reads, the target and the macros are in
 *  `proFeatures.ts`; race plans are `racePlanAccess.ts`, charts and the
 *  score's details `historyAccess.ts`, and sleep and heart
 *  `useBodySignals`. Faster running paces and the activity level offer
 *  from a week of steps are free, so neither is here. The server caps
 *  Pro's AI reads (`DAILY_AI_LIMITS`), so the first line names the cap,
 *  not "unlimited", and names every kind of read, since photos, labels and
 *  typed meals share the one count. */
const AI_MEALS = `Meals read from a photo, a label or your own words, up to ${DAILY_AI_LIMITS.pro} a day`;
export const TRAINING_MACROS = "Macros that shift with your training";

export const PRO_INCLUDES: readonly string[] = [
  AI_MEALS,
  "A calorie target that adapts to you",
  "Half marathon, marathon and ultra plans beyond week 1",
  TRAINING_MACROS,
  "Charts beyond 3 months, plus your score’s 12-week trend and breakdown",
  "Readiness from your sleep and heart rate in Apple Health",
];

/** What Pro does from the first day, for the trial offer that ends setup
 *  (A6): Pro gates that need no history. The calorie target adapts from 14
 *  days of weigh-ins and meals (Q87), past a 7-day trial; readiness needs
 *  7 earlier nights in Apple Health (`MIN_BASELINE_DAYS`, `bodySignals.ts`);
 *  old charts wait on old data. A typed meal is read by Gemini for Pro alone (`Food.tsx`'s `handleNLParse`,
 *  the server's `analyzeFoodText`), from the first meal; a free account's
 *  is read on the phone. */
export const PRO_FROM_DAY_ONE: readonly string[] = [AI_MEALS, TRAINING_MACROS];

/** What stays free, said once under the list on the offer. Each is
 *  ungated: the plan and the run tracker read no tier (a plan for a half
 *  marathon or longer past its first week is the one exception, Q85 and
 *  Run27 (18); a 5K or 10K race plan is free), a typed meal goes to the
 *  on-device parser when there is no Pro (`Food.tsx`), and the barcode
 *  scanner is free on every tier (F2b). */
export const FREE_KEEPS =
  "Free keeps your training plan, 5K and 10K race plans, run tracking, food search, and barcode scanning.";

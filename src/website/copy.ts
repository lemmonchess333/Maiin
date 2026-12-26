/**
 * The site's fixed sentences, for the lines that must read the same wherever
 * they stand: what happens to a meal photo, who the voices are, what the
 * example is, what Pro costs. A page imports these and never retypes one.
 * `claims.test.ts` holds each against the app's own words.
 */
import {
  PRO_PLANS,
  TRIAL_DAYS,
  findPlan,
  perMonthLabel,
  yearlySavingPercent,
} from "@/lib/proPlans";
import { DAILY_AI_LIMITS } from "@/lib/dailyAiLimits";
import { EXAMPLE } from "./data/example";

/** Where a meal photo goes. Never shortened to "stays on your phone": it is
 *  sent to be read (CLAUDE.md, meal photos are device-local). */
export const PHOTO_WORDS =
  "You are asked first. The photo goes to Google’s Gemini to be read, and the only copy kept is the one on your phone.";

/** A typed meal on a free account, and on Pro (`Food.tsx` `handleNLParse`). */
export const TYPED_FREE = "Type what you ate and your phone works it out.";
export const TYPED_PRO =
  "On Pro, Google’s Gemini reads what you typed, so a longer description works too.";

/** `AI_VOICES_LINE`, the app's own: wherever a voice is heard or named. */
export const AI_VOICES = "Lottie and Adam are AI voices.";

/** Beside the card price on `/pro/buy`. */
export const NO_WEB_TRIAL =
  "There is no free trial here. New subscribers can start one in the iPhone app.";

/** Said once a page, in the foot, which reads it from there. */
export { MODELS_LINE } from "./photos/credits";

/** Beside every plan, week or pace on the site. */
export const EXAMPLE_LINE = `This is the app’s own output for a ${String(EXAMPLE.weightKg)}\u00a0kg runner whose last 10K took ${EXAMPLE.tenK}. Yours starts from your own answers.`;

const yearly = findPlan(PRO_PLANS, "yearly");
const monthly = findPlan(PRO_PLANS, "monthly");

/** What Pro costs, worked out from the app's own plans. */
export const PRICES = {
  /** "£39.99" */
  yearly: yearly.price,
  /** "£8.99" */
  monthly: monthly.price,
  /** "£3.33 a month": the year, a month at a time. */
  yearlyPerMonth: perMonthLabel(yearly) ?? "",
  /** "£107.88": twelve months at the monthly price. */
  monthlyOverAYear: `£${(monthly.priceValue * 12).toFixed(2)}`,
  /** 63, as in "63% less than paying monthly". */
  savingPercent: yearlySavingPercent(PRO_PLANS) ?? 0,
  yearlyValue: yearly.priceValue,
  monthlyValue: monthly.priceValue,
} as const;

/** Free days on an App Store subscription. The website gives none. */
export const FREE_DAYS = TRIAL_DAYS;

/** Photos, labels and typed meals Pro reads in a day, in one count. */
export const AI_READS_A_DAY = DAILY_AI_LIMITS.pro;

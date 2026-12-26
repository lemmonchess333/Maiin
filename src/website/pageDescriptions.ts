/**
 * Each page's description: the search result's and a pasted link's line,
 * 160 characters or fewer. The build writes it into the page's HTML; in the
 * browser it is only fetched by a move from one page to another
 * (`usePageHead`), so no page's first script carries all of them.
 */
import { PRO_PLANS, TRIAL_DAYS, findPlan } from "@/lib/proPlans";
import { PLAN_WEEKS, RACE_COUNT } from "@/website/siteFigures";
import type { SitePage, SitePageKey } from "@/website/sitePages";

const YEARLY = findPlan(PRO_PLANS, "yearly").price;
const MONTHLY = findPlan(PRO_PLANS, "monthly").price;

export const PAGE_DESCRIPTIONS: Readonly<Record<SitePageKey, string>> = {
  home: "Tropos plans your lifting and running week together and works out a daily calorie target. Race plans, a workout log and a food log in one iPhone app.",
  lifting:
    "A lifting plan for 2 to 6 days a week, over 150 drawn exercises, warm-up sets, a plate calculator and a map of the muscles you’ve worked.",
  running:
    "Race plans built back from race day, paces set from your last 10K, GPS runs with splits, and a plan for the day itself. Free 5K and 10K plans.",
  food: "A daily calorie target with protein, carbs and fat. Log by typing, searching or scanning a barcode, free. Photo logging is part of Pro.",
  social: `Circles of up to 8 with meet-ups, Spaces for ${RACE_COUNT} races, challenges with medals, and a weekly league scored against your own plan.`,
  pro: `Tropos Pro is ${MONTHLY} a month or ${YEARLY} a year, with ${TRIAL_DAYS} days free for new subscribers. See what Pro adds, what stays free and how to cancel.`,
  racePlans:
    "See every week of a 5K, 10K, half marathon or marathon plan before you download. Printed from Tropos, with lifting on the same week.",
  first5k:
    "Nine stages, from one-minute runs with walks to 30 minutes without a break. You move on when you’ve done two of a stage’s three runs.",
  plan5k: `An ${PLAN_WEEKS["5k"]}-week 5K plan with three runs and two lifts a week, printed from Tropos. Free in the app, from the first week to race day.`,
  plan10k: `A ${PLAN_WEEKS["10k"]}-week 10K plan with three runs and two lifts a week, printed from Tropos. Free in the app, from the first week to race day.`,
  planHalf: `A ${PLAN_WEEKS.half}-week half marathon plan with four runs and two lifts a week, printed from Tropos. Every session, with its pace. The first week is free.`,
  planMarathon: `A ${PLAN_WEEKS.marathon}-week marathon plan with four runs and two lifts a week, printed from Tropos. Every session, with its pace. The first week is free.`,
  hybrid:
    "A lifting split and a race plan on the same week. See a real week, what the research says about doing both, and what Tropos moves when life does.",
  history:
    "Move your runs, lifts, weight and meals into Tropos from the files other apps export, and take everything out again when you like.",
  tools:
    "Free calculators for running paces, race times, one-rep max, calories and plates. The same sums the app uses, and nothing you type is sent anywhere.",
  toolPace:
    "Enter a recent race and get your easy, tempo and interval paces, times for 5K to marathon, and even or faster-finish splits.",
  toolMax:
    "Work out your one-rep max from a set. The range widens as reps go up, and past 15 reps there is no answer, because nobody can know it.",
  toolCalories:
    "Estimate your daily calories, protein, carbs and fat from your age, height, weight and training. For healthy adults, with its limits stated.",
  toolPlates:
    "See which plates go on each side of the bar, in kg or lb, and the warm-up sets on the way to your working weight.",
  help: "Answers about your plan, runs, lifts, food, Pro and your account, and how to reach us.",
  about:
    "Why lifting, running and food share one plan, how Tropos treats you and your data, and who runs it.",
  press:
    "Screens, the logo and facts about Tropos, an iPhone app that plans lifting, running and food together. Free to use in a story about the app.",
  support:
    "Get help with Tropos: how to reach support, what to send with a problem and what to do when you can’t sign in.",
  privacy:
    "How Tropos collects, uses and protects your data, and the choices you have.",
  terms:
    "The terms for using Tropos and Tropos Pro: your account, subscriptions, what you post and what each side is responsible for.",
  proInfo:
    "The full information before you pay for Tropos Pro by card in the UK: price, renewal, cancelling, refunds, who sells it and where to write.",
  proBuy:
    "Buy a year of Tropos Pro by card in the UK, for the account you already use in the iPhone app.",
  account:
    "See and cancel the Tropos Pro subscription you bought by card on this website.",
};

const planPicture = (race: string) =>
  `A column for each week of ${race} plan, its long run in a deeper colour, up to race week in black.`;

/** What each preview picture shows beside its page's title, for someone who
 *  cannot see it (`scripts/website/renderOgImagesParts.ts` draws them). */
export const PICTURE_WORDS: Readonly<Record<string, string>> = {
  "/og/home.jpg":
    "A week of training as seven photographs, Monday to Sunday: two lifts, three runs and two rest days.",
  "/og/lifting.jpg":
    "Two screens of the app: a barbell squat logged set by set, and a map of the muscles trained each week.",
  "/og/running.jpg":
    "Two screens of the app: a finished run on its map of the Thames, and a pacing plan for a 10K.",
  "/og/food.jpg":
    "The app’s Food page: a dial of the calories left today, over protein, carbs and fat.",
  "/og/social.jpg":
    "Two screens of the app: a month’s distance challenge with its leaderboard, and a Circle with its next meet-up.",
  "/og/pro.jpg":
    "A bar chart of carbs for each day of a week, higher on the two hardest days.",
  "/og/race-plans.jpg":
    "The 5K, 10K, half marathon and marathon plans side by side, a column for each week.",
  "/og/race-plans-first-5k.jpg":
    "Nine rows, one a stage: short runs between walks at the top, one long run at the bottom.",
  "/og/race-plans-5k.jpg": planPicture("a 5K"),
  "/og/race-plans-10k.jpg": planPicture("a 10K"),
  "/og/race-plans-half-marathon.jpg": planPicture("a half marathon"),
  "/og/race-plans-marathon.jpg": planPicture("a marathon"),
  "/og/hybrid.jpg":
    "A week as bars of minutes: two lifts in purple, three runs in coral, and rest on Thursday and Sunday.",
  "/og/bring-your-history.jpg":
    "A list of the files Tropos reads: runs as GPX or TCX, and lifts, weigh-ins and meals as CSV.",
  "/og/tools.jpg":
    "Four answers from the calculators: an easy pace, a one-rep max, a day’s calories and the plates for each side.",
  "/og/tools-pace-calculator.jpg":
    "A table of easy, marathon, tempo and interval paces worked out from one 10K time.",
  "/og/tools-one-rep-max.jpg":
    "A one-rep max worked out from one set, shown as a range along a scale in kilograms.",
  "/og/tools-calorie-calculator.jpg":
    "A day’s calories, split into protein, carbs and fat.",
  "/og/tools-plate-calculator.jpg":
    "One end of a barbell with its two plates on, and what each side weighs.",
  "/og/help.jpg":
    "A list of what the answers cover: your plan, runs, lifts, food, Pro and your account.",
  "/og/about.jpg": "Three women running past a stone building, laughing.",
  "/og/press.jpg":
    "Two screens of the app on a lift day: Home, and the Train page with the week.",
  "/og/pro-information.jpg":
    "A list of what to read before paying by card: the price, cancelling, refunds, who sells it and where to write.",
};

export interface DescribedPage extends SitePage {
  description: string;
  /** What the page's picture shows. */
  imageAlt: string;
}

/** The page with its description, as the build writes it out. */
export function described(page: SitePage): DescribedPage {
  const imageAlt = PICTURE_WORDS[page.image];
  if (!imageAlt) throw new Error(`No words for the picture ${page.image}`);
  return { ...page, description: PAGE_DESCRIPTIONS[page.key], imageAlt };
}

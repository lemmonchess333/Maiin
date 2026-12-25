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

export interface DescribedPage extends SitePage {
  description: string;
}

/** The page with its description, as the build writes it out. */
export function described(page: SitePage): DescribedPage {
  return { ...page, description: PAGE_DESCRIPTIONS[page.key] };
}

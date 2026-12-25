/**
 * The trial offer that ends setup (Biz1 call 3, Q72; A6 call 2): one
 * screen, after the plan is built and before Home, giving three reasons
 * for Pro, the trial, and a plain Not now.
 *
 * One trial per account: an account that has had one, or is Pro, goes
 * straight to Home. The server holds the real line (`checkoutTrial.js`);
 * the App Store holds its own for the Apple ID, and the screen offers the
 * price without a trial where Apple says no (`offersTrial`). Someone who
 * says Not now meets Pro again on day 14, when their personal target is
 * ready (Q87), and wherever a Pro feature is.
 */
import { flowVariant } from "@/lib/flowVariant";
import {
  getSubscriptionInfo,
  isCheckoutTrialEligible,
} from "@/lib/subscription";
import { DAILY_AI_LIMITS } from "@/lib/dailyAiLimits";
import type { UserProfile } from "@/lib/auth";
import { TRIAL_DAYS } from "@/lib/proPlans";
import { isProRaceDistance, proRaceName } from "@/lib/racePlanAccess";
import {
  addLocalDays,
  parseLocalDate,
  startOfLocalWeek,
} from "@/lib/dateHelpers";
import { formatDayMonthLong } from "@/utils/formatters";
import { PRO_JOB_LINES } from "@/components/paywall/proIncludesCopy";
import {
  readSessionString,
  removeSessionKey,
  writeSessionString,
} from "@/lib/sessionStore";

/** The offer's own page, full screen like setup. */
export const TRIAL_OFFER_PATH = "/trial-offer";

/** Whether this account meets the offer: the flow shows it, and the
 *  account can still take a trial. */
export function meetsTrialOffer(profile: UserProfile | null): boolean {
  return (
    flowVariant("setupTrialOffer") === "offer" &&
    isCheckoutTrialEligible(profile) &&
    !getSubscriptionInfo(profile).isPro
  );
}

/** Where setup goes once the plan is built. */
export function pathAfterSetup(profile: UserProfile | null): string {
  return meetsTrialOffer(profile) ? TRIAL_OFFER_PATH : "/";
}

/** The offer's words. */
export const TRIAL_OFFER_COPY = {
  kicker: "Your plan is ready",
  /** With the trial, and where the App Store gives this Apple ID none. */
  title: (withTrial: boolean) =>
    withTrial ? `Try Pro free for ${TRIAL_DAYS} days` : "Add Pro to your plan",
  /** What stays free, then what Pro adds. "Your plan stays free" is not
   *  true of a runner whose race plan has weeks that are Pro
   *  (`trialOfferLead`). */
  lead: "Your plan stays free. Pro adds:",
  /** `PRO_JOB_LINES.ai_meals`, a word shorter: beside the photo it is two
   *  lines, as the other reasons are, and "a day" stood alone on a third. */
  meals: `Meals read from a photo, a label or your words, up to ${DAILY_AI_LIMITS.pro} a day`,
  /** The target, by what moves it. The small print has the meals: with
   *  them here it took three lines at 320 px, and the plans stood below
   *  the first screen. */
  target: "A calorie target that adapts to your weigh-ins",
  /** Free charts reach back 3 months (`FREE_CHART_DAYS`). */
  charts: "Charts that go back past your last 3 months",
  /** The macros line said of the plan above it, which has sessions in it
   *  (`TrialPlanCard`): Pro moves fat to carbs on a training day and
   *  keeps the day's calories (`dayIntensity`). */
  planMacros: "Higher carbs on training days, same daily calories",
  /** When the target starts to adapt, which is after a 7-day trial (Q87),
   *  so nobody starts one to see it. Readiness needs an Apple Watch or
   *  another tracker's sleep in Apple Health, and seven nights of it. */
  later:
    "Pro adapts your target after about two weeks of meals and weigh-ins, and reads your readiness from sleep in Apple Health.",
  /** Where the charts are not one of the three. In readiness's place: a
   *  third line would push the monthly plan further off the screen. */
  laterCharts:
    "Pro adapts your target after about two weeks of meals and weigh-ins. Its charts go back past your last 3 months.",
  /** For someone whose target Pro leaves alone. */
  laterReadiness:
    "If your sleep is in Apple Health, Pro reads it for readiness.",
  notNow: "Not now",
} as const;

/** The offer's lead for this account. `proRace` is the distance of a
 *  plan that is Pro after its first week (`isProRaceDistance`), null for
 *  any other plan; `lifts` whether the plan has lifting in it. */
export function trialOfferLead(plan: {
  proRace: string | null | undefined;
  lifts: boolean;
  freeWeekUsed: boolean;
}): string {
  if (!isProRaceDistance(plan.proRace)) return TRIAL_OFFER_COPY.lead;
  const race = `your ${proRaceName(plan.proRace)} plan`;
  const free = plan.freeWeekUsed ? `race day of ${race}` : `week 1 of ${race}`;
  const kept = plan.lifts
    ? `Your lifting plan stays free, and so does ${free}.`
    : `${free[0].toUpperCase()}${free.slice(1)} stays free.`;
  return `${kept} Pro adds:`;
}

/** The offer's three reasons (owner, 25 December 2026), for this person.
 *  What works on day one comes first: a long race plan for an account whose
 *  free week is used, since its plan waits on Pro today (for everyone else
 *  the first week is free, `trialOfferRaceLine`), the meals Pro reads, and
 *  the macros where theirs would move (`trainingDayMacros`). Then the two
 *  that need time: the target that adapts, except for someone who set
 *  theirs by hand, which Pro never moves, and charts past 3 months.
 *  `planMacros` says the macros line of the week on the card. */
export function trialOfferReasons(plan: {
  proRace: string | null | undefined;
  freeWeekUsed: boolean;
  macrosShift: boolean;
  planMacros: boolean;
  pinnedTarget: boolean;
}): string[] {
  const reasons: (string | false)[] = [
    isProRaceDistance(plan.proRace) &&
      plan.freeWeekUsed &&
      `Your full ${proRaceName(plan.proRace)} plan`,
    TRIAL_OFFER_COPY.meals,
    plan.macrosShift &&
      (plan.planMacros
        ? TRIAL_OFFER_COPY.planMacros
        : PRO_JOB_LINES.training_macros),
    !plan.pinnedTarget && TRIAL_OFFER_COPY.target,
    TRIAL_OFFER_COPY.charts,
    PRO_JOB_LINES.readiness,
  ];
  return reasons.filter((line) => line !== false).slice(0, 3);
}

/** The small print under the reasons: what Pro needs first. Null where the
 *  reasons have said it all. */
export function trialOfferLater(
  reasons: readonly string[],
  pinnedTarget: boolean
): string | null {
  if (!pinnedTarget)
    return reasons.includes(TRIAL_OFFER_COPY.charts)
      ? TRIAL_OFFER_COPY.later
      : TRIAL_OFFER_COPY.laterCharts;
  return reasons.includes(PRO_JOB_LINES.readiness)
    ? null
    : TRIAL_OFFER_COPY.laterReadiness;
}

/**
 * When a long race plan needs Pro, on its own line and with its day: "From
 * week 2, on 4 January, your marathon plan is part of Pro." It stood in the
 * first day's list, which it is not true of, and a plan made late in the
 * week starts on the Monday after (`RunPlan.leadInWeek`), so its second week
 * can fall after a 7-day trial. The line says so rather than let someone
 * start a trial to see it. Null for a plan with no such week, and for an
 * account whose free week is used (`trialOfferReasons`). The day waits on the
 * plan being read.
 */
export function trialOfferRaceLine({
  proRace,
  freeWeekUsed,
  runPlan,
  today,
  withTrial,
}: {
  proRace: string | null | undefined;
  freeWeekUsed: boolean;
  runPlan: { leadInWeek?: string } | null | undefined;
  /** The local day, "yyyy-MM-dd". */
  today: string;
  withTrial: boolean;
}): string | null {
  if (!isProRaceDistance(proRace) || freeWeekUsed) return null;
  const race = `your ${proRaceName(proRace)} plan is part of Pro.`;
  if (!runPlan) return `From week 2, ${race}`;
  const day = parseLocalDate(today);
  const weekTwo = addLocalDays(
    startOfLocalWeek(day),
    runPlan.leadInWeek ? 14 : 7
  );
  const line = `From week 2, on ${formatDayMonthLong(weekTwo)}, ${race}`;
  return withTrial && weekTwo >= addLocalDays(day, TRIAL_DAYS)
    ? `${line} A trial started today ends by then.`
    : line;
}

/* The website's checkout leaves the app and returns to /upgrade, where its
   Web Purchase Link is set to send it, whatever began it. A checkout begun
   from the offer is noted for the tab, so its return goes on to Home, as
   every other way off the offer does. The note is that one checkout's:
   every checkout that starts writes or clears it (`useProCheckout`), and
   the offer clears it when it is on screen again (Back from the checkout)
   or left in the app. */
const webCheckoutKey = (uid: string) => `tropos.trialOffer.webCheckout.${uid}`;

/** The offer is sending this account to the website's checkout. */
export function noteTrialOfferWebCheckout(uid: string): void {
  writeSessionString(webCheckoutKey(uid), "1");
}

/** No checkout from the offer is away: none left the app, another began,
 *  or the offer is on screen again. */
export function forgetTrialOfferWebCheckout(uid: string): void {
  removeSessionKey(webCheckoutKey(uid));
}

/** Back on /upgrade from the website's checkout: whether the offer sent
 *  it, so the return goes Home. Read once. */
export function takeTrialOfferWebCheckout(uid: string): boolean {
  const sent = readSessionString(webCheckoutKey(uid)) === "1";
  removeSessionKey(webCheckoutKey(uid));
  return sent;
}

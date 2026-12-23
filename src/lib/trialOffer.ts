/**
 * The trial offer that ends setup (Biz1 call 3, Q72; A6 call 2): one
 * screen, after the plan is built and before Home, naming what Pro does
 * from the first day, the trial, and a plain Not now.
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
import type { UserProfile } from "@/lib/auth";
import { TRIAL_DAYS } from "@/lib/proPlans";
import { isProRaceDistance, proRaceName } from "@/lib/racePlanAccess";
import { PRO_FROM_DAY_ONE } from "@/components/paywall/proIncludesCopy";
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
  lead: "Your plan stays free. From day one, Pro adds:",
  /** The macros line said of the plan above it, which has sessions in it
   *  (`TrialPlanCard`): Pro moves fat to carbs on a training day and
   *  keeps the day's calories (`dayIntensity`). */
  planMacros: "Higher carbs on training days, same daily calories",
  dayOne: PRO_FROM_DAY_ONE,
  start: "Start free trial",
  notNow: "Not now",
} as const;

/** The offer's lead for this account. `proRace` is the distance of a race
 *  plan with weeks that wait on Pro (`racePlanHasProWeeks`), null for any
 *  other plan; `lifts` whether the plan has lifting in it. */
export function trialOfferLead(plan: {
  proRace: string | null | undefined;
  lifts: boolean;
  freeWeekUsed: boolean;
}): string {
  if (!isProRaceDistance(plan.proRace)) return TRIAL_OFFER_COPY.lead;
  const race = `your ${proRaceName(plan.proRace)} plan`;
  const free = plan.freeWeekUsed
    ? `the taper and race day of ${race}`
    : `week 1 of ${race}`;
  const verb = plan.freeWeekUsed ? "do" : "does";
  const kept = plan.lifts
    ? `Your lifting plan stays free, and so ${verb} ${free}.`
    : `${free[0].toUpperCase()}${free.slice(1)} ${plan.freeWeekUsed ? "stay" : "stays"} free.`;
  return `${kept} From day one, Pro adds:`;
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

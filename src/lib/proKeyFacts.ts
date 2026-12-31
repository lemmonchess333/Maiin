/**
 * The facts someone has to see, together, before they pay for Pro: Annex A
 * of the CMA's guidance on the UK's subscription rules (Digital Markets,
 * Competition and Consumers Act 2024, from 1 January 2027). Every screen
 * with a button that pays draws them from here (`KeyFacts`): the Pro page,
 * its sheet and the offer that ends setup.
 *
 * One function builds every word from the plan, the shop and the trial, so
 * the three screens cannot come to say different things. The prices are the
 * plan's own, so in the iPhone app they are the App Store's, in its currency.
 *
 * What is only true of UK buyers is said only beside a price in pounds:
 * the 14 days to change your mind, and how often Apple reminds. Both are
 * from Apple's own UK terms (apple.com/legal/internet-services/itunes/uk,
 * read on 31 December 2026). The Terms of Service carry the detail
 * (`TERMS_PRO_ID`).
 */
import { addDays } from "date-fns";
import { perMonthLabel, TRIAL_DAYS, type ProPlan } from "@/lib/proPlans";
import { formatWeekdayDayMonth } from "@/utils/formatters";

/** Where the Terms describe Pro: `/terms#pro`, the id on that heading. */
export const TERMS_PRO_ID = "pro";

/** The last day to cancel a trial for nothing: Apple wants it a day before
 *  the trial ends. */
const LAST_FREE_DAY = TRIAL_DAYS - 1;
/** The day of the reminder email, two days before that. The server sends it
 *  (functions/lib/trialReminder.js), and proKeyFacts.cross.test.ts holds the
 *  two to one day. */
const REMINDER_DAY = LAST_FREE_DAY - 2;

export interface TrialStep {
  kind: "start" | "reminder" | "cancel" | "charge";
  when: string;
  what: string;
}

export interface KeyFact {
  label: string;
  text: string;
  /** Ends with a link to where the Terms say it in full. */
  terms?: boolean;
}

export interface ProKeyFacts {
  /** The free trial by date, or empty without one. */
  steps: TrialStep[];
  facts: KeyFact[];
}

interface Options {
  plan: ProPlan;
  /** Who sells it: Apple in the iPhone app, Tropos on the web. */
  platform: "web" | "ios";
  withTrial: boolean;
  /** When they would start: the trial's dates count from it. */
  now: Date;
}

function trialSteps({ plan, now }: Options): TrialStep[] {
  const day = (n: number) => formatWeekdayDayMonth(addDays(now, n));
  return [
    {
      kind: "start",
      when: "Today",
      what: `${TRIAL_DAYS} days of Pro start. Nothing to pay.`,
    },
    {
      kind: "reminder",
      when: day(REMINDER_DAY),
      what: "We email you a reminder.",
    },
    {
      kind: "cancel",
      when: day(LAST_FREE_DAY),
      what: "Last day to cancel and pay nothing, by the time of day you start.",
    },
    {
      kind: "charge",
      when: day(TRIAL_DAYS),
      what: `First payment, ${plan.price}, unless you’ve cancelled.`,
    },
  ];
}

/** When they can change their mind, and what they get back. */
function fourteenDays({ plan, platform, withTrial }: Options): string {
  const yearly = plan.id === "yearly";
  const moments = [
    withTrial ? "starting the trial" : "subscribing",
    ...(withTrial ? ["the trial ending"] : []),
    ...(yearly ? ["a yearly renewal"] : []),
  ];
  const last = moments.pop();
  const when = moments.length > 0 ? `${moments.join(", ")} or ${last}` : last;
  const from = platform === "ios" ? "from Apple" : "from us";
  const after = [
    ...(withTrial ? ["a trial"] : []),
    ...(yearly ? ["a renewal"] : []),
  ].join(" or ");
  const share = after
    ? ` After ${after}, that is less a share for the days you’ve had.`
    : "";
  return `In the UK you can also cancel within 14 days of ${when}, and get your money back ${from}.${share}`;
}

export function proKeyFacts(options: Options): ProKeyFacts {
  const { plan, platform, withTrial } = options;
  const ios = platform === "ios";
  const yearly = plan.id === "yearly";
  const period = yearly ? "year" : "month";
  const uk = plan.currencyCode === "GBP";
  const perMonth = perMonthLabel(plan);

  const facts: KeyFact[] = [
    {
      label: "Renews",
      text: `${plan.price} every ${period} until you cancel.${
        perMonth ? ` That is ${perMonth}.` : ""
      }`,
    },
    {
      label: "Least you pay",
      text: withTrial
        ? `Nothing if you cancel in the trial, ${plan.price} if you don’t.`
        : `${plan.price}, for the first ${period}.`,
    },
    {
      label: "Minimum term",
      text: `None. If you cancel, Pro stays on to the end of the ${period} you’ve paid for.`,
    },
    {
      label: "To cancel",
      text: ios
        ? "On your iPhone: Settings, your name, Subscriptions, Tropos. Do it at least 24 hours before the next payment."
        : "In Tropos: Settings, Account, Manage subscription. Do it at least 24 hours before the next payment.",
    },
    {
      label: "If the price goes up",
      text: `${ios ? "Apple tells" : "We tell"} you first, so you can cancel before you pay it.`,
    },
  ];
  if (uk && ios) {
    facts.push({
      label: "Renewal reminders",
      text: yearly
        ? "Apple sends one about 5 weeks before each renewal, and one about a week before."
        : "Apple sends one every 6 months.",
    });
  }
  if (uk) {
    facts.push({
      label: "14 days to change your mind",
      text: fourteenDays(options),
      terms: true,
    });
  }
  return { steps: withTrial ? trialSteps(options) : [], facts };
}

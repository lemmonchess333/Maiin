import { useId } from "react";
import {
  PRO_PLANS,
  TRIAL_DAYS,
  getBilledPriceLine,
  perMonthLabel,
  yearlySavingPercent,
  type ProPlan,
} from "@/lib/proPlans";
import { clsx } from "clsx";
import AppStoreBadge from "@/website/AppStoreBadge";

/** The line under a plan's price, worked out from the plans themselves. */
function beside(plan: ProPlan): string {
  if (plan.id === "yearly")
    return `${perMonthLabel(plan) ?? ""}. ${String(yearlySavingPercent(PRO_PLANS))}% less than paying monthly.`;
  const year = new Intl.NumberFormat("en-GB", {
    style: "currency",
    currency: plan.currencyCode,
  }).format(plan.priceValue * plan.periodsPerYear);
  return `${year} over a year.`;
}

/**
 * What Pro costs: a year or a month, what is charged and when, and the way
 * to it. Every figure comes from the app's own plans (`proPlans.ts`).
 *
 * Pro starts in the iPhone app. `web` is the owner's switch to sell here
 * (`WEB_SELLING`): with it, a year can also be bought by card in the UK,
 * and the card says beside that link that no free days come with it. Off,
 * the card says nothing about cards at all.
 *
 * Both plans' terms are in the HTML and the radio picks which one shows,
 * in CSS, so the choice works before any script has run.
 */
export default function PriceCard({
  web,
  badge = true,
  className,
}: {
  web: boolean;
  /** The page's one App Store badge is here. */
  badge?: boolean;
  className?: string;
}) {
  const name = useId();
  return (
    <div className={clsx("site-card site-price", className)}>
      <fieldset>
        <legend className="sr-only">How often you pay</legend>
        {PRO_PLANS.map((plan) => (
          <label key={plan.id} className="site-price-option">
            <input
              type="radio"
              name={name}
              value={plan.id}
              defaultChecked={plan.recommended === true}
            />
            <span aria-hidden="true" className="site-radio" />
            <span className="site-price-row">
              <span className="text-lg font-bold">{plan.label}</span>{" "}
              <span className="whitespace-nowrap text-muted-foreground">
                <b className="text-2xl font-bold tracking-tight text-foreground">
                  {plan.price}
                </b>{" "}
                {plan.periodPhrase}
              </span>
            </span>
            <span className="col-start-2 text-base text-muted-foreground">
              {beside(plan)}
            </span>
          </label>
        ))}
      </fieldset>
      <div className="px-2 pt-5 pb-1 md:px-3">
        <div className="site-price-terms">
          {PRO_PLANS.map((plan) => (
            <div key={plan.id} data-plan={plan.id}>
              <p className="text-lg text-muted-foreground">
                <b className="font-semibold text-foreground">
                  {TRIAL_DAYS} days free
                </b>{" "}
                for new subscribers
                {getBilledPriceLine(plan, true).replace(
                  /^\d+ days free/,
                  ""
                )}{" "}
                until you cancel. No adverts, on Pro or free.
              </p>
            </div>
          ))}
        </div>
        <div className="mt-2 flex flex-wrap items-center gap-x-4">
          {badge && <AppStoreBadge />}
          {/* Beside the badge, or under it where that leaves a word a line. */}
          <p className="site-small max-w-[13em] min-w-[8em] flex-1 text-muted-foreground">
            Start Pro inside the app. Prices in pounds.
          </p>
        </div>
        {web && (
          <div className="site-price-terms mt-3">
            <p
              data-plan="yearly"
              className="border-t border-border pt-4 text-base text-muted-foreground"
            >
              {/* A full load: that page's policy is its own. */}
              <a href="/pro/buy" className="site-inline-link font-semibold">
                In the UK, buy a year by card.
              </a>{" "}
              No free days this way, and 14 days to change your mind.
            </p>
          </div>
        )}
      </div>
    </div>
  );
}

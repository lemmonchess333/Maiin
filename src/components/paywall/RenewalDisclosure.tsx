import { cn } from "@/lib/utils";
import {
  getBilledPriceLine,
  getRenewalDisclosure,
  getRenewalTerms,
  type PaywallPlatform,
  type ProPlan,
} from "@/lib/proPlans";

/**
 * RenewalDisclosure — what the checkout button above it will charge, and
 * that it renews. Shared by the Upgrade page and ProModal so the two cannot
 * drift, as `PlanPicker` is.
 *
 * App Store Guideline 3.1.2: the billed amount has to be clear, and with a
 * free trial at least as prominent as the trial. The trial's button reads
 * "Start free trial" and names no price, so the price line sits
 * directly beneath it at the size and weight of that label ("7 days free,
 * then £39.99 a year."), not in the small print. Without a trial the price
 * is already on the button ("Start Pro — £39.99/yr"), and the whole block
 * is small print.
 *
 * Either way the text reads, whole, as `getRenewalDisclosure`: the price
 * line, then that it renews and where to cancel. With the trial it is
 * drawn in its two parts, so the price line can carry the weight.
 *
 * `part` draws one of the two alone, for the trial offer on a short screen:
 * the price stays under the button and the terms scroll with the offer.
 */
interface Props {
  plan: ProPlan;
  platform: PaywallPlatform;
  withTrial: boolean;
  part?: "price" | "terms";
  className?: string;
}

export default function RenewalDisclosure({
  plan,
  platform,
  withTrial,
  part,
  className,
}: Props) {
  if (part === "terms")
    return (
      <p
        className={cn(
          "text-xs text-muted-foreground text-center leading-snug",
          className
        )}
      >
        {getRenewalTerms(platform)}
      </p>
    );
  if (withTrial) {
    return (
      <p className={cn("text-center leading-snug", className)}>
        {/* The size and weight of the large button's own label, so the
            price reads as loud as "Start free trial" above it. */}
        <span className="block text-base font-semibold text-foreground">
          {`${getBilledPriceLine(plan, true)}.`}
        </span>
        {part ? null : (
          <>
            {" "}
            <span className="block mt-0.5 text-xs text-muted-foreground">
              {getRenewalTerms(platform)}
            </span>
          </>
        )}
      </p>
    );
  }

  return (
    <p
      className={cn(
        "text-xs text-muted-foreground text-center leading-snug",
        className
      )}
    >
      {part
        ? `${getBilledPriceLine(plan, false)}.`
        : getRenewalDisclosure(plan, { platform })}
    </p>
  );
}

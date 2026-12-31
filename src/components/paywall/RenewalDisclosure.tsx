import { cn } from "@/lib/utils";
import { getBilledPriceLine, type ProPlan } from "@/lib/proPlans";

/**
 * RenewalDisclosure: what the checkout button above it will charge, and how
 * often. Shared by every screen that sells Pro so they cannot drift, as
 * `PlanPicker` is.
 *
 * App Store Guideline 3.1.2: the billed amount has to be clear, and with a
 * free trial at least as prominent as the trial. The trial's button reads
 * "Start free trial" and names no price, so the price line sits
 * directly beneath it at the size and weight of that label ("7 days free,
 * then £39.99 a year."), not in the small print. Without a trial the price
 * is already on the button ("Start Pro · £39.99/yr"), and this is small
 * print.
 *
 * That it renews, how to cancel and the rest are in `KeyFacts`, together,
 * and not said again here.
 */
interface Props {
  plan: ProPlan;
  withTrial: boolean;
  className?: string;
}

export default function RenewalDisclosure({
  plan,
  withTrial,
  className,
}: Props) {
  return (
    <p
      className={cn(
        "text-center leading-snug",
        // The size and weight of the large button's own label, so the
        // price reads as loud as "Start free trial" above it.
        withTrial
          ? "text-base font-semibold text-foreground"
          : "text-xs text-muted-foreground",
        className
      )}
    >
      {`${getBilledPriceLine(plan, withTrial)}.`}
    </p>
  );
}

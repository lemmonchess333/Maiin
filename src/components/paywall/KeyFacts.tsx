import { useId, type Ref } from "react";
import { Link } from "react-router-dom";
import { CalendarX, Crown, Mail, Unlock, type LucideIcon } from "lucide-react";
import Card from "@/components/ui/Card";
import { cn } from "@/lib/utils";
import type { ProPlan } from "@/lib/proPlans";
import { proKeyFacts, TERMS_PRO_ID, type TrialStep } from "@/lib/proKeyFacts";

/**
 * What Pro costs, when, and how to stop it, as one set on a card of its own
 * by the button that pays (`proKeyFacts` holds the words and the law behind
 * them). With a free trial its days come first, by date: what happens
 * today, the reminder, the last day to cancel for nothing and the first
 * payment, with its amount (App Store Guideline 3.1.2 wants it stated where
 * the trial is).
 *
 * The price line under the button is `RenewalDisclosure`'s, at the weight of
 * the button's own label; this is the small print, and all of it. Nothing
 * here is folded away: the rules want it read without a tap. The trial's
 * days and the renewal terms had a place each until these held both.
 */
interface Props {
  plan: ProPlan;
  platform: "web" | "ios";
  withTrial: boolean;
  className?: string;
  /** `useFactsFirst`'s, where the button that pays stays in place. */
  ref?: Ref<HTMLElement>;
}

const STEP_ICONS: Record<TrialStep["kind"], LucideIcon> = {
  start: Unlock,
  reminder: Mail,
  cancel: CalendarX,
  charge: Crown,
};

export default function KeyFacts({
  plan,
  platform,
  withTrial,
  className,
  ref,
}: Props) {
  const headingId = useId();
  const { steps, facts } = proKeyFacts({
    plan,
    platform,
    withTrial,
    now: new Date(),
  });

  return (
    <Card
      ref={ref}
      as="section"
      size="compact"
      tone="flat"
      aria-labelledby={headingId}
      className={cn(
        "scroll-mt-3 space-y-3 text-xs leading-snug text-muted-foreground",
        className
      )}
    >
      <h2
        id={headingId}
        className="text-sm font-semibold text-foreground outline-none"
      >
        Key facts
      </h2>
      {steps.length > 0 && (
        <ol className="space-y-2" aria-label="How your free trial works">
          {steps.map(({ kind, when, what }) => {
            const Icon = STEP_ICONS[kind];
            return (
              <li key={kind} className="flex items-start gap-2.5">
                <span
                  className="size-6 rounded-full bg-primary/10 flex items-center justify-center shrink-0 -mt-px"
                  aria-hidden="true"
                >
                  <Icon className="size-3 text-primary" />
                </span>
                <p className="min-w-0 pt-0.5">
                  <span className="font-semibold text-foreground">{when}</span>:{" "}
                  {what}
                </p>
              </li>
            );
          })}
        </ol>
      )}
      <dl className="space-y-2">
        {facts.map(({ label, text, terms }) => (
          <div key={label}>
            <dt className="inline font-semibold text-foreground">{label}:</dt>{" "}
            <dd className="inline">
              {text}
              {terms && (
                <>
                  {" "}
                  <Link
                    to={`/terms#${TERMS_PRO_ID}`}
                    className="relative inline-block underline underline-offset-2 rounded-sm after:absolute after:-inset-y-3.5 after:inset-x-0 after:content-[''] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                  >
                    Details in the Terms
                  </Link>
                </>
              )}
            </dd>
          </div>
        ))}
      </dl>
    </Card>
  );
}

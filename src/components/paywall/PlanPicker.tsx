import { useRef } from "react";
import { haptic } from "@/lib/haptic";
import { cn } from "@/lib/utils";
import { perMonthLabel, type PlanId, type ProPlan } from "@/lib/proPlans";

/**
 * PlanPicker — the monthly / yearly radiogroup, once.
 *
 * ProModal and the Upgrade page each carried their own copy of this
 * markup (the same radio tile, two radii, two hover treatments), so a
 * change to one drifted from the other. One component; both surfaces
 * render it. Plan cards SELECT; the caller's CTA purchases.
 *
 * Prices come in via `plans` (Apple-localised on the RC build through
 * `useProPlanPrices`), never from here — this component knows nothing
 * about money beyond how to lay it out. What the year comes to a month is
 * worked out from the plan's own price and currency (`perMonthLabel`).
 */
interface Props {
  plans: ProPlan[];
  selectedPlan: PlanId;
  onSelect: (plan: PlanId) => void;
  disabled?: boolean;
  className?: string;
}

export default function PlanPicker({
  plans,
  selectedPlan,
  onSelect,
  disabled = false,
  className,
}: Props) {
  const buttonRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const activeIndex = Math.max(
    0,
    plans.findIndex((p) => p.id === selectedPlan)
  );

  const handleKeyDown = (
    event: React.KeyboardEvent<HTMLButtonElement>,
    index: number
  ) => {
    if (disabled || plans.length < 2) return;
    let nextIndex: number | null = null;
    if (event.key === "ArrowDown" || event.key === "ArrowRight") {
      nextIndex = (index + 1) % plans.length;
    } else if (event.key === "ArrowUp" || event.key === "ArrowLeft") {
      nextIndex = (index - 1 + plans.length) % plans.length;
    }
    if (nextIndex === null) return;
    event.preventDefault();
    haptic("select");
    onSelect(plans[nextIndex].id);
    buttonRefs.current[nextIndex]?.focus();
  };

  return (
    <div
      role="radiogroup"
      aria-label="Choose Pro billing plan"
      className={cn("space-y-2", className)}
    >
      {plans.map((plan, index) => {
        const isSelected = selectedPlan === plan.id;
        // In the plan's own currency, or nothing: never pounds beside a
        // dollar price.
        const perMonth = perMonthLabel(plan);
        return (
          <button
            key={plan.id}
            ref={(el) => {
              buttonRefs.current[index] = el;
            }}
            type="button"
            role="radio"
            aria-checked={isSelected}
            tabIndex={index === activeIndex ? 0 : -1}
            disabled={disabled}
            onClick={() => {
              haptic("select");
              onSelect(plan.id);
            }}
            onKeyDown={(event) => handleKeyDown(event, index)}
            className={cn(
              // The price drops under the plan's name when the two no longer
              // fit (larger text) rather than leaving the screen. Never cut.
              "relative w-full flex flex-wrap items-center justify-between gap-x-3 gap-y-2 p-4 rounded-2xl border transition-colors text-left",
              "min-h-[64px]",
              "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 focus-visible:ring-offset-background",
              "disabled:opacity-60 disabled:cursor-not-allowed",
              // The chosen plan keeps the card's fill and takes a full
              // outline. It was a tint of the text colour, which in light
              // is a grey fill beside a white card, and read as the plan
              // that could not be chosen. The other plan has a line too:
              // two outlined cards and a radio, as the owner preferred
              // them (25 December 2026), not setup's option tile.
              "bg-card",
              isSelected
                ? "border-primary ring-1 ring-primary"
                : "border-border hover:border-primary/40"
            )}
          >
            <div className="flex items-center gap-3 min-w-0">
              <div
                className={cn(
                  "size-5 rounded-full border-2 flex items-center justify-center shrink-0 transition-colors",
                  isSelected
                    ? "border-primary"
                    : // An empty radio is a control: its ring reads 3:1.
                      "border-muted-foreground/80"
                )}
                aria-hidden="true"
              >
                {isSelected ? (
                  <div className="size-2.5 rounded-full bg-primary" />
                ) : null}
              </div>
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                  <p className="text-sm font-semibold text-foreground leading-tight">
                    {plan.label}
                  </p>
                  {plan.savingsLabel ? (
                    <span className="text-micro px-2 py-0.5 rounded-full bg-primary-strong text-primary-foreground font-semibold">
                      {plan.savingsLabel}
                    </span>
                  ) : null}
                </div>
                <p className="text-xs text-muted-foreground mt-0.5">
                  Billed {plan.billingFrequency}
                </p>
              </div>
            </div>

            <div className="ml-auto text-right">
              <p className="text-base font-bold text-foreground font-mono">
                {plan.price}
                <span className="text-xs font-medium text-muted-foreground">
                  {plan.period}
                </span>
              </p>
              {/* The year in the month's unit, under the price that is
                  billed and smaller than it (Guideline 3.1.2). */}
              {perMonth ? (
                <p className="text-xs text-muted-foreground font-mono">
                  {perMonth}
                </p>
              ) : null}
            </div>
          </button>
        );
      })}
    </div>
  );
}

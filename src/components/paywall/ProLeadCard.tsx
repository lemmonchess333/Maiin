import type { ReactNode } from "react";
import { cardClasses } from "@/components/ui/cardClasses";

/**
 * The card the offer opens on: a kicker, the example, and the sentence that
 * reads it. A picture of nobody in particular says "Example", and a screen
 * reader hears "Sample" first.
 *
 * While the person's own numbers are read (`loading`) the card holds its
 * place and its height under the app's usual placeholder, with the content
 * it is given kept out of sight. It drew the sample there, then swapped it
 * for the person's numbers, and the page jumped.
 */
export default function ProLeadCard({
  name,
  kicker,
  sample = false,
  loading = false,
  children,
}: {
  /** What the card is about, for a test to find it by. */
  name: string;
  kicker: string;
  sample?: boolean;
  loading?: boolean;
  children: ReactNode;
}) {
  const content = (
    <>
      <div className="flex flex-wrap items-baseline justify-between gap-x-3">
        <p className="text-sm font-semibold text-foreground">{kicker}</p>
        {sample ? (
          <p className="text-xs text-muted-foreground">Example</p>
        ) : null}
      </div>
      {children}
    </>
  );
  if (loading)
    return (
      <section
        data-pro-lead={name}
        aria-busy="true"
        aria-label="Reading what you’ve logged"
        className={cardClasses({ tone: "flat", className: "relative" })}
      >
        <div aria-hidden="true" className="invisible space-y-3">
          {content}
        </div>
        <span
          aria-hidden="true"
          className="ds-skeleton absolute inset-0 rounded-2xl bg-muted dark:bg-muted/60"
        />
      </section>
    );
  return (
    <section
      data-pro-lead={name}
      data-sample={sample || undefined}
      aria-label={sample ? `Sample: ${kicker}` : kicker}
      className={cardClasses({ tone: "flat", className: "space-y-3" })}
    >
      {content}
    </section>
  );
}

import type { ReactNode } from "react";

/**
 * A recap slide's one large figure, with what it counts on its baseline
 * ("6 sessions") and what it is made of under it. Everything else on the
 * slide is a `RecapLine`. The weekly review had five figures of one size in
 * four colours, each a line away from its unit, so none of them led.
 */
export default function RecapHero({
  value,
  noun,
  children,
}: {
  /** The figure, or its count-up (`AnimatedNumber`). */
  value: ReactNode;
  noun: string;
  /** The line under it. */
  children?: ReactNode;
}) {
  return (
    <div>
      <p data-recap-hero className="text-foreground">
        <span className="text-display font-extrabold leading-none font-figure tabular-nums">
          {value}
        </span>{" "}
        <span className="text-h3 font-semibold">{noun}</span>
      </p>
      {children && (
        <p className="mt-1 text-sm text-muted-foreground">{children}</p>
      )}
    </div>
  );
}

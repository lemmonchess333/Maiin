import type { ReactNode } from "react";
import { clsx } from "clsx";

/**
 * Two versions of one thing, laid over each other so the box is as large
 * as the larger and nothing moves when the switch does. Which one shows is
 * the checked radio's doing, in CSS (`Pro.css`), so the switch works
 * before a script has run; the other is `visibility: hidden`, which takes
 * it from a screen reader too.
 */
export default function Swap({
  free,
  pro,
  className,
}: {
  free: ReactNode;
  pro: ReactNode;
  className?: string;
}) {
  return (
    <div className={clsx("pro-swap", className)}>
      <div data-on="free">{free}</div>
      <div data-on="pro">{pro}</div>
    </div>
  );
}

import type { SportKind } from "@/lib/sharedWeeks";
import { cn } from "@/lib/utils";

/**
 * A run as a circle, a lift as a diamond, a day of both as the diamond in
 * the circle: each sport by its shape as well as its colour, so a grid of
 * them reads without telling coral from purple (owner, 26 December 2026,
 * §14bb). Decorative: the words beside it, or the drawing's own label, say
 * it. `size` is a run's circle across, in px.
 */
export default function SportMark({
  kind,
  size = 13,
  className,
}: {
  kind: SportKind;
  size?: number;
  className?: string;
}) {
  if (kind === "lift")
    return (
      <span
        aria-hidden="true"
        data-sport="lift"
        className={cn(
          "block shrink-0 rotate-45 rounded-[2px] bg-lifting",
          className
        )}
        style={{ width: size * 0.8, height: size * 0.8 }}
      />
    );
  const both = kind === "both";
  const across = both ? size + 3 : size;
  return (
    <span
      aria-hidden="true"
      data-sport={kind}
      className={cn(
        "flex shrink-0 items-center justify-center rounded-full bg-running",
        className
      )}
      style={{ width: across, height: across }}
    >
      {both && (
        <span
          className="block rotate-45 rounded-[1.5px] bg-lifting shadow-[0_0_0_1.5px_hsl(var(--card))]"
          style={{ width: size * 0.55, height: size * 0.55 }}
        />
      )}
    </span>
  );
}

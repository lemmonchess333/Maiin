/**
 * The one way back from a page that was pushed: a chevron whose point stands
 * on the page's 16px margin, in a target 44px tall, with the name of where
 * it goes when there is room for one. Nineteen places drew an arrow and
 * nineteen a chevron, at three sizes and four insets. An X only closes
 * something that rose over the page.
 *
 * With `to` it is a link, so the address is real; without, a button. It is
 * the page's ink; `quiet` is grey, for a named way back over a page title.
 * `round` stands it on a disc of its own, 44px, above a page's large title
 * (owner, 26 December 2026, DESIGN_DECISIONS §14ba): the title says where
 * you are, so the way back is only the mark.
 */
import type { MouseEventHandler } from "react";
import { ChevronLeft } from "lucide-react";
import { Link, type LinkProps } from "react-router-dom";
import { cn } from "@/lib/utils";
import { PRESS_ROUND } from "./buttonClasses";

export interface BackButtonProps {
  /** Where it goes, shown beside the chevron: "Progress". */
  label?: string;
  /** The name a screen reader says. "Back to progress" from a label. */
  "aria-label"?: string;
  to?: LinkProps["to"];
  state?: LinkProps["state"];
  replace?: boolean;
  onClick?: MouseEventHandler<HTMLElement>;
  quiet?: boolean;
  /** On its own round plate, with no word: over a large title. */
  round?: boolean;
  /** While something is being saved: seen, and not to be pressed. A button
   *  only; a link has no such state. */
  disabled?: boolean;
  className?: string;
}

/* The chevron's drawn edge is 7.5px into its own 20px box. The target
   reaches 12px into the page's margin and the box starts 4.5px inside it,
   which puts that edge on the margin itself. In px, as every target is.
   Those 12px are added back to the widest it may be, or a name that fills
   the line lost them from its end. */
const CLASSES = [
  "-ml-[12px] inline-flex min-h-[44px] min-w-[44px] max-w-[calc(100%+12px)] shrink-0 items-center pl-[4.5px]",
  "rounded-xl",
].join(" ");
/* The disc's own edge is on the margin, so nothing reaches past it. */
const ROUND =
  "inline-flex size-[44px] shrink-0 items-center justify-center rounded-full bg-card chip-edge";
const SHARED = [
  "select-none",
  PRESS_ROUND,
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 focus-visible:ring-offset-background",
].join(" ");

function BackButton({
  label,
  "aria-label": ariaLabel,
  to,
  state,
  replace,
  onClick,
  quiet = false,
  round = false,
  disabled = false,
  className,
}: BackButtonProps) {
  /* The seen word is part of the spoken name, so Voice Control's "tap
     Progress" finds it. */
  const name = ariaLabel ?? (label ? `Back to ${label}` : "Back");
  const classes = cn(
    SHARED,
    round ? ROUND : CLASSES,
    label && !round && "pr-2 text-sm font-semibold",
    quiet ? "text-muted-foreground hover:text-foreground" : "text-foreground",
    className
  );
  const face = (
    <>
      <ChevronLeft
        className={cn("shrink-0", round ? "size-[22px]" : "size-[20px]")}
        aria-hidden="true"
      />
      {label && !round && <span className="min-w-0">{label}</span>}
    </>
  );

  if (to !== undefined) {
    return (
      <Link
        to={to}
        state={state}
        replace={replace}
        onClick={onClick}
        aria-label={name}
        className={classes}
      >
        {face}
      </Link>
    );
  }
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-label={name}
      className={cn(classes, "disabled:opacity-50")}
    >
      {face}
    </button>
  );
}

export { BackButton };
export default BackButton;

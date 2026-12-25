import type { ButtonHTMLAttributes } from "react";
import { cn } from "@/lib/utils";
import { Check } from "lucide-react";
import { QUIET_PLATE } from "@/components/ui/buttonClasses";

interface FilterChipProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  picked: boolean;
  /** Picked is ink with a tick, for the one filter above a long list that
   *  has to be found again after scrolling (the exercise picker, §14ax). */
  ticked?: boolean;
}

/**
 * A loose chip in a row that filters or picks: a filled pill once it is
 * picked, and the quiet plate a labelled button is before: white on the
 * page or a sheet, grey on a white card (DESIGN_GUIDE §2, "Picked looks one
 * way"). It is drawn 36px tall and takes a tap over 44, so two rows of them
 * do not push a list off the screen.
 */
export function FilterChip({
  picked,
  ticked = false,
  className,
  children,
  ...rest
}: FilterChipProps) {
  return (
    <button
      type="button"
      aria-pressed={picked}
      className={cn(
        "relative inline-flex min-h-[36px] shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-full px-[14px] text-sm transition-[transform,background-color] before:absolute before:-inset-y-[4px] before:inset-x-0 before:content-[''] active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary",
        picked
          ? cn(
              "font-semibold",
              ticked
                ? "bg-foreground text-background"
                : "bg-segment-selected text-segment-selected-foreground"
            )
          : cn(QUIET_PLATE, "font-medium text-muted-foreground"),
        className
      )}
      {...rest}
    >
      {picked && ticked && (
        <Check
          className="-ml-0.5 size-4 shrink-0"
          strokeWidth={3}
          aria-hidden="true"
        />
      )}
      {children}
    </button>
  );
}

export default FilterChip;

import type { ButtonHTMLAttributes } from "react";
import { cn } from "@/lib/utils";
import { QUIET_PLATE } from "@/components/ui/buttonClasses";

interface FilterChipProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  picked: boolean;
}

/**
 * A loose chip in a row that filters or picks: a filled pill once it is
 * picked, and the quiet plate a labelled button is before: white on the
 * page or a sheet, grey on a white card (DESIGN_GUIDE §2, "Picked looks one
 * way"). It is drawn 36px tall and takes a tap over 44, so two rows of them
 * do not push a list off the screen.
 */
export function FilterChip({ picked, className, ...rest }: FilterChipProps) {
  return (
    <button
      type="button"
      aria-pressed={picked}
      className={cn(
        "relative inline-flex min-h-[36px] shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-full px-[14px] text-sm transition-[transform,background-color] before:absolute before:-inset-y-[4px] before:inset-x-0 before:content-[''] active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary",
        picked
          ? "bg-segment-selected font-semibold text-segment-selected-foreground"
          : cn(QUIET_PLATE, "font-medium text-muted-foreground"),
        className
      )}
      {...rest}
    />
  );
}

export default FilterChip;

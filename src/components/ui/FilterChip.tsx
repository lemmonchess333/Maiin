import type { ButtonHTMLAttributes } from "react";
import { cn } from "@/lib/utils";
import type { ButtonGround } from "@/components/ui/buttonClasses";

interface FilterChipProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  picked: boolean;
  /** What the chip stands on. A sheet is the page's own grey. */
  on?: ButtonGround;
}

/**
 * A loose chip in a row that filters or picks: a filled pill once it is
 * picked. Before, it is a white plate on the page or a sheet, as a labelled
 * button there is, and a grey one on a white card (`on="card"`); dark draws
 * both the same (DESIGN_GUIDE §2, "Picked looks one way"). It
 * is drawn 36px tall and takes a tap over 44, so two rows of them do not
 * push a list off the screen.
 */
export function FilterChip({
  picked,
  on = "page",
  className,
  ...rest
}: FilterChipProps) {
  return (
    <button
      type="button"
      aria-pressed={picked}
      className={cn(
        "relative inline-flex min-h-[36px] shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-full px-[14px] text-sm transition-[transform,background-color] before:absolute before:-inset-y-[4px] before:inset-x-0 before:content-[''] active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary",
        picked
          ? "bg-segment-selected font-semibold text-segment-selected-foreground"
          : cn(
              "font-medium text-muted-foreground",
              on === "page"
                ? "bg-card surface-flat dark:bg-muted dark:shadow-none"
                : "bg-muted"
            ),
        className
      )}
      {...rest}
    />
  );
}

export default FilterChip;

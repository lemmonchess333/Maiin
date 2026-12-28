/**
 * The one round control that stands on a run's map: back, share, more and
 * play. The finish screen, a saved run and the launch each drew their own,
 * and on the finish in light it measured 1.05:1 against the streets, so all
 * that was left of it was an arrow.
 *
 * White with the pill's shadow in light, the raised grey with its lit edge
 * in dark, and never see-through: what is under it is a drawing of streets.
 * The icon is 20px at 2.25, a step heavier than on a page, because it is
 * read against a map. The live run keeps its own, over its own dark map.
 */
import type { ComponentProps } from "react";
import type { LucideIcon } from "lucide-react";
import { IconButton } from "@/components/ui/IconButton";
import { cn } from "@/lib/utils";

interface MapDiscProps extends Omit<
  ComponentProps<typeof IconButton>,
  "variant" | "icon"
> {
  icon: LucideIcon;
  iconClassName?: string;
}

export default function MapDisc({
  icon: Icon,
  iconClassName,
  className,
  ...rest
}: MapDiscProps) {
  return (
    <IconButton
      variant="ghost"
      {...rest}
      icon={
        <Icon className={cn("size-[20px]", iconClassName)} strokeWidth={2.25} />
      }
      className={cn(
        "rounded-full bg-card text-foreground shadow-[var(--ds-shadow-pill)] hover:bg-card",
        "dark:bg-muted dark:hover:bg-muted",
        className
      )}
    />
  );
}

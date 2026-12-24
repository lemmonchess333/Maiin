import type { CSSProperties } from "react";
import { cn } from "@/lib/utils";

export interface MuscleLegendItem {
  label: string;
  /** The dot as the figure draws the state: its colour, and its opacity
   *  when the figure draws it faint. */
  style: CSSProperties;
  /** A colour close to the card in one theme or the other: it takes an edge. */
  edged?: boolean;
}

/**
 * The key under a muscle map's figures (Hist7): one dot and word per state
 * the figures show. Hidden from screen readers: the card's sentence and
 * rows already say each muscle's state in words.
 */
export default function MuscleMapLegend({
  items,
  className,
}: {
  items: readonly MuscleLegendItem[];
  className?: string;
}) {
  if (items.length === 0) return null;
  return (
    <ul
      aria-hidden="true"
      className={cn(
        "flex flex-wrap items-center justify-center gap-x-4 gap-y-1 text-xs text-muted-foreground",
        className
      )}
    >
      {items.map((item) => (
        <li key={item.label} className="flex items-center gap-1.5">
          <span
            className={cn(
              "size-2.5 shrink-0 rounded-full",
              item.edged && "ring-1 ring-border"
            )}
            style={item.style}
          />
          {item.label}
        </li>
      ))}
    </ul>
  );
}

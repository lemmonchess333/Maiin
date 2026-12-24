import { useIsDarkTheme } from "@/hooks/useIsDarkTheme";
import { useReducedMotion } from "@/hooks/useReducedMotion";
import AnatomyFigure, {
  type AnatomyMuscleState,
} from "@/components/workout/AnatomyFigure";
import { cn } from "@/lib/utils";

/**
 * The front and back figures of a muscle map (Hist7), lit region by
 * region (`muscleMapRegions.ts`). One picture to a screen reader, named by
 * `label`; the card's sentence and rows say what it shows. `full` is a
 * card's figures with their captions, `compact` a small pair beside a list,
 * `hero` the pair Progress opens on: larger, close together, no captions.
 */
export default function MuscleFigures({
  regions,
  label,
  size = "full",
  testIdPrefix = "muscle-figure",
}: {
  regions: ReadonlyMap<string, AnatomyMuscleState>;
  label: string;
  size?: "full" | "compact" | "hero";
  testIdPrefix?: string;
}) {
  const isDark = useIsDarkTheme();
  const reduceMotion = useReducedMotion();
  if (size === "compact") {
    return (
      /* A span: the overview's card is a button, which holds phrasing
         content only. */
      <span role="img" aria-label={label} className="flex shrink-0 gap-1">
        {(["front", "back"] as const).map((side) => (
          <AnatomyFigure
            key={side}
            side={side}
            muscles={regions}
            isDark={isDark}
            reduceMotion={reduceMotion}
            testId={`${testIdPrefix}-${side}`}
            className="w-auto"
            style={{ width: 60, height: 126 }}
          />
        ))}
      </span>
    );
  }
  return (
    <div
      role="img"
      aria-label={label}
      className={cn(
        "grid grid-cols-2",
        size === "hero" ? "gap-1" : "gap-4 py-1"
      )}
    >
      {(["front", "back"] as const).map((side) => (
        <div key={side} className="flex min-w-0 flex-col items-center gap-1">
          <AnatomyFigure
            side={side}
            muscles={regions}
            isDark={isDark}
            reduceMotion={reduceMotion}
            testId={`${testIdPrefix}-${side}`}
            className={cn(
              "w-auto @max-[16rem]:h-36",
              size === "hero" ? "h-[264px]" : "h-56"
            )}
          />
          {size !== "hero" && (
            <span
              aria-hidden="true"
              className="text-micro font-medium text-muted-foreground"
            >
              {side === "front" ? "Front" : "Back"}
            </span>
          )}
        </div>
      ))}
    </div>
  );
}

import AnatomyFigure, {
  type AnatomyMuscleState,
} from "@/components/workout/AnatomyFigure";
import { cn } from "@/lib/utils";

/**
 * The front and back figures of a muscle map (Hist7), lit region by
 * region (`muscleMapRegions.ts`). One picture to a screen reader, named by
 * `label`; the card's sentence and rows say what it shows. `full` is a
 * card's figures with their captions, `hero` the pair Progress opens on:
 * close together, no captions. `page` is that pair as large as a page of
 * its own takes (the weekly review's).
 */
export default function MuscleFigures({
  regions,
  label,
  size = "full",
  testIdPrefix = "muscle-figure",
}: {
  regions: ReadonlyMap<string, AnatomyMuscleState>;
  label: string;
  size?: "full" | "hero" | "page";
  testIdPrefix?: string;
}) {
  return (
    <div
      role="img"
      aria-label={label}
      className={cn(
        "flex justify-center gap-[40px] @max-[240px]:gap-4",
        size === "full" && "py-2"
      )}
    >
      {(["front", "back"] as const).map((side) => (
        <div key={side} className="flex min-w-0 flex-col items-center gap-1">
          <AnatomyFigure
            side={side}
            muscles={regions}
            testId={`${testIdPrefix}-${side}`}
            className={cn(
              "w-auto",
              // Progress's pair leaves the four rows under it on the
              // first screen (owner, 26 December 2026, §14bb).
              size === "hero"
                ? "h-[206px]"
                : size === "page"
                  ? "h-[min(46svh,400px,104vw)]"
                  : "h-[320px] @max-[240px]:h-[224px]"
            )}
          />
          {size === "full" && (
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

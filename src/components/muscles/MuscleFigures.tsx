import AnatomyFigure, {
  type AnatomyMuscleState,
} from "@/components/workout/AnatomyFigure";

/**
 * The front and back figures of a muscle map (Hist7), lit region by
 * region (`muscleMapRegions.ts`). One picture to a screen reader, named by
 * `label`; the card's sentence and rows say what it shows. `full` is a
 * card's figures with their captions, `compact` the overview's small pair.
 */
export default function MuscleFigures({
  regions,
  label,
  size = "full",
  testIdPrefix = "muscle-figure",
}: {
  regions: ReadonlyMap<string, AnatomyMuscleState>;
  label: string;
  size?: "full" | "compact";
  testIdPrefix?: string;
}) {
  if (size === "compact") {
    return (
      /* A span: the overview's card is a button, which holds phrasing
         content only. */
      <span role="img" aria-label={label} className="flex shrink-0 gap-2">
        {(["front", "back"] as const).map((side) => (
          <AnatomyFigure
            key={side}
            side={side}
            muscles={regions}
            testId={`${testIdPrefix}-${side}`}
            style={{ width: 50, height: 160 }}
          />
        ))}
      </span>
    );
  }
  return (
    <div
      role="img"
      aria-label={label}
      className="flex justify-center gap-[40px] py-2 @max-[240px]:gap-4"
    >
      {(["front", "back"] as const).map((side) => (
        <div key={side} className="flex min-w-0 flex-col items-center gap-1">
          <AnatomyFigure
            side={side}
            muscles={regions}
            testId={`${testIdPrefix}-${side}`}
            className="h-[320px] w-auto @max-[240px]:h-[224px]"
          />
          <span
            aria-hidden="true"
            className="text-micro font-medium text-muted-foreground"
          >
            {side === "front" ? "Front" : "Back"}
          </span>
        </div>
      ))}
    </div>
  );
}

import { haptic } from "@/lib/haptic";
import { cn } from "@/lib/utils";

export interface ExerciseSegment {
  name: string;
  /** How much of it is done, 0 to 1: the sets that count (a warm-up is
   *  optional, so it fills nothing). */
  share: number;
  /** Nothing left to do on it (`isExerciseDone`). */
  done: boolean;
  skipped: boolean;
}

/**
 * The session's exercises as one bar each, in order (owner, 5 December
 * 2026: the workout as one exercise to a screen). A bar fills as its
 * sets are done; the one in hand is taller, a skipped one is drawn
 * dashed. A tap goes to that exercise. Each bar is a 44 pt target, its
 * name for assistive tech the exercise's ("Bench Press", "Bench Press,
 * done", "Bench Press, skipped"), as the drawings that stood here were.
 */
export default function ExerciseSegments({
  segments,
  current,
  onSelect,
}: {
  segments: readonly ExerciseSegment[];
  current: number;
  onSelect: (index: number) => void;
}) {
  return (
    <nav aria-label="Exercises" className="flex gap-1.5 px-4">
      {segments.map((segment, i) => {
        const active = i === current;
        const done = !segment.skipped && segment.done;
        const share = Math.max(0, Math.min(1, segment.share));
        return (
          <button
            type="button"
            key={i}
            aria-label={
              segment.skipped
                ? `${segment.name}, skipped`
                : done
                  ? `${segment.name}, done`
                  : segment.name
            }
            aria-current={active ? "step" : undefined}
            onClick={() => {
              haptic("select");
              onSelect(i);
            }}
            className="group flex h-11 min-w-0 flex-1 items-center rounded-md active:scale-[0.96] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
          >
            <span
              aria-hidden="true"
              className={cn(
                "relative w-full overflow-hidden rounded-full motion-safe:transition-[height] duration-200",
                active ? "h-2" : "h-1.5",
                segment.skipped
                  ? "border border-dashed border-muted-foreground/60"
                  : "bg-foreground/10"
              )}
            >
              {!segment.skipped && (
                <span
                  className="absolute inset-0 origin-left rounded-full bg-lifting motion-safe:transition-transform duration-300 ease-out"
                  style={{ transform: `scaleX(${share})` }}
                />
              )}
            </span>
          </button>
        );
      })}
    </nav>
  );
}

import { cn } from "@/lib/utils";
import { PRESS_CARD } from "@/components/ui/buttonClasses";
import { useId } from "react";
import { Link } from "react-router-dom";
import { ChevronRight, Plus } from "lucide-react";
import { dataColour } from "@/lib/theme";
import { haptic } from "@/lib/haptic";
import { EMPTY_WORKOUT_PATH } from "@/features/program/emptyWorkout";

/**
 * Train's way into an empty workout (Mob1 call 1), the lifting peer of
 * Free run: a session with no plan day behind it, for a free machine, a
 * hotel gym, or the weeks between blocks. It sits on the Lift tab beside
 * the saved routines, the other workouts that are not the plan's day.
 *
 * The icon, padding, gaps and chevron are px, so at large text they keep
 * their size and the words get the room: in rem they took half a 320 px
 * row and the title broke inside "workout".
 *
 * The link is named by its words, the title and then the line under it,
 * as they are drawn: every word on a control is in its name (WCAG 2.5.3).
 */
export default function EmptyWorkoutEntry({
  embedded = false,
}: {
  embedded?: boolean;
} = {}) {
  const titleId = useId();

  if (embedded) {
    return (
      <Link
        to={EMPTY_WORKOUT_PATH}
        onClick={() => haptic("light")}
        className="flex min-h-[52px] items-center gap-3 px-4 py-3 transition-colors duration-150 hover:bg-muted/40 active:bg-muted/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary"
      >
        <Plus
          className="size-4 shrink-0 text-muted-foreground"
          aria-hidden="true"
        />
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-semibold text-foreground">
            Empty workout
          </span>{" "}
          <span className="block text-xs text-muted-foreground">
            Add exercises as you go.
          </span>
        </span>
        <ChevronRight
          className="size-4 shrink-0 text-muted-foreground"
          aria-hidden="true"
        />
      </Link>
    );
  }

  return (
    <section className="pt-6" aria-labelledby={titleId}>
      <Link
        to={EMPTY_WORKOUT_PATH}
        onClick={() => haptic("light")}
        className={cn(
          "flex min-h-[44px] items-center gap-[12px] rounded-xl bg-card p-[12px] surface-flat focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary",
          PRESS_CARD
        )}
      >
        <span
          className="size-[36px] shrink-0 rounded-lg flex items-center justify-center"
          style={{ background: dataColour("lifting", 0.08) }}
          aria-hidden="true"
        >
          <Plus className="size-[16px] text-lifting-strong" />
        </span>
        <span className="min-w-0 flex-1">
          <span
            id={titleId}
            className="block text-sm font-semibold text-foreground"
          >
            Empty workout
          </span>{" "}
          <span className="block text-xs text-muted-foreground">
            Add exercises as you go.
          </span>
        </span>
        <ChevronRight
          className="size-[16px] shrink-0 text-muted-foreground"
          aria-hidden="true"
        />
      </Link>
    </section>
  );
}

import { useId } from "react";
import { ChevronRight } from "lucide-react";
import { haptic } from "@/lib/haptic";
import { fiveKLine, NEXT_GOALS } from "@/features/program/starterNextGoals";
import { useDistanceUnit } from "@/hooks/useDistanceUnit";
import { cn } from "@/lib/utils";
import { PRESS_CARD } from "@/components/ui/buttonClasses";

/** One next goal: its name, what it holds, and a chevron, a row a goal
 *  as a list of places to go is drawn. The name is the row's name; the
 *  line describes it. */
function NextGoalRow({
  name,
  line,
  onSelect,
}: {
  name: string;
  line: string;
  onSelect: () => void;
}) {
  const id = useId();
  return (
    <button
      type="button"
      onClick={onSelect}
      aria-labelledby={`${id}-name`}
      aria-describedby={`${id}-line`}
      className={cn(
        "w-full min-h-14 flex items-center justify-between gap-3 rounded-xl bg-muted/60 px-3.5 py-2.5 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary",
        PRESS_CARD
      )}
    >
      <span className="min-w-0">
        <span
          id={`${id}-name`}
          className="block text-sm font-semibold text-foreground"
        >
          {name}
        </span>
        <span id={`${id}-line`} className="block text-xs text-muted-foreground">
          {line}
        </span>
      </span>
      <ChevronRight
        className="size-4 shrink-0 text-muted-foreground"
        aria-hidden
      />
    </button>
  );
}

/**
 * The goals after the starter goal, as rows: on Home's and Train's Done
 * card (`StarterDoneCard`) and on the finish of the run that reached it.
 * `onSelect` is given the goal's Run plan path once the row has buzzed.
 */
export default function StarterNextGoals({
  onSelect,
  fiveKSeconds = null,
  labelledBy,
}: {
  onSelect: (path: string) => void;
  /** Today's predicted 5K, in seconds, when the predictor has one. */
  fiveKSeconds?: number | null;
  /** The visible heading that names the group, where there is one. */
  labelledBy?: string;
}) {
  const unit = useDistanceUnit();
  return (
    <div
      role="group"
      {...(labelledBy
        ? { "aria-labelledby": labelledBy }
        : { "aria-label": "What’s next" })}
      className="space-y-2"
    >
      {NEXT_GOALS.map((goal) => (
        <NextGoalRow
          key={goal.path}
          name={goal.name}
          line={
            goal.path.endsWith("goal=5k")
              ? fiveKLine(goal.line(unit), fiveKSeconds)
              : goal.line(unit)
          }
          onSelect={() => {
            haptic();
            onSelect(goal.path);
          }}
        />
      ))}
    </div>
  );
}

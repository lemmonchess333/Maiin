import { useEffect, useEffectEvent, useState } from "react";
import { useIsPresent } from "framer-motion";
import ExerciseThumb from "@/components/program/ExerciseThumb";
import { Button } from "@/components/ui/Button";
import { SECONDARY_ON_CARD_EDGE } from "@/components/ui/buttonClasses";
import { haptic } from "@/lib/haptic";
import { cn } from "@/lib/utils";

import { ChevronUp } from "lucide-react";
import { listenForLiftTap } from "@/lib/liftActivityLink";
import { formatClock as clock } from "@/utils/formatters";
import BetweenSets from "./BetweenSets";
import type { RestNextSet } from "@/lib/liftRest";

/** The compact and expanded views share their clock and actions.
 * At phone widths, quick adjustments live inside the dial. */
export default function CompactRestTimer({
  seconds,
  target,
  next,
  onStop,
  onExtend,
  endsAt,
  title,
  paused = false,
  onToggle,
  saved,
  onUndo,
  onEdit,
  expandOnStart = false,
}: {
  endsAt?: number;
  title?: string;
  paused?: boolean;
  onToggle?: () => void;
  saved?: { name: string; load: string; exercise: string };
  onUndo?: () => void;
  onEdit?: () => void;
  expandOnStart?: boolean;
  seconds: number;
  target: number;
  next?: RestNextSet;
  onStop: () => void;
  /** Add or subtract seconds from the rest in progress. */
  onExtend: (seconds: number) => void;
}) {
  const [expanded, setExpanded] = useState(expandOnStart);
  const present = useIsPresent();
  // Returning to the foreground can precede the next clock tick. Read
  // the deadline directly so an expired rest opens the next set.
  const openFromLockScreen = useEffectEvent(() => {
    if (present)
      setExpanded(
        paused ||
          (endsAt !== undefined ? Date.now() < endsAt : seconds < target)
      );
  });
  useEffect(() => listenForLiftTap(() => openFromLockScreen()), []);
  const done = seconds >= target;
  const remaining = Math.max(0, target - seconds);
  const elapsed = target > 0 ? Math.min(1, seconds / target) : 1;
  const newExercise = next && !next.sameExercise ? next : null;

  return (
    <div
      className="@container relative space-y-1 px-4 pt-3"
      role="group"
      inert={!present}
      aria-hidden={!present || undefined}
      aria-label="Rest timer"
    >
      {/* The rest running out, along the top edge of the bar it belongs to. */}
      <span
        aria-hidden="true"
        className="absolute inset-x-0 top-0 h-[4px] bg-foreground/15"
      >
        <span
          data-rest-line
          className={cn(
            "block h-full origin-left",
            // Over: the whole line in the status green, at once. Emptied,
            // it would leave nothing to be green.
            done
              ? "bg-success"
              : "bg-lifting transition-transform duration-1000 ease-linear motion-reduce:transition-none"
          )}
          style={{ transform: `scaleX(${done ? 1 : 1 - elapsed})` }}
        />
      </span>
      {newExercise && (
        <div className="flex min-w-0 items-center gap-2">
          <ExerciseThumb exerciseId={newExercise.exerciseId} size="sm" />
          <p className="min-w-0 leading-tight">
            <span className="block truncate text-sm text-muted-foreground">
              Next ·{" "}
              {newExercise.exerciseName ? `${newExercise.exerciseName} · ` : ""}
              {newExercise.name}
            </span>
            <span className="block truncate text-sm font-semibold text-foreground">
              {newExercise.load}
            </span>
          </p>
        </div>
      )}
      <div className="flex flex-wrap items-center justify-between gap-x-[8px] gap-y-1">
        <Button
          variant="ghost"
          onClick={() => {
            haptic("light");
            setExpanded(true);
          }}
          aria-expanded={expanded}
          aria-haspopup="dialog"
          aria-label={`Rest time remaining ${clock(remaining)}. Open between sets timer`}
          className="inline-flex min-h-[44px] shrink-0 items-center gap-1 px-1 rounded-xl text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary active:scale-[0.98] motion-safe:transition-transform"
        >
          <span className="text-h2 font-extrabold font-figure leading-none tabular-nums whitespace-nowrap text-foreground">
            {clock(remaining)}
          </span>
          <span
            className={cn(
              "text-sm text-muted-foreground",
              // −15 s goes once the rest is over, so its words have the room.
              done ? "@max-[15em]:sr-only" : "@max-[19em]:hidden"
            )}
          >
            {done ? "Rest done" : paused ? "Paused" : "Rest"}
          </span>
          <ChevronUp className="size-4" aria-hidden="true" />
        </Button>
        <div className="ml-auto flex flex-wrap items-center justify-end gap-1.5">
          {!done && target - seconds > 0 && (
            <Button
              variant="secondary"
              className={cn(
                "whitespace-nowrap px-3 text-sm @max-[19em]:px-2 @max-[15em]:hidden",
                SECONDARY_ON_CARD_EDGE,
                onUndo && "@max-[28em]:hidden"
              )}
              aria-label="Remove 15 seconds of rest"
              onClick={() => {
                haptic("light");
                onExtend(-15);
              }}
            >
              <span>−15 s</span>
            </Button>
          )}
          <Button
            variant="secondary"
            className={cn(
              "whitespace-nowrap px-3 text-sm @max-[19em]:px-2 @max-[15em]:hidden",
              SECONDARY_ON_CARD_EDGE,
              onUndo && "@max-[28em]:hidden"
            )}
            aria-label="Add 15 seconds of rest"
            onClick={() => {
              haptic("light");
              onExtend(15);
            }}
          >
            <span>+15 s</span>
          </Button>
          <Button
            variant="secondary"
            className={cn(
              "whitespace-nowrap px-3 text-sm @max-[19em]:px-2 @max-[15em]:px-[12px]",
              SECONDARY_ON_CARD_EDGE
            )}
            onClick={() => {
              haptic("light");
              onStop();
            }}
          >
            Skip rest
          </Button>
          {onUndo && (
            <Button
              variant="secondary"
              aria-label="Undo last set"
              className={cn(
                "whitespace-nowrap px-3 text-sm @max-[19em]:px-2",
                SECONDARY_ON_CARD_EDGE
              )}
              onClick={onUndo}
            >
              Undo set
            </Button>
          )}
        </div>
      </div>
      <BetweenSets
        open={present && expanded}
        onClose={() => setExpanded(false)}
        title={title}
        next={next}
        saved={saved}
        remaining={remaining}
        target={target}
        paused={paused}
        onToggle={onToggle}
        onStop={onStop}
        onExtend={onExtend}
        onUndo={onUndo}
        onEdit={onEdit}
      />
    </div>
  );
}

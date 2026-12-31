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
  onRestart,
}: {
  endsAt?: number;
  title?: string;
  paused?: boolean;
  onToggle?: () => void;
  saved?: { name: string; load: string; exercise: string };
  onUndo?: () => void;
  onEdit?: () => void;
  expandOnStart?: boolean;
  onRestart?: (duration?: number) => void;
  seconds: number;
  target: number;
  next?: RestNextSet;
  onStop: () => void;
  /** Add or subtract seconds from the rest in progress. */
  onExtend: (seconds: number) => void;
}) {
  const [expanded, setExpanded] = useState(expandOnStart);
  const present = useIsPresent();
  const [revealFrom, setRevealFrom] = useState<string>();
  // Returning to the foreground can precede the next clock tick. Read
  // the deadline directly so an expired rest opens the next set.
  const openFromLockScreen = useEffectEvent(() => {
    setRevealFrom(undefined);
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
      className="@container relative mx-[17px] min-h-[65px] rounded-2xl bg-card px-3 py-2 flex flex-col justify-center gap-1"
      role="group"
      inert={!present}
      aria-hidden={!present || undefined}
      aria-label="Rest timer"
    >
      {/* Inset the line so it stays inside the corners of the compact bar. */}
      <span
        aria-hidden="true"
        className="absolute inset-x-4 bottom-0 h-[3px] overflow-hidden rounded-full"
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
            <span className="block truncate -order-1 text-base text-foreground">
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
          onClick={(event) => {
            haptic("light");
            const box = event.currentTarget
              .closest('[role="group"]')
              ?.getBoundingClientRect();
            setRevealFrom(
              box?.width && window.innerWidth <= 512
                ? `inset(${box.top}px ${window.innerWidth - box.right}px ${window.innerHeight - box.bottom}px ${box.left}px round 22px)`
                : undefined
            );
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
              "-order-1 text-base text-foreground",
              // −15 s goes once the rest is over, so its words have the room.
              done ? "@max-[15em]:sr-only" : "@max-[19em]:hidden"
            )}
          >
            {done
              ? onRestart
                ? "Ready"
                : "Rest done"
              : paused
                ? "Paused"
                : "Rest"}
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
              "whitespace-nowrap px-3 text-sm @max-[19em]:px-2",
              onUndo
                ? "bg-transparent shadow-none text-[var(--ds-dial-accent)] px-2 text-base"
                : SECONDARY_ON_CARD_EDGE
            )}
            onClick={() => {
              haptic("light");
              if (done && onRestart) onRestart();
              else onStop();
            }}
          >
            {done && onRestart ? "Reset rest" : "Skip rest"}
          </Button>
          {onUndo && (
            <Button
              variant="ghost"
              aria-label="Undo last set"
              className="whitespace-nowrap px-2 text-base text-[var(--ds-dial-accent)]"
              onClick={onUndo}
            >
              Undo set
            </Button>
          )}
        </div>
      </div>
      <BetweenSets
        open={present && expanded}
        revealFrom={revealFrom}
        onRestart={onRestart}
        endsAt={endsAt}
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

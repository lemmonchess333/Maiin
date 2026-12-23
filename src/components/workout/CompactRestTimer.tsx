import { useState } from "react";
import ExerciseThumb from "@/components/program/ExerciseThumb";
import { Button } from "@/components/ui/Button";
import { SECONDARY_ON_CARD_EDGE } from "@/components/ui/buttonClasses";
import { haptic } from "@/lib/haptic";
import { cn } from "@/lib/utils";

/** Quick-pick rest targets (seconds) surfaced on tap of the countdown. */
const REST_PRESETS = [
  { seconds: 60, label: "1:00" },
  { seconds: 90, label: "1:30" },
  { seconds: 120, label: "2:00" },
  { seconds: 180, label: "3:00" },
] as const;

/** "1:05" from 65. A rest is minutes and seconds, not a count of seconds. */
function clock(total: number): string {
  const s = Math.max(0, Math.round(total));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

/** The set the rest leads to: "Set 2" or "Warm-up 3", its weight and
 *  reps as planned ("15 kg × 10"), and its exercise for the drawing. */
export interface RestNextSet {
  exerciseId: string;
  name: string;
  load: string;
  exerciseName?: string;
  /** True when the upcoming set belongs to the exercise already on screen,
   *  whose next set the Log button names. */
  sameExercise?: boolean;
}

/**
 * The rest between sets, as one row on top of the Log button: the time
 * left (tap for quick durations), then −15 s, +15 s and End rest, with the
 * rest running out as a line along the row's top edge. It was a floating card of two rows, 115px tall, that covered a
 * whole set and left a strip of the list showing between it and the Log
 * button (TestFlight build 38); a row on the same ground takes half that.
 *
 * The Log button under it already says the next set of the same lift
 * ("Log set 2 · 15 kg × 10"), so a line for what comes next is there only
 * when the rest leads to another exercise.
 */
export default function CompactRestTimer({
  seconds,
  target,
  next,
  onStop,
  onExtend,
}: {
  seconds: number;
  target: number;
  next?: RestNextSet;
  onStop: () => void;
  /** Add or subtract seconds from the rest in progress. */
  onExtend: (seconds: number) => void;
}) {
  const [presetsOpen, setPresetsOpen] = useState(false);
  const done = seconds >= target;
  const remaining = Math.max(0, target - seconds);
  const elapsed = target > 0 ? Math.min(1, seconds / target) : 1;
  const newExercise = next && !next.sameExercise ? next : null;

  return (
    <div
      className="@container relative space-y-1 px-4 pt-3"
      role="group"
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
            <span className="block truncate text-sm font-semibold font-mono tabular-nums text-foreground">
              {newExercise.load}
            </span>
          </p>
        </div>
      )}
      <div className="flex flex-wrap items-center justify-between gap-x-[8px] gap-y-1">
        <button
          type="button"
          onClick={() => {
            haptic("light");
            setPresetsOpen((open) => !open);
          }}
          aria-expanded={presetsOpen}
          aria-label={`Rest time remaining ${clock(remaining)}. Tap to pick a quick duration`}
          className="inline-flex min-h-[44px] shrink-0 items-center gap-2 rounded-xl text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary active:scale-[0.98] motion-safe:transition-transform"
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
            {done ? "Rest done" : "Rest"}
          </span>
        </button>
        <div className="ml-auto flex flex-wrap items-center justify-end gap-1.5">
          {!done && target - seconds > 0 && (
            <Button
              variant="secondary"
              className={cn(
                "whitespace-nowrap px-3 text-sm @max-[15em]:hidden",
                SECONDARY_ON_CARD_EDGE
              )}
              aria-label="Remove 15 seconds of rest"
              onClick={() => {
                haptic("light");
                onExtend(-15);
              }}
            >
              <span>
                −<span className="font-mono tabular-nums">15</span> s
              </span>
            </Button>
          )}
          <Button
            variant="secondary"
            className={cn(
              "whitespace-nowrap px-3 text-sm @max-[15em]:hidden",
              SECONDARY_ON_CARD_EDGE
            )}
            aria-label="Add 15 seconds of rest"
            onClick={() => {
              haptic("light");
              onExtend(15);
            }}
          >
            <span>
              +<span className="font-mono tabular-nums">15</span> s
            </span>
          </Button>
          <Button
            variant="secondary"
            className={cn(
              "whitespace-nowrap px-3 text-sm @max-[15em]:px-[12px]",
              SECONDARY_ON_CARD_EDGE
            )}
            onClick={() => {
              haptic("light");
              onStop();
            }}
          >
            End rest
          </Button>
        </div>
      </div>
      {presetsOpen && (
        <div
          className="flex flex-wrap items-center gap-1.5"
          role="group"
          aria-label="Quick rest presets"
        >
          {REST_PRESETS.map((preset) => (
            <Button
              key={preset.seconds}
              variant="secondary"
              className={cn(
                "font-mono tabular-nums px-3 text-sm",
                SECONDARY_ON_CARD_EDGE
              )}
              onClick={() => {
                haptic("select");
                onExtend(preset.seconds - (target - seconds));
                setPresetsOpen(false);
              }}
            >
              {preset.label}
            </Button>
          ))}
        </div>
      )}
    </div>
  );
}

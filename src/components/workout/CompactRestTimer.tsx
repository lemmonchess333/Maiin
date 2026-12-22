import "@fontsource-variable/archivo/wdth-italic.css";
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

/** Circumference of the countdown ring (r = 15 in a 36-unit box). */
const RING = 2 * Math.PI * 15;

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
 * The rest between sets, as one row on top of the Log button: the ring
 * and the time left (tap for quick durations), then −15 s, +15 s and End
 * rest. It was a floating card of two rows, 115px tall, that covered a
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
      className="@container space-y-1 px-4 pt-2"
      role="group"
      aria-label="Rest timer"
    >
      {newExercise && (
        <div className="flex min-w-0 items-center gap-2">
          <ExerciseThumb exerciseId={newExercise.exerciseId} size="sm" />
          <p className="min-w-0 leading-tight">
            <span className="block truncate text-xs text-muted-foreground">
              Next ·{" "}
              {newExercise.exerciseName ? `${newExercise.exerciseName} · ` : ""}
              {newExercise.name}
            </span>
            <span className="block truncate text-xs font-semibold font-mono tabular-nums text-foreground">
              {newExercise.load}
            </span>
          </p>
        </div>
      )}
      <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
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
          {/* On a 320px phone the ring gives its room to the buttons, which
              keeps the rest on one row. The time beside it says the same. */}
          <svg
            viewBox="0 0 36 36"
            className="size-[28px] shrink-0 -rotate-90 @max-[19em]:hidden"
            aria-hidden="true"
          >
            <circle
              cx="18"
              cy="18"
              r="15"
              fill="none"
              strokeWidth="4"
              stroke="hsl(var(--muted-foreground) / 0.22)"
            />
            <circle
              cx="18"
              cy="18"
              r="15"
              fill="none"
              strokeWidth="4"
              strokeLinecap="round"
              strokeDasharray={RING}
              strokeDashoffset={done ? 0 : RING * elapsed}
              className={cn(
                "transition-[stroke-dashoffset] duration-1000 ease-linear",
                done ? "stroke-success" : "stroke-lifting"
              )}
            />
          </svg>
          <span className="ds-display-figure ds-display-rest whitespace-nowrap text-foreground">
            {clock(remaining)}
          </span>
        </button>
        <div className="ml-auto flex flex-wrap items-center justify-end gap-1.5">
          {done && (
            <span className="whitespace-nowrap text-xs font-semibold text-foreground">
              Rest done
            </span>
          )}
          {!done && target - seconds > 0 && (
            <Button
              variant="secondary"
              className={cn(
                "whitespace-nowrap px-2.5 text-xs",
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
              "whitespace-nowrap px-2.5 text-xs",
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
            variant="ghost"
            className="whitespace-nowrap px-2.5 text-xs"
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
                "font-mono tabular-nums px-2.5 text-xs",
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

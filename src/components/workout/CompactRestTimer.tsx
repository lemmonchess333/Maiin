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
  /** True when the upcoming set belongs to the exercise already active on
   *  screen, so the rest dock skips repeating the same anatomical cutout. */
  sameExercise?: boolean;
}

/**
 * Compact rest band docked over the foot of the set table (Pol1, DS4):
 * stays slim (~116 px) so the active set rows stay visible behind it,
 * keeps the Archivo countdown figure tappable for quick duration presets,
 * shows the upcoming set + load beside a compact emptying ring, and pairs
 * `-15 s`, `+15 s`, and `End rest` with tactile haptics.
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
  const showThumb = Boolean(next && !next.sameExercise);

  return (
    <div
      className="@container space-y-1 px-3 py-2"
      role="group"
      aria-label="Rest timer"
    >
      {/* Row 1: ring, compact countdown, upcoming set summary, and status. */}
      <div className="flex flex-wrap items-center justify-between gap-x-2.5 gap-y-1">
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2.5 gap-y-1">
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
            <svg
              viewBox="0 0 36 36"
              className="size-[28px] shrink-0 -rotate-90"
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
          {next && (
            <div className="flex min-w-0 flex-1 items-center gap-2">
              {showThumb && (
                <ExerciseThumb
                  exerciseId={next.exerciseId}
                  size="sm"
                  className="@max-[19em]:hidden"
                />
              )}
              <p className="min-w-0 leading-tight">
                <span className="block truncate text-xs text-muted-foreground">
                  Next ·{" "}
                  {!next.sameExercise && next.exerciseName
                    ? `${next.exerciseName} · `
                    : ""}
                  {next.name}
                </span>
                <span className="block truncate text-xs font-semibold font-mono tabular-nums text-foreground">
                  {next.load}
                </span>
              </p>
            </div>
          )}
        </div>
        <span
          className={cn(
            "shrink-0 whitespace-nowrap text-xs",
            done ? "font-semibold text-foreground" : "text-muted-foreground"
          )}
        >
          {done ? "Rest done" : "Rest"}
        </span>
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
      <div className="flex flex-wrap items-center justify-end gap-1.5 border-t border-border/35 pt-1.5">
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
  );
}

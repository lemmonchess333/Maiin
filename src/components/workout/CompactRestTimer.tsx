// The display register's wide italic cut, as FinishHero loads it.
import "@fontsource-variable/archivo/wdth-italic.css";
import { useState } from "react";
import ExerciseThumb from "@/components/program/ExerciseThumb";
import { Button } from "@/components/ui/Button";
import { SECONDARY_ON_CARD_EDGE } from "@/components/ui/buttonClasses";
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
  /** True when the upcoming set belongs to the exercise already active on
   *  screen, so the rest dock skips repeating the same anatomical cutout. */
  sameExercise?: boolean;
}

/** The rest band, docked above the workout's bottom bar (Pol1): resting
 * never changes the set action's label, and nothing above the band moves
 * when it arrives.
 *
 * DS4: while it runs, the rest is the screen's hero, not a footnote. The
 * time left is the live screen's one display figure (rule 6) in Archivo's
 * wide heavy cut beside the upcoming set and a ring that empties as the
 * rest runs down, keeping the dock compact (~116 px) so set rows stay
 * visible behind it. When the rest is over the ring is drawn whole again
 * in green (green is status). The arc sweeps through each second rather
 * than stepping once a second, a one-second linear transition on its
 * offset that the global Reduce Motion rule takes back to a step. The
 * figure stays in the text colour: in green at this size it would be the
 * largest colour on the screen.
 *
 * The band draws no surface of its own: the dock it sits in gives it one,
 * the frosted compact card on the element that fades it in
 * (`WorkoutSession`, DS6), since a fading parent would cut a blur drawn
 * here off from the list behind it.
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
  /** Add time to the rest in progress. Not a session-wide target change —
   *  the next rest re-derives its own. */
  onExtend: (seconds: number) => void;
}) {
  const [presetsOpen, setPresetsOpen] = useState(false);
  const done = seconds >= target;
  const remaining = Math.max(0, target - seconds);
  const elapsed = target > 0 ? Math.min(1, seconds / target) : 1;
  const showThumb = Boolean(next && !next.sameExercise);

  return (
    <div
      className="@container space-y-2 px-3 py-2.5"
      role="group"
      aria-label="Rest timer"
    >
      {/* Row 1: countdown, upcoming set summary, and compact ring. Wraps
          cleanly at double text on a 320 px phone without pushing anything
          past its box. */}
      <div className="flex flex-wrap items-center justify-between gap-x-2.5 gap-y-1">
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2.5 gap-y-1">
          <button
            type="button"
            onClick={() => setPresetsOpen((open) => !open)}
            aria-expanded={presetsOpen}
            aria-label={`Rest time remaining ${clock(remaining)}. Tap to pick a quick duration`}
            className="min-h-[44px] shrink-0 rounded-xl text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary active:scale-[0.98] motion-safe:transition"
          >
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
                  Next · {next.name}
                </span>
                <span className="block truncate text-sm font-semibold font-mono tabular-nums text-foreground">
                  {next.load}
                </span>
              </p>
            </div>
          )}
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          <span
            className={cn(
              "whitespace-nowrap text-xs",
              done ? "font-semibold text-foreground" : "text-muted-foreground"
            )}
          >
            {done ? "Rest done" : "Rest"}
          </span>
          <svg
            viewBox="0 0 36 36"
            className="size-[32px] -rotate-90"
            aria-hidden="true"
          >
            {/* The track is ProgressRing's groove, as on Home's rings.
                `stroke-muted` is a near-white tile colour in the light
                theme, lighter than the workout page, so it cannot show the
                emptied part of the ring there. */}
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
              size="sm"
              className={cn(
                "font-mono tabular-nums px-3",
                SECONDARY_ON_CARD_EDGE
              )}
              onClick={() => {
                onExtend(preset.seconds - (target - seconds));
                setPresetsOpen(false);
              }}
            >
              {preset.label}
            </Button>
          ))}
        </div>
      )}
      <div className="flex flex-wrap items-center justify-end gap-1.5">
        {!done && target - seconds > 0 && (
          <Button
            variant="secondary"
            className={cn("whitespace-nowrap px-3", SECONDARY_ON_CARD_EDGE)}
            aria-label="Remove 15 seconds of rest"
            onClick={() => onExtend(-15)}
          >
            <span>
              −<span className="font-mono tabular-nums">15</span> s
            </span>
          </Button>
        )}
        <Button
          variant="secondary"
          className={cn("whitespace-nowrap px-3", SECONDARY_ON_CARD_EDGE)}
          aria-label="Add 15 seconds of rest"
          onClick={() => onExtend(15)}
        >
          {/* One span: the Button lays its children out with a gap, which
              split "+15 s" into "+ 15 s" when they were three. */}
          <span>
            +<span className="font-mono tabular-nums">15</span> s
          </span>
        </Button>
        <Button
          variant="ghost"
          className="whitespace-nowrap px-3"
          onClick={onStop}
        >
          End rest
        </Button>
      </div>
    </div>
  );
}

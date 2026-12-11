// The display register's wide italic cut, as FinishHero loads it.
import "@fontsource-variable/archivo/wdth-italic.css";
import { useState } from "react";
import { Button } from "@/components/ui/Button";
import { haptic } from "@/lib/haptic";
import { cn } from "@/lib/utils";

/** The set the rest leads to: "Set 2" or "Warm-up 3", its weight and
 *  reps as planned ("15 kg × 10"), and its exercise. */
export interface RestNextSet {
  exerciseId: string;
  name: string;
  load: string;
  /** The set is on the exercise on screen, whose steppers already show
   *  it; another exercise is named under the ring. */
  sameExercise?: boolean;
  exerciseName?: string;
}

/** Quick-pick rest targets (seconds), offered from a tap on the time. */
const REST_PRESETS = [
  { seconds: 60, label: "1:00" },
  { seconds: 90, label: "1:30" },
  { seconds: 120, label: "2:00" },
  { seconds: 180, label: "3:00" },
] as const;

/** The ring's radius in its 240-unit box, and its length. */
const R = 108;
const RING = 2 * Math.PI * R;

/** "1:05" from 65. A rest is minutes and seconds, not a count of seconds. */
function clock(total: number): string {
  const s = Math.max(0, Math.round(total));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

/**
 * The rest as a ring in the drawing's place (owner, 5 December 2026): the
 * time left in the display figures at its middle, the ring emptying as it
 * runs, and a step either way and End rest under it. When the rest is over
 * the ring is drawn whole in green (green is status) and says so. The set
 * it leads to is the one in the steppers below, and the screen's button
 * logs it, ending the rest; another exercise is named under the ring.
 *
 * It takes the drawing's box and no more, so nothing under it moves when
 * a rest starts or ends. Its controls keep the names the rest band's had,
 * and a tap on the time offers the quick lengths, as there.
 */
export default function RestRing({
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
  /** Add time to the rest in progress (negative takes it off). */
  onExtend: (seconds: number) => void;
}) {
  const [presetsOpen, setPresetsOpen] = useState(false);
  const done = seconds >= target;
  const remaining = Math.max(0, target - seconds);
  const elapsed = target > 0 ? Math.min(1, seconds / target) : 1;

  return (
    <div
      role="group"
      aria-label="Rest timer"
      className="flex size-full flex-col items-center justify-center gap-2"
    >
      {/* The room left under the box once the controls are in: a size
          container, so the ring is a square of its smaller side and never
          grows past the drawing's box, whatever the box's height. */}
      <div className="relative min-h-0 w-full flex-1 [container-type:size]">
        <div className="@container absolute inset-0 m-auto size-[min(100cqw,100cqh)]">
          <svg
            viewBox="0 0 240 240"
            className="size-full -rotate-90"
            aria-hidden="true"
          >
            {/* The track is ProgressRing's groove, as on Home's rings:
              `stroke-muted` is near-white in the light theme, lighter
              than the page, so the emptied part would not show. */}
            <circle
              cx="120"
              cy="120"
              r={R}
              fill="none"
              strokeWidth="10"
              stroke="hsl(var(--muted-foreground) / 0.22)"
            />
            <circle
              cx="120"
              cy="120"
              r={R}
              fill="none"
              strokeWidth="10"
              strokeLinecap="round"
              strokeDasharray={RING}
              strokeDashoffset={done ? 0 : RING * elapsed}
              className={cn(
                "transition-[stroke-dashoffset] duration-1000 ease-linear",
                done ? "stroke-success" : "stroke-lifting"
              )}
            />
          </svg>
          <div className="absolute inset-0 flex flex-col items-center justify-center">
            <span
              className={cn(
                "text-small",
                done ? "font-semibold text-foreground" : "text-muted-foreground"
              )}
            >
              {done ? "Rest done" : "Rest"}
            </span>
            <button
              type="button"
              onClick={() => {
                haptic("select");
                setPresetsOpen((open) => !open);
              }}
              aria-expanded={presetsOpen}
              aria-label={`Rest time remaining ${clock(remaining)}. Tap to pick a quick duration`}
              className="rounded-xl px-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary active:scale-[0.98] motion-safe:transition"
            >
              <span className="ds-display-figure ds-display-ring whitespace-nowrap text-foreground">
                {clock(remaining)}
              </span>
            </button>
          </div>
        </div>
      </div>
      {presetsOpen ? (
        <div
          key="presets"
          className="flex flex-wrap items-center justify-center gap-1.5 motion-safe:transition-[opacity,transform] motion-safe:duration-150 motion-safe:ease-out motion-safe:starting:opacity-0 motion-safe:starting:[transform:scale(0.97)]"
          role="group"
          aria-label="Quick rest presets"
        >
          {REST_PRESETS.map((preset) => (
            <Button
              key={preset.seconds}
              variant="secondary"
              size="sm"
              className="min-h-11 px-3 font-mono tabular-nums"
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
      ) : (
        <div
          key="controls"
          className="flex flex-wrap items-center justify-center gap-1.5 motion-safe:transition-[opacity,transform] motion-safe:duration-150 motion-safe:ease-out motion-safe:starting:opacity-0 motion-safe:starting:[transform:scale(0.97)]"
        >
          {!done && target - seconds > 0 && (
            <Button
              variant="secondary"
              size="sm"
              className="min-h-11 whitespace-nowrap px-3"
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
            size="sm"
            className="min-h-11 whitespace-nowrap px-3"
            aria-label="Add 15 seconds of rest"
            onClick={() => {
              haptic("light");
              onExtend(15);
            }}
          >
            {/* One span: the Button lays its children out with a gap. */}
            <span>
              +<span className="font-mono tabular-nums">15</span> s
            </span>
          </Button>
          <Button
            variant="ghost"
            size="sm"
            className="min-h-11 whitespace-nowrap px-3"
            onClick={() => {
              haptic("soft");
              onStop();
            }}
          >
            End rest
          </Button>
        </div>
      )}
      {next && !next.sameExercise && (
        <p className="max-w-full truncate text-small text-muted-foreground">
          Next · {next.exerciseName ?? next.name} ·{" "}
          <span className="font-mono tabular-nums">{next.load}</span>
        </p>
      )}
    </div>
  );
}

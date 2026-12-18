// The display register's wide italic cut, as the rest band loads it.
import "@fontsource-variable/archivo/wdth-italic.css";
import { Volume2, VolumeX, X } from "lucide-react";
import ExerciseThumb from "@/components/program/ExerciseThumb";
import { Button } from "@/components/ui/Button";
import { IconButton } from "@/components/ui/IconButton";
import {
  CIRCUIT_SIDED_LINE,
  circuitPlaceLine,
  circuitStepEyebrow,
  circuitStepHeading,
} from "@/features/circuit/circuitCopy";
import type { CircuitStep } from "@/features/circuit/circuitSteps";
import type { Circuit } from "@/features/circuit/circuitTypes";
import { findCatalogueExercise } from "@/lib/exercises";
import { formArtCutoutUrl, getFormArtCutout } from "@/lib/formArtCutouts";
import { formatClock } from "@/utils/formatters";
import { cn } from "@/lib/utils";

/**
 * A circuit under way (Circ1 (10)): the step's countdown as the live
 * screen's one display figure, in the rest band's cut (DS4 rule 6), the
 * round's moves as one bar each across the top (§14u), the move worked or
 * the one next with its unboxed drawing (§14v), and where you are in the
 * circuit. Work is lifting's purple; a rest and the count in stay neutral.
 */
export default function CircuitRunner({
  circuit,
  step,
  secondsLeft,
  stepDone,
  paused,
  voice,
  upNext,
  onPause,
  onResume,
  onSkip,
  onEnd,
  onToggleVoice,
}: {
  circuit: Circuit;
  step: CircuitStep;
  secondsLeft: number;
  /** How much of the step has run, 0 to 1. */
  stepDone: number;
  paused: boolean;
  voice: boolean;
  /** Name of the next work move in the circuit, shown quietly during work. */
  upNext?: string | null;
  onPause: () => void;
  onResume: () => void;
  onSkip: () => void;
  onEnd: () => void;
  onToggleVoice: () => void;
}) {
  const work = step.kind === "work";
  const heading = circuitStepHeading(step);
  const moveCount = Math.max(1, circuit.moves.length);
  const targetInterval = work ? step.interval : step.interval + 1;
  const activeMoveIndex = (Math.max(1, targetInterval) - 1) % moveCount;
  const catalogue = findCatalogueExercise(step.move.exerciseId);
  const cutout = getFormArtCutout(catalogue?.id ?? step.move.exerciseId);

  return (
    <div
      className="flex min-h-dvh flex-col bg-background px-[16px]"
      style={{
        paddingTop: "calc(var(--safe-top) + 8px)",
        // The 16px gutter, clear of the iPhone Duo's side column (0 on a
        // portrait iPhone).
        paddingLeft: "calc(var(--safe-left) + 16px)",
        paddingRight: "calc(var(--safe-right) + 16px)",
        paddingBottom: "calc(var(--safe-bottom) + 16px)",
      }}
    >
      <header className="flex items-center justify-between gap-[8px]">
        <IconButton
          aria-label="End circuit"
          variant="ghost"
          icon={<X className="size-5" />}
          onClick={onEnd}
        />
        <p className="min-w-0 text-center text-sm text-muted-foreground">
          {circuitPlaceLine(circuit, step)}
        </p>
        {/* One name, its state in aria-pressed: a name that changes with
            the state reads as two buttons. */}
        <IconButton
          aria-label="Voice"
          aria-pressed={voice}
          variant="ghost"
          icon={
            voice ? (
              <Volume2 className="size-5" />
            ) : (
              <VolumeX className="size-5" />
            )
          }
          onClick={onToggleVoice}
        />
      </header>

      {circuit.moves.length > 1 && (
        <div
          aria-hidden="true"
          data-testid="circuit-move-segments"
          className="mx-auto mt-2 flex w-full max-w-lg items-center gap-1.5"
        >
          {circuit.moves.map((move, i) => {
            const active = i === activeMoveIndex;
            const share =
              i < activeMoveIndex
                ? 1
                : active && work
                  ? Math.max(0, Math.min(1, stepDone))
                  : 0;
            return (
              <span
                key={`${move.exerciseId}-${i}`}
                className={cn(
                  "relative min-w-0 flex-1 overflow-hidden rounded-full bg-foreground/10 transition-[height] duration-200",
                  active ? "h-2" : "h-1.5"
                )}
              >
                <span
                  className="absolute inset-y-0 left-0 rounded-full bg-lifting transition-[width] duration-300 ease-out"
                  style={{ width: `${Math.round(share * 100)}%` }}
                />
              </span>
            );
          })}
        </div>
      )}

      <main className="flex flex-1 flex-col items-center justify-center gap-[16px] py-[16px] text-center">
        <p
          className={cn(
            "text-sm font-semibold",
            work ? "text-lifting-strong" : "text-muted-foreground"
          )}
        >
          {paused ? "Paused" : circuitStepEyebrow(step.kind)}
        </p>
        <p
          data-mid-session-figure
          className="ds-display-figure whitespace-nowrap text-foreground"
          role="timer"
        >
          {formatClock(secondsLeft)}
        </p>
        <div
          className="h-[4px] w-full max-w-[280px] overflow-hidden rounded-full bg-muted"
          aria-hidden="true"
        >
          {/* Keyed by the step, so a new step starts its own empty bar
              rather than the last one running back over a second. Slid
              by a transform at the clock's own steady pace, so the
              browser moves it without laying the screen out. */}
          <div
            key={`${step.round}-${step.interval}-${step.kind}`}
            className={cn(
              "h-full w-full rounded-full transition-transform duration-1000 ease-linear motion-reduce:transition-none",
              work ? "bg-lifting" : "bg-muted-foreground/40"
            )}
            style={{
              transform: `translateX(${Math.round(Math.min(1, stepDone) * 100) - 100}%)`,
            }}
          />
        </div>
        {cutout ? (
          <img
            src={formArtCutoutUrl(cutout)}
            alt=""
            aria-hidden="true"
            draggable={false}
            decoding="async"
            className="exercise-drawing size-[168px] object-contain"
          />
        ) : (
          <ExerciseThumb
            exerciseId={step.move.exerciseId}
            className="size-[160px] rounded-3xl"
          />
        )}
        <h1 className="text-h1 max-w-full break-words leading-tight font-extrabold text-foreground">
          {heading}
        </h1>
        {step.move.sided && (
          <p className="-mt-[8px] text-sm text-muted-foreground">
            {CIRCUIT_SIDED_LINE}
          </p>
        )}
        {work && upNext && (
          <p className="-mt-[4px] max-w-full truncate text-xs text-muted-foreground">
            Up next ·{" "}
            <span className="font-medium text-foreground">{upNext}</span>
          </p>
        )}
        {/* The step as the voice says it, for a screen reader. */}
        <p className="sr-only" aria-live="polite">
          {`${circuitStepEyebrow(step.kind)}. ${heading}`}
        </p>
      </main>

      <footer className="mx-auto flex w-full max-w-lg flex-wrap gap-[12px]">
        <Button
          variant="neutral"
          size="lg"
          className="min-w-[120px] flex-1"
          onClick={paused ? onResume : onPause}
        >
          {paused ? "Resume" : "Pause"}
        </Button>
        <Button
          variant="secondary"
          size="lg"
          className="min-w-[120px] flex-1"
          onClick={onSkip}
          disabled={paused}
        >
          Skip
        </Button>
      </footer>
    </div>
  );
}

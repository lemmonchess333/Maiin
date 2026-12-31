// The display register's wide italic cut, as the rest band loads it.
import { Volume2, VolumeX, X } from "lucide-react";
import ExerciseThumb from "@/components/program/ExerciseThumb";
import { Button } from "@/components/ui/Button";
import { IconButton } from "@/components/ui/IconButton";
import {
  circuitAfterLine,
  circuitPlaceLine,
  circuitStepEyebrow,
  circuitStepNote,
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
 *
 * It is read from the floor, mid push-up, so the phase is a word at 25px
 * and the clock takes the phase's colour, not one small label's. Every line
 * is there in every phase, so nothing moves as Work turns to Rest: the
 * clock used to jump 14px each time.
 */
export default function CircuitRunner({
  circuit,
  step,
  secondsLeft,
  stepDone,
  paused,
  voice,
  moveAfter,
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
  /** The move after the one shown, or null when that one is the last. */
  moveAfter: string | null;
  onPause: () => void;
  onResume: () => void;
  onSkip: () => void;
  onEnd: () => void;
  onToggleVoice: () => void;
}) {
  const work = step.kind === "work";
  const phaseInk = work ? "text-lifting-strong" : "text-foreground";
  const phase = paused ? "Paused" : circuitStepEyebrow(step.kind);
  const note = circuitStepNote(step);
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
          /* px: the page's own margin is 16px at every text size, and a
             rem offset passed it, so the page slid sideways. */
          className="-ml-[12px]"
        />
        <p className="min-w-0 text-balance text-center text-sm text-muted-foreground">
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
          className="-mr-[12px]"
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

      <main
        id="main-content"
        className="flex flex-1 flex-col items-center justify-center gap-[12px] py-[16px] text-center"
      >
        <p
          className={cn(
            "text-h2 font-extrabold",
            paused ? "text-foreground" : phaseInk
          )}
        >
          {phase}
        </p>
        {/* The round's segments at the top fill at the same seconds, so the
            clock has no bar of its own under it. */}
        <p
          data-mid-session-figure
          className={cn("ds-display-figure whitespace-nowrap", phaseInk)}
          role="timer"
        >
          {formatClock(secondsLeft)}
        </p>
        {cutout ? (
          <img
            src={formArtCutoutUrl(cutout)}
            alt=""
            aria-hidden="true"
            draggable={false}
            decoding="async"
            className="exercise-drawing size-[clamp(168px,30svh,256px)] object-contain"
          />
        ) : (
          <ExerciseThumb
            exerciseId={step.move.exerciseId}
            className="size-[clamp(168px,30svh,256px)] rounded-3xl"
          />
        )}
        {/* Room for a name over two lines, so a longer one next does not
            lift the clock. */}
        <div className="flex min-h-[calc(4.875rem+40px)] w-full max-w-lg flex-col items-center">
          <p className="min-h-[1lh] text-sm text-muted-foreground">{note}</p>
          <h1 className="max-w-full break-words text-h1 font-extrabold text-foreground text-balance">
            {step.move.name}
          </h1>
          <p className="mt-1 min-h-[1lh] text-sm text-muted-foreground">
            {circuitAfterLine(moveAfter)}
          </p>
        </div>
        {/* The step as the voice says it, for a screen reader. */}
        <p className="sr-only" aria-live="polite">
          {`${circuitStepEyebrow(step.kind)}. ${work ? "" : "Next, "}${step.move.name}`}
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

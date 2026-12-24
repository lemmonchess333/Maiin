import { useId } from "react";
import CompletionExtras from "@/components/workout/CompletionExtras";
import FinishFigure from "@/components/workout/FinishFigure";
import FinishHero from "@/components/workout/FinishHero";
import ExerciseThumb from "@/components/program/ExerciseThumb";
import { Button } from "@/components/ui/Button";
import {
  CIRCUIT_EFFORTS,
  circuitFinishCaption,
  circuitMinutes,
  CIRCUIT_FIRST_LINE,
  circuitTooShortLine,
} from "@/features/circuit/circuitCopy";
import type { Circuit, CircuitEffort } from "@/features/circuit/circuitTypes";
import { haptic } from "@/lib/haptic";
import { formArtCutoutUrl, getFormArtCutout } from "@/lib/formArtCutouts";
import type { SessionShareAction } from "@/lib/sessionPost";
import { cn } from "@/lib/utils";

/**
 * The end of a circuit (Circ1 (11), (2), (A)), on the lift finish's own
 * hero (`FinishHero`): the circuit's first move drawn as its picture, its
 * name, the minutes as the one display figure, and the rounds and moves
 * under them. A first circuit is the reward register, in lifting's colour
 * with confetti (DS4 call 3); any other is the calm summary. Then the one
 * tap for how it felt, which steers the ladder (Circ1 (7)), Save, and
 * Discard, which asks first: iOS has no Back, so the way out without
 * saving is always on the screen. Saved, it shows the post as a lift's
 * finish does (`CompletionExtras`), then Done. A circuit under 7 minutes
 * says so and saves nothing.
 */
export default function CircuitFinish({
  circuit,
  finished,
  roundsDone,
  activeSeconds,
  saves,
  reward,
  effort,
  saving,
  share,
  error,
  onRate,
  onSave,
  onDiscard,
  onClose,
  onDone,
}: {
  circuit: Circuit;
  finished: boolean;
  roundsDone: number;
  activeSeconds: number;
  /** Ran 7 minutes or more (Circ1 (A)). */
  saves: boolean;
  /** A first circuit: v1's only reward (Circ1 (11)). */
  reward: "first" | null;
  effort?: CircuitEffort;
  saving: boolean;
  /** The saved circuit's post: present once it is saved. */
  share?: SessionShareAction | null;
  error?: string;
  onRate: (effort: CircuitEffort | undefined) => void;
  onSave: () => void;
  /** Asks before a circuit that would save is dropped. */
  onDiscard: () => void;
  /** Leaves a finish that saves nothing. */
  onClose: () => void;
  onDone: () => void;
}) {
  const feelId = useId();
  const minutes = circuitMinutes(activeSeconds);
  const lead = circuit.moves[0];
  const cutout = lead ? getFormArtCutout(lead.exerciseId) : null;
  const asksSave = saves && !share;
  const tone = saves && reward ? "lifting" : null;
  return (
    <div
      className="min-h-dvh bg-background px-[16px]"
      style={{
        paddingTop: "calc(var(--safe-top) + 16px)",
      }}
    >
      <main
        className="mx-auto flex max-w-lg flex-col gap-[20px]"
        style={{ minHeight: "calc(100dvh - var(--safe-top) - 16px)" }}
      >
        <FinishHero
          kicker={finished ? "Circuit done" : "Circuit ended"}
          tone={tone}
          confetti={tone !== null}
          picture={
            cutout ? (
              <FinishFigure
                src={formArtCutoutUrl(cutout)}
                floor={cutout}
                className="exercise-drawing"
              />
            ) : undefined
          }
          title={circuit.name}
          titleLevel={1}
          figure={{ value: String(minutes), unit: "min" }}
          caption={circuitFinishCaption(
            roundsDone,
            circuit.rounds,
            circuit.moves.length
          )}
          line={saves && reward ? { ...CIRCUIT_FIRST_LINE } : null}
          lineIcon={tone ? "trophy" : null}
        />

        {asksSave && (
          <fieldset className="space-y-[8px]">
            <legend
              id={feelId}
              className="text-base font-semibold text-foreground"
            >
              How did it feel?
            </legend>
            <div className="flex flex-wrap gap-[8px]">
              {CIRCUIT_EFFORTS.map((choice) => {
                const chosen = effort === choice.effort;
                return (
                  <Button
                    key={choice.effort}
                    variant="secondary"
                    on="page"
                    aria-pressed={chosen}
                    disabled={saving}
                    onClick={() => {
                      haptic("select");
                      onRate(chosen ? undefined : choice.effort);
                    }}
                    className={cn(
                      "min-w-[88px] flex-1",
                      chosen && "border border-primary ring-1 ring-primary"
                    )}
                  >
                    {choice.label}
                  </Button>
                );
              })}
            </div>
          </fieldset>
        )}

        <ul aria-label="Moves">
          {circuit.moves.map((move, index) => (
            <li
              key={`${move.exerciseId}-${index}`}
              className="row-divider flex items-center gap-[10px] [--row-start:54px] [--row-end:0px] py-2 first:pt-0 last:pb-0 text-sm text-foreground"
            >
              <ExerciseThumb exerciseId={move.exerciseId} size="sm" />
              <span className="min-w-0 break-words">{move.name}</span>
            </li>
          ))}
        </ul>

        {share && <CompletionExtras share={share} kind="lift" />}
        {!share && !saves && (
          <p className="text-sm text-muted-foreground">
            {circuitTooShortLine(activeSeconds)}
          </p>
        )}

        {/* Pinned, as a lift's is: Save was 62px under the first screen,
            below a list of moves, and nothing said it was there. */}
        <div
          className="sticky bottom-0 z-10 -mx-[16px] mt-auto border-t border-border/35 bg-background px-[16px] pt-2.5"
          style={{ paddingBottom: "calc(var(--safe-bottom) + 8px)" }}
        >
          {error && asksSave && (
            <p role="alert" className="mb-2 text-sm text-destructive-strong">
              {error}
            </p>
          )}
          {share ? (
            <Button variant="neutral" size="lg" fullWidth onClick={onDone}>
              Done
            </Button>
          ) : saves ? (
            <>
              <Button
                variant="neutral"
                size="lg"
                fullWidth
                loading={saving}
                onClick={onSave}
              >
                Save circuit
              </Button>
              <Button
                variant="ghost"
                fullWidth
                disabled={saving}
                onClick={onDiscard}
              >
                Discard
              </Button>
            </>
          ) : (
            <Button variant="neutral" size="lg" fullWidth onClick={onClose}>
              Close
            </Button>
          )}
        </div>
      </main>
    </div>
  );
}

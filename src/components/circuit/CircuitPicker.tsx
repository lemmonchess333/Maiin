import { useState } from "react";
import { ChevronDown, ChevronRight, X } from "lucide-react";
import ExerciseThumb from "@/components/program/ExerciseThumb";
import { Button } from "@/components/ui/Button";
import Collapse from "@/components/ui/Collapse";
import { IconButton } from "@/components/ui/IconButton";
import {
  CIRCUIT_SIDED_LINE,
  circuitKitLine,
  circuitLastTimeLine,
  circuitShapeLine,
} from "@/features/circuit/circuitCopy";
import type { DatedCircuit } from "@/features/circuit/circuitHistory";
import type { Circuit, CircuitKit } from "@/features/circuit/circuitTypes";
import { haptic } from "@/lib/haptic";
import { cn } from "@/lib/utils";

/**
 * The circuits on offer (Circ1 (14)): the person's six built-in circuits,
 * each length standard and low impact, built for their kit and injuries.
 * A row starts its circuit: the tap that starts it is also the one that
 * lets the phone speak (iOS speaks only after a tap). Each card also lets
 * the athlete peek at the ordered moves before starting the clock.
 */
export default function CircuitPicker({
  offers,
  kit,
  onChoose,
  onClose,
}: {
  /** Each circuit at today's rung, with the last time it was done. Null
   *  while the person's circuit history is read: each circuit is offered
   *  at its rung, so none is offered before it is known. */
  offers: readonly { circuit: Circuit; last: DatedCircuit | null }[] | null;
  kit: CircuitKit;
  onChoose: (circuit: Circuit) => void;
  onClose: () => void;
}) {
  const [openId, setOpenId] = useState<string | null>(null);

  return (
    <div
      className="min-h-dvh bg-background px-[16px]"
      style={{
        paddingTop: "calc(var(--safe-top) + 8px)",
        paddingBottom: "calc(var(--safe-bottom) + 24px)",
      }}
    >
      <div className="mx-auto max-w-lg">
        <IconButton
          aria-label="Close"
          variant="ghost"
          icon={<X className="size-5" />}
          onClick={onClose}
        />
        <header className="mt-2 mb-5">
          <h1 className="text-h1 leading-tight tracking-tight font-extrabold text-foreground">
            Circuit
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Work and rest on a clock. {circuitKitLine(kit)}.
          </p>
        </header>
        {offers === null && (
          <p className="sr-only" role="status">
            Loading your circuits
          </p>
        )}
        <ul
          className="space-y-[8px]"
          aria-label="Circuits"
          aria-busy={offers === null}
        >
          {offers === null &&
            Array.from({ length: 6 }, (_, i) => (
              <li
                key={i}
                aria-hidden="true"
                className="h-[72px] rounded-xl bg-card surface-flat motion-safe:animate-pulse"
              />
            ))}
          {(offers ?? []).map(({ circuit, last }) => {
            const expanded = openId === circuit.id;
            const moveCount = circuit.moves.length;
            const moveLabel = expanded
              ? "Hide moves"
              : `See ${moveCount} ${moveCount === 1 ? "move" : "moves"}`;
            return (
              <li
                key={circuit.id}
                className="@container rounded-xl bg-card surface-flat overflow-hidden"
              >
                <Button
                  variant="ghost"
                  fullWidth
                  onClick={() => onChoose(circuit)}
                  className="min-h-[56px] justify-start gap-[12px] rounded-none p-[12px] text-left font-normal hover:bg-muted/30"
                >
                  <ExerciseThumb
                    exerciseId={circuit.moves[0]?.exerciseId ?? ""}
                    className="size-[48px] shrink-0 rounded-xl @max-[13rem]:hidden"
                  />
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-semibold text-foreground">
                      {circuit.name}
                    </span>
                    <span className="block text-xs text-muted-foreground">
                      {circuitShapeLine(circuit)}
                    </span>
                    {last && (
                      <span className="block text-xs text-muted-foreground">
                        {circuitLastTimeLine(circuit, last)}
                      </span>
                    )}
                  </span>
                  <ChevronRight
                    className="size-[16px] shrink-0 text-muted-foreground"
                    aria-hidden="true"
                  />
                </Button>
                <div className="border-t border-border/40">
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    fullWidth
                    aria-expanded={expanded}
                    aria-controls={`circuit-moves-${circuit.id}`}
                    aria-label={`${moveLabel} in ${circuit.name}`}
                    onClick={() => {
                      haptic("select");
                      setOpenId((cur) =>
                        cur === circuit.id ? null : circuit.id
                      );
                    }}
                    className="min-h-[44px] justify-between rounded-none px-[12px] py-2 text-xs font-medium text-muted-foreground hover:bg-muted/30"
                    rightIcon={
                      <ChevronDown
                        aria-hidden="true"
                        className={cn(
                          "size-3.5 shrink-0 transition-transform",
                          expanded && "rotate-180"
                        )}
                      />
                    }
                  >
                    {moveLabel}
                  </Button>
                  <Collapse
                    open={expanded}
                    id={`circuit-moves-${circuit.id}`}
                  >
                    <ol className="divide-y divide-border/30 border-t border-border/30 px-[12px] pb-1">
                      {circuit.moves.map((move, index) => (
                        <li
                          key={`${move.exerciseId}-${index}`}
                          className="flex items-center gap-[10px] py-2"
                        >
                          <span className="w-4 shrink-0 text-xs font-semibold font-mono tabular-nums text-muted-foreground">
                            {index + 1}
                          </span>
                          <ExerciseThumb
                            exerciseId={move.exerciseId}
                            size="sm"
                            className="shrink-0 @max-[13rem]:hidden"
                          />
                          <div className="min-w-0 flex-1">
                            <p className="text-sm font-medium text-foreground break-words">
                              {move.name}
                            </p>
                            {move.sided && (
                              <p className="text-micro text-muted-foreground">
                                {CIRCUIT_SIDED_LINE}
                              </p>
                            )}
                          </div>
                        </li>
                      ))}
                    </ol>
                  </Collapse>
                </div>
              </li>
            );
          })}
        </ul>
      </div>
    </div>
  );
}

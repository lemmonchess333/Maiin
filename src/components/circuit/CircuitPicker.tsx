import { useState } from "react";
import { m } from "framer-motion";
import { ChevronDown, Play, X } from "lucide-react";
import ExerciseThumb from "@/components/program/ExerciseThumb";
import { Button } from "@/components/ui/Button";
import Collapse from "@/components/ui/Collapse";
import { IconButton } from "@/components/ui/IconButton";
import InlineNumerals from "@/components/ui/InlineNumerals";
import { SegmentedControl } from "@/components/ui/SegmentedControl";
import {
  CIRCUIT_SIDED_LINE,
  circuitKitLine,
  circuitLastTimeLine,
  circuitShapeParts,
} from "@/features/circuit/circuitCopy";
import type { DatedCircuit } from "@/features/circuit/circuitHistory";
import type { Circuit, CircuitKit } from "@/features/circuit/circuitTypes";
import { useReducedMotion } from "@/hooks/useReducedMotion";
import { haptic } from "@/lib/haptic";
import { DURATION_BASE, EASE_OUT } from "@/lib/motion";
import { cn } from "@/lib/utils";

/** The switch over the list: the six circuits are three lengths, each in
 *  two kinds, so the kind is chosen once rather than read on every card. */
type Impact = "standard" | "low";
const IMPACTS: { value: Impact; label: string }[] = [
  { value: "standard", label: "Standard" },
  { value: "low", label: "Low impact" },
];

/**
 * The circuits on offer (Circ1 (14)): the person's six built-in circuits,
 * each length standard and low impact, built for their kit and injuries.
 *
 * Three cards, one a length, each with the moves it holds drawn in their
 * order, and one switch for the kind (21 December 2026). They were six
 * cards that differed by two words, four of them with the same squat, and
 * the moves a person is choosing between were behind "See 5 moves". The
 * switch opens on the kind last done.
 *
 * A card starts its circuit: the tap that starts it is also the one that
 * lets the phone speak (iOS speaks only after a tap). Its foot opens the
 * moves' names, before the clock starts.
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
  const [chosen, setChosen] = useState<Impact | null>(null);
  const reduce = useReducedMotion();
  const lastDone = (offers ?? []).reduce<{ day: string; low: boolean } | null>(
    (newest, { circuit, last }) =>
      last && (!newest || last.day > newest.day)
        ? { day: last.day, low: circuit.lowImpact }
        : newest,
    null
  );
  const impact: Impact = chosen ?? (lastDone?.low ? "low" : "standard");
  const shown = (offers ?? []).filter(
    ({ circuit }) => circuit.lowImpact === (impact === "low")
  );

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
          className="-ml-[12px]"
        />
        <header className="mt-2 mb-4">
          <h1 className="text-h1 leading-tight tracking-tight font-extrabold text-foreground">
            Circuit
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Work and rest on a clock. {circuitKitLine(kit)}.
          </p>
        </header>
        <SegmentedControl
          ariaLabel="Impact"
          size="sm"
          options={IMPACTS}
          value={impact}
          onChange={(value) => {
            setChosen(value);
            setOpenId(null);
          }}
          disabled={offers === null}
          className="mb-3"
        />
        {offers === null && (
          <p className="sr-only" role="status">
            Loading your circuits
          </p>
        )}
        <ul
          className="space-y-3"
          aria-label="Circuits"
          aria-busy={offers === null}
        >
          {offers === null &&
            Array.from({ length: 3 }, (_, i) => (
              <li
                key={i}
                aria-hidden="true"
                className="h-[180px] rounded-xl bg-card surface-flat motion-safe:animate-pulse"
              />
            ))}
          {shown.map(({ circuit, last }) => {
            const expanded = openId === circuit.id;
            const moveCount = circuit.moves.length;
            const moveLabel = expanded
              ? "Hide moves"
              : `See ${moveCount} ${moveCount === 1 ? "move" : "moves"}`;
            const [minutes, ...shape] = circuitShapeParts(circuit);
            return (
              /* Keyed by length, so the switch changes a card's moves in
                 place rather than drawing three new cards. */
              <li
                key={circuit.minutes}
                className="@container rounded-xl bg-card surface-flat overflow-hidden"
              >
                <Button
                  variant="ghost"
                  fullWidth
                  onClick={() => onChoose(circuit)}
                  className="h-auto flex-col items-stretch gap-3 rounded-none p-4 text-left font-normal hover:bg-muted/30"
                >
                  <span className="flex items-start gap-3">
                    <span className="min-w-0 flex-1">
                      {/* The circuit's own name, for a screen reader: the
                          card shows its minutes, under the switch that
                          says the kind. */}
                      <span className="sr-only">{circuit.name} </span>
                      <span className="block text-h3 font-bold leading-tight text-foreground">
                        <InlineNumerals>{minutes}</InlineNumerals>
                      </span>
                      <span className="mt-0.5 block text-sm text-muted-foreground">
                        <InlineNumerals>{shape.join(" · ")}</InlineNumerals>
                      </span>
                      {last && (
                        <span className="block text-sm text-muted-foreground">
                          {circuitLastTimeLine(circuit, last)}
                        </span>
                      )}
                    </span>
                    <span
                      aria-hidden="true"
                      className="flex size-11 shrink-0 items-center justify-center rounded-full bg-muted chip-edge text-foreground"
                    >
                      <Play className="size-4 translate-x-px fill-current" />
                    </span>
                  </span>
                  {/* The switch changes the moves under a card that stays,
                      so the new ones fade in where the old ones were. */}
                  <m.span
                    key={circuit.id}
                    initial={chosen && !reduce ? { opacity: 0 } : false}
                    animate={{ opacity: 1 }}
                    transition={{ duration: DURATION_BASE, ease: EASE_OUT }}
                    aria-hidden="true"
                    data-circuit-moves=""
                    className="grid gap-1 @max-[13rem]:hidden"
                    style={{
                      gridTemplateColumns: `repeat(${moveCount}, minmax(0, 1fr))`,
                    }}
                  >
                    {circuit.moves.map((move, index) => (
                      <ExerciseThumb
                        key={`${move.exerciseId}-${index}`}
                        exerciseId={move.exerciseId}
                        className="aspect-square size-auto w-full"
                      />
                    ))}
                  </m.span>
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
                    className="min-h-[44px] justify-between rounded-none px-4 py-2 text-xs font-medium text-muted-foreground hover:bg-muted/30"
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
                  <Collapse open={expanded} id={`circuit-moves-${circuit.id}`}>
                    <ol className="divide-y divide-border/30 border-t border-border/30 px-4 pb-1">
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

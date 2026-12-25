import { DURATION_BASE, DURATION_FAST, EASE_OUT } from "@/lib/motion";
import { AnimatePresence, m } from "framer-motion";
import { formatLoad, type LiftUnit } from "@/lib/liftLoad";
import { useLiftUnit } from "@/hooks/useLiftUnit";
import { RotateCcw, Trophy } from "lucide-react";
import ExerciseThumb from "@/components/program/ExerciseThumb";
import { Button } from "@/components/ui/Button";
import { cardClasses } from "@/components/ui/cardClasses";
import { useReducedMotion } from "@/hooks/useReducedMotion";
import { localDateString, parseLocalDate } from "@/lib/dateHelpers";
import type { ExercisePR, SetPR } from "@/lib/prTracking";
import { formatDayMonth } from "@/utils/formatters";
import { cn } from "@/lib/utils";

/** A set that just beat the lifter's best, as the workout screen shows it. */
export interface NewBest {
  /** The set that earned it, "exerciseIndex:setIndex", so undoing or
   *  correcting that set can take the moment away with its record. */
  setKey: string;
  exerciseId: string;
  exerciseName: string;
  result: SetPR;
}

/** When the beaten best was set: "today" for an earlier set of this
 *  session, else "11 Jun". Nothing for a date that does not parse. */
function whenSet(record: ExercisePR): string | null {
  if (record.date === localDateString()) return "today";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(record.date)) return null;
  const day = parseLocalDate(record.date);
  return Number.isNaN(day.getTime()) ? null : formatDayMonth(day);
}

function repsWord(reps: number): string {
  return reps === 1 ? "rep" : "reps";
}

/** What a screen reader hears: the figures in words, not "80 kg × 8". */
function spoken({ exerciseName, result }: NewBest, unit: LiftUnit): string {
  const previous = result.previousBest;
  const beat = previous
    ? ` Previous best ${formatLoad(previous.weight, unit)} for ${previous.reps} ${repsWord(previous.reps)}.`
    : "";
  return `New best on ${exerciseName}: ${formatLoad(result.weight, unit)} for ${result.reps} ${repsWord(result.reps)}.${beat}`;
}

/**
 * DS3's new-best moment: the set the lifter just finished beat their
 * best, so it is said on the spot, in gold, for a few seconds, rather
 * than waiting for the finish screen. It is the finish screen's New
 * bests row, the same picture, figure and trophy, arriving as it
 * happens.
 *
 * The card sits on the ordinary card surface and only its accents are
 * gold, because every text colour here has been measured on a card: a
 * gold wash under the muted line took it below 4.5:1 in light mode.
 *
 * The announcement is a separate status line that is always present,
 * because a live region that arrives with its text is not reliably
 * read. It is visually hidden, and absolutely positioned, so it takes
 * no room where the card is docked while it is empty.
 *
 * Under Reduce Motion the card appears and goes without moving.
 */
export default function NewBestMoment({
  moment,
  onUndo,
  onDismiss,
  compact = false,
  variant = "card",
  className,
}: {
  moment: NewBest | null;
  /** Undo for the set the card names, while its undo window is open.
   *  Docked over the bottom of the list, the card hides the list's own
   *  Undo, which is where a mistyped best would be taken back. */
  onUndo?: () => void;
  /** Tap-to-dismiss handler for the non-blocking header pill variant. */
  onDismiss?: () => void;
  /** Slim banner layout when stacked directly above the rest timer so the
   *  dock leaves set rows visible behind it. */
  compact?: boolean;
  /** `pill` renders a compact, non-blocking header notice inside the live
   *  workout bar so Weight/Reps steppers stay clear; full PR celebration
   *  cards wait for the Finish screen. */
  variant?: "card" | "pill";
  /** Placement for the card or pill. */
  className?: string;
}) {
  const reducedMotion = useReducedMotion();
  const liftUnit = useLiftUnit();
  const previous = moment?.result.previousBest ?? null;
  const when = previous ? whenSet(previous) : null;
  return (
    <>
      <p role="status" className="sr-only">
        {moment ? spoken(moment, liftUnit) : ""}
      </p>
      <AnimatePresence>
        {moment && variant === "pill" && (
          <m.button
            key={moment.setKey}
            type="button"
            data-motion-driven
            data-testid="new-best-moment"
            onClick={onDismiss}
            aria-label={`New best on ${moment.exerciseName}: ${formatLoad(moment.result.weight, liftUnit)} × ${moment.result.reps}. Tap to dismiss`}
            initial={reducedMotion ? false : { opacity: 0, y: -4 }}
            animate={{ opacity: 1, y: 0 }}
            exit={reducedMotion ? undefined : { opacity: 0, y: -4 }}
            whileTap={reducedMotion ? undefined : { scale: 0.98 }}
            transition={{ duration: DURATION_FAST, ease: EASE_OUT }}
            className={cn(
              // One line, as tall as the line of figures it stands in for;
              // its reach is 44px, under the buttons it runs beside.
              "relative inline-flex max-w-full items-center gap-1.5 rounded-full bg-achievement-bg px-3 py-1 text-sm font-semibold ring-1 ring-inset ring-achievement/35 after:absolute after:-inset-y-2 after:inset-x-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary",
              className
            )}
          >
            <Trophy
              className="size-4 shrink-0 text-achievement-strong"
              aria-hidden="true"
            />
            <span className="truncate text-achievement-strong">
              New best · {moment.exerciseName}
            </span>
            <span className="whitespace-nowrap font-mono tabular-nums text-foreground">
              {formatLoad(moment.result.weight, liftUnit)} ×{" "}
              {moment.result.reps}
            </span>
          </m.button>
        )}
        {moment && variant === "card" && (
          <m.div
            key={moment.setKey}
            data-testid="new-best-moment"
            // A fade, no scale: in the workout's dock the card is frosted,
            // and a blur is never animated (DS6, §14o); scaling it would
            // redraw the blur on every frame.
            initial={reducedMotion ? false : { opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={reducedMotion ? undefined : { opacity: 0 }}
            transition={{ duration: DURATION_BASE, ease: EASE_OUT }}
            className={cardClasses({
              ...(compact ? { size: "compact" } : {}),
              className: cn(
                "flex shrink-0 items-center ring-1 ring-achievement/40",
                compact ? "gap-2.5 px-3 py-2" : "gap-3",
                className
              ),
            })}
          >
            {compact ? (
              <>
                <Trophy
                  className="size-4 shrink-0 text-achievement-strong"
                  aria-hidden="true"
                />
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
                    <span className="inline-flex items-center rounded-full bg-achievement/15 px-1.5 py-0.5 text-xs font-semibold text-achievement-strong">
                      New best
                    </span>
                    <span className="truncate text-sm font-semibold text-foreground">
                      {moment.exerciseName}
                    </span>
                    <span className="whitespace-nowrap text-sm font-bold font-mono tabular-nums text-achievement-strong">
                      {formatLoad(moment.result.weight, liftUnit)} ×{" "}
                      {moment.result.reps}
                    </span>
                  </div>
                  {previous && (
                    <p className="mt-0.5 truncate text-xs text-muted-foreground">
                      Was{" "}
                      <span className="whitespace-nowrap font-mono tabular-nums">
                        {formatLoad(previous.weight, liftUnit)} ×{" "}
                        {previous.reps}
                      </span>
                      {when && (
                        <>
                          , <span className="whitespace-nowrap">{when}</span>
                        </>
                      )}
                    </p>
                  )}
                </div>
                {onUndo && (
                  <Button
                    variant="secondary"
                    aria-label="Undo this set"
                    onClick={onUndo}
                    className="shrink-0 px-3"
                    leftIcon={<RotateCcw className="size-3.5" />}
                  >
                    Undo
                  </Button>
                )}
              </>
            ) : (
              <>
                <ExerciseThumb exerciseId={moment.exerciseId} />
                <div className="min-w-0 flex-1">
                  <span className="inline-flex items-center rounded-full bg-achievement/15 px-2 py-0.5 text-xs font-semibold text-achievement-strong">
                    New best
                  </span>
                  <p className="mt-1 truncate text-sm font-semibold text-foreground">
                    {moment.exerciseName}
                  </p>
                  <p className="text-lg font-extrabold font-figure tabular-nums text-achievement-strong">
                    {formatLoad(moment.result.weight, liftUnit)} ×{" "}
                    {moment.result.reps}
                  </p>
                  {previous && (
                    <p className="text-xs text-muted-foreground">
                      {/* The finish screen's word for it, and short enough
                          to hold one line beside the Undo. */}
                      Was{" "}
                      <span className="whitespace-nowrap font-mono tabular-nums">
                        {formatLoad(previous.weight, liftUnit)} ×{" "}
                        {previous.reps}
                      </span>
                      {when && (
                        <>
                          , <span className="whitespace-nowrap">{when}</span>
                        </>
                      )}
                    </p>
                  )}
                </div>
                <div className="flex shrink-0 flex-col items-end justify-between gap-2 self-stretch">
                  <Trophy
                    className="size-5 text-achievement-strong"
                    aria-hidden="true"
                  />
                  {onUndo && (
                    <Button
                      variant="secondary"
                      aria-label="Undo this set"
                      onClick={onUndo}
                      leftIcon={<RotateCcw className="size-3.5" />}
                    >
                      Undo
                    </Button>
                  )}
                </div>
              </>
            )}
          </m.div>
        )}
      </AnimatePresence>
    </>
  );
}

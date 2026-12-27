import { useId, useState } from "react";
import { m } from "framer-motion";
import { useReducedMotion } from "@/hooks/useReducedMotion";
import { DURATION_BASE, EASE_OUT, EASE_OVERSHOOT } from "@/lib/motion";

/**
 * The tick at the end of a set row: an empty box that completes the set,
 * or the done set's green check, which opens the set to correct it.
 *
 * A set ticked while its row is on screen pops its box (0.72 to 1 with a
 * slight overshoot) and draws its check, short stroke first (Pol1). A
 * check that is already there when the row mounts (a resumed session, a
 * return to an earlier exercise) just shows: the parent keys this by
 * exercise and set, so a remount starts from the set's current state and
 * only a change seen while mounted counts as a tick. Under Reduce Motion
 * the check shows without moving.
 */
export default function SetCheck({
  completed,
  completeLabel,
  editLabel,
  best,
  guideAnchor,
  onComplete,
  onEdit,
}: {
  completed: boolean;
  /** "Mark set 2 complete": which set it ticks, for someone going from
   *  button to button or saying its name. */
  completeLabel: string;
  /** "Edit completed set 2": what the done set's button says. */
  editLabel: string;
  /** This set holds a best the session has kept. */
  best: boolean;
  guideAnchor?: string;
  onComplete: () => void;
  onEdit: () => void;
}) {
  const reduce = useReducedMotion();
  const bestId = useId();
  /* React's adjust-state-while-rendering pattern: a tick is the moment
     `completed` turns true under a mounted check, counted so each one
     remounts the mark and plays once. */
  const [wasCompleted, setWasCompleted] = useState(completed);
  const [ticks, setTicks] = useState(0);
  if (completed !== wasCompleted) {
    setWasCompleted(completed);
    if (completed) setTicks((n) => n + 1);
  }
  const fresh = ticks > 0 && !reduce;

  if (!completed) {
    return (
      <button
        type="button"
        aria-label={completeLabel}
        data-guide-anchor={guideAnchor}
        onClick={onComplete}
        className="group mx-auto flex size-[44px] items-center justify-center rounded-xl transition-transform focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary active:scale-[0.95]"
      >
        {/* Light draws the 3:1 boundary. Dark draws a filled square on the
            hairline, as the dark field does: a bright ring there was the
            loudest edge on the screen, and the set's number and fields
            beside it already say what the box is for. */}
        <span
          data-testid="set-check-empty"
          className="size-[32px] rounded-lg border-2 border-control-edge transition-colors group-hover:border-primary/60 dark:border dark:bg-muted"
        />
      </button>
    );
  }

  return (
    <button
      type="button"
      aria-label={editLabel}
      aria-describedby={best ? bestId : undefined}
      onClick={onEdit}
      className="mx-auto flex min-h-[44px] w-[44px] flex-col items-center justify-center gap-0.5 rounded-xl transition-transform focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary active:scale-[0.95]"
    >
      <m.span
        key={ticks}
        data-testid="set-check-mark"
        initial={fresh ? { scale: 0.72 } : false}
        animate={{ scale: 1 }}
        transition={{ duration: DURATION_BASE, ease: EASE_OVERSHOOT }}
        className="flex size-[32px] items-center justify-center rounded-lg bg-lifting-fill text-white"
      >
        {/* Lucide's Check, drawn from its short stroke: the same two
            lines a hand writes, in the order it writes them. */}
        <svg
          viewBox="0 0 24 24"
          className="size-4"
          fill="none"
          stroke="currentColor"
          strokeWidth={3}
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <m.path
            d="M4 12l5 5L20 6"
            initial={fresh ? { pathLength: 0 } : false}
            animate={{ pathLength: 1 }}
            transition={{
              duration: DURATION_BASE,
              ease: EASE_OUT,
              delay: 0.08,
            }}
          />
        </svg>
      </m.span>
      {best && (
        <span
          id={bestId}
          className="text-micro font-semibold leading-none text-achievement-strong"
        >
          Best
        </span>
      )}
    </button>
  );
}

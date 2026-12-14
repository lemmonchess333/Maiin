import type { ReactNode } from "react";
import { AnimatePresence, m } from "framer-motion";
import { useState } from "react";
import {
  DURATION_FAST,
  DURATION_INSTANT,
  EASE_OUT,
  SPRING_SNAP,
} from "@/lib/motion";
import { cn } from "@/lib/utils";
import { useReducedMotion } from "@/hooks/useReducedMotion";

/** How long a swap's opacity fade takes, in seconds: the calorie wheel and
 *  the macros switch together, so they share it. */
export const SWAP_FADE_SEC = DURATION_FAST;

interface SwapCustom {
  dir: 1 | -1;
  distance: number;
  delay: number;
  reduce: boolean;
}

const SWAP_VARIANTS = {
  enter: ({ dir, distance, reduce }: SwapCustom) =>
    reduce
      ? { opacity: 1, y: 0, scale: 1 }
      : { opacity: 0, y: dir * distance, scale: 0.94 },
  center: ({ delay, reduce }: SwapCustom) => ({
    opacity: 1,
    y: 0,
    scale: 1,
    transition: reduce
      ? { duration: 0, ease: EASE_OUT }
      : {
          y: { ...SPRING_SNAP, delay },
          scale: { ...SPRING_SNAP, delay },
          opacity: { duration: SWAP_FADE_SEC, ease: EASE_OUT, delay },
        },
  }),
  exit: ({ dir, distance, delay }: SwapCustom) => ({
    opacity: 0,
    y: -dir * Math.round(distance * 0.8),
    scale: 0.94,
    transition: {
      // Clear outgoing digits in 80 ms right at this slot's ripple beat so
      // they never ghost over incoming digits or leave a blank gap.
      opacity: { duration: DURATION_INSTANT, ease: EASE_OUT, delay },
      y: { duration: DURATION_FAST, ease: EASE_OUT, delay },
      scale: { duration: DURATION_FAST, ease: EASE_OUT, delay },
    },
  }),
};

/**
 * Words and a figure that snap into a new meaning in place when `swapKey`
 * changes (e.g., Food's Left ↔ Logged): the old reading clears swiftly in
 * `direction` while the new reading snaps crisply into the same grid cell
 * on `SPRING_SNAP`, with zero fake intermediate numbers.
 *
 * `children` is told whether a swap has happened since this mounted
 * (`swapped`), so a figure in it counts up on its first draw and, after a
 * swap, lands immediately at its true value; a real change (a food logged)
 * still counts.
 *
 * Under Reduce Motion the movement and fade are skipped: the new copy
 * appears at full strength immediately.
 */
export default function SwapFade({
  swapKey,
  as = "div",
  direction = 1,
  distance = 10,
  delay = 0,
  className,
  children,
}: {
  swapKey: string;
  /** "span" inside a line of text or a button's phrasing content. */
  as?: "div" | "span";
  /** 1 rolls upward (e.g. left → logged); -1 reverses downward (logged → left). */
  direction?: 1 | -1;
  /** Vertical travel in px for the dial slot snap. */
  distance?: number;
  /** Optional cascade delay in seconds for sibling elements. */
  delay?: number;
  className?: string;
  children: (swapped: boolean) => ReactNode;
}) {
  const reduce = useReducedMotion();
  const [seenKey, setSeenKey] = useState(swapKey);
  const [swapCount, setSwapCount] = useState(0);
  if (swapKey !== seenKey) {
    setSeenKey(swapKey);
    setSwapCount((n) => n + 1);
  }
  const swapped = swapCount > 0;

  const custom: SwapCustom = { dir: direction, distance, delay, reduce };
  const Cell = as === "span" ? m.span : m.div;
  const Grid = as;
  return (
    <Grid className={cn("grid", className)}>
      <AnimatePresence initial={false} custom={custom}>
        <Cell
          key={swapCount}
          data-swap-fade=""
          data-swap-dir={direction > 0 ? "up" : "down"}
          className="[grid-area:1/1] min-w-0"
          custom={custom}
          variants={SWAP_VARIANTS}
          initial={reduce ? false : "enter"}
          animate="center"
          exit={reduce ? undefined : "exit"}
        >
          {children(swapped)}
        </Cell>
      </AnimatePresence>
    </Grid>
  );
}

import {
  DURATION_BASE,
  DURATION_SLOW,
  EASE_OUT,
  EASE_OVERSHOOT,
  SPRING_SNAP,
} from "@/lib/motion";
import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { animate, m } from "framer-motion";
import { Check, ChevronDown, Plus, Trophy } from "lucide-react";
import {
  asSetType,
  setBadge,
  type SetType,
} from "@/features/program/setLabels";
import { haptic } from "@/lib/haptic";
import { useReducedMotion } from "@/hooks/useReducedMotion";
import { cn } from "@/lib/utils";

interface ChipSet {
  type: string;
  completed: boolean;
}

/**
 * The exercise's sets as a row of chips (owner, 5 December 2026), each
 * its weight and reps as it stands: done ones carry a tick (a trophy for
 * a new best), the one in hand is filled, the rest wait in grey. A warm-up
 * or a drop set says its letter first, as its badge did in the table.
 *
 * A done chip opens the set to correct it ("Edit completed set 1", the
 * name the table's tick had). A chip still to do is chosen with a tap, so
 * its figures come up in the steppers below, as tapping a row's field did.
 * Once two or more warm-ups are done they fold into one chip that opens
 * them again. The row scrolls sideways when it is wider than the screen,
 * keeping the set in hand in view; it ends with Add set.
 *
 * The caller keys it by exercise, so a chip that turns done while it is
 * on screen is a set just logged, and its check pops (Pol1); one already
 * done when the row mounts just shows.
 */
export default function SetChips<T extends ChipSet>({
  sets,
  current,
  names,
  labels,
  bests,
  warmupsFolded,
  onToggleWarmups,
  onSelect,
  onEdit,
  onAdd,
}: {
  sets: readonly T[];
  current: number;
  /** Each set's name: "Set 2", "Warm-up 1". */
  names: readonly string[];
  /** Each set's figures, compact: "35×8", "BW×12", "45 s". */
  labels: readonly string[];
  /** The indices of the sets that set a new best today. */
  bests: ReadonlySet<number>;
  /** The done warm-ups are folded into one chip; null when there is
   *  nothing to fold (fewer than two, or one still to do). */
  warmupsFolded: boolean | null;
  onToggleWarmups: () => void;
  onSelect: (index: number) => void;
  onEdit: (index: number) => void;
  onAdd: () => void;
}) {
  const rowRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLOListElement>(null);
  const pillRef = useRef<HTMLSpanElement | null>(null);
  const prevPillRef = useRef<{
    left: number;
    width: number;
    index: number;
  } | null>(null);
  const pillAnimRef = useRef<ReturnType<typeof animate> | null>(null);
  const bestId = useId();
  const reducedMotion = useReducedMotion();
  const glideActive = !reducedMotion;

  useEffect(() => {
    const chip = rowRef.current?.querySelector<HTMLElement>(
      `[data-chip="${current}"]`
    );
    chip?.scrollIntoView?.({ block: "nearest", inline: "nearest" });
  }, [current]);

  /* Measure the active pill against the shared <ol> and FLIP-glide it with
     SPRING_SNAP on GPU transforms (x + scaleX). Works under LazyMotion's
     domAnimation (shared layoutId requires domMax, so the pill previously
     snapped in production) and fires both on manual chip taps and on
     auto-advance after logging a set. */
  useLayoutEffect(() => {
    const pill = pillRef.current;
    const list = listRef.current;
    if (!glideActive || !pill || !list) {
      prevPillRef.current = null;
      return;
    }
    pillAnimRef.current?.stop();
    pill.style.transform = "";
    const pillRect = pill.getBoundingClientRect();
    const listRect = list.getBoundingClientRect();
    if (pillRect.width <= 0) {
      prevPillRef.current = null;
      return;
    }
    const nextLeft = pillRect.left - listRect.left;
    const nextWidth = pillRect.width;
    const prev = prevPillRef.current;
    prevPillRef.current = { left: nextLeft, width: nextWidth, index: current };
    if (!prev || prev.index === current) return;
    const dx = prev.left - nextLeft;
    const sx = prev.width / nextWidth;
    if (Math.abs(dx) <= 0.5 && Math.abs(sx - 1) <= 0.01) return;
    const anim = animate(pill, { x: [dx, 0], scaleX: [sx, 1] }, SPRING_SNAP);
    pillAnimRef.current = anim;
    return () => {
      anim.stop();
    };
  }, [current, glideActive, sets.length, warmupsFolded]);

  const warmups = sets.filter((set) => asSetType(set.type) === "warmup");
  return (
    <div
      ref={rowRef}
      data-no-page-swipe
      className="-mx-4 overflow-x-auto px-4 py-1 motion-safe:scroll-smooth"
      style={{ scrollbarWidth: "none" }}
    >
      <ol
        ref={listRef}
        aria-label="Sets"
        className="relative mx-auto flex w-max items-center gap-2"
      >
        {warmupsFolded !== null && (
          <li>
            <button
              type="button"
              aria-expanded={!warmupsFolded}
              aria-label={`${warmups.length} warm-ups done`}
              onClick={() => {
                haptic("select");
                onToggleWarmups();
              }}
              className={chipClass("done-warmup")}
            >
              <Check className="size-3.5" aria-hidden="true" />
              <span className="font-mono tabular-nums">
                {warmups.length}
              </span>{" "}
              warm-ups
              <ChevronDown
                className={cn(
                  "size-3.5 transition-transform duration-150",
                  !warmupsFolded && "rotate-180"
                )}
                aria-hidden="true"
              />
            </button>
          </li>
        )}
        {sets.map((set, i) => {
          const type = asSetType(set.type);
          if (warmupsFolded && type === "warmup") return null;
          const letter = type === "working" ? null : setBadge(sets, i);
          const best = set.completed && bests.has(i);
          const kind: ChipKind = set.completed
            ? best
              ? "best"
              : type === "warmup"
                ? "done-warmup"
                : "done"
            : i === current
              ? "current"
              : "waiting";
          const isCurrent = kind === "current";
          return (
            <li key={i} className={isCurrent ? "relative z-10" : "relative"}>
              <button
                type="button"
                data-chip={i}
                aria-current={
                  !set.completed && i === current ? "step" : undefined
                }
                aria-label={
                  set.completed
                    ? `Edit completed ${lowerFirst(names[i])}`
                    : `${names[i]}, ${labels[i]}`
                }
                aria-describedby={best ? bestId : undefined}
                onClick={() => {
                  haptic("select");
                  if (set.completed) onEdit(i);
                  else onSelect(i);
                }}
                className={chipClass(kind, glideActive)}
              >
                {isCurrent && glideActive && (
                  <span
                    ref={pillRef}
                    aria-hidden="true"
                    data-set-active-pill=""
                    className="pointer-events-none absolute inset-0 z-0 origin-left rounded-full bg-foreground"
                  />
                )}
                <span className="relative z-10 inline-flex items-center gap-1">
                  <DoneMark completed={set.completed} best={best} />
                  {letter && <LetterMark type={type} letter={letter} />}
                  <span className="font-mono tabular-nums">{labels[i]}</span>
                </span>
              </button>
            </li>
          );
        })}
        <li>
          <button
            type="button"
            aria-label="Add set"
            onClick={() => {
              haptic("select");
              onAdd();
            }}
            className={cn(chipClass("waiting"), "min-w-11 px-0")}
          >
            <Plus className="size-4" aria-hidden="true" />
          </button>
        </li>
      </ol>
      <span id={bestId} className="sr-only">
        Best
      </span>
    </div>
  );
}

/**
 * A done chip's check, or its trophy for a new best. A set logged while
 * its chip is on screen pops the mark (0.72 to 1 with a slight overshoot)
 * and draws the check, short stroke first (Pol1). A mark already there as
 * the chip mounts (a resumed session, a return to an earlier exercise)
 * just shows. Under Reduce Motion it shows without moving: `pathLength`
 * is not one of the values `MotionConfig` settles, so this asks for itself.
 */
function DoneMark({ completed, best }: { completed: boolean; best: boolean }) {
  const reduce = useReducedMotion();
  /* React's adjust-state-while-rendering pattern: a tick is the moment
     `completed` turns true under a mounted chip, counted so each one
     remounts the mark and plays once. */
  const [wasCompleted, setWasCompleted] = useState(completed);
  const [ticks, setTicks] = useState(0);
  if (completed !== wasCompleted) {
    setWasCompleted(completed);
    if (completed) setTicks((n) => n + 1);
  }
  if (!completed) return null;
  const fresh = ticks > 0 && !reduce;
  return (
    <m.span
      key={ticks}
      data-testid="set-check-mark"
      initial={fresh ? { scale: 0.72 } : false}
      animate={{ scale: 1 }}
      transition={{ duration: DURATION_SLOW, ease: EASE_OVERSHOOT }}
      className="flex"
    >
      {best ? (
        <Trophy className="size-3.5" aria-hidden="true" />
      ) : (
        /* Lucide's Check, drawn from its short stroke: the same two
           lines a hand writes, in the order it writes them. */
        <svg
          viewBox="0 0 24 24"
          className="size-3.5"
          fill="none"
          stroke="currentColor"
          strokeWidth={2}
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
              delay: 0.09,
            }}
          />
        </svg>
      )}
    </m.span>
  );
}

type ChipKind = "done" | "done-warmup" | "best" | "current" | "waiting";

function chipClass(kind: ChipKind, glideActive = false): string {
  return cn(
    "relative flex h-11 min-w-[3.25rem] shrink-0 items-center justify-center gap-1 whitespace-nowrap rounded-full px-3 text-small font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary active:scale-95",
    kind === "done" && "bg-lifting/12 text-lifting-strong",
    kind === "done-warmup" && "bg-muted text-muted-foreground",
    kind === "best" && "bg-achievement-bg text-achievement-strong",
    kind === "current" &&
      (glideActive
        ? "bg-muted text-background"
        : "bg-foreground text-background"),
    kind === "waiting" && "bg-muted text-muted-foreground"
  );
}

/** A warm-up's W, a drop set's D, a set to failure's F. */
function LetterMark({ type, letter }: { type: SetType; letter: string }) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        "text-micro font-bold",
        type === "warmup" ? "opacity-70" : "opacity-90"
      )}
    >
      {letter}
    </span>
  );
}

const lowerFirst = (text: string) =>
  text.charAt(0).toLowerCase() + text.slice(1);

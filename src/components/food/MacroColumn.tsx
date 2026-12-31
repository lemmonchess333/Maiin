import { DURATION_BASE, EASE_DRAWER, EASE_OUT } from "@/lib/motion";
import { useEffect, useRef } from "react";
import SectionLabel from "@/components/ui/SectionLabel";
import { MACRO_ICON } from "@/components/icons/macroIcons";
import { SkeletonText } from "@/components/LoadingSkeleton";
import {
  m,
  useMotionValue,
  animate,
  useReducedMotion as useFramerReducedMotion,
} from "framer-motion";
import { AnimatedNumber } from "@/components/ui/AnimatedNumber";
import InlineNumerals from "@/components/ui/InlineNumerals";
import SwapFade from "@/components/ui/SwapFade";
import { haptic } from "@/lib/haptic";
import {
  overshootFill,
  ringFill,
  VIEW_SWITCH_SEC,
} from "@/lib/calorieRingFill";
import { useRingMoveCause } from "@/hooks/useRingMoveCause";
import { cn } from "@/lib/utils";
import type { CalorieRingMode } from "./CalorieRing";

export type MacroColumnKey = "protein" | "carbs" | "fat";

/** Every macro's bar is the one food orange, the calorie wheel's: words and
 *  marks tell the three apart (DESIGN_GUIDE section 2). */
const FILL = "hsl(var(--nutrition))";

interface MacroColumnProps {
  macroKey: MacroColumnKey;
  /** Optional 0-based column index for the left-to-right mode-flip ripple. */
  swapIndex?: number;
  consumed: number;
  target: number;
  /** The macro's name, as said: "Protein". */
  label: string;
  /** Display mode — "left" shows remaining, "eaten" shows what's logged */
  mode: CalorieRingMode;
  /** Forward-compat tap hook (no-op for phase 1) */
  onTap?: () => void;
  /** Number count duration in seconds */
  numberDurationSec?: number;
  /** Progress bar animation duration in seconds */
  barDurationSec?: number;
  /** Fill the bar and count the number up from zero when it mounts
   *  (the default). False mounts it at its figures. */
  drawIn?: boolean;
  /**
   * "row" is the Food page's macro (Food11 call 4): no box, read from
   * the left as a line of text is. The icon and the name, then the
   * figure with its word beside it, then a thin bar. Three of them make
   * one row under the calorie wheel.
   *
   * "compact" is the row a size down, for Home's food card, beside the
   * calorie ring (§14bd): the same line, so the two pages' macros read
   * alike. It was centred, with "left" on a line of its own.
   *
   * "tile" is the centred form on a card.
   */
  size?: "tile" | "compact" | "row";
  /** When the calorie wheel beside/above already states "kcal logged",
   *  show each macro's daily target ("of 160g") in logged mode instead of
   *  repeating "logged" three more times. Falls back to "logged" when
   *  there is no target (infeasible split). */
  showTargetWhenLogged?: boolean;
}

type MacroSize = NonNullable<MacroColumnProps["size"]>;

/* The tile's lines, shared with its placeholder (`MacroColumnPlaceholder`)
   so the two cannot drift: a placeholder a few pixels shorter than the
   tile moved everything under Home's food card when the meals landed. */
const figureClass = (size: MacroSize) =>
  cn(
    "font-extrabold font-figure tabular-nums leading-none tracking-tight text-foreground whitespace-nowrap",
    size === "tile"
      ? "text-2xl mt-2"
      : size === "row"
        ? "text-xl"
        : "text-xl max-[389px]:text-base"
  );
const unitClass = (size: MacroSize) =>
  cn(
    "font-sans font-medium tracking-normal text-muted-foreground",
    size === "tile" ? "text-base" : size === "compact" ? "text-xs" : "text-sm"
  );
const WORD_CLASS = "text-xs text-muted-foreground mt-0.5 lowercase";
/** How far left a full-width fill sits to show `share` (0 to 1) of it. */
const slid = (share: number) => `${(share - 1) * 100}%`;
const barClass = (size: MacroSize) =>
  cn(
    "relative w-full rounded-full overflow-hidden",
    /* The row's bar sits at the column's foot, so the three stay in line
       when one figure is long enough to put its word on a second line. */
    size === "tile" ? "h-1.5 mt-2.5" : "h-1 mt-auto"
  );
const iconClass = (size: MacroSize) =>
  size === "row" ? "size-4" : size === "compact" ? "size-[14px]" : "size-6";
/** Under 390 px Home's three lines have no room for a mark beside the name:
 *  with three-figure grams left it cut "Protein" to "Prot…". */
const iconRoomClass = (size: MacroSize) =>
  size === "compact" && "max-[389px]:hidden";
/** The line's name, over its figure. */
const nameClass = (size: MacroSize) =>
  cn(
    "flex min-w-0 items-center font-semibold text-foreground",
    size === "compact" ? "gap-1 text-xs" : "gap-1.5 text-sm"
  );
/** The figure and its word. On one line in Food's row, where both views of
 *  the switch fit; one under the other on Home, whose columns are about
 *  70 px. Side by side there, "125g left" held its line and "125g of 140g"
 *  did not, so each tap on the wheel lifted some of the three columns and
 *  let them drop again (owner's recording, 31 December 2026). */
const lineClass = (size: MacroSize) =>
  size === "compact"
    ? "flex flex-col items-start gap-y-0.5"
    : "flex flex-wrap items-baseline gap-x-1";
const lineWordClass = (size: MacroSize) =>
  cn(
    "text-muted-foreground lowercase whitespace-nowrap",
    size === "compact" ? "text-xs" : "text-sm"
  );

/**
 * A tile's place while the day's meals are read: the tile's own lines in
 * its own type, with nothing said in them. Not for the row form.
 */
export function MacroColumnPlaceholder({
  label,
  size = "tile",
}: {
  label: string;
  size?: Exclude<MacroSize, "row">;
}) {
  const grey = "ds-skeleton bg-muted dark:bg-muted/60";
  if (size === "compact")
    return (
      <div
        role="group"
        aria-label={`${label} loading`}
        className="flex w-full min-w-0 flex-1 flex-col"
      >
        <div aria-hidden="true" className="contents">
          <span className={nameClass(size)}>
            <span
              className={cn(
                grey,
                "shrink-0 rounded",
                iconClass(size),
                iconRoomClass(size)
              )}
            />
            <SkeletonText>{label}</SkeletonText>
          </span>
          <span className={cn(lineClass(size), "mt-0.5 pb-1.5")}>
            <span className={figureClass(size)}>
              <SkeletonText>00</SkeletonText>
              <span className={cn(unitClass(size), "invisible")}>g</span>
            </span>
            <span className={lineWordClass(size)}>
              <SkeletonText>left</SkeletonText>
            </span>
          </span>
          <div className={cn(barClass(size), grey)} />
        </div>
      </div>
    );
  return (
    <div
      role="group"
      aria-label={`${label} loading`}
      className="flex min-w-0 flex-1 flex-col items-center text-center"
    >
      <div aria-hidden="true" className="contents">
        <span className={cn(grey, "rounded-md", iconClass(size))} />
        <div className="flex flex-col items-center">
          <p className={figureClass(size)}>
            <SkeletonText>00</SkeletonText>
            <span className={cn(unitClass(size), "invisible")}>g</span>
          </p>
          <p className={WORD_CLASS}>
            <SkeletonText>left</SkeletonText>
          </p>
        </div>
        <div className={cn(barClass(size), grey)} />
        <SectionLabel className="mt-2">
          <SkeletonText>{label}</SkeletonText>
        </SectionLabel>
      </div>
    </div>
  );
}

export default function MacroColumn({
  macroKey,
  swapIndex,
  consumed,
  target,
  label,
  mode,
  onTap = () => {},
  numberDurationSec = 0.6,
  barDurationSec = 0.6,
  drawIn = true,
  size = "tile",
  showTargetWhenLogged = false,
}: MacroColumnProps) {
  /* Read from the left, the figure and its word on one line. */
  const row = size !== "tile";
  const Icon = MACRO_ICON[macroKey];
  const framerReduce = useFramerReducedMotion();
  const reduce = framerReduce === true;
  const settled = reduce || !drawIn;

  const hasTarget = target > 0;
  const remaining = Math.max(0, target - consumed);
  const isOver = consumed > target && hasTarget;
  const isLeftMode = mode === "left";
  const swapDirection: 1 | -1 = mode === "eaten" ? 1 : -1;
  const swapDelay = swapIndex !== undefined ? (swapIndex + 1) * 0.022 : 0;

  /* The bar follows the left and logged switch as the calorie wheel's
     arc does (`ringFill` has the reasons and the one rule the wheel,
     these bars and the Details sheet share): what is logged in the
     logged view, what is left in the left view. */
  const barFillPct = ringFill(consumed, target, mode);

  // Overshoot — only when consumed exceeds target, in both views. Capped
  // at one full extra lap; going 3× over wouldn't read any differently
  // than 2×. Layered on top of the base bar in a darker shade of the
  // macro colour, mirroring the calorie ring's overshoot arc.
  const overshootPct = overshootFill(consumed, target);

  /* A tap on the switch moves the bar to the other view's fill at once
     and briskly, with the wheel; food moves it on the page's timing
     (`useRingMoveCause`). */
  const barTransitionSec =
    useRingMoveCause(mode, consumed, target) === "switch"
      ? VIEW_SWITCH_SEC
      : barDurationSec;

  // LEFT mode:
  //   under target → remaining   (e.g. "151g left")
  //   over target  → overshoot   (e.g. "5g over")
  // LOGGED mode (the stored mode key is "eaten"):
  //   either       → consumed    (e.g. "14g logged" or "14g of 160g")
  const displayValue =
    isLeftMode && hasTarget
      ? isOver
        ? consumed - target
        : remaining
      : consumed;

  // LEFT mode:
  //   under target → "left"   (e.g. "151g left")
  //   over target  → "over"   (e.g. "5g over")
  // LOGGED mode (the stored mode key is "eaten"):
  //   showTargetWhenLogged && hasTarget → "of 160g" (the calorie wheel
  //     already states "kcal logged", so showing each macro's daily target
  //     avoids repeating "logged" four times while surfacing the daily goal)
  //   otherwise                         → "logged" (e.g. "14g logged")
  const displayLabel =
    isLeftMode && hasTarget
      ? isOver
        ? "over"
        : "left"
      : showTargetWhenLogged && hasTarget
        ? `of ${Math.round(target).toLocaleString()}g`
        : "logged";

  /* The tile's words as drawn, for the start of its name: the figure as
     `AnimatedNumber` settles on it, with its "g". */
  const figureWords = `${Math.round(displayValue).toLocaleString()}g`;
  const shownWords = row
    ? `${label} ${figureWords} ${displayLabel}`
    : `${figureWords} ${displayLabel} ${label}`;

  // Food7 (audit #34 — calm the loudest screen): the macro hue lives ONLY
  // on the progress bar (the icon went grey on 28 November 2026, see the
  // icon below); the big number renders neutral
  // (text-foreground), mirroring the calorie ring's unified-colour story
  // (the ring stays one colour, only the centre label changes). This is
  // the single biggest cut to the Food page's hue count — three saturated
  // 2xl numbers → three calm neutral numbers with small colour accents.
  //
  // The bar keeps the macro's own colour regardless of over/under target.
  // Previously the number AND bar ramped amber → deep red when over, which
  // made the hero read as a failure state even though "over carbs by 10g"
  // isn't a failure. Over-target is communicated by the "over" label + the
  // tertiary "X / Yg" row + the overshoot overlay. No red, no amber.
  // Pulse-once-on-cross: compare current consumed against previous, fire a
  // one-shot opacity pulse via an imperative animate() call on a MotionValue.
  // No setState → avoids react-hooks/set-state-in-effect lint rule.
  //
  // Guard against target shifts: we compare prev INTAKE against the PREVIOUS
  // target (not the current one). If the target moves because the effective
  // day type changed (e.g. lift → both), we do NOT fire a pulse — that's a
  // target shift, not an intake crossing. Only user-driven intake that
  // crosses the previous target threshold fires the pulse.
  const prevConsumedRef = useRef<number>(consumed);
  const prevTargetRef = useRef<number>(target);
  const prevModeRef = useRef<CalorieRingMode>(mode);
  const firstMountRef = useRef(true);
  const pulseOpacity = useMotionValue(1);
  // Food-delight #3: the macro glyph gets its own life. A small scale-pop
  // on every logged increase makes each log feel responsive; a bigger pop
  // when the goal is crossed rewards the moment; and a soft macro-colour
  // halo (goalReached, below) leaves a lasting "you hit this" mark.
  const iconScale = useMotionValue(1);
  const goalReached = hasTarget && consumed >= target;

  // Crisp mechanical icon detent synced to the Left ↔ Logged cascade.
  useEffect(() => {
    if (prevModeRef.current === mode) return;
    prevModeRef.current = mode;
    if (reduce) return;
    const ctrl = animate(iconScale, [1, 0.86, 1.08, 1], {
      duration: DURATION_BASE,
      ease: EASE_OUT,
      delay: swapDelay,
    });
    return () => ctrl.stop();
  }, [mode, reduce, iconScale, swapDelay]);

  useEffect(() => {
    if (firstMountRef.current) {
      firstMountRef.current = false;
      prevConsumedRef.current = consumed;
      prevTargetRef.current = target;
      return;
    }

    const prevConsumed = prevConsumedRef.current;
    const prevTarget = prevTargetRef.current;
    prevConsumedRef.current = consumed;
    prevTargetRef.current = target;

    if (reduce) return;

    const intakeIncreased = consumed > prevConsumed;
    const crossedPrevTarget =
      prevConsumed <= prevTarget && consumed > prevTarget;
    const justCrossed = intakeIncreased && crossedPrevTarget;

    const controls: { stop: () => void }[] = [];
    if (justCrossed) {
      // Goal landed — a fuller glyph pop + the bar's opacity pulse + a
      // light haptic so hitting a macro is a small felt win, not just a
      // late all-macros-done celebration (Food-delight #2).
      haptic("light");
      controls.push(
        animate(pulseOpacity, [1, 0.6, 1], { duration: 0.4, ease: EASE_OUT })
      );
      controls.push(
        animate(iconScale, [1, 1.35, 1], { duration: 0.5, ease: EASE_OUT })
      );
    } else if (intakeIncreased) {
      // Ordinary log — a light, satisfying tick.
      controls.push(
        animate(iconScale, [1, 1.15, 1], { duration: 0.35, ease: EASE_OUT })
      );
    }
    if (controls.length) return () => controls.forEach((c) => c.stop());
  }, [consumed, target, reduce, pulseOpacity, iconScale]);

  /* Icon — a bare glyph in every state. No disc behind it.
      Deliberate, and it has been wrong in both directions:

      It USED to render a macro-tinted disc only once the goal was
      met. On a real screen with protein and fat met and carbs short,
      two icons had a circle and the wheat had none, and that was
      reported as the wheat icon being broken. Nothing on the tile
      said the circle meant anything, so "one of these is drawn
      differently" was the only reading available.

      The first fix rendered the disc ALWAYS and moved the signal to
      intensity, which removed the misreading. The operator's call on
      seeing it was that the tiles are cleaner with no disc at all —
      and that answers the same problem more completely: with no disc
      in any state, all three tiles are identical whatever the
      numbers do, so there is nothing left to misread.

      Nothing is lost by dropping it, because the halo was never the
      only goal signal: the progress bar fills and overshoots, the
      tertiary "X / Yg" line shows the ratio, LEFT mode's label flips
      to "over", and the sr-only announcement below still tells
      screen readers. Only the decorative mark is gone.

      Keep the scale pop — that is per-log feedback, not a state.

      Icons beside macro labels stay calm neutral grey (DESIGN_GUIDE §2);
      the Nutrition colour lives strictly on the progress bar below. */
  const icon = (
    <m.span
      className={cn(
        "relative inline-flex shrink-0 items-center justify-center",
        iconRoomClass(size)
      )}
      style={{ scale: iconScale }}
    >
      <Icon
        filled
        className={cn("relative text-muted-foreground", iconClass(size))}
      />
    </m.span>
  );

  /* Big number — Food7: neutral foreground (not the macro hue). The
      macro identity is carried by the name and the progress bar; a neutral
      number is the calorie ring's unified-colour story applied to the
      tiles. text-foreground is theme-aware (dark on light, light on
      dark) so there's no AA concern. */
  /* The unit is SECONDARY to the figure. It rendered at text-2xl —
     identical to the number — so "128g" read as one four-character
     token rather than a value with a unit, and the tile lost its
     numeric hierarchy at exactly the widths where it matters. The
     number keeps text-2xl: it is glanceable data, and shrinking it
     to fix a problem caused by its neighbour is the wrong lever.
     whitespace-nowrap keeps a three-digit value and its unit on one
     line now that the column can be narrower.
     The "g" is a word, so it takes the text face at the weight of the
     tile's other words, about two thirds of the figure's size, as the
     weight tile's "kg" does. A 12px bold "g" under a 20px figure read
     as a subscript. It stays unspaced: grams on the food surface are
     "128g". */
  const FigureTag = row ? "span" : "p";
  /* `swapped`: the left and logged switch has been used since this
     mounted, so the figure starts at its value rather than counting up
     from zero (`SwapFade`). */
  const figure = (swapped: boolean) => (
    <FigureTag className={figureClass(size)}>
      <AnimatedNumber
        value={displayValue}
        duration={numberDurationSec}
        ease={EASE_DRAWER}
        fromZero={drawIn && !swapped}
      />
      <span data-macro-unit="" className={unitClass(size)}>
        g
      </span>
    </FigureTag>
  );

  /* Progress bar */
  /* Track — inset shadow reads as a recessed channel cut into the
      white card surface, with the coloured fill sitting inside the
      groove. Shadow is deliberately subtle (0.06 opacity). An EMPTY
      bar fades the whole track to reduce visual noise without
      causing a layout jump on first log.

      An empty bar is nothing drawn on it: nothing logged in the logged
      view, the target reached in the left one. Only the tile's solid
      track fades, and not under an overshoot it still carries. The row
      and the compact tile sit beside the calorie wheel on its grey
      groove, and a faded groove would be 8% grey under a wheel track at
      20%: the same "not yet" drawn two ways. */
  const bar = (
    <div
      data-macro-bar=""
      className={cn(barClass(size), "transition-opacity duration-300")}
      style={{
        /* A line's track is the calorie wheel's grey groove beside it
           (CalorieRing's COLOR_TRACK): one grey for "not yet". It is 4px
           of line, not a channel cut into a card, so it has no inner
           shadow. */
        background: row
          ? "hsl(var(--muted-foreground) / 0.2)"
          : "hsl(var(--muted))",
        boxShadow: row ? undefined : "inset 0 1px 2px rgb(0 0 0 / 0.06)",
        opacity: barFillPct === 0 && overshootPct === 0 && !row ? 0.4 : 1,
      }}
    >
      {/* Each layer is the track's full width, slid in from the left
          by a transform: framer runs that off the main thread, where a
          width redrew the tile every frame while Food's wheel was
          drawing in beside it. */}
      <m.div
        className={cn(
          "h-full w-full rounded-full",
          // A 4px line has no room for a highlight; the wheel and the
          // week bars beside it carry none.
          !row && "progress-fill-sheen"
        )}
        style={{ background: FILL, opacity: pulseOpacity }}
        initial={{ x: settled ? slid(barFillPct) : "-100%" }}
        animate={{ x: slid(barFillPct) }}
        transition={{
          x: { duration: reduce ? 0 : barTransitionSec, ease: EASE_DRAWER },
        }}
      />
      {/* Overshoot overlay — darker shade layered from the left,
          width = overshoot %. Mirrors CalorieRing.tsx's overshoot
          arc. Slight delay so it reads as "filled, then leaked over"
          rather than racing the base bar. */}
      {isOver && (
        <m.div
          className={cn(
            "absolute inset-0 rounded-full",
            !row && "progress-fill-sheen"
          )}
          style={{
            background: FILL,
            filter: "brightness(0.65) saturate(1.2)",
            opacity: pulseOpacity,
          }}
          initial={{ x: settled ? slid(overshootPct) : "-100%" }}
          animate={{ x: slid(overshootPct) }}
          transition={{
            x: {
              duration: reduce ? 0 : barDurationSec,
              ease: EASE_DRAWER,
              delay: reduce ? 0 : 0.15,
            },
          }}
        />
      )}
    </div>
  );

  return (
    <button
      type="button"
      data-macro={macroKey}
      onClick={onTap}
      /* Starts with the tile's words in the order they are drawn
         ("Protein 78g left", or "78g left Protein" on the tile): Voice
         Control is spoken to with the words on the screen, so every one
         of them is in the name, first (WCAG 2.5.3, Label in Name). The
         figure is the one `AnimatedNumber` settles on. Then what a
         screen-reader user cannot see: the goal-reached state, the grams
         against the target, and what a tap does, named as the mode it
         switches to, since the tap flips a mode shared with the calorie
         ring and "toggle" would be too vague to predict.

         The goal-reached state is IN the label rather than left to the
         sr-only span below, because an `aria-label` REPLACES the
         content-derived name outright, and
         `surfaces.screens.capture.spec.ts` asserts it in the name as the
         state-independent proof of the halo. */
      aria-label={
        `${shownWords}. ` +
        (goalReached ? `${label} goal reached. ` : "") +
        `${Math.round(consumed)}g logged${hasTarget ? ` of ${Math.round(target)}g` : "; no target"}. ` +
        `Show ${label.toLowerCase()} ${isLeftMode ? "logged" : "remaining"}`
      }
      className={cn(
        "min-w-0 flex-1 flex flex-col bg-transparent border-0 p-0 active:scale-[0.95] focus:outline-none focus-visible:ring-2 focus-visible:ring-primary rounded-lg",
        row
          ? "w-full min-h-[44px] items-stretch justify-start text-left"
          : "items-center text-center"
      )}
    >
      {/* Kept ALONGSIDE the aria-label above, not replaced by it. Two
          existing unit tests assert this sr-only TEXT, while
          surfaces.screens.capture.spec.ts asserts the accessible NAME —
          and an aria-label satisfies only the second. That split is
          exactly how the regression hid: text-based tests stayed green
          while the name lost the state. Both now carry it. */}
      {goalReached && <span className="sr-only">{label} goal reached</span>}
      {row ? (
        <>
          {/* The name leads, as a line of text does, with the macro's
              colour on its icon alone (Food7). 14px, the size of the
              page's other names; the tile's 12px caption under a bar was
              the smallest text on the screen's first third. */}
          <span className={nameClass(size)}>
            {icon}
            <span className="min-w-0 truncate">{label}</span>
          </span>
          {/* The spaces between the words are in the text, so it reads as
              words, as the name does ("Protein 15g left"), not run
              together; a flex box draws nothing for them. */}{" "}
          {/* The figure and its word ("15g left"), laid out by `lineClass`:
              on one line the word goes under the figure when the column is
              too narrow for both, at larger text. The left and logged
              switch snaps them directionally in step with the wheel, never
              counting from one meaning to the other (`SwapFade`). */}
          <SwapFade
            as="span"
            swapKey={mode}
            direction={swapDirection}
            distance={7}
            delay={swapDelay}
            className="mt-0.5 pb-1.5"
          >
            {(swapped) => (
              <span className={lineClass(size)}>
                {figure(swapped)}{" "}
                <span className={lineWordClass(size)}>
                  <InlineNumerals>{displayLabel}</InlineNumerals>
                </span>
              </span>
            )}
          </SwapFade>
          {bar}
        </>
      ) : (
        <>
          {icon}{" "}
          {/* The figure and its word snap together directionally on the
              left and logged switch, in step with the wheel (`SwapFade`). */}
          <SwapFade
            swapKey={mode}
            direction={swapDirection}
            distance={7}
            delay={swapDelay}
            className="justify-items-center"
          >
            {(swapped) => (
              <div className="flex flex-col items-center">
                {figure(swapped)}
                {/* Spaces in the text, as the row has, so the tile reads
                    as words ("78g left Protein"). */}{" "}
                {/* Mode-aware label sits below the big number.
                    Always-rendered rather than conditionally suppressed
                    so the line height stays stable across mode toggles. */}
                <p className={cn(WORD_CLASS, "whitespace-nowrap")}>
                  <InlineNumerals>{displayLabel}</InlineNumerals>
                </p>
              </div>
            )}
          </SwapFade>{" "}
          {bar}
          {/* The tile's name is a caption, in the grey of the lines above. */}
          <SectionLabel className="mt-2">{label}</SectionLabel>
        </>
      )}
    </button>
  );
}

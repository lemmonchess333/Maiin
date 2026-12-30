import { useState } from "react";
import { ChevronsUpDown } from "lucide-react";
import { cn } from "@/lib/utils";
import { m } from "framer-motion";
import { EASE_DRAWER } from "@/lib/motion";
import { useReducedMotion } from "@/hooks/useReducedMotion";
import { useRingMoveCause } from "@/hooks/useRingMoveCause";
import { AnimatedNumber } from "@/components/ui/AnimatedNumber";
import SwapFade from "@/components/ui/SwapFade";
import { CALORIE_UNIT, formatCalories } from "@/utils/formatNutrition";
import { getCalorieRingDisplay } from "@/lib/calorieRingDisplay";
import {
  overshootFill,
  ringFill,
  VIEW_SWITCH_SEC,
  COMPACT_WHEEL_WIDTH,
  WHEEL_SIZE,
  WHEEL_START_DEG,
  WHEEL_STROKE,
  WHEEL_SWEEP_FRACTION,
  type CalorieRingMode,
} from "@/lib/calorieRingFill";
import { dataColour, THEME } from "@/lib/theme";

export type { CalorieRingMode };

interface CalorieRingProps {
  consumed: number;
  target: number;
  mode: CalorieRingMode;
  onToggleMode: () => void;
  /** "On pace" / "150 ahead" / "150 behind" / null to suppress */
  trajectoryLabel: string | null;
  /** How long the arc takes to redraw and the number to count, in ms.
   *  Default 1500. */
  ringDurationMs?: number;
  /** How long the arc waits before it redraws, in ms. Default 100. */
  ringDelayMs?: number;
  /** Draw the ring and count the number up from zero when it mounts
   *  (the default). False mounts it already drawn, at its figures —
   *  Food's hero after a day switch, which is a browse, not a log. */
  drawIn?: boolean;
  /**
   * "hero" is the Food page's 270° Precision Chrono gauge (264px, on the
   * page and not in a card, the screen's one hero). Its label carries the
   * target ("kcal left of 2,200") and a small mark that says the gauge
   * can be tapped, with 25 precision inner dial ticks.
   *
   * "compact" is the same 270° gauge at the size Home's food card draws
   * it (112px, 5 quarter ticks): one gauge, so both screens show the same
   * object.
   */
  size?: "hero" | "compact";
}

/* Drawn on a 160 box. Nothing may paint past r + stroke / 2 = SIZE / 2:
   the box clips it flat on all four sides (regression-pinned). */
const SIZE = WHEEL_SIZE;
const STROKE = WHEEL_STROKE;
const RADIUS = SIZE / 2 - STROKE / 2;
const CENTER = SIZE / 2;
const CIRCUMFERENCE = 2 * Math.PI * RADIUS;
const ARC_LENGTH = CIRCUMFERENCE * WHEEL_SWEEP_FRACTION;
const SWEEP_DEG = 360 * WHEEL_SWEEP_FRACTION;
/* Trailing gap exceeds the full circle so a single rounded dash covers
   [0, ARC_LENGTH] with zero wrap-around cap artifact at 0% logged. */
const DASH_ARRAY = `${ARC_LENGTH} ${CIRCUMFERENCE + 2}`;

/* Origin cap centre at 7:30 (135° SVG), where the 0-kcal orange pip sits. */
const START_RAD = (WHEEL_START_DEG * Math.PI) / 180;
const ORIGIN_X = CENTER + RADIUS * Math.cos(START_RAD);
const ORIGIN_Y = CENTER + RADIUS * Math.sin(START_RAD);

interface ChronoTick {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  major: boolean;
  terminal: boolean;
}

function buildDialTicks(steps: number, majorEvery: number): ChronoTick[] {
  const outer = RADIUS - STROKE / 2 - 4;
  return Array.from({ length: steps + 1 }, (_, i) => {
    const rad = ((WHEEL_START_DEG + (SWEEP_DEG * i) / steps) * Math.PI) / 180;
    const major = i % majorEvery === 0;
    const terminal = i === 0 || i === steps;
    const len = major ? 4.8 : 2.3;
    const cos = Math.cos(rad);
    const sin = Math.sin(rad);
    return {
      x1: CENTER + outer * cos,
      y1: CENTER + outer * sin,
      x2: CENTER + (outer - len) * cos,
      y2: CENTER + (outer - len) * sin,
      major,
      terminal,
    };
  });
}

const HERO_TICKS = buildDialTicks(24, 6);
const COMPACT_TICKS = buildDialTicks(4, 1);

/* The quiet ring (owner call; DS3's STATUS lines). One colour does one
   job: the arc is the food orange and nothing else on the ring is. The
   number is the text colour, as the macro tiles' numbers are; the track
   is a plain grey groove; and the label under the number is plain grey
   text, not a tag.

   Over target does NOT escalate to amber or red: the overshoot lap is a
   deeper orange, so going over reads as a second lap, not a failure, and
   the label says "over". */
const COLOR_RING = dataColour("nutrition"); // food orange, each theme's own
const COLOR_RING_DEEP = THEME.calorieRing.deep; // overshoot lap
/* A token rather than an orange tint: grey reads as "not yet" on the
   plain card, on Food's wash, and in both themes, where the tint went
   muddy brown on the dark card. */
const COLOR_TRACK = "hsl(var(--muted-foreground) / 0.2)";
const COLOR_TICK_MAJOR = "hsl(var(--muted-foreground) / 0.42)";
const COLOR_TICK_MINOR = "hsl(var(--muted-foreground) / 0.18)";

/* The second lap is the same hue as the first, a step deeper, so where
   its head lies on the first lap the two can run together. A sliver of
   the surface's own colour just ahead of the head keeps them apart. */
const LAP_GAP = 2.5;

export default function CalorieRing({
  consumed,
  target,
  mode,
  onToggleMode,
  trajectoryLabel,
  ringDurationMs = 1500,
  ringDelayMs = 100,
  drawIn = true,
  size = "hero",
}: CalorieRingProps) {
  const compact = size === "compact";
  const hero = size === "hero";
  /* What the wheel stands on: the page for Food's, a card for Home's.
     The sliver ahead of the second lap's head is this colour. */
  const surface = hero ? "hsl(var(--background))" : "hsl(var(--card))";
  const reduce = useReducedMotion();
  const settled = reduce || !drawIn;

  /* Count user mode flips after mount so each toggle triggers a crisp
     one-shot wheel detent (`ds-wheel-snap-a/b`) and directional inner
     tick kick (`ds-dial-kick-up/down`) without remounting the SVG. */
  const [seenMode, setSeenMode] = useState(mode);
  const [flipCount, setFlipCount] = useState(0);
  if (mode !== seenMode) {
    setSeenMode(mode);
    setFlipCount((n) => n + 1);
  }
  const wheelSnapClass =
    flipCount > 0 && !reduce
      ? flipCount % 2 === 1
        ? "ds-wheel-snap-a"
        : "ds-wheel-snap-b"
      : "";
  const dialKickClass =
    flipCount > 0 && !reduce
      ? mode === "eaten"
        ? "ds-dial-kick-up"
        : "ds-dial-kick-down"
      : "";

  const hasTarget = target > 0;
  const remaining = hasTarget ? target - consumed : 0;

  const isLeftMode = mode === "left";

  /* Centre value + label derivation lives in a pure helper so the
     label/value pairing is unit-testable without mounting the
     component: left mode reads "over" past the target (with the
     magnitude as the centre number) or "left" otherwise, and the other
     mode always reads "logged". */
  const { displayValue, labelMode, isOver } = getCalorieRingDisplay({
    consumed,
    target,
    isLeftMode,
  });

  /* The first lap always fills left-to-right along the 270° horseshoe as
     food is logged (`ringFill`), in both views, while the centre figure
     and label follow the left/logged switch. */
  const fillRatio = ringFill(consumed, target, mode);
  const strokeDashoffset = ARC_LENGTH * (1 - fillRatio);
  const headDotOffset = -(ARC_LENGTH * fillRatio);

  // Overshoot lap, in both modes, capped at one extra lap along the 270° arc.
  const overshootRatio = overshootFill(consumed, target);
  const overlapOffset = ARC_LENGTH * (1 - overshootRatio);
  /* Where the sliver's dot sits: the lap's length along the arc, plus the gap. */
  const lapGapOffset = -(ARC_LENGTH * overshootRatio + LAP_GAP);

  const ringDurationSec = ringDurationMs / 1000;
  const ringDelaySec = ringDelayMs / 1000;

  /* A tap on the switch moves the arc to the other view's fill at once
     and briskly; food moves it on the page's timing (`useRingMoveCause`). */
  const arcTransition =
    useRingMoveCause(mode, consumed, target) === "switch"
      ? {
          duration: reduce ? 0 : VIEW_SWITCH_SEC,
          ease: EASE_DRAWER,
          delay: 0,
        }
      : {
          duration: reduce ? 0 : ringDurationSec,
          ease: EASE_DRAWER,
          delay: reduce ? 0 : ringDelaySec,
        };
  const lapTransition = {
    duration: reduce ? 0 : ringDurationSec,
    ease: EASE_DRAWER,
    delay: reduce ? 0 : ringDelaySec + 0.15,
  };

  /* The words in the ring, as drawn: the figure `AnimatedNumber` settles
     on, its label, and the trajectory line under it. */
  const centreLabel = hero
    ? labelMode === "over"
      ? `${CALORIE_UNIT} over ${formatCalories(target)}`
      : `${CALORIE_UNIT} ${labelMode} of ${formatCalories(target)}`
    : `${CALORIE_UNIT} ${labelMode}`;
  const shownWords = hasTarget
    ? [`${formatCalories(displayValue)} ${centreLabel}`, trajectoryLabel]
        .filter(Boolean)
        .join(", ")
    : null;
  const totals = hasTarget
    ? isOver
      ? `${consumed} of ${target} calories logged, ${Math.abs(remaining)} over target`
      : isLeftMode
        ? `${consumed} of ${target} calories logged, ${remaining} remaining`
        : `${consumed} of ${target} calories logged`
    : `${consumed} calories logged, no target set`;
  /* The name starts with the ring's own words (WCAG 2.5.3, Label in
     Name: Voice Control is spoken to with what is on the screen), then
     the totals behind them and what a tap does. With no target the ring
     shows a dash, which is not a word. */
  const ariaLabel = [shownWords, totals].filter(Boolean).join(". ");
  const dialTicks = hero ? HERO_TICKS : COMPACT_TICKS;

  return (
    <button
      type="button"
      /* The food's flight finds the wheel by this (`FoodLogFlight`). */
      data-calorie-wheel=""
      onClick={onToggleMode}
      aria-label={
        ariaLabel + ". Tap to toggle between calories left and calories logged."
      }
      className={cn(
        "relative aspect-square block rounded-full active:scale-[0.96] focus:outline-none focus-visible:ring-2 focus-visible:ring-primary",
        hero
          ? "@container w-[264px] max-w-full mx-auto"
          : cn("@container max-w-full shrink-0", COMPACT_WHEEL_WIDTH)
      )}
    >
      <svg
        viewBox={`0 0 ${SIZE} ${SIZE}`}
        className={cn("relative size-full", wheelSnapClass)}
      >
        {/* Precision inner chrono ticks along the 270° sweep — subtle watch
            graduations that kick ±3° with the mode toggle so the gauge feels
            alive even at 0 kcal logged. */}
        <g data-dial-ticks="" className={dialKickClass}>
          {dialTicks.map((t, idx) => (
            <line
              key={idx}
              x1={t.x1}
              y1={t.y1}
              x2={t.x2}
              y2={t.y2}
              /* The two ends are the scale's, not the person's: in the
                 arc's orange an empty day showed food at both of them. */
              style={{ stroke: t.major ? COLOR_TICK_MAJOR : COLOR_TICK_MINOR }}
              strokeWidth={t.terminal ? (hero ? 2 : 2.2) : t.major ? 1.5 : 1}
              strokeLinecap="round"
            />
          ))}
        </g>

        <g transform={`rotate(${WHEEL_START_DEG} ${CENTER} ${CENTER})`}>
          {/* 270° open horseshoe track (7:30 clockwise to 4:30) */}
          <circle
            cx={CENTER}
            cy={CENTER}
            r={RADIUS}
            fill="none"
            style={{ stroke: COLOR_TRACK }}
            strokeWidth={STROKE}
            strokeLinecap="round"
            strokeDasharray={DASH_ARRAY}
            strokeDashoffset={0}
          />
          {hasTarget && (
            <m.circle
              cx={CENTER}
              cy={CENTER}
              r={RADIUS}
              fill="none"
              stroke={COLOR_RING}
              strokeOpacity={fillRatio > 0 ? 1 : 0}
              strokeWidth={STROKE}
              strokeLinecap="round"
              strokeDasharray={DASH_ARRAY}
              initial={{
                strokeDashoffset: settled ? strokeDashoffset : ARC_LENGTH,
              }}
              animate={{ strokeDashoffset }}
              transition={arcTransition}
            />
          )}
          {/* Subtle recessed head dot riding the leading edge of the arc */}
          {hasTarget && fillRatio > 0 && !isOver && (
            <m.circle
              data-arc-head=""
              cx={CENTER}
              cy={CENTER}
              r={RADIUS}
              fill="none"
              style={{ stroke: surface }}
              strokeOpacity={0.9}
              strokeWidth={hero ? 4.4 : 4.2}
              strokeLinecap="round"
              strokeDasharray={`0.01 ${CIRCUMFERENCE}`}
              initial={{
                strokeDashoffset: settled ? headDotOffset : 0,
              }}
              animate={{ strokeDashoffset: headDotOffset }}
              transition={arcTransition}
            />
          )}
          {/* Overshoot lap — in BOTH modes when over target, sweeping along
              the 270° arc with a surface-coloured sliver ahead of its head. */}
          {isOver && (
            <m.circle
              data-lap-gap=""
              cx={CENTER}
              cy={CENTER}
              r={RADIUS}
              fill="none"
              style={{ stroke: surface }}
              strokeWidth={STROKE}
              strokeLinecap="round"
              strokeDasharray={`0.01 ${CIRCUMFERENCE}`}
              initial={{
                strokeDashoffset: settled ? lapGapOffset : -LAP_GAP,
              }}
              animate={{ strokeDashoffset: lapGapOffset }}
              transition={lapTransition}
            />
          )}
          {isOver && (
            <m.circle
              cx={CENTER}
              cy={CENTER}
              r={RADIUS}
              fill="none"
              stroke={COLOR_RING_DEEP}
              strokeWidth={STROKE}
              strokeLinecap="round"
              strokeDasharray={DASH_ARRAY}
              initial={{
                strokeDashoffset: settled ? overlapOffset : ARC_LENGTH,
              }}
              animate={{ strokeDashoffset: overlapOffset }}
              transition={lapTransition}
            />
          )}
        </g>

        {/* Crisp Nutrition-orange origin pip at 7:30 when nothing is logged yet,
            so 0 kcal reads as armed rather than a dead grey ring. */}
        {hasTarget && fillRatio === 0 && (
          <circle
            data-origin-pip=""
            cx={ORIGIN_X}
            cy={ORIGIN_Y}
            r={hero ? 3 : 3.4}
            fill={COLOR_RING}
          />
        )}
      </svg>

      {/* Centre text — snaps directionally on mode toggle. Slightly lifted
          into the optical centre of the 270° horseshoe. */}
      <div
        className={cn(
          "absolute inset-0 flex flex-col items-center justify-center pointer-events-none",
          hero ? "pb-2" : "pb-0.5"
        )}
        aria-hidden="true"
      >
        {hasTarget ? (
          <div className="flex flex-col items-center">
            {/* A tap on the wheel changes what the figure means, not the
                food: the figure and its words snap directionally in a
                dial slot, in step with the macros (`SwapFade`), and are
                never counted from one to the other: a count from "0
                logged" to "3,400 left" passed "2,954 left", a figure the
                day never had. A real change (a log, a delete) counts from
                the old value to the new, and the first draw counts up
                from zero. */}
            <SwapFade
              swapKey={mode}
              direction={mode === "eaten" ? 1 : -1}
              distance={hero ? 12 : 8}
              className="justify-items-center"
            >
              {(swapped) => (
                <div className="flex flex-col items-center">
                  {/* Zero is a real value, not a placeholder: full
                      strength, like any other number. */}
                  <p
                    className={cn(
                      "font-extrabold font-figure tabular-nums leading-none tracking-tight text-foreground",
                      compact
                        ? "text-[clamp(--spacing(5),23cqw,var(--text-2xl))]"
                        : "text-[clamp(--spacing(7),25cqw,var(--text-display))]"
                    )}
                  >
                    <AnimatedNumber
                      value={displayValue}
                      duration={ringDurationSec}
                      ease={EASE_DRAWER}
                      fromZero={drawIn && !swapped}
                    />
                  </p>
                  {/* A space in the text between the figure and its
                      words, so they read as words, as the button's name
                      does; the column draws nothing for it. */}{" "}
                  {/* The label is the only mode indicator ("kcal left",
                      "kcal logged", "kcal over"), in the tiles' register:
                      plain text. The whole ring is the tap target, and
                      the macros switch the same way.

                      Food's wheel adds two things to it (Food11 call 2,
                      from the research). The target, so the number has
                      both ends of its range beside it: "kcal left of
                      2,200" (5 of the 6 food apps with a ring print the
                      goal by the number, and Apple's gauge rule asks for
                      it). And a small mark after the words, because
                      nothing else says the wheel can be tapped: the two
                      apps that switch on a tap both mark it. DS3 took a
                      swap arrow off this label with the tag it sat in;
                      this is a 13px grey mark, and Home's wheel still has
                      none. The label may wrap inside the ring at larger
                      text. */}
                  <p
                    className={cn(
                      "font-medium text-muted-foreground",
                      hero
                        ? "mt-2 max-w-[72cqw] text-center text-balance text-sm leading-tight font-mono tabular-nums"
                        : "mt-1 max-w-[78cqw] text-center text-[clamp(var(--text-caption),11.5cqw,--spacing(3.5))] leading-tight"
                    )}
                  >
                    {hero ? (
                      <>
                        {labelMode === "over"
                          ? `${CALORIE_UNIT} over ${formatCalories(target)}`
                          : `${CALORIE_UNIT} ${labelMode} of ${formatCalories(target)}`}
                        {/* In the line, so it stays beside the last word
                            when the label wraps, and sized from the text
                            (13px at the label's 14). */}
                        <ChevronsUpDown
                          data-tap-mark=""
                          className={cn(
                            "ml-1 inline-block size-[0.93em] align-[-0.08em]",
                            swapped &&
                              !reduce &&
                              (mode === "eaten"
                                ? "ds-chevron-flip-up"
                                : "ds-chevron-flip-down")
                          )}
                          aria-hidden="true"
                        />
                      </>
                    ) : (
                      `${CALORIE_UNIT} ${labelMode}`
                    )}
                  </p>
                </div>
              )}
            </SwapFade>{" "}
            {trajectoryLabel && (
              <p className="text-caption mt-1 text-muted-foreground font-mono tabular-nums">
                {trajectoryLabel}
              </p>
            )}
          </div>
        ) : (
          <span
            className={cn(
              "font-extrabold text-muted-foreground",
              compact ? "text-2xl" : "text-4xl"
            )}
          >
            &mdash;
          </span>
        )}
      </div>
    </button>
  );
}

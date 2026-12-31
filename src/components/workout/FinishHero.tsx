import {
  HeroMeta,
  HeroTitle,
  PhotoHeroFrame,
} from "@/components/home/SessionHero";
import { EASE_OUT, EASE_OVERSHOOT } from "@/lib/motion";
import {
  useEffect,
  useId,
  type CSSProperties,
  type ReactNode,
  type Ref,
} from "react";
import { m } from "framer-motion";
import { Trophy } from "lucide-react";
import { StreakIcon } from "@/components/icons/TroposIcons";
import InlineNumerals from "@/components/ui/InlineNumerals";
import { AnimatedNumber } from "@/components/ui/AnimatedNumber";
import { useReducedMotion } from "@/hooks/useReducedMotion";
import { haptic } from "@/lib/haptic";
import { THEME, dataColour } from "@/lib/theme";
import { cn } from "@/lib/utils";
import type { FinishTone, RewardLine } from "@/lib/finishMoment";

const STRONG: Record<FinishTone, string> = {
  achievement: "text-achievement-strong",
  lifting: "text-lifting-strong",
  running: "text-running-strong",
};

/** The finish pulse's rings, in the colour that reads on the page's theme:
 *  they were the dark theme's hexes, washed out on a light page. */
const RING_STROKE: Record<FinishTone, string> = {
  achievement: THEME.tier.gold,
  lifting: dataColour("lifting"),
  running: dataColour("running"),
};

const RING_STROKE_LIGHT: Record<FinishTone, string> = {
  achievement: THEME.amberLight,
  lifting: dataColour("lifting", 0.6),
  running: dataColour("running", 0.6),
};

/**
 * Tactile completion beat for a first, a new best, or a finished plan.
 * Replaces party-popper `canvas-confetti` spray with a single timed haptic
 * cue paired with the crisp concentric pulse ring below — cancelled cleanly
 * if the user leaves before it fires, and silent under Reduce Motion.
 */
function useFinishCelebrationHaptic(tone: FinishTone | null, on: boolean) {
  const reduce = useReducedMotion();
  useEffect(() => {
    if (!on || !tone || reduce) return;
    const timer = window.setTimeout(() => {
      haptic(tone === "achievement" ? "newBest" : "finish");
    }, 220);
    return () => {
      window.clearTimeout(timer);
    };
  }, [on, tone, reduce]);
}

/**
 * Restraint-first concentric vector pulse rings + cardinal ticks for milestone
 * finishes (first session, new PR, finished plan). Pure GPU transform & opacity
 * strokes on the flat page — zero canvas confetti rectangles, zero blurry glow.
 */
function FinishPulseCeremony({ tone }: { tone: FinishTone }) {
  const primary = RING_STROKE[tone];
  const secondary = RING_STROKE_LIGHT[tone];
  return (
    <div
      data-finish-celebration={tone}
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 flex items-center justify-center overflow-visible"
    >
      <m.svg
        viewBox="0 0 240 240"
        className="size-[220px] max-h-full max-w-full overflow-visible"
        initial={{ opacity: 0, scale: 0.72 }}
        animate={{ opacity: [0, 0.65, 0], scale: [0.72, 1.06, 1.24] }}
        transition={{ duration: 0.85, delay: 0.14, ease: EASE_OUT }}
      >
        <circle
          cx="120"
          cy="120"
          r="92"
          fill="none"
          stroke={primary}
          strokeWidth="1.75"
        />
        <g stroke={secondary} strokeWidth="1.75" strokeLinecap="round">
          <line x1="120" y1="14" x2="120" y2="24" />
          <line x1="120" y1="216" x2="120" y2="226" />
          <line x1="14" y1="120" x2="24" y2="120" />
          <line x1="216" y1="120" x2="226" y2="120" />
        </g>
      </m.svg>
      <m.svg
        viewBox="0 0 240 240"
        className="absolute size-[220px] max-h-full max-w-full overflow-visible"
        initial={{ opacity: 0, scale: 0.8 }}
        animate={{ opacity: [0, 0.36, 0], scale: [0.8, 1.16, 1.34] }}
        transition={{ duration: 0.92, delay: 0.24, ease: EASE_OUT }}
      >
        <circle
          cx="120"
          cy="120"
          r="98"
          fill="none"
          stroke={secondary}
          strokeWidth="1.15"
        />
      </m.svg>
    </div>
  );
}

export type FinishFigure =
  | { to: number; format: (n: number) => string }
  /** A figure as written, and its unit set small beside it: "8 min". */
  | { value: string; unit?: string };

/** The display register's step down for a figure longer than five
 *  characters (`--display-scale`, read by `.ds-display-figure`'s own
 *  56-96 px). The finish's size (`.ds-display-finish`) does not read it:
 *  a seven-character total fits a 320 px screen at 54 px, so a long
 *  figure keeps the finish's 64 px on a phone. */
function displayScale(text: string): number {
  return text.length <= 5 ? 1 : text.length === 6 ? 0.86 : 0.74;
}

/**
 * The top of a finish screen (DS4, DESIGN_GUIDE §0 rule 12, §14m rules
 * 29-31): the date and time as a kicker, the session's picture (or a
 * run's map as a full-bleed band), the session's name, one display figure
 * with its caption, and one line.
 *
 * `tone` makes it the reward: the line's figure and its icon take the
 * achievement's colour, and `confetti` triggers a single restraint-first
 * concentric vector pulse + choreographed figure landing (never under Reduce
 * Motion). Without a tone it is the calm summary, the same structure. Both
 * stand on the flat page with no light behind the object (§14o): the reward
 * is the object, the display figure and the coloured line.
 */
export default function FinishHero({
  kicker,
  tone,
  confetti = false,
  picture,
  photo,
  band,
  title,
  titleLevel = 2,
  titleRef,
  figure,
  caption,
  line,
  lineIcon,
  week,
  lineTone = null,
  fill = false,
  compactObject = false,
  review = false,
}: {
  kicker: string;
  tone: FinishTone | null;
  confetti?: boolean;
  /** The object: the session's drawing, centred, about two thirds of the
   *  screen's width. */
  picture?: ReactNode;
  /** A run without a leading map uses its Train photograph and title. */
  photo?: string;
  /** A full-bleed band in the picture's place: a run's map (rule 23). It
   *  is drawn to fill its area (`absolute inset-0`, wider for full bleed). */
  band?: ReactNode;
  title: string;
  titleLevel?: 1 | 2;
  /** The heading, for a screen that moves focus to it as it arrives. */
  titleRef?: Ref<HTMLHeadingElement>;
  figure: FinishFigure;
  caption: string;
  /** The reward's sentence, its figure drawn in the tone; or a plain line
   *  on the summary. */
  line?: RewardLine | string | null;
  lineIcon?: "trophy" | "flame" | null;
  /** The week the session was done in, under the line (`FinishWeek`, a
   *  lift's finish): the last block above the buttons. */
  week?: ReactNode;
  /** The summary line's figure in a colour of its own, where the screen
   *  is not a reward: a run's "week 3 of 10" in coral. A reward's figure
   *  takes the reward's tone. */
  lineTone?: FinishTone | null;
  /** Fill the height the page gives it: the object's area grows into the
   *  space, so the first screen has no empty band under its line (DS4,
   *  owner 7 November 2026). The page sizes it to leave the next section
   *  peeking above the pinned buttons. */
  fill?: boolean;
  /** The object's area starts smaller (at most 220 px, the drawn runner
   *  of the owner's plan-finish mockup), for a reward that has more under
   *  its line on the first screen: a finished plan's weeks and its next
   *  goals. It still grows into any height left. */
  compactObject?: boolean;
  /** Compact pre-save review presentation: keeps the lead lift and volume
   *  visible without repeating the full-height celebration hero before the
   *  workout is actually saved. */
  review?: boolean;
}) {
  const reduce = useReducedMotion();
  const titleId = useId();
  const figureTone = tone ?? lineTone;
  const celebrate = Boolean(confetti && tone && !reduce);
  useFinishCelebrationHaptic(tone, confetti);
  const figureText =
    "value" in figure ? figure.value : figure.format(figure.to);
  const Icon =
    lineIcon === "trophy" ? Trophy : lineIcon === "flame" ? StreakIcon : null;
  const headingClass =
    "relative text-xl font-bold text-foreground text-balance outline-none";

  return (
    <section
      aria-labelledby={titleId}
      data-finish-register={tone ? "reward" : "summary"}
      className={cn(
        "relative flex flex-col items-center text-center",
        fill && "flex-1"
      )}
    >
      {band && (
        <div
          className={cn(
            "relative w-full",
            fill ? "min-h-[38svh] flex-1" : "h-[38svh]"
          )}
        >
          {band}
        </div>
      )}
      {photo ? (
        <div
          className={cn(
            "relative mt-2 w-full text-left",
            fill && "flex flex-1 flex-col [&>.photo-hero]:flex-1"
          )}
          data-finish-object
        >
          <PhotoHeroFrame card brief photo={photo} data-finish-photo="run">
            <HeroMeta sport="run" items={kicker.split(" · ")} />
            <div id={titleId}>
              <HeroTitle as={titleLevel === 1 ? "h1" : "h2"} title={title} />
            </div>
          </PhotoHeroFrame>
        </div>
      ) : (
        <p className={cn("text-sm text-muted-foreground", band ? "mt-4" : "")}>
          <InlineNumerals>{kicker}</InlineNumerals>
        </p>
      )}
      {picture && (
        <div
          data-finish-object
          className={cn(
            "relative mt-2 flex w-full items-center justify-center",
            /* A plan's weeks under the line (`compactObject`) take the
               most room; with the week under the line the object gives up
               a little of its floor, so on a short phone (320 by 568) the
               week's caption, what comes next, stays on the first screen. */
            review
              ? "h-[136px]"
              : compactObject
                ? fill
                  ? "min-h-[clamp(150px,24svh,220px)] flex-1"
                  : "h-[clamp(150px,24svh,220px)]"
                : week
                  ? fill
                    ? "min-h-[clamp(200px,35svh,340px)] flex-1"
                    : "h-[clamp(200px,35svh,340px)]"
                  : fill
                    ? "min-h-[clamp(240px,40svh,340px)] flex-1"
                    : "h-[clamp(240px,40svh,340px)]"
          )}
        >
          <m.div
            className="absolute inset-0 flex items-center justify-center pb-1"
            initial={reduce ? false : { opacity: 0, scale: 0.92 }}
            animate={{ opacity: 1, scale: 1 }}
            transition={{ duration: 0.45, ease: EASE_OVERSHOOT }}
          >
            {picture}
          </m.div>
          {celebrate && tone && <FinishPulseCeremony tone={tone} />}
        </div>
      )}
      <div className={cn("relative w-full", review ? "mt-2" : "mt-3")}>
        {!picture && celebrate && tone && <FinishPulseCeremony tone={tone} />}
        {photo ? null : titleLevel === 1 ? (
          <h1
            ref={titleRef}
            tabIndex={titleRef ? -1 : undefined}
            id={titleId}
            className={headingClass}
          >
            <InlineNumerals>{title}</InlineNumerals>
          </h1>
        ) : (
          <h2
            ref={titleRef}
            tabIndex={titleRef ? -1 : undefined}
            id={titleId}
            className={headingClass}
          >
            <InlineNumerals>{title}</InlineNumerals>
          </h2>
        )}
        <m.p
          data-finish-figure
          initial={celebrate ? { opacity: 0, y: 10, scale: 0.94 } : false}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          transition={
            celebrate
              ? { delay: 0.1, duration: 0.42, ease: EASE_OVERSHOOT }
              : { duration: 0 }
          }
          className={cn(
            "relative mt-1 text-foreground",
            review
              ? "text-4xl font-extrabold font-figure leading-none tabular-nums"
              : "ds-display-figure ds-display-finish"
          )}
          style={
            review
              ? undefined
              : ({
                  "--display-scale": displayScale(figureText),
                } as CSSProperties)
          }
        >
          {"value" in figure ? (
            <>
              {figure.value}
              {figure.unit && (
                <span className="font-sans text-h3 font-semibold">
                  {" "}
                  {figure.unit}
                </span>
              )}
            </>
          ) : (
            <AnimatedNumber
              value={figure.to}
              format={figure.format}
              duration={0.6}
            />
          )}
        </m.p>
        <p
          data-finish-caption
          className="relative mt-1 text-base text-muted-foreground"
        >
          <InlineNumerals>{caption}</InlineNumerals>
        </p>
      </div>
      {line && (
        <m.p
          data-finish-line
          className="mt-5 max-w-[22rem] text-center text-base font-semibold leading-snug text-foreground text-balance"
          initial={reduce ? false : { opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.28, duration: 0.35, ease: EASE_OUT }}
        >
          {Icon && tone && (
            <Icon
              aria-hidden="true"
              className={cn(
                "mr-1.5 inline-block size-[1.15em] align-[-0.2em]",
                STRONG[tone]
              )}
            />
          )}
          <span>
            {/* A plain line is read as one run of text, as it was
                written (the pace verdict, what comes next). */}
            {typeof line === "string" ? (
              line
            ) : (
              <>
                <InlineNumerals>{line.before}</InlineNumerals>
                <span className={figureTone ? STRONG[figureTone] : undefined}>
                  <InlineNumerals>{line.figure}</InlineNumerals>
                </span>
                <InlineNumerals>{line.after}</InlineNumerals>
              </>
            )}
          </span>
        </m.p>
      )}
      {week && <div className="mt-5 w-full">{week}</div>}
    </section>
  );
}

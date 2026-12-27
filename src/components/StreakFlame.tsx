import { DURATION_SLOW, EASE_OUT, SPRING_POP } from "@/lib/motion";
import { useId } from "react";
import { m } from "framer-motion";
import { useStreaks } from "@/features/streaks/useStreaks";
import {
  flamePaletteFor,
  type FlamePalette,
} from "@/features/streaks/flameTiers";

interface StreakFlameProps {
  streak: number;
  /** Entrance bounce on mount / streak change. */
  bounce?: boolean;
  /** Celebration scale-pop (1 → 1.2 → 1 over ~300ms). */
  celebrate?: boolean;
  /** The display string for the number — defaults to `streak`. Override
   *  to animate the counting via a parent-managed motion value. */
  display?: React.ReactNode;
}

/**
 * Streak pill — shared by Home's top-right and the Food hero card.
 *
 * A clean neutral pill with a two-tone flame inside, so the flame is the
 * only coloured thing on it. The flame is brand purple, and its tier is
 * carried by the flame's colours alone, never the pill: each tier is a
 * step further down the brand purple ramp, and at 100 days the flame's
 * heart is the platinum of the top badge tier. The table lives in
 * `flameTiers.ts`, which may hold tokens only. Gold is not a tier colour:
 * it means a new best.
 */

/** The flame's two shapes on a 24 grid: one tip with a lick beside it, and
 *  a drop for its heart. The box is cropped to the body, so in the pill the
 *  flame stands as far from its edge as the number does from the other. */
const FLAME_BOX = "4.2 1.5 15.6 21.5";
const FLAME_BODY =
  "M13.2 1.5c.3 3.3 1.7 5.1 3.4 7 1.7 1.9 3.2 3.9 3.2 6.7a7.8 7.8 0 0 1-15.6 0c0-3.1 1.6-5.3 3.7-6.8.1 1.3.3 2.1.8 2.7.1-3.8 1.4-7.2 4.5-9.6Z";
const FLAME_HEART =
  "M12 12.7c-1.9 1.5-3.1 2.7-3.1 4.5a3.1 3.1 0 0 0 6.2 0c0-1.8-1.2-3-3.1-4.5Z";

function FlameShape({ body, heart }: { body: string; heart: string }) {
  return (
    <>
      <path d={FLAME_BODY} fill={body} />
      <path d={FLAME_HEART} fill={heart} />
    </>
  );
}

const FLAME_SVG = {
  viewBox: FLAME_BOX,
  width: 13,
  height: 18,
  className: "block shrink-0",
  "aria-hidden": true,
} as const;

/**
 * The lit flame: body and heart each take a gradient from base to tip, so
 * the step between ramp colours reads at 18 px.
 */
function FlameSvg({ palette }: { palette: FlamePalette }) {
  // useId so multiple streak chips on the same page don't collide on
  // gradient <defs> ids (would cause the last-rendered chip's palette to
  // win for everyone).
  const id = useId().replace(/:/g, "");

  return (
    <svg {...FLAME_SVG}>
      <defs>
        <linearGradient
          id={`flame-body-${id}`}
          x1="50%"
          y1="100%"
          x2="50%"
          y2="0%"
        >
          <stop offset="0%" stopColor={palette.bodyBase} />
          <stop offset="100%" stopColor={palette.bodyTip} />
        </linearGradient>
        <linearGradient
          id={`flame-core-${id}`}
          x1="50%"
          y1="100%"
          x2="50%"
          y2="0%"
        >
          <stop offset="0%" stopColor={palette.coreBase} />
          <stop offset="100%" stopColor={palette.coreTip} />
        </linearGradient>
      </defs>
      <FlameShape
        body={`url(#flame-body-${id})`}
        heart={`url(#flame-core-${id})`}
      />
    </svg>
  );
}

/* A neutral edge, with no tier colour in it, so the only warm thing on the
   chip is the flame. Light: a soft drop and a faint outline. Dark: the
   chip's fill is 1.06:1 against the page it sits on and a dark shadow
   cannot show there, so it takes the lit edge via --ds-shadow-pill. Its
   fill is the DS3 card's (`--frost`), not the lighter card of 29 November
   2026: Home's header stays as it was, and the long streaks' flames hold
   their 3:1 on it. */
const PILL =
  "inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[hsl(var(--frost))] shadow-[var(--ds-shadow-pill)]";
const COUNT =
  "text-sm font-bold font-mono tabular-nums leading-none text-foreground";

/**
 * No streak today: the same pill with the flame unlit, in grey. The button
 * around it was there with nothing drawn in it, so a new or lapsed person
 * had no way to know a streak exists. Nothing urgent about it (Streak1).
 *
 * After one missed day that today can still cover, it stands beside the
 * number the streak had (`pickUp`): it read "0" the morning after a day off,
 * and the days before it had not gone. With no streak to keep it stands
 * alone, since a 0 says only that there is nothing here.
 *
 * The count is 0 while the record is still loading and after a read that
 * failed, which is not this person's streak, so nothing is drawn until the
 * record says 0.
 */
function UnlitStreak() {
  const { loading, loadFailed, pickUp } = useStreaks();
  if (loading || loadFailed) return null;
  return (
    <span className={PILL} data-streak={pickUp ? "kept" : "none"}>
      <svg {...FLAME_SVG}>
        <FlameShape
          body="hsl(var(--muted-foreground) / 0.75)"
          heart="hsl(var(--frost))"
        />
      </svg>
      {pickUp && <span className={COUNT}>{pickUp.was}</span>}
    </span>
  );
}

export function StreakFlame({
  streak,
  bounce,
  celebrate,
  display,
}: StreakFlameProps) {
  // The flame stands still. It flickered forever (scale and rotate on a
  // 1.8 s loop), a second ambient loop on Home beside the water glass
  // (DESIGN_GUIDE §14h: one per surface) on a chip seen on every visit,
  // running on the main thread. Bounce and celebrate stay: brief
  // one-shots that mark a change.
  if (streak <= 0) return <UnlitStreak />;

  const palette = flamePaletteFor(streak);

  return (
    <m.div
      key={streak}
      initial={bounce ? { scale: 1.15 } : undefined}
      animate={celebrate ? { scale: [1, 1.2, 1] } : { scale: 1 }}
      transition={
        celebrate ? { duration: DURATION_SLOW, ease: EASE_OUT } : SPRING_POP
      }
      className={PILL}
    >
      <FlameSvg palette={palette} />
      <span className={COUNT}>{display ?? streak}</span>
    </m.div>
  );
}

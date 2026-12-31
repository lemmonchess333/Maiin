import { Link } from "react-router-dom";
import { m } from "framer-motion";
import { EASE_OUT } from "@/lib/motion";
import type { LucideIcon } from "lucide-react";
import type { TroposIcon } from "@/components/icons/TroposIcons";
import { Button } from "@/components/ui/Button";
import {
  buttonClasses,
  type ButtonVariant,
} from "@/components/ui/buttonClasses";
import { THEME } from "@/lib/theme";
import { useReducedMotion } from "@/hooks/useReducedMotion";

/**
 * Design-system empty-state primitive built around the hexagon
 * (DESIGN_GUIDE §7). One headline, an optional sub, and at most ONE action.
 *
 * The hexagon is the shape empty states share with the badges
 * (`features/streaks/BadgeHex`), drawn as stroke vector with an upward
 * chevron inside when no icon is given. It is not the logo: the mark is a
 * T (DS7, `BrandMark`). Hexagon usage rule: empty-states and badges ONLY,
 * never decoration on a populated surface.
 *
 * Distinct from the older `src/components/EmptyState.tsx` (a square-icon
 * variant still used by ExerciseHistory); this is the canonical
 * hexagon primitive. Those surfaces can migrate post-launch.
 */

// Pointy-top hexagon, inset from the 100×100 viewBox so the ~2px stroke
// isn't clipped. Same family as BadgeHex's geometry for a consistent mark.
const HEX_POINTS = "50,6 89,28 89,72 50,94 11,72 11,28";
// Upward chevron, shown when no context icon is supplied.
const CHEVRON = "35,57 50,41 65,57";

interface EmptyStateProps {
  /** One-line headline (text-h3). */
  headline: string;
  /** Optional one-line supporting sentence (text-small). */
  sub?: string;
  /** Optional lucide icon centred inside the hexagon for context
   *  (e.g. Activity for performance, Users for social). When omitted the
   *  hexagon shows an upward chevron. */
  icon?: LucideIcon | TroposIcon;
  /** At most one action. `href` routes via <Link>; `onClick` is a button.
   *  `variant` picks the canonical Button look (defaults to `primary`);
   *  set it to `sport` / `nutrition` so the CTA colour matches the page
   *  domain rather than always reading brand-purple. */
  action?: {
    label: string;
    href?: string;
    onClick?: () => void;
    variant?: ButtonVariant;
  };
  /** Page domain accent — tints the hexagon stroke + inner icon at low
   *  opacity. Defaults to brand purple. */
  accent?: string;
  /** Compact treatment for empty states that live INSIDE a card (e.g. the
   *  Performance hero on Home / Analytics) rather than filling a page —
   *  smaller hexagon + tighter rhythm so the empty card doesn't dominate
   *  the screen. Defaults to the full page-level size. */
  compact?: boolean;
  /** Draws the hexagon in on mount (the default). Off where the state
   *  comes and goes as someone types, as a search's no results does:
   *  motion a keystroke sets off only slows the typing down. */
  drawIn?: boolean;
  /** Where the state is all the page has: its headline is the page's
   *  heading, which takes focus as the page opens (`RouteFocus`). */
  pageTitle?: boolean;
  className?: string;
}

export function EmptyState({
  headline,
  sub,
  icon: Icon,
  action,
  accent = THEME.chrome.muted,
  compact = false,
  drawIn = true,
  pageTitle = false,
  className,
}: EmptyStateProps) {
  const reduced = useReducedMotion() || !drawIn;
  const size = compact ? 52 : 72;

  // Draw-in: hexagon strokes on once, inner content fades in after. Fully
  // static under prefers-reduced-motion, and where `drawIn` is off.
  const hexAnim = reduced
    ? {}
    : {
        initial: { pathLength: 0, opacity: 0 },
        animate: { pathLength: 1, opacity: 1 },
        transition: { duration: 0.5, ease: EASE_OUT },
      };
  const innerAnim = reduced
    ? {}
    : {
        initial: { opacity: 0, scale: 0.95 },
        animate: { opacity: 1, scale: 1 },
        transition: { duration: 0.25, delay: 0.35, ease: EASE_OUT },
      };

  // Side padding in px, as iOS keeps its margins: in rem, double text
  // inside a card left a 320pt phone 128px for "Weight trend". A compact
  // state sits inside a sheet that already has its own margins, so it
  // keeps 16px: at double text on a 320pt phone, "notifications" needs
  // the width 24px took.
  return (
    <div
      className={`text-center ${compact ? "px-[16px] py-6 space-y-3" : "px-[24px] py-10 space-y-4"} ${className ?? ""}`}
      role="status"
    >
      <div className="relative mx-auto" style={{ width: size, height: size }}>
        <svg
          viewBox="0 0 100 100"
          width={size}
          height={size}
          fill="none"
          aria-hidden="true"
          style={{ display: "block" }}
        >
          <m.polygon
            points={HEX_POINTS}
            stroke={accent}
            strokeOpacity={0.5}
            strokeWidth={2.5}
            strokeLinejoin="round"
            strokeLinecap="round"
            {...hexAnim}
          />
          {!Icon && (
            <m.polyline
              points={CHEVRON}
              stroke={accent}
              strokeOpacity={0.7}
              strokeWidth={2.5}
              strokeLinejoin="round"
              strokeLinecap="round"
              {...innerAnim}
            />
          )}
        </svg>
        {Icon && (
          <m.div
            className="absolute inset-0 flex items-center justify-center"
            {...innerAnim}
          >
            <Icon
              size={Math.round(size * 0.34)}
              style={{ color: accent }}
              strokeWidth={1.75}
              aria-hidden="true"
            />
          </m.div>
        )}
      </div>
      <div className="space-y-2">
        {/* A word wider than the screen breaks rather than spilling past
            it; the margins above are what keep the words in use whole. */}
        <p
          {...(pageTitle && { role: "heading", "aria-level": 1 })}
          className="text-h3 font-semibold text-foreground break-words text-balance"
        >
          {headline}
        </p>
        {sub && (
          <p className="text-small text-muted-foreground max-w-[260px] mx-auto leading-relaxed">
            {sub}
          </p>
        )}
      </div>
      {action &&
        (action.href ? (
          <Link
            to={action.href}
            className={buttonClasses({ variant: action.variant })}
          >
            {action.label}
          </Link>
        ) : (
          <Button variant={action.variant} onClick={action.onClick}>
            {action.label}
          </Button>
        ))}
    </div>
  );
}

export default EmptyState;

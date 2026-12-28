/**
 * The app's motion, in one place (DESIGN_GUIDE §8 and §14v, the design pass of 6 December 2026).
 *
 * Three curves and two springs, so a sheet, a card and a number all move
 * with one hand. They were 11 curves and 14 springs, each chosen where it
 * was written. `src/index.css` holds the same three curves for CSS and
 * Tailwind (`ease-out`, `ease-move`, `ease-drawer`); `motionCurves.test.ts`
 * keeps the two files equal and keeps a new curve from being written
 * anywhere else.
 *
 * Which one:
 *   EASE_OUT      something arriving, or a control answering a touch. It
 *                 starts fast, so the screen answers at once, then settles.
 *   EASE_MOVE     something already on screen moving to another place (a
 *                 switch's thumb, a food flying to the wheel).
 *   EASE_DRAWER   a sheet or a panel coming up from an edge, as iOS draws it.
 *   EASE_OVERSHOOT  a reward landing: past its size and back. Rewards only;
 *                 a control never bounces.
 *   SPRING_SNAP   something the hand moved, settling with no bounce (a
 *                 dragged row, a sheet let go, a selected pill gliding).
 *   SPRING_PLATE  a weight landing on a bar: heavy, with the least give
 *   SPRING_POP    a reward arriving with one small bounce (a badge, a
 *                 league result).
 *
 * Not here on purpose: `linear` (a progress that fills at the speed of the
 * thing it measures), the built-in `easeInOut` (a loop that breathes, a
 * dissolve between two pictures) and the water's own slow spring
 * (`WaterCard`), which moves as water does, not as the interface does.
 */
type Curve = readonly [number, number, number, number];

export const EASE_OUT = [0.23, 1, 0.32, 1] as const satisfies Curve;
export const EASE_MOVE = [0.77, 0, 0.175, 1] as const satisfies Curve;
export const EASE_DRAWER = [0.32, 0.72, 0, 1] as const satisfies Curve;
export const EASE_OVERSHOOT = [0.34, 1.56, 0.64, 1] as const satisfies Curve;

/** A curve as CSS, for the Web Animations API and inline styles. */
export function cssEase(curve: Curve): string {
  return `cubic-bezier(${curve.join(", ")})`;
}

export const EASE_OUT_CSS = cssEase(EASE_OUT);
export const EASE_MOVE_CSS = cssEase(EASE_MOVE);

export const SPRING_SNAP = {
  type: "spring",
  stiffness: 500,
  damping: 42,
} as const;

export const SPRING_PLATE = {
  type: "spring",
  stiffness: 450,
  damping: 32,
} as const;

export const SPRING_POP = {
  type: "spring",
  stiffness: 280,
  damping: 16,
} as const;

/**
 * Four named UI transition durations (seconds, matching tokens.css).
 *   DURATION_INSTANT  immediate micro-swap or press feedback (80 ms)
 *   DURATION_FAST     controls, chips, pills, quick exits (150 ms — --ds-transition-fast)
 *   DURATION_BASE     standard panels, banners, reveals (250 ms — --ds-transition-normal)
 *   DURATION_SLOW     sheets, hero transitions, larger fades (350 ms)
 *
 * Bespoke reward ceremonies, ambient breathing loops, and camera scan beams
 * keep their own choreography rather than forcing onto this UI scale.
 */
export const DURATION_INSTANT = 0.08 as const;
export const DURATION_FAST = 0.15 as const;
export const DURATION_BASE = 0.25 as const;
export const DURATION_SLOW = 0.35 as const;

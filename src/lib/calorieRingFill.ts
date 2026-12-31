/* The wheel's drawing, in the units of its own box: `CalorieRing` draws
   from these, and the flight of a logged food lands on the arc they
   place (`foodFlight.ts`). */
/** The side of the wheel's box. */
export const WHEEL_SIZE = 160;
/** How wide Home draws it. Beside the macros on a phone under 390 px it gives
 *  them 16 px, or three-figure grams put their "left" on a second line; with
 *  the macros under it (a card under 18em) it keeps its size. */
export const COMPACT_WHEEL_WIDTH =
  "w-[112px] max-[389px]:w-24 @max-[18em]:w-[112px]";
/** The width of its arc — trim 10px precision stroke inside the 160px box. */
export const WHEEL_STROKE = 10;
/** SVG start angle in degrees (0 = 3 o'clock, clockwise): 135° places the
 *  open 270° horseshoe's origin at bottom-left (7:30). */
export const WHEEL_START_DEG = 135;
/** Fraction of a full circle covered by the 270° horseshoe gauge (7:30 → 4:30). */
export const WHEEL_SWEEP_FRACTION = 0.75;

/** Food's view: what is left ("left") or what is logged ("eaten"; the
 *  stored key, shown as "logged"). One switch for the wheel, the macros
 *  and the Details sheet, on Food and on Home. */
export type CalorieRingMode = "left" | "eaten";

/**
 * How full the calorie wheel's first lap, and the bars beside it, are
 * drawn: 0 to 1 as food is logged, in both views.
 *
 * The wheel and macro bars always fill up as food is logged (nothing
 * logged is the bare grey track; hitting the target is a full ring),
 * while the centre figure and macro numbers follow the left/logged switch
 * ("kcal left" by default, toggling to "kcal logged" on tap). That way a
 * completed day reads as full instead of empty, and going slightly over
 * target shows the deeper overshoot lap over a full ring rather than a
 * small mark on an empty grey track.
 *
 * Past the target the first lap stays full in both views, and what is
 * over is the second lap (`overshootFill`), drawn over the first lap in
 * the deeper shade. The week strip also reads as what was logged.
 *
 * It is one function because the wheel, the macros, the Details sheet and
 * the flight of a logged food have to agree.
 */
export function ringFill(
  consumed: number,
  target: number,
  _mode?: CalorieRingMode
): number {
  if (!(target > 0)) return 0;
  return consumed > 0 ? Math.min(consumed / target, 1) : 0;
}

/**
 * The second lap: how far past the target the day is, as a share of the
 * target, 0 to 1 (more than one extra lap reads no differently). The same
 * in both views, drawn over the first lap in the deeper shade.
 */
export function overshootFill(consumed: number, target: number): number {
  if (!(target > 0) || !(consumed > target)) return 0;
  return Math.min((consumed - target) / target, 1);
}

/** How long the wheel's arc and the bars beside it take to move to the
 *  other view's fill when the switch is tapped, in seconds: with no
 *  wait, so the tap is answered at once, on Food and on Home alike. */
export const VIEW_SWITCH_SEC = 0.35;

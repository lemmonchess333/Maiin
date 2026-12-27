/**
 * The Tropos mark, in the app icon's 1024 space: a T whose stem rises into
 * its bar (DS7). Two filled shapes. The bar is a slab with a notch under
 * its middle, the stem is pointed to fit the notch, and the gap between
 * them is an upward chevron.
 *
 * `src/assets/brand/app-icon.svg` draws these same paths, and the icon and
 * launch-image generators read them out of that file, so the file and this
 * module must agree. `BrandMark.test.tsx` holds them together.
 */

/** The bar: 524 wide, its corners rounded over 60 and its notch over 26
 *  (§14az; they were square to within 20 until then). */
export const MARK_BAR =
  "M310 256 H714 Q774 256 774 316 V346 Q774 406 714 406 H632 Q606 406 587.2 388 L530.8 334 Q512 316 493.2 334 L436.8 388 Q418 406 392 406 H310 Q250 406 250 346 V316 Q250 256 310 256 Z";

/** The stem: 154 wide, its foot rounded as the bar's ends are, its point
 *  about 109 below the notch's. */
export const MARK_STEM =
  "M533.6 444.8 L564.5 474.4 Q589 498 589 532 V708 Q589 774 523 774 H501 Q435 774 435 708 V532 Q435 498 459.5 474.4 L490.4 444.8 Q512 424 533.6 444.8 Z";

/** The mark's box, so it fills its element with no inset. */
export const MARK_VIEWBOX = "250 256 524 518";

/**
 * How tall the mark is on the iOS launch image, as a share of the screen's
 * longer side. The launch image is a 2732 square drawn aspect-fill, with
 * the mark's 1024 box at 22% of it (`scripts/art/gen-splash.mjs`), and the
 * mark is 518 of those 1024. The launch animation draws its first frame at
 * this size, so the native launch image hands over to it without a jump.
 */
export const LAUNCH_MARK_SHARE = (0.22 * 518) / 1024;

/**
 * The shape every row of the day's log shares, a meal's and a session's
 * alike (owner, 26 December 2026, DESIGN_DECISIONS §14bd). The rows stand on
 * the page, edge to edge, so a swipe runs to the screen's side and the words
 * keep the page's gutter.
 */

/** The line under a row starts where the words do: the 16px gutter, the
 *  picture and the gap after it. It sits half a pixel up, because a meal's
 *  row clips (its delete panel is under it) and a line on the very edge fell
 *  outside the clip on rows whose height is not a whole number. */
export const ROW_LINE =
  "row-divider [--row-start:calc(16px+3.875rem)] after:bottom-[0.5px]!";
/** The gutter in px, as the page's is: in rem it grew with the text, and the
 *  row ran past the screen's edge. */
export const ROW_PAD = "px-[16px] py-3";
/** The picture before the words: a food, or a sport's mark. */
export const ROW_PICTURE = "size-12 shrink-0 rounded-xl";

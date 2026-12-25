/*
 * The boxes Together's "This week" is drawn in: the page's sections, the
 * weekly challenge's card and the medal band at its head. The cards draw
 * themselves in them and their loading shapes are drawn in them too
 * (`WeeklyChallengeCardSkeleton`, Together's fallback in `CommunityView`),
 * so a card arriving finds the height that was held for it and the two
 * cannot drift apart. Plain strings, with no drawing and no data, so a
 * placeholder can load with the page while the cards' code is on its way.
 */

/** Together's sections, one under the other. */
export const TOGETHER_STACK = "space-y-8";
/** A section: its heading, then its cards. */
export const TOGETHER_SECTION = "space-y-3";

/** This week above the league: the weekly card, then the challenges the
 *  person joined and any that have just ended. One box with a section's
 *  own gap, so its height can be held while they are read. */
export const WEEK_TOP = "flex flex-col gap-3";

/** The challenges the person joined, when they end This week's top: the
 *  league's row is the last row of that card (`WEEK_LEAGUE`), not a card
 *  of its own under it. On its own it took 77px and put Discover's heading
 *  under the tab bar (owner, 25 December 2026). */
export const WEEK_ROWS = "last:rounded-b-none";
/** The league's row, straight after the top: joined to those rows where
 *  they are the last thing in it, and a card on its own where there are
 *  none. Said in CSS, so the row is never taken down and read again. */
export const WEEK_LEAGUE =
  "peer-has-[[data-week-rows]:last-child]:-mt-[13px] peer-has-[[data-week-rows]:last-child]:rounded-t-none peer-has-[[data-week-rows]:last-child]:py-0.5 peer-has-[[data-week-rows]:last-child]:[&>:first-child]:scale-[0.8] peer-has-[[data-week-rows]:last-child]:active:scale-100 peer-has-[[data-week-rows]:last-child]:active:bg-muted/40";

/** The weekly challenge's card. */
export const WEEKLY_CARD = "rounded-2xl bg-card surface-flat overflow-hidden";
export const WEEKLY_BODY = "p-[16px]";
/** The words above the card's action. The icon and its gap in px, so
 *  larger text keeps the room for the words. */
export const WEEKLY_WORDS_ROW = "flex items-start gap-[12px] mb-3";
/** The one line under a medal band that already says the challenge's
 *  name: the week's count. It gives way in its row (`min-w-0`), as the
 *  bar that holds its place has to at 2× text. */
export const WEEKLY_LINE_UNDER_BAND = "min-w-0 text-sm leading-snug pt-2";

/** The medal band at the challenge card's head. */
export const BAND = "relative overflow-hidden border-b border-border/50";
export const BAND_ROW =
  "relative flex flex-wrap items-center gap-x-[16px] gap-y-2 p-[16px]";
/** The words keep 9em beside the medal, else they drop under it: at
 *  large text on a narrow phone a column beside it held a word a line. */
export const BAND_WORDS = "min-w-[min(9em,100%)] flex-1";
/** The time left, over the name. */
export const BAND_TIME_LEFT = "text-xs font-semibold";
/** The challenge's name. */
export const BAND_NAME = "text-lg font-bold leading-tight mt-0.5";
/** Who is in it, under the name. */
export const BAND_META = "mt-1 text-xs text-muted-foreground";
/** The medal's width in px on a band; it is 3 wide to 4 tall. */
export const BAND_MEDAL_SIZE = 72;

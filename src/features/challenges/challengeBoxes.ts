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

/** The weekly challenge: Together's hero, so it stands on the page, not
 *  in a card. */
export const WEEKLY_CARD = "pt-1";
export const WEEKLY_BODY = "pt-4";
/** The week's goal, a segment a lift, under the medal. */
export const WEEKLY_SEGMENTS = "mb-3 flex gap-1.5";
/** Past this many a segment each is too thin to count, and one bar says
 *  how far. */
export const WEEKLY_SEGMENTS_MAX = 7;
/** The words above the card's action. The icon and its gap in px, so
 *  larger text keeps the room for the words. */
export const WEEKLY_WORDS_ROW = "flex items-start gap-[12px] mb-3";
/** The one line under a medal band that already says the challenge's
 *  name: the week's count. It gives way in its row (`min-w-0`), as the
 *  bar that holds its place has to at 2× text. */
export const WEEKLY_LINE_UNDER_BAND = "min-w-0 text-sm leading-snug";

/** The medal at the challenge's head, with its words beside it. */
export const BAND = "relative";
export const BAND_ROW =
  "relative flex flex-wrap items-center gap-x-[16px] gap-y-2";
/** The words keep 9em beside the medal, else they drop under it: at
 *  large text on a narrow phone a column beside it held a word a line. */
export const BAND_WORDS = "min-w-[min(8em,100%)] flex-1";
/** The time left, over the name. */
export const BAND_TIME_LEFT = "text-xs font-semibold";
/** The challenge's name. */
export const BAND_NAME = "text-h1 font-bold mt-0.5";
/** Who is in it, under the name. */
export const BAND_META = "mt-1 text-xs text-muted-foreground";
/** The medal's width in px on a band; it is 3 wide to 4 tall. */
export const BAND_MEDAL_SIZE = 126;

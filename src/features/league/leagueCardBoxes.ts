/*
 * The boxes of the league card: for someone in a group this week, the tier
 * and place beside the badge, the points, the bar and the sessions line;
 * for someone who has not joined, the words, then Join at the card's foot.
 * `LeagueCard` draws itself in them and `LeagueCardSkeleton` draws its
 * loading shape in them, so the card arriving finds the height that was
 * held for it. Plain strings, with no drawing and no data, so the
 * placeholder can load with the page.
 */

/** The name the card's height is remembered under, one for an account. */
export const LEAGUE_CARD_HEIGHT = "league-card";

/** The card for someone who has not joined. It is a column so that, held
 *  at the height it last had, Join stays at its foot and the room between
 *  is the line about what the league is waiting for. */
export const JOIN_CARD = "flex flex-col";
/** The card's inside: the words, that line, then Join. */
export const JOIN_STACK = "flex flex-1 flex-col gap-3";
/** Join, or the notice in its place: at the foot of the column. */
export const JOIN_ACTION = "mt-auto";

/** The card's inside: its padding and the gap between its three rows. */
export const GROUP_BODY = "relative space-y-3 p-4";
/** The first row: badge, words, points. The badge and its gap in px. */
export const GROUP_HEAD = "flex flex-wrap items-center gap-x-[12px] gap-y-2";
/** The tier badge's width in px on this card; it is 9:8 tall. */
export const GROUP_BADGE_SIZE = 48;
export const GROUP_WORDS = "min-w-[min(9em,100%)] flex-1";
/** "Gold league". */
export const GROUP_TIER = "text-xs font-semibold";
/** "4th of 18". */
export const GROUP_PLACE = "text-h3 font-semibold leading-tight";
/** The points' line, and the figure in it, a size up from its word. */
export const GROUP_POINTS = "shrink-0 whitespace-nowrap leading-tight";
export const GROUP_POINTS_FIGURE = "text-h2 font-extrabold";
/** The week's points as a bar. */
export const GROUP_BAR = "h-2 rounded-full";
/** The last row: sessions against the plan, and when the week ends. */
export const GROUP_FOOT =
  "flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-sm";

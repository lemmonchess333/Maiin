import type {
  NotificationItem,
  NotificationType,
} from "@/hooks/useNotifications";
import { localDateString, parseLocalDate } from "@/lib/dateHelpers";
import {
  formatDayMonth,
  formatDayMonthYear,
  formatWeekday,
} from "@/utils/formatters";

/** What a post was, for the mark on the face beside it. */
export type InboxSport = "run" | "lift";

/** News that comes from Tropos, a Circle or a league: its row has an icon
 *  where the others have a face, and never a name. A Circle backing is one
 *  of these by design (SOCIAL-FOCUS-01): it says neither who nor what. */
const FROM_NOBODY: ReadonlySet<NotificationType> = new Set([
  "challenge_milestone",
  "circle_focus_backed",
  "circle_meetup_reminder",
  "circle_handed_on",
  "league_result",
  "post_kept_private",
  "moderation_decision",
  "report_outcome",
]);

export function isFromPerson(n: NotificationItem): boolean {
  return Boolean(n.fromUserId) && !FROM_NOBODY.has(n.type);
}

/** What the row says when the server stored no `message`. */
function fallbackMessage(n: NotificationItem): string {
  const who = n.fromName || "Someone";
  switch (n.type) {
    case "kudos":
      return `${who} gave you props`;
    case "comment":
      return `${who} commented on your activity`;
    case "follow":
      return `${who} started following you`;
    case "follow_request":
      return n.fromInvite
        ? `${who} joined from your invite and asked to follow you`
        : `${who} asked to follow you`;
    case "follow_accepted":
      return `${who} accepted your follow request`;
    case "challenge_milestone":
      return "You hit a challenge milestone";
    case "circle_focus_backed":
      return "A Circle member cheered you on";
    case "circle_milestone":
      return `${who} hit a milestone`;
    case "circle_needs_support":
      return `${who} could use a nudge`;
    case "circle_joined":
      return `${who} joined your circle`;
    case "circle_routine_shared":
      return `${who} shared a routine`;
    case "circle_meetup":
      return `${who} planned a meet-up`;
    case "circle_meetup_cancelled":
      return `${who} called off a meet-up`;
    case "circle_meetup_reminder":
      return "A meet-up you’re in is coming up";
    case "circle_handed_on":
      return "Your circle’s owner left, so you look after it now";
    case "space_post_like":
      return `${who} gave your space post props`;
    case "space_post_comment":
      return `${who} commented on your space post`;
    case "invite_joined":
      return `${who} joined from your invite. You follow each other now`;
    case "league_result":
      return "Your league week is over";
    case "post_kept_private":
      return "One of your sessions stayed private to you";
    case "moderation_decision":
      return "Something changed about what you posted";
    case "report_outcome":
      return "Thanks for your report. We looked at it.";
    default:
      return who;
  }
}

/**
 * A row's sentence, with the name it opens on apart from the rest so the
 * row can set it in bold. The server writes the two together; a sentence
 * that does not open on the sender's name stays whole.
 *
 * `sport` is what the post was, once it has been read: "commented on your
 * run" where the server could only say "activity".
 */
export function inboxSentence(
  n: NotificationItem,
  sport?: InboxSport
): { name?: string; say: string } {
  // Never echo an older focus message that might name a member or goal.
  const whole =
    n.type === "circle_focus_backed"
      ? fallbackMessage(n)
      : n.message || fallbackMessage(n);
  const name =
    isFromPerson(n) && n.fromName && whole.startsWith(`${n.fromName} `)
      ? n.fromName
      : undefined;
  let say = name ? whole.slice(name.length + 1) : whole;
  if (n.type === "comment" && sport)
    say = say.replace(
      /\bon your activity$/,
      `on your ${sport === "run" ? "run" : "workout"}`
    );
  return { name, say };
}

const DAY_MS = 86_400_000;

/** How many of the reader's own days ago: 0 for today. */
function daysAgo(date: Date, now: Date): number {
  const at = (d: Date) => parseLocalDate(localDateString(d)).getTime();
  return Math.round((at(now) - at(date)) / DAY_MS);
}

/** "26 min ago", "15 h ago" on the day itself, then "yesterday", the day's
 *  name within the week, and its date after that. */
export function inboxTime(date: Date, now: Date = new Date()): string {
  const days = daysAgo(date, now);
  if (days <= 0) {
    const min = Math.floor((now.getTime() - date.getTime()) / 60_000);
    if (min < 1) return "just now";
    return min < 60 ? `${min} min ago` : `${Math.floor(min / 60)} h ago`;
  }
  if (days === 1) return "yesterday";
  if (days < 7) return formatWeekday(date);
  return date.getFullYear() === now.getFullYear()
    ? formatDayMonth(date)
    : formatDayMonthYear(date);
}

/** Today's rows, and the rest. One still being stamped by the server has
 *  only just happened. */
export function inboxDays(
  items: readonly NotificationItem[],
  now: Date = new Date()
): { today: NotificationItem[]; earlier: NotificationItem[] } {
  const today: NotificationItem[] = [];
  const earlier: NotificationItem[] = [];
  for (const n of items)
    (!n.createdAt || daysAgo(n.createdAt, now) <= 0 ? today : earlier).push(n);
  return { today, earlier };
}

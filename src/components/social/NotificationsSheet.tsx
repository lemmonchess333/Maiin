import { useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  MessageCircle,
  UserPlus,
  UserCheck,
  Bell,
  Users,
  HeartHandshake,
  ClipboardList,
  Medal,
  CalendarClock,
  CalendarX,
  type LucideIcon,
} from "lucide-react";
import { PropsIcon, type TroposIcon } from "@/components/icons/TroposIcons";
import { BottomSheet } from "@/components/ui/BottomSheet";
import { Spinner } from "@/components/ui/Spinner";
import { EmptyState } from "@/components/ui/EmptyState";
import { THEME } from "@/lib/theme";
import { haptic } from "@/lib/haptic";
import { getTimeAgo } from "@/lib/timeAgo";
import type {
  NotificationItem,
  NotificationType,
} from "@/hooks/useNotifications";
import { notificationTarget } from "@/lib/notificationTarget";
import { useFollowRequests } from "@/hooks/useFollowRequests";
import FollowRequestAnswer from "@/components/social/FollowRequestAnswer";
import { PRESS_CARD } from "@/components/ui/buttonClasses";
import { cn } from "@/lib/utils";

/**
 * The in-app notification tray (kudos / comment / follow / milestone).
 * Presentational — the subscription + unread/last-seen logic lives in
 * `useNotifications`, owned by the Social page, so this is testable with
 * injected items.
 *
 * Tapping a row opens what it is about (`notificationTarget`): props and
 * a comment open the post, a session's or a Space's, and the rest the
 * profile of whoever acted.
 *
 * A follow request still waiting is answered on its row, with People's
 * Accept and Decline (`useFollowRequests`, read only while the tray is open
 * with a request in it). The row itself still opens the asker's profile.
 */

const TYPE_ICON: Record<
  NotificationType,
  { Icon: LucideIcon | TroposIcon; color: string }
> = {
  kudos: { Icon: PropsIcon, color: THEME.chrome.text },
  comment: { Icon: MessageCircle, color: THEME.chrome.text },
  follow: { Icon: UserPlus, color: THEME.chrome.text },
  follow_request: { Icon: UserPlus, color: THEME.chrome.text },
  follow_accepted: { Icon: UserCheck, color: THEME.chrome.text },
  challenge_milestone: { Icon: Medal, color: THEME.chrome.text },
  circle_focus_backed: { Icon: Users, color: THEME.chrome.text },
  circle_milestone: { Icon: Medal, color: THEME.chrome.text },
  circle_needs_support: { Icon: HeartHandshake, color: THEME.chrome.text },
  circle_joined: { Icon: UserPlus, color: THEME.chrome.text },
  circle_routine_shared: { Icon: ClipboardList, color: THEME.chrome.text },
  circle_meetup: { Icon: CalendarClock, color: THEME.chrome.text },
  circle_meetup_cancelled: { Icon: CalendarX, color: THEME.chrome.text },
  circle_meetup_reminder: { Icon: CalendarClock, color: THEME.chrome.text },
  circle_handed_on: { Icon: Users, color: THEME.chrome.text },
  // SOC-P2g — space-post engagement, in neutral chrome like every other
  // social notification (coral is strictly reserved for running).
  space_post_like: { Icon: PropsIcon, color: THEME.chrome.text },
  space_post_comment: { Icon: MessageCircle, color: THEME.chrome.text },
  invite_joined: { Icon: UserCheck, color: THEME.chrome.text },
  // Soc15 call 3: the league's result, in the chrome's colour as every
  // other row without a domain of its own.
  league_result: { Icon: Medal, color: THEME.chrome.text },
};

/** Fallback copy when the server didn't store a pre-built `message`. */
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
      return n.message || "You hit a challenge milestone";
    case "circle_focus_backed":
      // Generic by design (SOCIAL-FOCUS-01): never the backer's name,
      // never the focus.
      return "A Circle member backed your weekly focus";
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
      // From the meet-up, not a person: never a name.
      return n.message || "A meet-up you’re in is coming up";
    case "circle_handed_on":
      // From the Circle, not a person: never a name.
      return n.message || "Your circle’s owner left, so you look after it now";
    case "space_post_like":
      return `${who} gave your space post props`;
    case "space_post_comment":
      return `${who} commented on your space post`;
    case "invite_joined":
      return `${who} joined from your invite. You follow each other now`;
    case "league_result":
      return "Your league week is over";
    default:
      return who;
  }
}

export default function NotificationsSheet({
  open,
  onOpenChange,
  items,
  loading,
  error = false,
  onRetry,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  items: NotificationItem[];
  loading: boolean;
  /** NOTIFICATION-TRUST-01: a failed read renders a truthful unavailable
   *  state with a Try again action — never the "No notifications yet"
   *  empty state. */
  error?: boolean;
  onRetry?: () => void;
}) {
  const navigate = useNavigate();
  const followRequests = useFollowRequests(
    open && items.some((n) => n.type === "follow_request")
  );
  const waiting = new Set(followRequests.requests.map((r) => r.uid));
  /* What was said on a row here, so it reads as done. A failed answer
     says so in a toast and leaves the request waiting, buttons and all. */
  const [answered, setAnswered] = useState<
    Record<string, "Accepted" | "Declined">
  >({});
  const answer = async (uid: string, accept: boolean) => {
    const done = accept
      ? await followRequests.accept(uid)
      : await followRequests.decline(uid);
    if (done)
      setAnswered((was) => ({
        ...was,
        [uid]: accept ? "Accepted" : "Declined",
      }));
  };

  return (
    <BottomSheet open={open} onOpenChange={onOpenChange} title="Notifications">
      <div className="overflow-y-auto min-h-0 px-[16px] pb-6">
        {loading ? (
          <div className="flex justify-center py-10">
            <Spinner />
          </div>
        ) : error ? (
          <EmptyState
            compact
            icon={Bell}
            accent="hsl(var(--warning))"
            headline="Notifications unavailable"
            sub="Couldn’t load your notifications. Check your connection and try again."
            action={
              onRetry
                ? { label: "Try again", onClick: onRetry, variant: "secondary" }
                : undefined
            }
          />
        ) : items.length === 0 ? (
          <EmptyState
            compact
            icon={Bell}
            headline="No notifications yet"
            sub="Props and comments on your sessions, and news from your circles and spaces, show up here."
          />
        ) : (
          <ul>
            {items.map((n) => {
              const { Icon, color } = TYPE_ICON[n.type] ?? {
                Icon: Bell,
                color: THEME.chrome.muted,
              };
              const asker = n.type === "follow_request" ? n.fromUserId : "";
              const said = asker ? answered[asker] : undefined;
              return (
                /* The answers sit beside the row's button, never in it;
                   at large text they wrap under it. */
                <li
                  key={n.id}
                  className="row-divider flex flex-wrap items-center gap-x-3 [--row-start:32px] [--row-end:0px]"
                >
                  <button
                    type="button"
                    onClick={() => {
                      haptic();
                      onOpenChange(false);
                      const target = notificationTarget(n);
                      if (target?.state) {
                        navigate(target.to, { state: target.state });
                      } else if (target) {
                        navigate(target.to);
                      }
                    }}
                    className={cn(
                      "flex min-h-[44px] min-w-[min(12em,100%)] flex-1 items-center gap-3 py-3 text-left",
                      PRESS_CARD
                    )}
                  >
                    <Icon
                      className="size-5 shrink-0"
                      style={{ color }}
                      aria-hidden="true"
                    />
                    <div className="flex-1 min-w-0">
                      <p className="text-sm text-foreground leading-snug">
                        {n.message || fallbackMessage(n)}
                      </p>
                      {n.createdAt && (
                        <p className="text-micro text-muted-foreground mt-0.5">
                          {getTimeAgo(n.createdAt)}
                        </p>
                      )}
                    </div>
                  </button>
                  {said ? (
                    <p className="ml-auto py-2 text-sm text-muted-foreground">
                      {said}
                    </p>
                  ) : (
                    asker &&
                    waiting.has(asker) && (
                      <div className="ml-auto py-2">
                        <FollowRequestAnswer
                          name={n.fromName || "Someone"}
                          onAccept={() => void answer(asker, true)}
                          onDecline={() => void answer(asker, false)}
                        />
                      </div>
                    )
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </BottomSheet>
  );
}

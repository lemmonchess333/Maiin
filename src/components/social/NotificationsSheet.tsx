import { useEffect, useMemo, useState, type ReactNode } from "react";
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
import { PRESS_CARD, SHEET_TILE } from "@/components/ui/buttonClasses";
import BlockAwareAvatar from "@/components/social/BlockAwareAvatar";
import SectionHeading from "@/components/ui/SectionHeading";
import { localDateString } from "@/lib/dateHelpers";
import { doc, getDoc } from "firebase/firestore";
import { db } from "@/lib/firebase";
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

/** The photo of everyone who did something in the tray, from their public
 *  profile: one read a person, while the tray is open (mockup). */
function useFaces(uids: string[]): Record<string, string | undefined> {
  const [faces, setFaces] = useState<Record<string, string | undefined>>({});
  const key = uids.join(",");
  useEffect(() => {
    let live = true;
    void Promise.all(
      key
        .split(",")
        .filter(Boolean)
        .map(async (uid) => {
          const snap = await getDoc(
            doc(db, "users", uid, "public", "profile")
          ).catch(() => null);
          const url: unknown = snap?.data()?.photoURL;
          return [uid, typeof url === "string" ? url : undefined] as const;
        })
    ).then((found) => {
      if (live) setFaces(Object.fromEntries(found));
    });
    return () => {
      live = false;
    };
  }, [key]);
  return faces;
}

/** Who did it, by face, with what they did in its corner. From the app and
 *  not a person, the icon alone on a disc the same size. */
function Actor({
  item,
  photoURL,
  children,
}: {
  item: NotificationItem;
  photoURL: string | undefined;
  children: ReactNode;
}) {
  if (!item.fromUserId)
    return (
      <span className="flex size-11 shrink-0 items-center justify-center rounded-full bg-muted [&_svg]:size-5">
        {children}
      </span>
    );
  return (
    <span className="relative shrink-0">
      <BlockAwareAvatar
        uid={item.fromUserId}
        photoURL={photoURL}
        displayName={item.fromName}
        size="lg"
      />
      <span className="absolute -bottom-1 -right-1 flex size-[22px] items-center justify-center rounded-full bg-card shadow-[var(--ds-shadow-pill)] dark:bg-muted [&_svg]:size-3.5">
        {children}
      </span>
    </span>
  );
}

/** The line, with the name it opens on in bold: it is what is looked for. */
function Line({ item }: { item: NotificationItem }) {
  const text = item.message || fallbackMessage(item);
  const who = item.fromName;
  if (!who || !text.startsWith(who)) return <>{text}</>;
  return (
    <>
      <span className="font-semibold">{who}</span>
      {text.slice(who.length)}
    </>
  );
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
  /* Mockup: what waits for an answer first, then the rest by day. */
  const requests = items.filter(
    (n) =>
      n.type === "follow_request" &&
      (waiting.has(n.fromUserId) || answered[n.fromUserId])
  );
  const today = localDateString();
  const rest = items.filter((n) => !requests.includes(n));
  const isToday = (n: NotificationItem) =>
    !n.createdAt || localDateString(n.createdAt) === today;
  const groups = [
    { title: "Follow requests", items: requests },
    { title: "Today", items: rest.filter(isToday) },
    { title: "Earlier", items: rest.filter((n) => !isToday(n)) },
  ].filter((g) => g.items.length > 0);
  const faces = useFaces(
    useMemo(
      () =>
        open
          ? [...new Set(items.map((n) => n.fromUserId).filter(Boolean))]
          : [],
      [open, items]
    )
  );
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
          <div className="space-y-5 pt-4">
            {groups.map((group) => (
              <section key={group.title} className="space-y-2">
                <SectionHeading size="compact">{group.title}</SectionHeading>
                <ul className={cn("overflow-hidden rounded-2xl", SHEET_TILE)}>
                  {group.items.map((n) => {
                    const { Icon, color } = TYPE_ICON[n.type] ?? {
                      Icon: Bell,
                      color: THEME.chrome.muted,
                    };
                    const asker = group.items === requests ? n.fromUserId : "";
                    const said = asker ? answered[asker] : undefined;
                    return (
                      <li key={n.id} className="row-divider [--row-start:72px]">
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
                            "flex min-h-[44px] w-full items-center gap-3 px-4 py-3 text-left",
                            PRESS_CARD
                          )}
                        >
                          <Actor item={n} photoURL={faces[n.fromUserId]}>
                            <Icon style={{ color }} aria-hidden="true" />
                          </Actor>
                          <div className="min-w-0 flex-1">
                            <p className="text-sm leading-snug text-foreground">
                              <Line item={n} />
                            </p>
                            {n.createdAt && (
                              <p className="mt-0.5 text-micro text-muted-foreground">
                                {getTimeAgo(n.createdAt)}
                              </p>
                            )}
                          </div>
                          {said && (
                            <span className="text-sm text-muted-foreground">
                              {said}
                            </span>
                          )}
                        </button>
                        {asker && !said && (
                          <div className="px-4 pb-4 [&>div>button]:flex-1">
                            <FollowRequestAnswer
                              name={n.fromName || "Someone"}
                              onAccept={() => void answer(asker, true)}
                              onDecline={() => void answer(asker, false)}
                            />
                          </div>
                        )}
                      </li>
                    );
                  })}
                </ul>
              </section>
            ))}
          </div>
        )}
      </div>
    </BottomSheet>
  );
}

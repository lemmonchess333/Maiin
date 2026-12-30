import {
  Bell,
  CalendarClock,
  CalendarX,
  ClipboardList,
  Flag,
  HeartHandshake,
  Lock,
  Medal,
  Megaphone,
  MessageCircle,
  Shield,
  UserCheck,
  UserPlus,
  Users,
  type LucideIcon,
} from "lucide-react";
import { PropsIcon, type TroposIcon } from "@/components/icons/TroposIcons";
import { LineBar, WordBar } from "@/components/LoadingSkeleton";
import BlockAwareAvatar from "@/components/social/BlockAwareAvatar";
import type {
  NotificationItem,
  NotificationType,
} from "@/hooks/useNotifications";
import type { InboxDetail } from "@/lib/inboxDetails";
import { inboxSentence, inboxTime, isFromPerson } from "@/lib/inboxLine";
import { cn } from "@/lib/utils";

const TYPE_ICON: Record<NotificationType, LucideIcon | TroposIcon> = {
  kudos: PropsIcon,
  comment: MessageCircle,
  follow: UserPlus,
  follow_request: UserPlus,
  follow_accepted: UserCheck,
  challenge_milestone: Medal,
  circle_focus_backed: Megaphone,
  circle_milestone: Medal,
  circle_needs_support: HeartHandshake,
  circle_joined: UserPlus,
  circle_routine_shared: ClipboardList,
  circle_meetup: CalendarClock,
  circle_meetup_cancelled: CalendarX,
  circle_meetup_reminder: CalendarClock,
  circle_handed_on: Users,
  space_post_like: PropsIcon,
  space_post_comment: MessageCircle,
  invite_joined: UserCheck,
  league_result: Medal,
  post_kept_private: Lock,
  moderation_decision: Shield,
  report_outcome: Flag,
};

/**
 * One line of news: whose, what they did, and what it was about.
 *
 * A person has their face, with a small mark on it for the kind of news in
 * the colour of the session it is about: coral for a run, purple for a
 * workout, plain for the rest. News from nobody has a plain icon there. The
 * dot at the far right is news since the inbox was last open.
 */
export default function InboxRow({
  item,
  about: post,
  photo,
  fresh,
  onOpen,
}: {
  item: NotificationItem;
  /** Undefined while it is read: its place is held. */
  about: InboxDetail | undefined;
  photo: string | undefined;
  fresh: boolean;
  onOpen: () => void;
}) {
  const cheer = item.type === "circle_focus_backed";
  const about: InboxDetail | undefined = cheer
    ? { title: "Weekly focus" }
    : post;
  const opens = !cheer && item.type !== "report_outcome";
  const Icon = TYPE_ICON[item.type] ?? Bell;
  const { name, say } = inboxSentence(item, about?.sport);
  /* A comment's last word is the run or the workout, once it is read: a
     grey one until then, so the line does not break and close up again. */
  const reading = about === undefined && say.endsWith(" activity");
  const when = item.createdAt ? inboxTime(item.createdAt) : "just now";
  return (
    <li className="group/row">
      <button
        type="button"
        disabled={!opens}
        onClick={opens ? onOpen : undefined}
        className="flex w-full items-center gap-[12px] pl-[12px] text-left transition-colors active:bg-muted/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary"
      >
        {isFromPerson(item) ? (
          <span className="relative shrink-0" aria-hidden="true">
            <BlockAwareAvatar
              uid={item.fromUserId}
              photoURL={photo}
              displayName={item.fromName}
              size="lg"
              className="size-[44px]"
            />
            <span
              data-sport={about?.sport}
              className={cn(
                "absolute -bottom-[2px] -right-[4px] flex size-[22px] items-center justify-center rounded-full ring-2 ring-card transition-colors duration-200",
                about?.sport === "run"
                  ? "bg-running-fill text-white"
                  : about?.sport === "lift"
                    ? "bg-lifting-fill text-white"
                    : "bg-background text-foreground"
              )}
            >
              <Icon className="size-[13px]" strokeWidth={2.4} />
            </span>
          </span>
        ) : (
          <span
            aria-hidden="true"
            className="flex size-[44px] shrink-0 items-center justify-center rounded-full bg-muted text-foreground"
          >
            <Icon className="size-[22px]" />
          </span>
        )}
        <span className="flex min-h-[68px] min-w-0 flex-1 items-center gap-[10px] border-b border-border py-2.5 pr-[14px] group-last/row:border-b-0">
          <span className="@container min-w-0 flex-1">
            <span className="block text-sm leading-snug text-foreground break-words">
              {name && <b className="font-bold">{name}</b>}
              {name && " "}
              {reading ? (
                <>
                  {say.slice(0, -"activity".length)}
                  <span className="sr-only">activity</span>
                  <WordBar className="h-[0.75em] w-[2em] rounded-full align-middle" />
                </>
              ) : (
                say
              )}
            </span>
            {about?.comment ? (
              /* One line, the comment giving way to the time. In large text
                 the comment has two of its own and the time stands under. */
              <span className="part-in mt-0.5 flex text-xs text-muted-foreground @max-[13em]:block">
                <span className="min-w-0 truncate text-foreground/80 @max-[13em]:line-clamp-2 @max-[13em]:whitespace-normal">
                  “{about.comment}”
                </span>
                <span className="shrink-0 whitespace-pre @max-[13em]:hidden">
                  {" · "}
                </span>
                <span className="shrink-0">{when}</span>
              </span>
            ) : (
              <span className="mt-0.5 block text-xs text-muted-foreground break-words">
                {about === undefined ? (
                  <LineBar thin text="mr-2 inline-block" className="w-20" />
                ) : (
                  about.title && (
                    <span className="part-in">
                      <span className="text-foreground/80">{about.title}</span>
                      {"\u00a0· "}
                    </span>
                  )
                )}
                <span className="whitespace-nowrap">{when}</span>
              </span>
            )}
          </span>
          {/* Its place is kept, so a row reads the same once it is seen. */}
          <span
            className={cn(
              "size-[9px] shrink-0 rounded-full",
              fresh && "bg-lifting"
            )}
          >
            {fresh && <span className="sr-only">New</span>}
          </span>
        </span>
      </button>
    </li>
  );
}

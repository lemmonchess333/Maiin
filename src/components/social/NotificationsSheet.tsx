import { useEffect, useState, type ReactNode } from "react";
import { useNavigate } from "react-router-dom";
import { AnimatePresence, m } from "framer-motion";
import { Bell, ChevronRight, Settings } from "lucide-react";
import { LineBar, Skeleton } from "@/components/LoadingSkeleton";
import FollowRequestCard from "@/components/social/FollowRequestCard";
import InboxRow from "@/components/social/InboxRow";
import { BottomSheet, SheetDisc } from "@/components/ui/BottomSheet";
import { Button } from "@/components/ui/Button";
import Card from "@/components/ui/Card";
import { Collapse } from "@/components/ui/Collapse";
import { EmptyState } from "@/components/ui/EmptyState";
import SectionHeading from "@/components/ui/SectionHeading";
import type { useFollowRequests } from "@/hooks/useFollowRequests";
import { useInboxDetails } from "@/hooks/useInboxDetails";
import { useMotionSafe } from "@/hooks/useMotionSafe";
import type { NotificationItem } from "@/hooks/useNotifications";
import { haptic } from "@/lib/haptic";
import { inboxDays } from "@/lib/inboxLine";
import { DURATION_BASE, EASE_OUT } from "@/lib/motion";
import { notificationTarget } from "@/lib/notificationTarget";
import { FOLLOW_REQUESTS_SHOWN } from "@/lib/socialApi";

/** The requests shown here. The rest are in People, where the whole list
 *  already is. */
const REQUESTS_SHOWN = 2;
/** How long the list waits for the requests, so they do not push it down
 *  as they arrive. They are read before the bell is tapped, so it rarely
 *  waits at all. */
const REQUESTS_WAIT_MS = 1500;

function Group({
  title,
  count,
  children,
}: {
  title: string;
  count?: string;
  children: ReactNode;
}) {
  return (
    <section aria-label={title} className="pt-6 first:pt-1">
      <div className="mb-2.5 flex flex-wrap items-baseline justify-between gap-x-3">
        <SectionHeading>{title}</SectionHeading>
        {count && <p className="text-sm text-muted-foreground">{count}</p>}
      </div>
      <Card tone="flat" padded={false} className="overflow-hidden">
        {children}
      </Card>
    </section>
  );
}

/** The list's own shape while it is read. */
function InboxSkeleton() {
  return (
    <div role="status" aria-label="Loading notifications" className="pt-1">
      <LineBar thin text="mb-2.5 text-h3" className="w-20" />
      <Card tone="flat" padded={false} className="overflow-hidden">
        {[0, 1, 2, 3, 4].map((row) => (
          <div
            key={row}
            className="group/row flex items-center gap-[12px] pl-[12px]"
          >
            <Skeleton className="size-[44px] shrink-0 rounded-full" />
            <div className="min-h-[68px] flex-1 border-b border-border py-2.5 group-last/row:border-b-0">
              <LineBar
                thin
                text="text-base leading-snug"
                className="w-48 max-w-full"
              />
              <LineBar thin text="mt-0.5 text-sm" className="w-32" />
            </div>
          </div>
        ))}
      </Card>
    </div>
  );
}

/**
 * The inbox: a sheet over Together (owner, 26 December 2026, §14bb).
 *
 * People waiting for an answer come first, from the requests themselves, so
 * an old one is never lost under newer news. Then Today, and Earlier.
 * Tapping a row opens what it is about (`notificationTarget`).
 *
 * The live list, what has been seen and the requests are the Social page's;
 * what a row is about, and the faces, are read here once it is open.
 */
export default function NotificationsSheet({
  open,
  onOpenChange,
  items,
  loading,
  error = false,
  onRetry,
  newSince,
  followRequests,
  onSeeRequests,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  items: NotificationItem[];
  loading: boolean;
  /** NOTIFICATION-TRUST-01: a failed read says so and offers Try again,
   *  and is never drawn as an inbox with nothing in it. */
  error?: boolean;
  onRetry?: () => void;
  /** When the inbox was last open. The dots stay for the whole visit:
   *  opening it clears the bell, not what this visit is for. */
  newSince: number;
  followRequests: ReturnType<typeof useFollowRequests>;
  /** Opens People, whose list holds every request. */
  onSeeRequests: () => void;
}) {
  const navigate = useNavigate();
  const motionSafe = useMotionSafe();
  const { requests, status, reload, answer, dismiss } = followRequests;
  const { about, photo } = useInboxDetails(items);

  /* Answered on this visit. The card has said how it went, so the news that
     they asked does not turn up in the list as it goes. */
  const [answered, setAnswered] = useState<ReadonlySet<string>>(new Set());
  const [accepted, setAccepted] = useState<ReadonlySet<string>>(new Set());

  const asked = new Map(
    items
      .filter((n) => n.type === "follow_request")
      .map((n) => [n.fromUserId, n] as const)
  );
  const [waited, setWaited] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setWaited(true), REQUESTS_WAIT_MS);
    return () => clearTimeout(timer);
  }, []);
  const holding =
    loading || (status === "loading" && asked.size > 0 && !waited);

  const waiting = new Set(requests.map((r) => r.uid));
  const news = items.filter(
    (n) =>
      n.type !== "follow_request" ||
      (!waiting.has(n.fromUserId) && !answered.has(n.fromUserId))
  );
  const { today, earlier } = inboxDays(news);

  const go = (to: string, state?: object) => {
    haptic();
    onOpenChange(false);
    if (state) navigate(to, { state });
    else navigate(to);
  };
  const rows = (list: NotificationItem[]) => (
    <ul>
      {list.map((n) => (
        <InboxRow
          key={n.id}
          item={n}
          about={about(n)}
          photo={photo(n.fromUserId)}
          fresh={!n.createdAt || n.createdAt.getTime() > newSince}
          onOpen={() => {
            const target = notificationTarget(n);
            if (target) go(target.to, target.state);
            else {
              haptic();
              onOpenChange(false);
            }
          }}
        />
      ))}
    </ul>
  );

  const left = requests.length - accepted.size;
  const many = (n: number) => (n >= FOLLOW_REQUESTS_SHOWN ? `${n}+` : `${n}`);
  const requestCards = () => (
    <Group
      title="Waiting for you"
      count={
        left > 0
          ? `${many(left)} ${left === 1 ? "request" : "requests"}`
          : undefined
      }
    >
      <ul>
        <AnimatePresence initial={false}>
          {requests.slice(0, REQUESTS_SHOWN).map((r) => (
            <m.li
              key={r.uid}
              className="overflow-hidden border-b border-border last:border-b-0"
              initial={motionSafe({ height: 0, opacity: 0 })}
              animate={{ height: "auto", opacity: 1 }}
              exit={motionSafe({ height: 0, opacity: 0 })}
              transition={{ duration: DURATION_BASE, ease: EASE_OUT }}
            >
              <FollowRequestCard
                request={r}
                fromInvite={asked.get(r.uid)?.fromInvite === true}
                onAnswer={async (accept) => {
                  const saved = await answer(r.uid, accept);
                  if (saved) {
                    setAnswered((was) => new Set(was).add(r.uid));
                    if (accept) setAccepted((was) => new Set(was).add(r.uid));
                  }
                  return saved;
                }}
                onDone={() => {
                  dismiss(r.uid);
                  setAccepted((was) => {
                    const next = new Set(was);
                    next.delete(r.uid);
                    return next;
                  });
                }}
                onOpen={() => go(`/user/${encodeURIComponent(r.uid)}`)}
              />
            </m.li>
          ))}
        </AnimatePresence>
      </ul>
      {requests.length > REQUESTS_SHOWN && (
        <button
          type="button"
          onClick={() => {
            onOpenChange(false);
            onSeeRequests();
          }}
          className="flex min-h-[52px] w-full items-center justify-between gap-3 border-t border-border px-[14px] py-2 text-left text-base font-semibold text-foreground transition-colors active:bg-muted/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary"
        >
          See all {many(left)} requests
          <ChevronRight
            aria-hidden="true"
            className="size-5 shrink-0 text-muted-foreground"
          />
        </button>
      )}
    </Group>
  );

  return (
    <BottomSheet
      open={open}
      onOpenChange={onOpenChange}
      title="Notifications"
      actions={
        <SheetDisc
          label="Notification settings"
          icon={Settings}
          onClick={() => go("/settings/notifications")}
        />
      }
    >
      <div className="min-h-0 overflow-y-auto px-[16px] pb-6">
        {holding ? (
          <InboxSkeleton />
        ) : (
          <>
            <Collapse open={requests.length > 0}>{requestCards}</Collapse>
            {status === "failed" && (
              <div className="mb-1 mt-1 flex flex-wrap items-center justify-between gap-3 rounded-xl bg-card p-[14px] surface-flat">
                <p className="min-w-min flex-1 text-sm text-muted-foreground">
                  Couldn’t load your follow requests.
                </p>
                <Button variant="secondary" onClick={reload}>
                  Try again
                </Button>
              </div>
            )}
            {error ? (
              <EmptyState
                compact
                icon={Bell}
                headline="Couldn’t load these"
                sub="Check your connection and try again."
                action={
                  onRetry
                    ? {
                        label: "Try again",
                        onClick: onRetry,
                        variant: "secondary",
                      }
                    : undefined
                }
              />
            ) : today.length > 0 || earlier.length > 0 ? (
              <>
                {today.length > 0 && <Group title="Today">{rows(today)}</Group>}
                {earlier.length > 0 && (
                  <Group title="Earlier">{rows(earlier)}</Group>
                )}
              </>
            ) : (
              requests.length === 0 && (
                <EmptyState
                  compact
                  icon={Bell}
                  headline="Nothing new yet"
                  sub="Props and comments on your sessions, and news from your circles and spaces, show up here."
                />
              )
            )}
          </>
        )}
      </div>
    </BottomSheet>
  );
}

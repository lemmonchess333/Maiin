import {
  useState,
  useEffect,
  useMemo,
  useCallback,
  useSyncExternalStore,
} from "react";
import { readString, writeString } from "@/lib/localStore";
import {
  collection,
  query,
  orderBy,
  limit,
  onSnapshot,
  type Timestamp,
} from "firebase/firestore";
import { db } from "@/lib/firebase";
import { useUid } from "@/lib/auth";
import { useBlockedUsers } from "./useBlockedUsers";
import { forgetFollowState } from "./useFollowState";

/**
 * In-app reader for social notifications (the types are listed below). The
 * docs are written SERVER-SIDE only — by the callables and triggers that
 * call `createNotification`
 * (functions/lib/socialFanout.js) into `notifications/{uid}/items`. Until
 * this hook + NotificationsSheet shipped, those writes had no client reader,
 * so kudos/comments were invisible to the recipient — a broken engagement
 * loop. This closes it.
 *
 * Read state: the Firestore rule allows read + delete but NOT update on the
 * notification doc, so we can't flip a per-doc `read` flag from the client.
 * Instead a localStorage last-seen pointer: the unread BADGE counts items
 * newer than the last time the user opened the tray. That's exactly the
 * badge semantics the category leaders use, and it needs no write
 * permission.
 *
 * Two readers show it: the bell on Social, with its count, and the Social
 * tab's dot (`Layout`, App1 Q34), so that someone's props, comment or
 * follow request is seen from any tab. Both share ONE live Firestore
 * subscription per signed-in uid (ref-counted, torn down as soon as the
 * last reader unmounts). Opening the tray clears both: the pointer goes to
 * storage for the next launch and out as `SEEN_EVENT` to every reader
 * mounted now.
 */

/** Every type the tray shows. A stored type outside this list is dropped
 *  on read, so the server's list (VALID_NOTIFICATION_TYPES in
 *  functions/lib/socialFanout.js) is pinned to it by
 *  notificationTypes.cross.test.ts: a type the server sends and the tray
 *  does not know would never be seen. */
export const TRAY_NOTIFICATION_TYPES = [
  "kudos",
  "comment",
  "follow",
  // Polish2 — someone asked to follow the recipient. The row opens the
  // asker's profile, where it can be accepted.
  "follow_request",
  // The person the recipient asked to follow said yes. The row opens
  // their profile, which the recipient now follows.
  "follow_accepted",
  "challenge_milestone",
  // SOCIAL-FOCUS-01 — a Circle member backed the recipient's weekly
  // focus. Deliberately generic: the copy never names the backer or
  // the focus, and the tray row doesn't deep-link to a profile.
  "circle_focus_backed",
  // CIRCLE-ACTIVITY-NOTIFICATIONS — a co-member published a high-signal
  // Circle event. Named (the recipient already sees them in the shared
  // timeline) and deep-links to the actor's profile.
  "circle_milestone",
  "circle_needs_support",
  "circle_joined",
  "circle_routine_shared",
  // Run26 call 4 — a co-member planned a meet-up in the recipient's
  // Circle, or called off one the recipient said they were in for. Named;
  // the row opens Together, where the Circle shows it.
  "circle_meetup",
  "circle_meetup_cancelled",
  // Run27 call 10 — a meet-up the recipient said they're in for starts in
  // about 24 hours. From the meet-up, not a person: it names nobody, and
  // the row opens Together.
  "circle_meetup_reminder",
  // A Circle's owner left and the Circle passed to the recipient, who
  // joined earliest. From the Circle, not a person: it names nobody and no
  // Circle, and the row opens Together.
  "circle_handed_on",
  // SOC-P2g — Space-post engagement: props / a comment on the
  // recipient's space post. Rows open the post (the Space when the row
  // carries no post id), not the actor's profile.
  "space_post_like",
  "space_post_comment",
  // Soc15 — someone joined from the recipient's invite, and the two now
  // follow each other: a recipient who takes followers without approving
  // them. One who approves gets a follow_request marked fromInvite instead
  // (Soc15 call 4 and its STATUS line). The row opens their profile.
  "invite_joined",
  // Soc15 call 3 — how the recipient's league week went. From the league,
  // not a person: no sender, and the row opens the league.
  "league_result",
  // The recipient has shared the day's most posts, so one stayed private to
  // them. From Tropos: no sender, and the row opens the post.
  "post_kept_private",
  // What a moderator decided about something the recipient wrote, their
  // profile or their account. From Tropos: no sender, and the row opens
  // Support & legal, where support's address is.
  "moderation_decision",
  // That a report the recipient made is settled. From Tropos: no sender and
  // nobody named, and the row opens nothing.
  "report_outcome",
] as const;

export type NotificationType = (typeof TRAY_NOTIFICATION_TYPES)[number];

export interface NotificationItem {
  id: string;
  type: NotificationType;
  fromUserId: string;
  fromName?: string;
  activityId?: string;
  commentId?: string;
  /** SOC-P2g — present on space_post_* types, with `postId`: the row
   *  opens that post in that Space. */
  spaceId?: string;
  postId?: string;
  message?: string;
  /** On a follow_request: the asker joined from the recipient's invite
   *  (Soc15 call 4 and its STATUS line), and the row says so. */
  fromInvite?: boolean;
  /** Resolved server timestamp; null only in the brief pending window. */
  createdAt: Date | null;
}

// NOTIFICATION-TRUST-01: last-seen is scoped BY uid. A shared browser
// can't prove which account wrote an unscoped value, so account B must
// not inherit account A's "seen" pointer.
const LAST_SEEN_KEY_PREFIX = "tropos-notif-last-seen";
function lastSeenKey(uid: string): string {
  return `${LAST_SEEN_KEY_PREFIX}:${uid}`;
}

/** Sent when one reader marks the tray seen, so the others clear with it.
 *  Carries the account, and a reader acts only on its own. */
const SEEN_EVENT = "tropos:notifications-seen";
interface SeenDetail {
  uid: string;
  ms: number;
}
// Bound the per-client subscription regardless of how active the user's
// social graph is — the tray shows the most recent slice, older history
// is not a use case worth streaming.
const NOTIF_CAP = 50;

const VALID_TYPES: ReadonlySet<string> = new Set<string>(
  TRAY_NOTIFICATION_TYPES
);

/** Pure: count items strictly newer than the last-seen instant. */
export function countUnread(
  items: NotificationItem[],
  lastSeenMs: number
): number {
  return items.reduce((n, it) => {
    const t = it.createdAt ? it.createdAt.getTime() : Date.now();
    return t > lastSeenMs ? n + 1 : n;
  }, 0);
}

function readLastSeenMs(uid: string | undefined): number {
  if (typeof window === "undefined" || !uid) return 0;
  const raw = readString(lastSeenKey(uid));
  // Malformed value fails CLOSED to never-seen (0) rather than NaN.
  const ms = raw ? new Date(raw).getTime() : 0;
  return Number.isFinite(ms) ? ms : 0;
}

interface TraySnapshot {
  answered: boolean;
  items: NotificationItem[];
  /** NOTIFICATION-TRUST-01: a failed read is a DISTINCT state, not an
   *  empty tray — the sheet renders "Notifications unavailable" + retry
   *  instead of "No notifications yet". */
  error: boolean;
}

const NO_ITEMS: NotificationItem[] = [];
const SIGNED_OUT_SNAPSHOT: TraySnapshot = {
  answered: true,
  items: NO_ITEMS,
  error: false,
};
const PENDING_SNAPSHOT: TraySnapshot = {
  answered: false,
  items: NO_ITEMS,
  error: false,
};

interface SharedTray {
  uid: string;
  gen: number;
  snapshot: TraySnapshot;
  listeners: Set<() => void>;
  unsubscribe: (() => void) | null;
}

const sharedTrays = new Map<string, SharedTray>();

function emitTray(tray: SharedTray) {
  for (const listener of tray.listeners) listener();
}

/** The notices that say the recipient now follows their sender. */
const NOW_FOLLOWS: ReadonlySet<NotificationType> = new Set([
  "follow_accepted",
  "invite_joined",
]);

/** A notice not in the tray before tells every Follow control to ask
 *  again, or it goes on saying Requested. */
function forgetAcceptedFollows(
  uid: string,
  before: NotificationItem[],
  now: NotificationItem[]
) {
  const seen = new Set(before.map((n) => `${n.id}:${n.createdAt?.getTime()}`));
  for (const n of now) {
    if (!n.fromUserId || !NOW_FOLLOWS.has(n.type)) continue;
    if (!seen.has(`${n.id}:${n.createdAt?.getTime()}`))
      forgetFollowState(uid, n.fromUserId);
  }
}

function attachTrayListener(tray: SharedTray) {
  tray.unsubscribe?.();
  tray.unsubscribe = null;
  const myGen = ++tray.gen;
  const q = query(
    collection(db, "notifications", tray.uid, "items"),
    orderBy("createdAt", "desc"),
    limit(NOTIF_CAP)
  );
  tray.unsubscribe = onSnapshot(
    q,
    (snap) => {
      if (tray.gen !== myGen) return;
      const next: NotificationItem[] = [];
      snap.docs.forEach((d) => {
        const data = d.data() as Record<string, unknown>;
        const type = data.type;
        if (typeof type !== "string" || !VALID_TYPES.has(type)) return;
        const from = typeof data.fromUserId === "string" ? data.fromUserId : "";
        const ts = data.createdAt as Timestamp | undefined;
        next.push({
          id: d.id,
          type: type as NotificationType,
          fromUserId: from,
          fromName:
            typeof data.fromName === "string" ? data.fromName : undefined,
          ...(type === "comment" &&
          typeof data.commentId === "string" &&
          /^[A-Za-z0-9_-]{1,128}$/.test(data.commentId)
            ? { commentId: data.commentId }
            : {}),
          activityId:
            typeof data.activityId === "string" ? data.activityId : undefined,
          spaceId: typeof data.spaceId === "string" ? data.spaceId : undefined,
          postId: typeof data.postId === "string" ? data.postId : undefined,
          message: typeof data.message === "string" ? data.message : undefined,
          ...(data.fromInvite === true ? { fromInvite: true } : {}),
          createdAt: ts && typeof ts.toDate === "function" ? ts.toDate() : null,
        });
      });
      forgetAcceptedFollows(tray.uid, tray.snapshot.items, next);
      tray.snapshot = { answered: true, items: next, error: false };
      emitTray(tray);
    },
    () => {
      if (tray.gen !== myGen) return;
      // Permission/network error → a TRUTHFUL unavailable state, not a
      // silent empty tray. The sheet offers a retry.
      tray.snapshot = { answered: true, items: NO_ITEMS, error: true };
      emitTray(tray);
    }
  );
}

function subscribeTray(uid: string | null, listener: () => void): () => void {
  if (!uid) return () => {};
  let tray = sharedTrays.get(uid);
  if (!tray) {
    tray = {
      uid,
      gen: 0,
      snapshot: PENDING_SNAPSHOT,
      listeners: new Set(),
      unsubscribe: null,
    };
    sharedTrays.set(uid, tray);
  }
  tray.listeners.add(listener);
  if (!tray.unsubscribe) {
    attachTrayListener(tray);
  }
  return () => {
    const active = sharedTrays.get(uid);
    if (!active) return;
    active.listeners.delete(listener);
    if (active.listeners.size === 0) {
      active.gen += 1;
      active.unsubscribe?.();
      active.unsubscribe = null;
      sharedTrays.delete(uid);
    }
  };
}

function getTraySnapshot(uid: string | null): TraySnapshot {
  if (!uid) return SIGNED_OUT_SNAPSHOT;
  return sharedTrays.get(uid)?.snapshot ?? PENDING_SNAPSHOT;
}

function retryTray(uid: string | null) {
  if (!uid) return;
  const tray = sharedTrays.get(uid);
  if (!tray) return;
  tray.snapshot = PENDING_SNAPSHOT;
  emitTray(tray);
  attachTrayListener(tray);
}

export function useNotifications() {
  const uid = useUid();
  // Same suppression the feed applies.
  const { blocked } = useBlockedUsers();
  const subscribe = useCallback(
    (listener: () => void) => subscribeTray(uid, listener),
    [uid]
  );
  const getSnapshot = useCallback(() => getTraySnapshot(uid), [uid]);
  const snapshot = useSyncExternalStore(subscribe, getSnapshot, getSnapshot);

  const rawItems = snapshot.items;
  const error = snapshot.error;
  const loading = uid !== null && !snapshot.answered;

  // Last-seen is uid-owned. The stored value is re-read when the account
  // changes; a `markAllSeen` in this session counts only for the account
  // that made it (and still clears the badge when storage is unavailable).
  const storedLastSeenMs = useMemo(
    () => readLastSeenMs(uid ?? undefined),
    [uid]
  );
  const [seenNow, setSeenNow] = useState<{ uid: string | null; ms: number }>({
    uid: null,
    ms: 0,
  });
  const lastSeenMs = uid && seenNow.uid === uid ? seenNow.ms : storedLastSeenMs;

  // Another reader opened the tray (the bell, while the tab bar's dot
  // listens): take its instant, for this account only.
  useEffect(() => {
    if (!uid) return;
    const onSeen = (event: Event) => {
      const detail = (event as CustomEvent<SeenDetail>).detail;
      if (detail?.uid === uid && Number.isFinite(detail.ms)) {
        setSeenNow({ uid, ms: detail.ms });
      }
    };
    window.addEventListener(SEEN_EVENT, onSeen);
    return () => window.removeEventListener(SEEN_EVENT, onSeen);
  }, [uid]);

  // An unavailable read has no countable rows — don't surface a stale
  // unread badge over an error.
  /* Blocking in Tropos is a CLIENT-side suppression — nothing on the server
     or in firestore.rules stops a blocked user interacting, so their kudos and
     comments still create notification docs. The feed and the unread badge
     already drop them on read; the tray did not, so blocking someone left them
     able to put rows in your tray and deep-link you to their profile — the one
     place a user most expects a block to hold.

     Filtered HERE rather than inside the snapshot handler, deliberately: the
     query does not depend on the block list, and `useBlockedUsers` returns
     `cache.get(uid) ?? new Set()` — a NEW Set every render until the list
     settles. Putting it in the subscription's deps is a resubscribe loop.

     This does NOT make blocking server-enforced; that is a larger change and
     is deliberately not attempted here. */
  const items = useMemo(
    () => rawItems.filter((n) => !n.fromUserId || !blocked.has(n.fromUserId)),
    [rawItems, blocked]
  );

  const unreadCount = useMemo(
    () => (error ? 0 : countUnread(items, lastSeenMs)),
    [items, lastSeenMs, error]
  );

  const markAllSeen = useCallback(() => {
    if (!uid) return;
    const now = new Date();
    // Storage unavailable — in-memory state still clears the badge.
    writeString(lastSeenKey(uid), now.toISOString());
    setSeenNow({ uid, ms: now.getTime() });
    window.dispatchEvent(
      new CustomEvent<SeenDetail>(SEEN_EVENT, {
        detail: { uid, ms: now.getTime() },
      })
    );
  }, [uid]);

  /** Re-subscribe after a failed read — bumps the generation, hides the
   *  failed rows synchronously, and ignores the old listener's callbacks. */
  const retry = useCallback(() => retryTray(uid), [uid]);

  return {
    items,
    loading,
    error,
    unreadCount,
    /** When the tray was last opened: what is newer has not been seen. */
    lastSeenMs,
    markAllSeen,
    retry,
  };
}

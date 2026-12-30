import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  where,
} from "firebase/firestore";
import type { NotificationItem } from "@/hooks/useNotifications";
import { spaceDef } from "@/features/spaces/spaceDefs";
import { activityToFeedItem, createdAtMs } from "@/lib/activityFeedItem";
import { db } from "@/lib/firebase";
import type { InboxSport } from "@/lib/inboxLine";
import { postTitle } from "@/lib/postTitle";

/**
 * What a notification is about, read from the thing itself: the run's or
 * the workout's name, and a comment's own words. A notification carries
 * neither, and copying them into it would keep a deleted comment readable;
 * read from the post, what has gone is simply not there.
 */
export interface InboxDetail {
  sport?: InboxSport;
  /** The session's name, or the Space's. */
  title?: string;
  /** The comment, on one line. */
  comment?: string;
}

/** How long an answer is used again, so opening the inbox twice in a row
 *  reads nothing twice. */
const FRESH_MS = 5 * 60_000;
/** A notice is written in the same call as the comment it tells of, a
 *  moment after it. */
const SAME_CALL_MS = 60_000;
const CLOCK_SLACK_MS = 2_000;
/** A row holds a place for what is being read. Past this it lets it go. */
const SLOW_MS = 5_000;
/** A row shows one line of it; this bounds what a screen reader reads. */
const COMMENT_MAX = 140;

const kept = new Map<string, { at: number; value: Promise<unknown> }>();

function once<T>(key: string, read: () => Promise<T>): Promise<T> {
  const now = Date.now();
  const held = kept.get(key);
  if (held && now - held.at < FRESH_MS) return held.value as Promise<T>;
  const value = read();
  kept.set(key, { at: now, value });
  // A failure is not an answer to keep.
  value.catch(() => kept.delete(key));
  return value;
}

/** Forget every answer, for a test. */
export function forgetInboxDetails() {
  kept.clear();
}

async function readPost(activityId: string): Promise<InboxDetail> {
  const snap = await getDoc(doc(db, "activities", activityId));
  if (!snap.exists()) return {};
  const post = activityToFeedItem(snap.id, snap.data());
  return {
    sport: post.type === "run" ? "run" : "lift",
    title: postTitle(post.activity),
  };
}

/** The comment `n` tells of: its sender's, written just before it. */
async function readComment(
  path: [string, ...string[]],
  n: NotificationItem
): Promise<string | undefined> {
  if (n.commentId && n.activityId && n.type === "comment") {
    const snap = await getDoc(
      doc(db, "comments", n.activityId, "items", n.commentId)
    );
    const row = snap.exists() ? snap.data() : null;
    if (!row || row.authorId !== n.fromUserId || typeof row.text !== "string")
      return undefined;
    const text = row.text.replace(/\s+/g, " ").trim();
    return text.length > COMMENT_MAX
      ? text.slice(0, COMMENT_MAX).trimEnd() + "…"
      : text || undefined;
  }
  if (!n.createdAt) return undefined;
  const told = n.createdAt.getTime();
  const snap = await getDocs(
    query(
      collection(db, ...path),
      where("createdAt", "<=", new Date(told + CLOCK_SLACK_MS)),
      orderBy("createdAt", "desc"),
      limit(5)
    )
  );
  const own = snap.docs
    .map((d) => d.data())
    .find(
      (c) =>
        c.authorId === n.fromUserId &&
        told - createdAtMs(c.createdAt) < SAME_CALL_MS
    );
  const text =
    typeof own?.text === "string" ? own.text.replace(/\s+/g, " ").trim() : "";
  if (!text) return undefined;
  return text.length > COMMENT_MAX
    ? `${text.slice(0, COMMENT_MAX).trimEnd()}…`
    : text;
}

/** The rows about one session in the feed: each names it. */
function isAboutPost(n: NotificationItem): boolean {
  return (
    n.type === "kudos" || n.type === "comment" || n.type === "post_kept_private"
  );
}

/** Whether there is anything to read about `n` past what it says. */
export function hasInboxDetail(n: NotificationItem): boolean {
  return (
    (isAboutPost(n) && Boolean(n.activityId)) ||
    (n.type === "space_post_comment" && Boolean(n.spaceId && n.postId)) ||
    (n.type === "space_post_like" && Boolean(n.spaceId))
  );
}

/** What `n` is about, as `reader` may read it. A part that cannot be read
 *  is left out: the row still says what happened, and opens. */
export async function inboxDetail(
  reader: string,
  n: NotificationItem
): Promise<InboxDetail> {
  const quiet = <T>(read: Promise<T>): Promise<T | undefined> =>
    Promise.race([
      read.catch(() => undefined),
      new Promise<undefined>((done) =>
        setTimeout(() => done(undefined), SLOW_MS)
      ),
    ]);
  if (isAboutPost(n) && n.activityId) {
    const { activityId } = n;
    const [post, comment] = await Promise.all([
      quiet(once(`${reader}/post/${activityId}`, () => readPost(activityId))),
      n.type === "comment" && n.commentId
        ? quiet(readComment(["comments", activityId, "items"], n))
        : n.type === "comment"
          ? quiet(
              once(`${reader}/comment/${n.id}`, () =>
                readComment(["comments", activityId, "items"], n)
              )
            )
          : undefined,
    ]);
    return { ...post, comment };
  }
  if (n.spaceId && n.type === "space_post_comment" && n.postId) {
    const { spaceId, postId } = n;
    return {
      title: spaceDef(spaceId)?.name,
      comment: await quiet(
        once(`${reader}/comment/${n.id}`, () =>
          readComment(["spaces", spaceId, "posts", postId, "comments"], n)
        )
      ),
    };
  }
  if (n.spaceId && n.type === "space_post_like")
    return { title: spaceDef(n.spaceId)?.name };
  return {};
}

/** Someone's photo as their public profile has it now, or none. */
export function inboxPhoto(
  reader: string,
  uid: string
): Promise<string | undefined> {
  return once(`${reader}/photo/${uid}`, async () => {
    const snap = await getDoc(doc(db, "users", uid, "public", "profile"));
    const url: unknown = snap.exists() ? snap.data().photoURL : undefined;
    return typeof url === "string" && url ? url : undefined;
  }).catch(() => undefined);
}

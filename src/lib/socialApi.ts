import { db, auth } from "./firebase";
import { captureError } from "@/lib/errorReporting";
import {
  collection,
  collectionGroup,
  doc,
  getDocs,
  getDoc,
  getCountFromServer,
  onSnapshot,
  query,
  orderBy,
  limit,
  startAfter,
  where,
  Timestamp,
  serverTimestamp,
  writeBatch,
  type DocumentSnapshot,
} from "firebase/firestore";
import {
  setDocGuarded,
  addDocGuarded,
  deleteDocGuarded,
} from "@/lib/firestoreWrite";
import { httpsCallable } from "firebase/functions";
import { getFirebaseFunctions } from "@/lib/firebaseFunctions";
import type { ActivityPost } from "./activityPost";
import { FEED_INDEX_VERSION } from "./feedIndex";

// ============================================
// Auth helper — single source of truth for identity
// ============================================
function getAuthUid(): string {
  const uid = auth.currentUser?.uid;
  if (!uid) throw new Error("Not authenticated");
  return uid;
}

// ============================================
// Follow / Unfollow
// ============================================
export async function followUser(currentUid: string, targetUid: string) {
  const authedUid = getAuthUid();
  if (currentUid !== authedUid) throw new Error("Identity mismatch");
  const now = Timestamp.now();
  const batch = writeBatch(db);
  batch.set(doc(db, "following", currentUid, "users", targetUid), {
    followedAt: now,
  });
  batch.set(doc(db, "followers", targetUid, "users", currentUid), {
    followedAt: now,
  });
  await batch.commit();
}

export async function unfollowUser(currentUid: string, targetUid: string) {
  const authedUid = getAuthUid();
  if (currentUid !== authedUid) throw new Error("Identity mismatch");
  const batch = writeBatch(db);
  batch.delete(doc(db, "following", currentUid, "users", targetUid));
  batch.delete(doc(db, "followers", targetUid, "users", currentUid));
  await batch.commit();
}

// ============================================
// Follow requests (Polish2 call 4)
//
// An account approves each follower unless its owner turns that off
// (Settings → Privacy), and then a follow is a request,
// `followRequests/{target}/users/{asker}`, seen only by the two people. The
// rules decide which: a direct follow is refused while the person approves
// followers, so the app tries it and asks instead. Only the person asked
// writes the follow edges, on accepting.
// ============================================

/** What a tap on Follow did. */
export type FollowOutcome = "following" | "requested";

export async function followOrRequest(
  currentUid: string,
  targetUid: string
): Promise<FollowOutcome> {
  try {
    await followUser(currentUid, targetUid);
    return "following";
  } catch (err) {
    // Refused: they approve followers (or a block, a restriction or a
    // deletion stands, which refuses the request too).
    if (!isPermissionDenied(err)) throw err;
  }
  // Or it is already a follow, which the rules let nobody write twice: they
  // accepted, and asking again would leave a request nobody can accept.
  if (await isFollowing(currentUid, targetUid)) return "following";
  await requestFollow(currentUid, targetUid);
  return "requested";
}

export async function requestFollow(currentUid: string, targetUid: string) {
  const authedUid = getAuthUid();
  if (currentUid !== authedUid) throw new Error("Identity mismatch");
  const ref = doc(db, "followRequests", targetUid, "users", currentUid);
  try {
    await setDocGuarded(ref, { requestedAt: serverTimestamp() });
  } catch (err) {
    // A request already waiting cannot be written again; it still stands.
    if (isPermissionDenied(err) && (await getDoc(ref)).exists()) return;
    throw err;
  }
}

export async function cancelFollowRequest(
  currentUid: string,
  targetUid: string
) {
  const authedUid = getAuthUid();
  if (currentUid !== authedUid) throw new Error("Identity mismatch");
  await deleteDocGuarded(
    doc(db, "followRequests", targetUid, "users", currentUid)
  );
}

export async function hasRequestedFollow(
  currentUid: string,
  targetUid: string
): Promise<boolean> {
  const snap = await getDoc(
    doc(db, "followRequests", targetUid, "users", currentUid)
  );
  return snap.exists();
}

/** Has `requesterUid` asked to follow the signed-in person? */
export async function hasFollowRequestFrom(
  currentUid: string,
  requesterUid: string
): Promise<boolean> {
  const snap = await getDoc(
    doc(db, "followRequests", currentUid, "users", requesterUid)
  );
  return snap.exists();
}

/** Accept: the two follow edges and the request's removal, in one batch.
 *  `fromRequest` tells onFollowerCreated not to announce a follow the
 *  person has just accepted. */
export async function acceptFollowRequest(
  currentUid: string,
  requesterUid: string
) {
  const authedUid = getAuthUid();
  if (currentUid !== authedUid) throw new Error("Identity mismatch");
  const edge = { followedAt: Timestamp.now(), fromRequest: true };
  const theirFollow = doc(db, "followers", currentUid, "users", requesterUid);
  const request = doc(db, "followRequests", currentUid, "users", requesterUid);
  const batch = writeBatch(db);
  batch.set(doc(db, "following", requesterUid, "users", currentUid), edge);
  batch.set(theirFollow, edge);
  batch.delete(request);
  try {
    await batch.commit();
  } catch (err) {
    // Someone who follows them already cannot be accepted twice: the
    // request is all there is left to clear.
    if (!isPermissionDenied(err) || !(await getDoc(theirFollow)).exists())
      throw err;
    await deleteDocGuarded(request);
  }
}

export async function declineFollowRequest(
  currentUid: string,
  requesterUid: string
) {
  const authedUid = getAuthUid();
  if (currentUid !== authedUid) throw new Error("Identity mismatch");
  await deleteDocGuarded(
    doc(db, "followRequests", currentUid, "users", requesterUid)
  );
}

export interface FollowRequest {
  uid: string;
  displayName: string;
  photoURL?: string;
  requestedAt: Date | null;
}

/** How many waiting requests People lists, newest first. */
export const FOLLOW_REQUESTS_SHOWN = 50;

/** The newest requests waiting for `currentUid`. */
function waitingRequestsQuery(currentUid: string, max: number) {
  return query(
    collection(db, "followRequests", currentUid, "users"),
    orderBy("requestedAt", "desc"),
    limit(max)
  );
}

/** The requests waiting for the signed-in person, newest first, each with
 *  the asker's public name and photo. */
export async function getFollowRequests(
  currentUid: string,
  max = FOLLOW_REQUESTS_SHOWN
): Promise<FollowRequest[]> {
  const snap = await getDocs(waitingRequestsQuery(currentUid, max));
  return Promise.all(
    snap.docs.map(async (d) => {
      const profile = await getDoc(
        doc(db, "users", d.id, "public", "profile")
      ).catch(() => null);
      const data = profile?.exists() ? profile.data() : {};
      const at = d.data().requestedAt;
      return {
        uid: d.id,
        displayName:
          typeof data.displayName === "string" && data.displayName
            ? data.displayName
            : "Athlete",
        photoURL: typeof data.photoURL === "string" ? data.photoURL : undefined,
        requestedAt: at instanceof Timestamp ? at.toDate() : null,
      };
    })
  );
}

export async function isFollowing(
  currentUid: string,
  targetUid: string
): Promise<boolean> {
  const snap = await getDoc(
    doc(db, "following", currentUid, "users", targetUid)
  );
  return snap.exists();
}

export interface FollowCounts {
  followers: number;
  following: number;
}

/* Counted on the server: a list of 1,284 followers is one aggregation
   read, not 1,284 documents downloaded to show a number. */
async function countFollowList(
  kind: "followers" | "following",
  uid: string
): Promise<number> {
  const snap = await getCountFromServer(collection(db, kind, uid, "users"));
  return snap.data().count;
}

/**
 * Someone else's list, counted for a side the server has no number for.
 * While the rules let any account count a list, this is that side's real
 * size for an account the backfill has not reached. Once the rules keep a
 * list to its owner the count is refused, and by then every account has
 * been counted, so no stored number means nobody.
 */
async function countOrNobody(
  kind: "followers" | "following",
  uid: string
): Promise<number> {
  try {
    return await countFollowList(kind, uid);
  } catch (err) {
    if ((err as { code?: string } | undefined)?.code === "permission-denied") {
      return 0;
    }
    throw err;
  }
}

/** A stored count, or null for a side the server has not counted. */
function storedCount(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) && value >= 0
    ? Math.floor(value)
    : null;
}

/**
 * How many people follow `uid` and how many `uid` follows.
 *
 * Someone else's come from `followCounts/{uid}`, which the server keeps
 * (functions/lib/followCounts.js): one document, and nobody's lists. A
 * side it has not counted is read from the list while the rules allow
 * that, and is 0 once they do not (`countOrNobody`). Your own come from
 * your own lists, which are right the moment you follow someone or accept
 * a request; the server's copy trails that by a second or two.
 */
export async function getFollowCounts(
  uid: string,
  own: boolean
): Promise<FollowCounts> {
  if (own) {
    const [followers, following] = await Promise.all([
      countFollowList("followers", uid),
      countFollowList("following", uid),
    ]);
    return { followers, following };
  }
  const snap = await getDoc(doc(db, "followCounts", uid));
  const stored = snap.exists() ? snap.data() : {};
  const [followers, following] = await Promise.all([
    storedCount(stored.followers) ?? countOrNobody("followers", uid),
    storedCount(stored.following) ?? countOrNobody("following", uid),
  ]);
  return { followers, following };
}

/**
 * Return the Set of UIDs the user follows. Used by Suggested People
 * for exclusion. Only fetch when the suggestion UI is actually
 * visible — each read scales with the user's follow list.
 */
export async function getFollowingIds(uid: string): Promise<Set<string>> {
  const snap = await getDocs(collection(db, "following", uid, "users"));
  return new Set(snap.docs.map((d) => d.id));
}

/* Mirror of getFollowingIds for the inverse direction: who follows
 * *me*. Used by the "Follows you" badge in suggested-people rows and
 * search results — a row reads as more compelling when the candidate
 * is already engaging with the current user, so surface that signal
 * inline. Reads users/{uid}/followers — same fan-out pattern. */
export async function getFollowerIds(uid: string): Promise<Set<string>> {
  const snap = await getDocs(collection(db, "followers", uid, "users"));
  return new Set(snap.docs.map((d) => d.id));
}

// ============================================
// Post Activity
//
// Only the activity doc is written client-side; fan-out to follower feeds runs in the
// `onActivityCreated` Firestore trigger. The trigger writes routing-only
// indexes; every display field is read from the activity itself.
// ============================================
export async function postActivity(activity: ActivityPost) {
  const authedUid = getAuthUid();
  if (activity.authorId !== authedUid) throw new Error("Identity mismatch");
  // Only the activity doc is written client-side. Fan-out to follower feeds + author feed
  // happens server-side via the `onActivityCreated` Firestore
  // trigger (functions/index.js). The trigger reads followers,
  // writes routing-only feed indexes — `/feeds/*` is
  // rule-denied for client writes post-PR-3.
  //
  // Trade-off: fan-out is now async — a few seconds of latency
  // before the activity appears on followers' feeds. Acceptable
  // for the security + rate-limit win.
  //
  // A post for other people is written private with the audience it asks
  // for, and the same trigger gives it that audience once the word filter
  // has read it (App Review 1.2, functions/lib/heldPosts.js). Written
  // public, it could be read before anything had read it.
  const { visibility, ...post } = activity;
  const activityRef = await addDocGuarded(collection(db, "activities"), {
    ...post,
    visibility: "private",
    ...(visibility === "private" ? {} : { requestedVisibility: visibility }),
    kudosCount: 0,
    commentCount: 0,
    createdAt: serverTimestamp(),
  });
  return activityRef.id;
}

// ============================================
// Kudos
//
// The kudos toggle routes via the `toggleKudosCallable` Cloud
// Function. Before that the client
// wrote `kudos/{aid}/users/{uid}` + `activities/{aid}.kudosCount`
// directly via `updateDoc(..., { kudosCount: increment(1) })` —
// rules let any authed user set kudosCount to any value because
// `affectedKeys().hasOnly(['kudosCount'])` doesn't validate values.
// The CF flips both docs atomically in a Firestore txn.
// ============================================
export async function toggleKudos(
  activityId: string,
  userId: string,
  opts?: { fromName?: string; giveOnly?: boolean }
): Promise<boolean> {
  const authedUid = getAuthUid();
  if (userId !== authedUid) throw new Error("Identity mismatch");
  // `fromName` is still sent, and the callable ignores it: the
  // notification names the sender from their public profile, read
  // server-side (socialFanout.senderDisplayName), so no caller can
  // put text of their choosing in someone else's tray. The recipient
  // uid is read server-side from the activity doc too.
  const fn = httpsCallable<
    { activityId: string; fromName?: string; giveOnly?: boolean },
    { kudosed: boolean }
  >(getFirebaseFunctions(), "toggleKudosCallable");
  const result = await fn({
    activityId,
    ...(opts?.giveOnly ? { giveOnly: true } : {}),
    ...(opts?.fromName ? { fromName: opts.fromName } : {}),
  });
  return result.data.kudosed;
}

// SOC-P2c — space-post like toggle. Same lockdown as activity kudos:
// likeCount is server-owned, so the flip routes through
// `toggleSpacePostLikeCallable` (one transaction: likes/{uid} sub-doc +
// counter). Returns the resulting liked state.
export async function toggleSpacePostLike(
  spaceId: string,
  postId: string,
  opts?: { fromName?: string }
): Promise<boolean> {
  const fn = httpsCallable<
    { spaceId: string; postId: string; fromName?: string },
    { liked: boolean }
  >(getFirebaseFunctions(), "toggleSpacePostLikeCallable");
  // fromName rides the payload for the author's notification, same as
  // toggleKudos above. Without it the server falls back to "Someone" —
  // which is what every like row shows when a wrapper forgets to send it.
  const result = await fn({
    spaceId,
    postId,
    ...(opts?.fromName ? { fromName: opts.fromName } : {}),
  });
  return result.data.liked;
}

// SOC-P2g — space-post comments (the addComment lockdown applied to
// space posts). Reads are direct (rules allow authed reads); writes
// route through the callables that own the server-side commentCount.

export interface SpacePostComment {
  id: string;
  authorId: string;
  authorName: string;
  authorPhotoURL?: string;
  text: string;
  createdAt: { toDate: () => Date } | null;
}

/** The comments a Space post's sheet reads at a time. */
export const SPACE_COMMENTS_PAGE = 50;

export interface SpacePostCommentsPage {
  /** Oldest first, as the sheet lists them. */
  comments: SpacePostComment[];
  /** Where the comments before these start, or null when these are the
   *  post's first. */
  earlier: DocumentSnapshot | null;
}

/** The newest page of a Space post's comments, or the page before
 *  `earlier`. One more than the page is asked for, so the sheet offers
 *  earlier ones only when there are some. */
export async function getSpacePostComments(
  spaceId: string,
  postId: string,
  earlier?: DocumentSnapshot
): Promise<SpacePostCommentsPage> {
  const comments = collection(
    db,
    "spaces",
    spaceId,
    "posts",
    postId,
    "comments"
  );
  const snap = await getDocs(
    earlier
      ? query(
          comments,
          orderBy("createdAt", "desc"),
          startAfter(earlier),
          limit(SPACE_COMMENTS_PAGE + 1)
        )
      : query(
          comments,
          orderBy("createdAt", "desc"),
          limit(SPACE_COMMENTS_PAGE + 1)
        )
  );
  // An empty answer from the phone's cache is a read that failed, as for a
  // session's comments (getComments).
  if (snap.empty && snap.metadata.fromCache) {
    throw new Error("Comments could not be read: no connection");
  }
  const page = snap.docs.slice(0, SPACE_COMMENTS_PAGE);
  return {
    comments: page
      .map((d) => ({ id: d.id, ...d.data() }) as SpacePostComment)
      .reverse(),
    earlier: snap.docs.length > page.length ? (page.at(-1) ?? null) : null,
  };
}

export async function addSpacePostComment(
  spaceId: string,
  postId: string,
  text: string,
  authorName: string | undefined,
  authorPhotoURL: string | undefined,
  /** One press of Send, kept over its retries: the server answers a send
   *  whose answer was lost with the comment it already wrote. */
  clientId: string
): Promise<{ commentId: string; alreadyPosted?: boolean }> {
  const fn = httpsCallable<
    {
      spaceId: string;
      postId: string;
      text: string;
      clientId: string;
      authorName?: string;
      authorPhotoURL?: string;
    },
    { commentId: string; alreadyPosted?: boolean }
  >(getFirebaseFunctions(), "addSpacePostCommentCallable");
  const result = await fn({
    spaceId,
    postId,
    text,
    clientId,
    ...(authorName ? { authorName } : {}),
    ...(authorPhotoURL ? { authorPhotoURL } : {}),
  });
  return result.data;
}

export async function deleteSpacePostComment(
  spaceId: string,
  postId: string,
  commentId: string
): Promise<void> {
  const fn = httpsCallable<
    { spaceId: string; postId: string; commentId: string },
    { ok: boolean }
  >(getFirebaseFunctions(), "deleteSpacePostCommentCallable");
  await fn({ spaceId, postId, commentId });
}

// The feed only gives props. A retry after a lost response is a no-op.
export async function giveHighFive(
  activityId: string,
  userId: string,
  opts?: { fromName?: string }
): Promise<boolean> {
  return toggleKudos(activityId, userId, { ...opts, giveOnly: true });
}

export async function getKudosList(
  activityId: string
): Promise<{ userId: string; userName: string; photoURL?: string }[]> {
  const snap = await getDocs(
    query(collection(db, "kudos", activityId, "users"), limit(30))
  );
  const userIds = snap.docs.map((d) => d.id);
  if (userIds.length === 0) return [];
  // Source from `users/{uid}/public/profile` (cross-user readable) —
  // pre-W1d this read `users/{uid}` (owner-only) and silently returned
  // "Athlete" for every kudos-giver except the current user. Also
  // pulls photoURL so the "Props from" list can render real avatars.
  const users = await Promise.all(
    userIds.map(async (uid) => {
      try {
        const userSnap = await getDoc(
          doc(db, "users", uid, "public", "profile")
        );
        const data = userSnap.data() as
          { displayName?: string; photoURL?: string } | undefined;
        return {
          userId: uid,
          userName: data?.displayName || "Athlete",
          ...(data?.photoURL ? { photoURL: data.photoURL } : {}),
        };
      } catch {
        return { userId: uid, userName: "Athlete" };
      }
    })
  );
  return users;
}

// ============================================
// Comments
// ============================================
export async function addComment(
  activityId: string,
  authorId: string,
  authorName: string,
  text: string,
  activityAuthorId?: string,
  /**
   * Denormalised author avatar URL. Persisted on the comment doc so
   * the read path can render real avatars without a per-comment
   * profile fetch. Optional — absent when the commenter hasn't
   * uploaded a photo; UI falls back to initials.
   */
  authorPhotoURL?: string,
  request?: { clientId: string; parentCommentId?: string }
) {
  const authedUid = getAuthUid();
  if (authorId !== authedUid) throw new Error("Identity mismatch");
  // Comment create routes via
  // `addCommentCallable`. The CF creates the comment doc + bumps
  // commentCount atomically; client direct writes are denied at
  // the rules layer.
  const fn = httpsCallable<
    {
      activityId: string;
      text: string;
      authorName: string;
      authorPhotoURL?: string;
    },
    { commentId: string; alreadyPosted?: boolean }
  >(getFirebaseFunctions(), "addCommentCallable");
  const result = await fn({
    ...request,
    activityId,
    text,
    authorName,
    ...(authorPhotoURL ? { authorPhotoURL } : {}),
  });
  // The comment notification is written server-side by `addCommentCallable` itself. The
  // client no longer touches /notifications/* — rule layer denies it.
  void activityAuthorId;
  return result?.data;
}

export async function deleteComment(
  activityId: string,
  commentId: string
): Promise<void> {
  // Delete + counter decrement are routed through `deleteCommentCallable`. The CF validates
  // ownership server-side (authorId === auth.uid) and flips both
  // docs in one txn.
  const fn = httpsCallable<
    { activityId: string; commentId: string },
    { ok: boolean }
  >(getFirebaseFunctions(), "deleteCommentCallable");
  await fn({ activityId, commentId });
}

/** One-tap comment reactions (💪 = "muscle", 🔥 = "fire"). The callable
 *  takes only REACTION_KEYS (functions/lib/commentReactions.js), and
 *  commentReactions.cross.test.ts holds this list to it. */
export const COMMENT_REACTIONS = ["muscle", "fire"] as const;
export type CommentReaction = (typeof COMMENT_REACTIONS)[number];

/**
 * Toggle the caller's reaction on a comment. Comments are server-write-only
 * (rules deny client writes), so this routes through
 * `toggleCommentReactionCallable` — transactional + idempotent per
 * (uid, reaction). Returns the new own-state + count for reconciliation
 * after an optimistic flip.
 */
export async function toggleCommentReaction(
  activityId: string,
  commentId: string,
  reaction: CommentReaction
): Promise<{ reacted: boolean; count: number }> {
  const fn = httpsCallable<
    { activityId: string; commentId: string; reaction: CommentReaction },
    { reacted: boolean; count: number }
  >(getFirebaseFunctions(), "toggleCommentReactionCallable");
  const res = await fn({ activityId, commentId, reaction });
  return res.data;
}

export async function readActivityComment(activityId: string, id: string) {
  if (!/^[a-zA-Z0-9_-]{1,128}$/.test(id)) return null;
  const snap = await getDoc(doc(db, "comments", activityId, "items", id));
  return snap.exists() ? { ...snap.data(), id: snap.id } : null;
}

export async function getComments(
  activityId: string,
  limitCount = 20,
  afterDoc?: DocumentSnapshot
) {
  let q = query(
    collection(db, "comments", activityId, "items"),
    orderBy("createdAt", "desc"),
    limit(limitCount)
  );
  if (afterDoc) {
    q = query(
      collection(db, "comments", activityId, "items"),
      orderBy("createdAt", "desc"),
      startAfter(afterDoc),
      limit(limitCount)
    );
  }
  const snap = await getDocs(q);
  /* With no connection getDocs answers from the device's cache instead of
     failing, and for a thread never opened on this phone the cache is
     empty: the sheet would say "No comments yet" when the truth is that
     nothing could be read. An empty answer from the cache is a failed
     read; a thread read before still shows what the cache holds. */
  if (snap.empty && snap.metadata.fromCache) {
    throw new Error("Comments could not be read: no connection");
  }
  return {
    comments: snap.docs.map((d) => ({ id: d.id, ...d.data() })),
    lastDoc: snap.docs[snap.docs.length - 1] as DocumentSnapshot | undefined,
    hasMore: snap.docs.length >= limitCount,
  };
}

// ============================================
// Feed
// ============================================
export async function getFeed(
  userId: string,
  limitCount = 20,
  afterDoc?: DocumentSnapshot
) {
  let q = query(
    collection(db, "feeds", userId, "items"),
    where("schemaVersion", "==", FEED_INDEX_VERSION),
    orderBy("createdAt", "desc"),
    limit(limitCount)
  );
  if (afterDoc) {
    q = query(
      collection(db, "feeds", userId, "items"),
      where("schemaVersion", "==", FEED_INDEX_VERSION),
      orderBy("createdAt", "desc"),
      startAfter(afterDoc),
      limit(limitCount)
    );
  }
  const snap = await getDocs(q);
  return {
    items: snap.docs.map((d) => ({ id: d.id, ...d.data() })),
    lastDoc: snap.docs[snap.docs.length - 1],
  };
}

// ============================================
// Discovery Feed (Public Activities)
// ============================================
export async function getDiscoverFeed(
  limitCount = 20,
  afterDoc?: DocumentSnapshot
) {
  let q = query(
    collection(db, "activities"),
    where("visibility", "==", "public"),
    orderBy("createdAt", "desc"),
    limit(limitCount)
  );
  if (afterDoc) {
    q = query(
      collection(db, "activities"),
      where("visibility", "==", "public"),
      orderBy("createdAt", "desc"),
      startAfter(afterDoc),
      limit(limitCount)
    );
  }
  const snap = await getDocs(q);
  return {
    items: snap.docs.map((d) => ({ id: d.id, ...d.data() })),
    lastDoc: snap.docs[snap.docs.length - 1],
  };
}

// ============================================
// User Search
// ============================================
export async function searchUsers(queryStr: string, limitCount = 10) {
  // Architecture B: the owner-only `users/{uid}` doc is not cross-user
  // readable. Search the `users/{uid}/public/profile` projection via a
  // collection group query — every profile doc lives at the same leaf
  // collection name (`public`), so collectionGroup('public') spans them all.
  /* Primary: displayNameLower \u2014 a normalised lowercase mirror the
     server writes with the name (functions/lib/publicName.js), and the
     OneTimeMaintenance backfill fills in. Firestore range
     queries are case-sensitive, so without this field a search for
     "myl" missed "Myles" / "MYLES" entirely. Wrapped in catch in
     case the user's profile docs predate the migration and the
     index hasn't been built yet \u2014 the fallback queries below carry
     the load until the backfill catches up. */
  const lower = queryStr.toLowerCase();
  const qLower = query(
    collectionGroup(db, "public"),
    where("displayNameLower", ">=", lower),
    where("displayNameLower", "<=", lower + "\uf8ff"),
    limit(limitCount)
  );
  // Legacy fallbacks against displayName (raw + capitalized) \u2014 kept
  // for users whose public profile hasn't been migrated yet.
  const q1 = query(
    collectionGroup(db, "public"),
    where("displayName", ">=", queryStr),
    where("displayName", "<=", queryStr + "\uf8ff"),
    limit(limitCount)
  );
  const capitalized =
    queryStr.charAt(0).toUpperCase() + queryStr.slice(1).toLowerCase();
  const q2 = query(
    collectionGroup(db, "public"),
    where("displayName", ">=", capitalized),
    where("displayName", "<=", capitalized + "\uf8ff"),
    limit(limitCount)
  );

  const [snapLower, snap1, snap2] = await Promise.all([
    getDocs(qLower).catch(() => null),
    getDocs(q1),
    getDocs(q2),
  ]);
  const seen = new Set<string>();
  const results: { uid: string; [key: string]: unknown }[] = [];
  // Order matters: the displayNameLower path is the most accurate, so
  // walk it first; legacy fallbacks fill in users not yet migrated.
  const snaps = [snapLower, snap1, snap2].filter(
    (s): s is NonNullable<typeof s> => !!s
  );
  for (const snap of snaps) {
    for (const d of snap.docs) {
      // Public docs live at `users/{uid}/public/profile` — the owner uid
      // is the grandparent doc id. We deliberately do NOT trust a `uid`
      // field on the document body: the Firestore rule allows the
      // field to be present but never validates its value, so an
      // owner could write { uid: 'victim-uid', ... } and impersonate
      // someone in search results. Spread `data` first so the
      // trusted grandparent id always wins the merge.
      const rawData = d.data() as Record<string, unknown>;
      const { uid: _ignoredUid, ...data } = rawData;
      const ownerUid = d.ref.parent.parent?.id;
      if (!ownerUid || seen.has(ownerUid)) continue;
      seen.add(ownerUid);
      results.push({ uid: ownerUid, ...data });
    }
  }
  return results.slice(0, limitCount);
}

// ============================================
// Suggested People (v1 — no recommendation engine)
// ============================================

export interface SuggestedPerson {
  uid: string;
  displayName: string;
  /** Uploaded avatar URL — threads through from `users/{uid}/public/profile`. */
  photoURL?: string;
  /** Short reason chip surfaced in the UI. */
  reason: "recent_post" | "shared_space";
  /** SOC-P2e — set when reason is "shared_space": the joined space this
   *  candidate was found in. The UI resolves the display name via
   *  spaceDefs (socialApi stays feature-import-free). */
  sharedSpaceId?: string;
}

/**
 * v1 strategy: recent public posters — anyone who posted a public
 * activity recently is someone worth following (they're active AND
 * they share publicly, so they'll show up on your feed).
 *
 * Filters: self, already-followed, blocked, and anyone with a follow
 * request waiting either way: one who asked to follow you is answered in
 * the requests above the suggestions, not offered as someone to follow
 * as well, and one you asked already shows Requested wherever you meet
 * them. No graph traversal, no ML, no collaborative filtering — a v1
 * good enough to turn the Find tab from a dead stub into a working
 * discovery surface.
 *
 * If the pool comes back empty after filtering, the caller should
 * render the honest "suggestions appear as the community grows"
 * empty state rather than faking a list.
 */
export async function getSuggestedPeople(
  uid: string,
  opts: {
    limitCount?: number;
    blockedUsers?: Set<string>;
    /** SOC-P2e — the caller's joined space ids. Members of shared
     *  spaces are the HIGHEST-priority candidates (Runna's context-
     *  over-graph model: the graph grows FROM shared contexts), each
     *  labelled with the space so the row can say "Also in Runners". */
    joinedSpaceIds?: string[];
  } = {}
): Promise<SuggestedPerson[]> {
  const {
    limitCount = 10,
    blockedUsers = new Set<string>(),
    joinedSpaceIds = [],
  } = opts;
  const excludeIds = new Set<string>([uid, ...blockedUsers]);

  // Exclude people we already follow — one-time read scoped to when
  // the suggestion UI is actually rendered.
  try {
    const following = await getFollowingIds(uid);
    following.forEach((id) => excludeIds.add(id));
  } catch (e) {
    // If we can't read following, suggestions may duplicate existing
    // follows — acceptable degraded-state rather than failing outright.
    captureError(e instanceof Error ? e : new Error(String(e)), "error", {
      fn: "getSuggestedPeople.getFollowingIds",
    });
  }

  // Exclude people who asked to follow you: People lists their requests
  // (Accept / Decline) above the suggestions, and the same person in both
  // offered Follow beside the answer. The same newest requests that list
  // reads, so nobody it shows is suggested.
  try {
    const waiting = await getDocs(
      waitingRequestsQuery(uid, FOLLOW_REQUESTS_SHOWN)
    );
    waiting.docs.forEach((d) => excludeIds.add(d.id));
  } catch (e) {
    captureError(e instanceof Error ? e : new Error(String(e)), "error", {
      fn: "getSuggestedPeople.followRequests",
    });
  }

  // Build an ordered list of candidate UIDs with their reason.
  const candidates = new Map<string, SuggestedPerson>();

  // Shared-space members first (SOC-P2e) — a person training in the
  // same space is a far stronger follow candidate than a stranger who
  // posted recently, and the label gives the row a REASON a user can
  // feel ("Also in Runners"). Bounded: at most 4 spaces × 12 members,
  // fetched in parallel only when the suggestion UI is actually open. The
  // newest to join: with no order it was the twelve lowest account ids, the
  // same twelve for everyone in the space.
  const spaceIds = joinedSpaceIds.slice(0, 4);
  const spaceSnapshots = await Promise.all(
    spaceIds.map(async (spaceId) => {
      try {
        const snap = await getDocs(
          query(
            collection(db, "spaces", spaceId, "members"),
            orderBy("joinedAt", "desc"),
            limit(12)
          )
        );
        return { spaceId, docs: snap.docs };
      } catch (e) {
        captureError(e instanceof Error ? e : new Error(String(e)), "error", {
          fn: "getSuggestedPeople.sharedSpaces",
        });
        return { spaceId, docs: [] };
      }
    })
  );
  for (const { spaceId, docs } of spaceSnapshots) {
    if (candidates.size >= limitCount) break;
    for (const d of docs) {
      const memberUid = d.id;
      if (excludeIds.has(memberUid)) continue;
      if (candidates.has(memberUid)) continue;
      const data = d.data() as {
        displayName?: string;
        photoURL?: string;
      };
      candidates.set(memberUid, {
        uid: memberUid,
        // Denormalised member identity pre-fills; the public-profile
        // enrichment below still overrides with the fresh value.
        displayName: data.displayName || "Athlete",
        ...(data.photoURL ? { photoURL: data.photoURL } : {}),
        reason: "shared_space",
        sharedSpaceId: spaceId,
      });
      if (candidates.size >= limitCount) break;
    }
  }

  // Recent public posters — dedupe by authorId, keep the most recent.
  if (candidates.size < limitCount) {
    try {
      const recent = await getDocs(
        query(
          collection(db, "activities"),
          where("visibility", "==", "public"),
          orderBy("createdAt", "desc"),
          limit(50)
        )
      );
      for (const d of recent.docs) {
        const author = d.data().authorId as string | undefined;
        if (!author) continue;
        if (excludeIds.has(author)) continue;
        if (candidates.has(author)) continue;
        candidates.set(author, {
          uid: author,
          // The post's own author name until the public profile below
          // (if any) answers; "Athlete" only when the post has none.
          displayName: (d.data().authorName as string | undefined) || "Athlete",
          reason: "recent_post",
        });
        if (candidates.size >= limitCount) break;
      }
    } catch (e) {
      captureError(e instanceof Error ? e : new Error(String(e)), "error", {
        fn: "getSuggestedPeople.recentPosters",
      });
    }
  }

  // Enrich with display names + avatars from the public profile
  // projection. Parallel getDoc — small list (≤ limitCount), no
  // pagination, runs once.
  //
  // Alongside each, whether you have already asked to follow them. Your
  // own requests are filed under each person asked, so there is no list
  // of them to read; one read per suggestion, the read each row's Follow
  // button would otherwise make (useSuggestedPeople tells the buttons
  // that everyone listed is someone you have not followed or asked).
  const list = Array.from(candidates.values()).slice(0, limitCount);
  const asked = await Promise.all(
    list.map(async (p) => {
      const [, requested] = await Promise.all([
        getDoc(doc(db, "users", p.uid, "public", "profile")).then(
          (snap) => {
            const data = snap.data() as
              { displayName?: string; photoURL?: string } | undefined;
            if (data?.displayName) p.displayName = data.displayName;
            if (data?.photoURL) p.photoURL = data.photoURL;
          },
          () => {
            // Fall through with default 'Athlete' — a missing public
            // profile shouldn't break the whole list.
          }
        ),
        // A failed check keeps them: at worst their button says Follow,
        // and a tap finds the request still standing.
        hasRequestedFollow(uid, p.uid).catch(() => false),
      ]);
      return requested;
    })
  );

  return list.filter((_, i) => !asked[i]);
}

// ============================================
// Notifications
//
// The client never writes notification docs. Kudos + comment notifications are emitted
// server-side from `toggleKudosCallable` + `addCommentCallable`.
// `/notifications/*` create is `if false` in firestore.rules.
// Owner can still read + delete their own notifications.
// ============================================

// ============================================
// Batch fetch activities + kudos status
// Replaces N individual reads in ActivityCard
// ============================================
export async function fetchActivitiesByIds(
  activityIds: string[]
): Promise<Record<string, Record<string, unknown>>> {
  if (activityIds.length === 0) return {};
  // Firestore 'in' queries max 30 per batch
  const chunks: string[][] = [];
  for (let i = 0; i < activityIds.length; i += 30) {
    chunks.push(activityIds.slice(i, i + 30));
  }
  const results: Record<string, Record<string, unknown>> = {};
  await Promise.all(
    chunks.map(async (chunk) => {
      const snaps = await Promise.all(
        chunk.map(async (id) => {
          try {
            return await getDoc(doc(db, "activities", id));
          } catch (err) {
            // The read rule reads the post's own fields, so a deleted post
            // is refused rather than answered as missing, and so is one the
            // viewer can no longer see. Either way it is left out, as a
            // missing post is, so one feed copy cannot fail the whole page.
            if (isPermissionDenied(err)) return null;
            throw err;
          }
        })
      );
      snaps.forEach((snap) => {
        if (snap?.exists()) results[snap.id] = { id: snap.id, ...snap.data() };
      });
    })
  );
  return results;
}

/**
 * True for a Firestore `permission-denied`. Packet 13 gated kudos/comment
 * child reads behind the parent activity's visibility, so a feed item that
 * became inaccessible between render and child fetch now denies the read.
 * Callers treat that as "not accessible" rather than a hard failure.
 */
export function isPermissionDenied(err: unknown): boolean {
  return (
    typeof err === "object" &&
    err !== null &&
    (err as { code?: string }).code === "permission-denied"
  );
}

export async function batchGetKudos(
  activityIds: string[],
  userId: string
): Promise<Record<string, boolean>> {
  if (activityIds.length === 0 || !userId) return {};
  const chunks: string[][] = [];
  for (let i = 0; i < activityIds.length; i += 30) {
    chunks.push(activityIds.slice(i, i + 30));
  }
  const chunkResults = await Promise.all(
    chunks.map(async (chunk) => {
      const entries = await Promise.all(
        chunk.map(async (id) => {
          try {
            const snap = await getDoc(doc(db, "kudos", id, "users", userId));
            return [id, snap.exists()] as const;
          } catch (err) {
            // A now-inaccessible parent activity denies its child kudos read.
            // Treat as not-liked and continue so one private item can't take
            // down the whole feed batch. Any OTHER error still propagates.
            if (isPermissionDenied(err)) return [id, false] as const;
            throw err;
          }
        })
      );
      const map: Record<string, boolean> = {};
      for (const [id, liked] of entries) map[id] = liked;
      return map;
    })
  );
  return Object.assign({}, ...chunkResults) as Record<string, boolean>;
}

// ============================================
// Report Content (App Store Guideline 1.2)
// ============================================
//
// S4 (locked) — two-tier categories. Top-level reporter category +
// optional sub-reason. The reasoner picks a category in the modal,
// then a more specific sub-reason inside it. Server-side severity
// computation (S4d, deferred) maps category + sub-reason + target
// content to a severity tier; this client just submits what the
// reporter said. `reason` retained as a derived "best top-level
// summary" so the admin queue (which still filters by reason) keeps
// working without breaking the existing client-server contract.
export type ReportReason = "spam" | "harassment" | "inappropriate" | "other";
export type ReportCategory =
  "harassment" | "spam" | "inappropriate" | "impersonation" | "other";

/** What can be reported: exactly the server's TARGET_TYPES
 *  (functions/lib/reportTargets.js), pinned by reportTargets.cross.test.ts.
 *  Build a scoped targetId with src/lib/reportTargetIds.ts. */
export const REPORT_TARGET_TYPES = [
  "activity",
  "comment",
  "user",
  "space_post",
  "space_post_comment",
  "segment",
] as const;

export type ReportTargetType = (typeof REPORT_TARGET_TYPES)[number];

export interface ReportContentInput {
  targetType: ReportTargetType;
  targetId: string;
  /** Top-level category — S4b two-tier first level. */
  category: ReportCategory;
  /** Sub-reason within the category. */
  subReason?: string;
  /** 500-char freeform note. */
  freeformNote?: string;
  /** Done with the report, in the same commit (functions/lib/reportFiling.js),
   *  and recorded on it. The answer says which were. */
  hideFromFeed?: boolean;
  blockAuthor?: boolean;
}

/** What the server did beside filing the report. */
export interface ReportOutcome {
  hidden: boolean;
  blocked: boolean;
}

/**
 * Packet 14: report creation is callable-only. The server resolves the
 * target (author/uid) and issues an unforgeable reportAuthority marker; the
 * client never sends targetUid/status/reason. A moderation action later
 * re-resolves the target from that marker — a report is evidence, not
 * authority.
 */
export async function reportContent(
  data: ReportContentInput
): Promise<ReportOutcome> {
  getAuthUid();
  const createReport = httpsCallable<
    ReportContentInput,
    { reportId: string } & Partial<ReportOutcome>
  >(getFirebaseFunctions(), "createReport");
  const answer = (await createReport(data)).data;
  return {
    hidden: answer?.hidden === true,
    blocked: answer?.blocked === true,
  };
}

/**
 * The server's own reason a report cannot be filed (too many this hour, or
 * the thing has gone), or null when it may not have been asked at all. Only
 * the second is worth sending again as it is.
 */
export function reportRefusal(err: unknown): string | null {
  const code = String((err as { code?: unknown } | null)?.code ?? "").replace(
    /^functions\//,
    ""
  );
  if (code === "resource-exhausted")
    return "Too many reports. Try again later.";
  if (code === "failed-precondition") return "This can’t be reported any more.";
  return null;
}

// ============================================
// Block User (App Store Guideline 1.2)
// ============================================
export async function blockUser(currentUid: string, targetUid: string) {
  const authedUid = getAuthUid();
  if (currentUid !== authedUid) throw new Error("Identity mismatch");
  await setDocGuarded(doc(db, "blocks", currentUid, "users", targetUid), {
    blockedAt: serverTimestamp(),
  });
  // Unfollow in both directions. The other person's side of their follow
  // is theirs, and the rules let the blocker remove it once the block
  // above exists. The rules refuse followers-only posts across a block
  // whatever is left, so the block stands if a delete fails; the failure
  // is logged rather than swallowed.
  const edges = [
    doc(db, "following", currentUid, "users", targetUid),
    doc(db, "followers", currentUid, "users", targetUid),
    doc(db, "following", targetUid, "users", currentUid),
    doc(db, "followers", targetUid, "users", currentUid),
    // And any request either way (Polish2): either person may remove one.
    doc(db, "followRequests", currentUid, "users", targetUid),
    doc(db, "followRequests", targetUid, "users", currentUid),
  ];
  const results = await Promise.allSettled(
    edges.map((ref) => deleteDocGuarded(ref))
  );
  results.forEach((result, i) => {
    if (result.status === "rejected") {
      captureError(
        result.reason instanceof Error
          ? result.reason
          : new Error(String(result.reason)),
        "network",
        { action: "blockUser", path: edges[i].path }
      );
    }
  });
}

export async function unblockUser(currentUid: string, targetUid: string) {
  const authedUid = getAuthUid();
  if (currentUid !== authedUid) throw new Error("Identity mismatch");
  await deleteDocGuarded(doc(db, "blocks", currentUid, "users", targetUid));
}

export async function isBlocked(
  currentUid: string,
  targetUid: string
): Promise<boolean> {
  const snap = await getDoc(doc(db, "blocks", currentUid, "users", targetUid));
  return snap.exists();
}

export async function getBlockedUsers(uid: string): Promise<string[]> {
  const snap = await getDocs(collection(db, "blocks", uid, "users"));
  return snap.docs.map((d) => d.id);
}

/**
 * Who has blocked this account, live (Polish3 call 1). The server's copy
 * of their blocks, `blockedBy/{uid}/users/{blocker}`, written by
 * onBlockWritten and readable only by this account; each row is just the
 * blocker's id. Returns the unsubscribe.
 */
export function subscribeBlockedBy(
  uid: string,
  onChange: (ids: string[]) => void,
  onError: (err: unknown) => void
): () => void {
  return onSnapshot(
    collection(db, "blockedBy", uid, "users"),
    (snap) => onChange(snap.docs.map((d) => d.id)),
    onError
  );
}

// ============================================
// Account Deletion (App Store Guideline 5.1.1(v))
// ============================================
/**
 * Delete the current user's account end-to-end. Runs server-side
 * via the `deleteMyAccount` Cloud Function — the Admin SDK on the
 * server bypasses Firestore rules, removes data from every known
 * subcollection + author-keyed top-level collection, deletes the
 * user's Storage files, and then deletes the Auth user as the
 * FINAL step (so a partial failure mid-flow leaves the user still
 * authenticated and retryable).
 *
 * Pre-W1f this ran client-side and deleted the Auth user first,
 * which stranded users in an inconsistent state if any Firestore
 * cleanup step failed afterwards.
 */
export { deleteAccount } from "./accountDeletionClient";

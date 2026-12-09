import { useCallback, useEffect, useState } from "react";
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
import { db } from "@/lib/firebase";
import { batchGetKudos, getFollowCounts } from "@/lib/socialApi";
import { activityToFeedItem, createdAtMs } from "@/lib/activityFeedItem";
import { BADGE_DEFINITIONS, type EarnedBadge } from "@/features/streaks/badges";
import { logger } from "@/lib/logger";
import type { FeedItem } from "@/hooks/useSocialFeed";
import { publicStreakAsOf } from "@/features/streaks/publicStreak";
import { localDateString } from "@/lib/dateHelpers";
import { parseMedalSummary, type Medal } from "@/features/challenges/medals";

/** Posts the profile lists, newest first. Also the window "This week"
 *  is counted from, so it is larger than a week's sessions for anyone. */
export const PROFILE_POSTS_LIMIT = 20;
/** Badges shown under the week card, newest first. */
export const PROFILE_BADGES_SHOWN = 4;

export interface ProfileIdentity {
  displayName: string;
  photoURL?: string;
}

/** `missing`: no profile document at all (a deleted account, a bad
 *  link). `error`: the read itself failed (offline, say), which is not
 *  evidence the profile is gone, so it offers a retry instead. */
export type ProfileStatus = "loading" | "missing" | "error" | "ready";

interface PostsState {
  items: FeedItem[];
  loading: boolean;
  /** The read failed: no items is not "nothing shared". */
  failed: boolean;
}

const POSTS_LOADING: PostsState = { items: [], loading: true, failed: false };

function postsQuery(uid: string, visibility: string | string[]) {
  return query(
    collection(db, "activities"),
    where("authorId", "==", uid),
    // One clause either way, so the index check reads one field.
    where("visibility", Array.isArray(visibility) ? "in" : "==", visibility),
    orderBy("createdAt", "desc"),
    limit(PROFILE_POSTS_LIMIT)
  );
}

/**
 * The visibility filter of each query a profile runs for its posts.
 *
 * Rules are not filters: a query for public AND followers-only posts is
 * refused whole for anyone who does not follow the person, which is most
 * people opening a profile from Explore (`firestore.rules.test.ts`, the
 * "profile:" cases). So someone else's profile asks for each kind on its
 * own, and the followers-only query fails quietly for a non-follower.
 * Your own profile asks for both at once, which the owner may, and never
 * for private sessions, because it shows what other people see.
 */
export function profilePostVisibilities(isOwn: boolean): (string | string[])[] {
  return isOwn ? [["public", "followers"]] : ["public", "followers"];
}

async function readPosts(uid: string, isOwn: boolean): Promise<FeedItem[]> {
  const snaps = await Promise.all(
    profilePostVisibilities(isOwn).map((visibility) => {
      const read = getDocs(postsQuery(uid, visibility));
      if (visibility === "public" || isOwn) return read;
      return read.catch((err: { code?: string }) => {
        if (err?.code !== "permission-denied") {
          logger.warn("[profile] followers-only posts read failed", err);
        }
        return null;
      });
    })
  );
  const byId = new Map<string, FeedItem>();
  for (const snap of snaps) {
    for (const d of snap?.docs ?? []) {
      byId.set(d.id, activityToFeedItem(d.id, d.data()));
    }
  }
  return [...byId.values()]
    .sort((a, b) => createdAtMs(b.createdAt) - createdAtMs(a.createdAt))
    .slice(0, PROFILE_POSTS_LIMIT);
}

function newestBadges(earnedMap: Record<string, unknown>): EarnedBadge[] {
  const earned: EarnedBadge[] = [];
  for (const [id, earnedAt] of Object.entries(earnedMap)) {
    // Another person's app wrote this, and the rules bound its size, not
    // each date's type: a number here made the sort below throw.
    if (typeof earnedAt !== "string") continue;
    const def = BADGE_DEFINITIONS.find((b) => b.id === id);
    if (!def) {
      // Schema drift: an id the client catalogue doesn't know. Skip it.
      logger.warn(`[profile] unknown badge id: ${id}`);
      continue;
    }
    earned.push({ ...def, earnedAt });
  }
  return earned
    .sort((a, b) => (b.earnedAt ?? "").localeCompare(a.earnedAt ?? ""))
    .slice(0, PROFILE_BADGES_SHOWN);
}

/**
 * A person's own badge record (`users/{uid}/streaks/data`.badges) as the
 * id → date map `newestBadges` reads.
 *
 * The streaks provider stores a LIST of badges, each with its `id` and
 * `earnedAt` (`useStreaks`, `tx.set(streaksRef, { badges })`), and mirrors
 * the map to the public profile. This reader took the list for the map, so
 * every entry's "date" was an object and was skipped: your own profile
 * showed none of your badges, with tests green on fixtures seeded in the
 * shape nothing writes. A map is still read, in case an older record has
 * one.
 */
export function ownEarnedMap(stored: unknown): Record<string, unknown> {
  if (Array.isArray(stored)) {
    const map: Record<string, unknown> = {};
    for (const entry of stored) {
      if (!entry || typeof entry !== "object") continue;
      const { id, earnedAt } = entry as { id?: unknown; earnedAt?: unknown };
      // An unearned badge is stored too, with no date.
      if (typeof id === "string" && earnedAt) map[id] = earnedAt;
    }
    return map;
  }
  return stored && typeof stored === "object"
    ? (stored as Record<string, unknown>)
    : {};
}

/**
 * Everything the profile page reads, for one (viewer, profile) pair. The
 * page is keyed by that pair, so a new profile starts from a fresh hook
 * and nothing from the last one can show while it loads.
 *
 * The page renders once the identity read settles; the posts, counts and
 * badges arrive after and fill in.
 */
export function useUserProfileData(uid: string, viewerUid: string | null) {
  const isOwn = viewerUid === uid;
  const [status, setStatus] = useState<ProfileStatus>("loading");
  const [identity, setIdentity] = useState<ProfileIdentity | null>(null);
  const [streak, setStreak] = useState(0);
  const [trainingForSpaceId, setTrainingForSpaceId] = useState<string | null>(
    null
  );
  const [followers, setFollowers] = useState<number | null>(null);
  const [followingCount, setFollowingCount] = useState<number | null>(null);
  // A count that couldn't be read stays null, not 0: "0 followers" is a
  // claim about the person.
  const [countsFailed, setCountsFailed] = useState(false);
  const [badges, setBadges] = useState<EarnedBadge[]>([]);
  const [badgesFailed, setBadgesFailed] = useState(false);
  /* Whether the badges have been read. Until they have, an empty list
     says nothing: a profile must not tell someone with badges that they
     have none yet. */
  const [badgesReady, setBadgesReady] = useState(false);
  // The trophy case (Soc15): null until the public profile has been read,
  // so a failed read is not drawn as "no medals".
  const [medals, setMedals] = useState<Medal[] | null>(null);
  const [posts, setPosts] = useState<PostsState>(POSTS_LOADING);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let cancelled = false;
    const live = () => !cancelled;

    // Identity: your own document for your own profile (the public copy
    // can trail it); the public projection for anyone else, which is the
    // only copy other people may read.
    const ownDoc = isOwn
      ? getDoc(doc(db, "users", uid))
      : Promise.resolve(null);
    const publicDoc = getDoc(doc(db, "users", uid, "public", "profile"));
    Promise.allSettled([ownDoc, publicDoc]).then(([own, pub]) => {
      if (!live()) return;
      const ownData =
        own.status === "fulfilled" && own.value?.exists()
          ? own.value.data()
          : null;
      const pubData =
        pub.status === "fulfilled" && pub.value.exists()
          ? pub.value.data()
          : null;
      if (pubData) {
        // The count the person's device last wrote, as of today: a lapsed
        // streak reads 0 rather than what it was when they stopped.
        setStreak(
          publicStreakAsOf(
            pubData.currentStreak,
            pubData.lastActiveDate,
            localDateString()
          )
        );
        // SOC-P2f — the chip validates kind + upcoming date itself.
        setTrainingForSpaceId(
          typeof pubData.trainingForSpaceId === "string"
            ? pubData.trainingForSpaceId
            : null
        );
        // The public summary for your own profile too: a profile shows how
        // it looks to other people.
        setMedals(parseMedalSummary(pubData.medalSummary));
        if (!isOwn) {
          const summary = pubData.badgeSummary as
            { earnedMap?: Record<string, unknown> } | undefined;
          setBadges(newestBadges(summary?.earnedMap ?? {}));
          setBadgesReady(true);
        }
      }
      // A profile with no public copy yet holds no medals; a read that
      // failed says nothing either way.
      if (!pubData && pub.status === "fulfilled") setMedals([]);
      const source = ownData ?? pubData;
      if (source) {
        setIdentity({
          displayName: (source.displayName as string | undefined) || "Athlete",
          photoURL: (source.photoURL as string | null | undefined) ?? undefined,
        });
        setStatus("ready");
        return;
      }
      /* The rules refuse someone else's profile to a reader its owner
         blocked (Polish3 call 1). That is not available, as a missing
         profile is, not a connection worth retrying. */
      if (
        !isOwn &&
        pub.status === "rejected" &&
        (pub.reason as { code?: string } | undefined)?.code ===
          "permission-denied"
      ) {
        setStatus("missing");
        return;
      }
      const failed = own.status === "rejected" || pub.status === "rejected";
      if (failed) {
        logger.warn(
          `[profile] identity read failed for ${uid}`,
          own.status === "rejected"
            ? own.reason
            : (pub as PromiseRejectedResult).reason
        );
      }
      setStatus(failed ? "error" : "missing");
    });

    const countFailed = (err: unknown) => {
      /* The rules refuse the counts to a reader their owner blocked, as
         they do the profile, which is drawn as not available. That is
         the rules working, not a read worth a warning. */
      const refused =
        !isOwn &&
        (err as { code?: string } | undefined)?.code === "permission-denied";
      if (!refused) {
        logger.warn(`[profile] follow counts read failed for ${uid}`, err);
      }
      if (live()) setCountsFailed(true);
    };
    getFollowCounts(uid, isOwn)
      .then((counts) => {
        if (!live()) return;
        setFollowers(counts.followers);
        setFollowingCount(counts.following);
      })
      .catch(countFailed);

    // Your own badges come from the live record (owner-only), so their
    // dates are the real ones rather than the public summary's copy.
    if (isOwn) {
      getDoc(doc(db, "users", uid, "streaks", "data"))
        .then((snap) => {
          if (!live()) return;
          // No record yet is an account that has earned nothing.
          setBadgesReady(true);
          if (!snap.exists()) return;
          setBadges(newestBadges(ownEarnedMap(snap.data().badges)));
        })
        .catch((err) => {
          logger.warn(`[profile] badges read failed for ${uid}`, err);
          if (live()) setBadgesFailed(true);
        });
    }

    readPosts(uid, isOwn)
      .then((items) => {
        if (!live()) return;
        setPosts({ items, loading: false, failed: false });
        if (!viewerUid || items.length === 0) return;
        void batchGetKudos(
          items.map((i) => i.activityId),
          viewerUid
        )
          .then((liked) => {
            if (!live()) return;
            setPosts((current) =>
              current.failed || current.loading
                ? current
                : {
                    ...current,
                    items: current.items.map((i) => ({
                      ...i,
                      liked: liked[i.activityId] || false,
                    })),
                  }
            );
          })
          .catch(() => {});
      })
      .catch((err) => {
        logger.warn(`[profile] posts read failed for ${uid}`, err);
        if (live()) setPosts({ items: [], loading: false, failed: true });
      });

    return () => {
      cancelled = true;
    };
  }, [uid, viewerUid, isOwn, attempt]);

  const retry = useCallback(() => {
    setStatus("loading");
    setPosts(POSTS_LOADING);
    setFollowers(null);
    setFollowingCount(null);
    setCountsFailed(false);
    setBadgesFailed(false);
    setBadgesReady(false);
    setMedals(null);
    setAttempt((n) => n + 1);
  }, []);

  /** Following or unfollowing from the page moves the count at once. */
  const adjustFollowers = useCallback((delta: number) => {
    setFollowers((n) => (n === null ? n : Math.max(0, n + delta)));
  }, []);

  /** Accepting their request from the page: they follow one more. */
  const adjustFollowing = useCallback((delta: number) => {
    setFollowingCount((n) => (n === null ? n : Math.max(0, n + delta)));
  }, []);

  return {
    status,
    identity,
    streak,
    trainingForSpaceId,
    followers,
    followingCount,
    countsFailed,
    badges,
    badgesFailed,
    badgesReady,
    medals,
    posts: posts.items,
    postsLoading: posts.loading,
    postsFailed: posts.failed,
    retry,
    adjustFollowers,
    adjustFollowing,
  };
}

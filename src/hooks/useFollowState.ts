import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { useUid } from "@/lib/auth";
import {
  cancelFollowRequest,
  followOrRequest,
  hasRequestedFollow,
  isFollowing,
  unfollowUser,
} from "@/lib/socialApi";
import { logger } from "@/lib/logger";

/**
 * Whether the signed-in person follows someone, shared by every control
 * that shows it: the Follow button on a profile or in People, the Follow
 * link on a post, the People to follow row.
 *
 * Every control for a person shares one answer, so a follow from any of
 * them shows on all of them at once. The other person changes it too
 * (they accept, remove or block), and an iPhone app stays open for days,
 * so a Follow button reads it again each time it opens, showing what was
 * known meanwhile; a post's link, which a feed draws by the dozen, reads
 * once. `forgetFollowState` is for a change this device hears about.
 * Keyed by viewer, so an account switch starts from nothing.
 *
 * "requested" is a follow waiting for the person to accept it (Polish2: an
 * account approves each follower unless it turns that off).
 */
type Known = FollowState | "failed";

/** Where the signed-in person stands with someone. */
export type FollowState = "following" | "requested" | "not-following";

/** How long an answer is taken as it stands. It keeps a list whose rows
 *  have just been noted from asking about each of them. */
const FRESH_MS = 30_000;

const states = new Map<string, { known: Known; at: number }>();
/** The read under way for a person. Anything learned since it started
 *  drops it, and its answer with it. */
const pending = new Map<string, object>();
const listeners = new Set<() => void>();

const keyOf = (viewer: string, target: string) => `${viewer}:${target}`;

function emit() {
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Write an answer down. One learned while a read was out wins over it. */
function put(key: string, known: Known) {
  pending.delete(key);
  const changed = states.get(key)?.known !== known;
  states.set(key, { known, at: Date.now() });
  if (changed) emit();
}

/** Record what is already known without a read: a suggestion list holds
 *  only people the viewer doesn't follow, and the Following list only
 *  people they do, so their rows needn't ask. */
export function noteFollowState(
  viewer: string,
  target: string,
  following: boolean
): void {
  put(keyOf(viewer, target), following ? "following" : "not-following");
}

/** Something changed between the two (they accepted, or one blocked or
 *  unblocked the other): ask again, now if a control is on screen. */
export function forgetFollowState(viewer: string, target: string): void {
  const key = keyOf(viewer, target);
  const had = states.delete(key);
  // A read under way may have missed the change, so it starts over.
  if (pending.delete(key)) load(viewer, target, true);
  if (had) emit();
}

function load(viewer: string, target: string, readAgain: boolean) {
  const key = keyOf(viewer, target);
  if (pending.has(key)) return;
  const had = states.get(key);
  if (had) {
    if (Date.now() - had.at < FRESH_MS) return;
    if (!readAgain && had.known !== "failed") return;
  }
  const read = {};
  pending.set(key, read);
  const settle = (known: Known) => {
    if (pending.get(key) === read) put(key, known);
  };
  isFollowing(viewer, target)
    .then(async (v): Promise<Known> => {
      if (v) return "following";
      return (await hasRequestedFollow(viewer, target))
        ? "requested"
        : "not-following";
    })
    .then(settle, (err: unknown) => {
      logger.error("[followState] isFollowing check failed", err);
      settle(had?.known ?? "failed");
    });
}

/** Test seam: forget everything (each test starts a fresh session). */
export function __resetFollowStatesForTests(): void {
  states.clear();
  pending.clear();
  emit();
}

export function useFollowState(
  targetUid: string,
  { readAgain = false }: { readAgain?: boolean } = {}
) {
  const viewer = useUid();
  const key = viewer ? keyOf(viewer, targetUid) : null;
  const known = useSyncExternalStore(subscribe, () =>
    key ? states.get(key)?.known : undefined
  );
  const unread = known === undefined;
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!viewer || viewer === targetUid) return;
    load(viewer, targetUid, readAgain);
  }, [viewer, targetUid, readAgain, unread]);

  /** Follow (or ask to), or undo either. Undoing shows at once and is put
   *  back if the write fails; a follow waits for the write, which says
   *  whether it became a follow or a request. Resolves to where things
   *  stand once it lands, or null when it did not. */
  const toggle = useCallback(
    async (next: boolean): Promise<FollowState | null> => {
      if (!viewer || viewer === targetUid) return null;
      const key = keyOf(viewer, targetUid);
      const before = states.get(key)?.known;
      if (!next) put(key, "not-following");
      setBusy(true);
      try {
        if (next) {
          const outcome = await followOrRequest(viewer, targetUid);
          put(key, outcome);
          return outcome;
        }
        if (before === "requested") {
          // Accepted since: the request is gone, and they follow them. Say
          // so and stop there; a second tap unfollows.
          if (await isFollowing(viewer, targetUid)) {
            put(key, "following");
            return "following";
          }
          await cancelFollowRequest(viewer, targetUid);
        } else {
          await unfollowUser(viewer, targetUid);
        }
        return "not-following";
      } catch (err) {
        logger.error("[followState] toggle failed", err);
        if (before === undefined) forgetFollowState(viewer, targetUid);
        else put(key, before);
        return null;
      } finally {
        setBusy(false);
      }
    },
    [viewer, targetUid]
  );

  return {
    /** null until known, or when the check failed. False while a request
     *  waits: the person is not followed yet. */
    following:
      known === "following"
        ? true
        : known === "not-following" || known === "requested"
          ? false
          : null,
    /** A follow request waiting for the person to accept it. */
    requested: known === "requested",
    /** True once the check has answered, either way. */
    settled: known !== undefined,
    busy,
    toggle,
  };
}

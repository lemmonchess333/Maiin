/**
 * Posting a saved session to the feed, and taking the post back.
 *
 * The three finish screens (a programme workout, a saved routine, a run)
 * each built the same chain by hand: open the sheet, post or queue, record
 * the link on the session. The copies had already drifted. The routine's
 * swallowed a failed post, so a failure looked like nothing happening,
 * and only the run's re-queued a post that failed because the connection
 * dropped. Each now supplies only what differs, the preview and the
 * payload, and this module owns the rest.
 *
 * Sharing is automatic once the user has said so ("Share sessions
 * automatically?", asked once; see `finishShareStart`), so a session can be
 * posted without a tap. Two guards follow from that:
 *
 * - A post is remembered per session for the life of the app, so a finish
 *   screen that mounts again for the same session (a retried save, a
 *   remount) shows the existing post instead of posting it twice. One an
 *   earlier finish left in the phone's queue is taken out before another is
 *   made.
 * - Every post can be taken back from the screen that made it
 *   (`withdrawSessionPost`).
 */
import { doc } from "firebase/firestore";
import { db } from "@/lib/firebase";
import { deleteDocGuarded } from "@/lib/firestoreWrite";
import { logger } from "@/lib/logger";
import { hasQueuedWorkoutCompletion } from "@/lib/offlineQueue";
import { postActivity } from "@/lib/socialApi";
import type { ActivityPost } from "@/lib/activityPost";
import {
  compose,
  composeSettled,
  enqueueShare,
  type ActivityPreview,
  type ShareDecision,
  type ShareType,
  type ShareVisibility,
  withdrawQueuedShare,
} from "@/lib/shareComposer";
import {
  clearSharedActivity,
  readSharedActivityId,
  recordSharedActivity,
  type ShareSource,
} from "@/lib/sessionDelete";

export type ShareOutcome =
  | { status: "posted"; visibility: ShareVisibility; activityId: string }
  /** Offline, or the session's own save has not landed: waiting in the
   *  share queue, posted when the app next sends what the phone holds. */
  | { status: "queued"; visibility: ShareVisibility }
  | { status: "declined" };

export type LiveShareOutcome = Exclude<ShareOutcome, { status: "declined" }>;

export interface SessionShareAction {
  uid: string;
  type: ShareType;
  source: ShareSource;
  /** With a decision, posts without asking. Without one, opens the share
   *  sheet and posts what the user picks there; `onChosen` is told the
   *  audience picked, as the post goes out. */
  post: (
    decision?: ShareDecision,
    onChosen?: (visibility: ShareVisibility) => void
  ) => Promise<ShareOutcome>;
}

const live = new Map<string, LiveShareOutcome>();
/** Posts under way, by session, so a second action for the same session
 *  (a resumed save chain builds a new one) waits on the first post. */
const inflight = new Map<string, Promise<ShareOutcome>>();
/** The post Undo last deleted, by session. The queue still answers with the
 *  id of one it sent, and a session shared again needs a new post. */
const takenBack = new Map<string, string>();

function keyOf(uid: string, source: ShareSource): string {
  return `${uid}:${source.kind}:${source.id}`;
}

/** The post this session already has in this app session, if any. */
export function liveSessionPost(
  action: Pick<SessionShareAction, "uid" | "source">
): LiveShareOutcome | undefined {
  return live.get(keyOf(action.uid, action.source));
}

/** The id of this session's post once it is on the feed (not while it
 *  waits offline): the share card links to it (App1 Q51). */
export function postedActivityId(
  action: Pick<SessionShareAction, "uid" | "source"> | undefined
): string | undefined {
  const outcome = action ? liveSessionPost(action) : undefined;
  return outcome?.status === "posted" ? outcome.activityId : undefined;
}

export function createSessionShare({
  uid,
  type,
  source,
  preview,
  payload,
  afterPost,
  landing,
}: {
  uid: string;
  type: ShareType;
  source: ShareSource;
  /** What the share sheet shows. Only built if the sheet opens. */
  preview: () => ActivityPreview;
  payload: (decision: ShareDecision) => ActivityPost;
  /** Work that adds to the post once it exists (a run's map image). Run
   *  once, when this action posts it online, and never awaited: the post
   *  is done without it. A post queued offline does not run it. */
  afterPost?: (activityId: string) => void;
  /** A workout's own save, while the server's answer to it is on its way.
   *  The post waits for it, so it can be linked to a workout that is there,
   *  and waits in the share queue, so closing the app meanwhile loses
   *  neither. */
  landing?: Promise<"synced" | "failed">;
}): SessionShareAction {
  const key = keyOf(uid, source);
  const post: SessionShareAction["post"] = (decision, onChosen) => {
    const existing = live.get(key);
    if (existing) return Promise.resolve(existing);
    const running = inflight.get(key);
    if (running) return running;
    const started = (async (): Promise<ShareOutcome> => {
      const chosen = decision ?? (await compose(uid, preview()));
      if (!chosen) return { status: "declined" };
      onChosen?.(chosen.visibility);
      let outcome: LiveShareOutcome;
      try {
        const activity = payload(chosen);
        /* The save's answer says how that try went, and a later one can land
           it, so whether the workout is saved is asked of the phone. */
        const unsaved =
          landing !== undefined && hasQueuedWorkoutCompletion(uid, source.id);
        if (unsaved) enqueueShare(uid, activity, source);
        outcome =
          unsaved && (await landing) === "failed"
            ? { status: "queued", visibility: chosen.visibility }
            : await publish(uid, activity, source, chosen.visibility);
      } catch (err) {
        if (!decision) composeSettled(false);
        throw err;
      }
      live.set(key, outcome);
      if (!decision) composeSettled(true);
      if (outcome.status === "posted" && afterPost) {
        try {
          afterPost(outcome.activityId);
        } catch (err) {
          logger.warn("[sessionPost] after-post work failed:", err);
        }
      }
      return outcome;
    })().finally(() => {
      inflight.delete(key);
    });
    inflight.set(key, started);
    return started;
  };
  return { uid, type, source, post };
}

async function publish(
  uid: string,
  payload: ActivityPost,
  source: ShareSource,
  visibility: ShareVisibility
): Promise<LiveShareOutcome> {
  const queue = (): LiveShareOutcome => {
    enqueueShare(uid, payload, source);
    return { status: "queued", visibility };
  };
  // Checked up front, not only in a catch: offline, the Firestore SDK
  // parks the write rather than rejecting it, so a catch-only branch never
  // runs and the post waits on a promise that never settles.
  if (typeof navigator !== "undefined" && navigator.onLine === false) {
    return queue();
  }
  // A copy waiting in the queue is this post. Where the app's own send has
  // reached it first, it is made already. A phone whose store cannot be read
  // has no copy it could send.
  const waiting = await withdrawQueuedShare(uid, source).catch(() => null);
  if (
    waiting?.status === "posted" &&
    takenBack.get(keyOf(uid, source)) !== waiting.activityId
  )
    return { status: "posted", visibility, activityId: waiting.activityId };
  try {
    const activityId = await postActivity(payload);
    // The link that lets deleting the session delete its post, and lets
    // `/workout/:id` show it as shared. Best-effort inside the helper.
    await recordSharedActivity(uid, source, activityId);
    return { status: "posted", visibility, activityId };
  } catch (err) {
    if (typeof navigator !== "undefined" && navigator.onLine === false) {
      return queue();
    }
    throw err;
  }
}

/**
 * Takes a session's post back: deletes it (or drops it from the offline
 * queue) and clears the session's link to it. Resolves with what it did,
 * for the finish screen to say: "removed" when there was a post to delete,
 * "cancelled" when it had not been sent. Throws if it could not, and the
 * finish screen then keeps showing the post.
 */
export async function withdrawSessionPost(
  action: Pick<SessionShareAction, "uid" | "source">,
  outcome: LiveShareOutcome
): Promise<"removed" | "cancelled"> {
  const { uid, source } = action;
  let activityId: string | null =
    outcome.status === "posted" ? outcome.activityId : null;
  if (outcome.status === "queued") {
    // A queued post the drain is sending is waited for rather than
    // cancelled, and one it has sent comes back with the id it posted.
    const queued = await withdrawQueuedShare(uid, source);
    if (queued.status === "posted") activityId = queued.activityId;
    else if (queued.status === "unknown") {
      // Sent by a drain this app session did not run, such as another
      // tab's: the session's link names the post.
      activityId = await readSharedActivityId(uid, source);
    }
  }
  if (activityId) {
    const writes = Promise.all([
      deleteDocGuarded(doc(db, "activities", activityId)),
      clearSharedActivity(uid, source),
    ]);
    if (typeof navigator !== "undefined" && navigator.onLine === false) {
      // Offline, the SDK applies both writes locally and does not settle
      // them until it reconnects, so waiting would leave Undo spinning.
      // The persistent cache keeps them for the reconnect.
      void writes.catch((err) =>
        logger.warn("[sessionPost] offline withdraw failed:", err)
      );
    } else {
      await writes;
    }
    takenBack.set(keyOf(uid, source), activityId);
  }
  live.delete(keyOf(uid, source));
  return activityId ? "removed" : "cancelled";
}

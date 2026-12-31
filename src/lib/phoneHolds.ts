/**
 * What this phone still holds for an account: everything a person did here
 * that has not reached it.
 *
 * Five queues keep it, and each stays as it is, because they differ on
 * purpose. Saves are ordered per document, the plan's changes, drinks and
 * weigh-ins are strictly in order (an Undo follows its entry), and a post
 * leaves its queue before it is sent, so it cannot be posted twice. What is
 * the same for all of them is what this module answers: what is waiting,
 * send it, and let go of what can never be saved. The line at the top, the
 * sheet behind it and the app's own retries ask here, so none of them names
 * the queues, and a sixth is counted and sent by being added here.
 */
import {
  commandOutboxVersion,
  outboxLength,
  queuedCommands,
  subscribeCommandOutbox,
} from "@/features/program/commandOutbox";
import { db } from "@/lib/firebase";
import { logger } from "@/lib/logger";
import {
  discardRefusedSaves,
  flushQueue,
  queuedChanges,
  queuedWritesVersion,
  refusedForGood,
  subscribeQueuedWrites,
  unsyncedCounts,
  type QueuedChange,
} from "@/lib/offlineQueue";
import type { ShareSource } from "@/lib/sessionDelete";
import {
  cancelQueuedShare,
  drainQueue,
  queuedShares,
  subscribeQueuedShares,
  type PendingShare,
} from "@/lib/shareComposer";
import {
  flushWater,
  pendingWater,
  WATER_CHANGED,
  waterSyncError,
  type WaterAction,
} from "@/lib/waterActions";
import {
  flushQueuedWeights,
  pendingWeights,
  WEIGHT_CHANGED,
  weightSyncFailed,
  type WeightAction,
} from "@/lib/weightQueue";

/** Tried and not landed yet, or one no retry can save. */
type Trouble = "failed" | "refused";

export interface PhoneHolds {
  /** Runs, workouts, meals and settings. */
  saves: QueuedChange[];
  plan: { queuedAt: number }[];
  weighIns: WeightAction[];
  drinks: WaterAction[];
  posts: (PendingShare & { key: string; trouble?: Trouble })[];
  /** These two send in order, so one that did not land holds back the rest. */
  weighInsFailed: boolean;
  drinksFailed: boolean;
}

const postKey = (item: { id: string; source?: ShareSource }) =>
  item.source
    ? `post/${item.source.kind}/${item.source.id}`
    : `post/${item.id}`;

/** What came of sending each post, by account and post, while the app is
 *  open. The queue holds only the post, and a restart sends it again. */
const postTrouble = new Map<string, Trouble>();

export function phoneHolds(uid: string): PhoneHolds {
  return {
    saves: queuedChanges(uid),
    plan: queuedCommands(uid),
    weighIns: pendingWeights(uid),
    drinks: pendingWater(uid),
    posts: queuedShares(uid).map((item) => {
      const key = postKey(item);
      return { ...item, key, trouble: postTrouble.get(`${uid}:${key}`) };
    }),
    weighInsFailed: weightSyncFailed(uid),
    drinksFailed: waterSyncError(uid) !== undefined,
  };
}

/** How many changes are waiting their turn, and how many need the person:
 *  as many as `unsyncedChanges` names, without naming them. */
export function phoneHoldCounts(uid: string): {
  waiting: number;
  stuck: number;
} {
  const saves = unsyncedCounts(uid);
  let waiting = saves.waiting + outboxLength(uid);
  let stuck = saves.failed + saves.refused;
  const add = (count: number, failed: boolean) => {
    if (failed) stuck += count;
    else waiting += count;
  };
  // A day has one weight, however often it was corrected.
  add(
    new Set(pendingWeights(uid).map((w) => w.date)).size,
    weightSyncFailed(uid)
  );
  add(pendingWater(uid).length, waterSyncError(uid) !== undefined);
  for (const item of queuedShares(uid))
    add(1, postTrouble.has(`${uid}:${postKey(item)}`));
  return { waiting, stuck };
}

let version = 0;
const listeners = new Set<() => void>();
let stops: (() => void)[] = [];
function changed(): void {
  version += 1;
  listeners.forEach((listener) => listener());
}

/** Hears of every change to what is held, from this tab and any other. */
export function subscribePhoneHolds(listener: () => void): () => void {
  if (listeners.size === 0) {
    const events = [WEIGHT_CHANGED, WATER_CHANGED, "storage"];
    events.forEach((name) => window.addEventListener(name, changed));
    stops = [
      subscribeQueuedWrites(changed),
      subscribeCommandOutbox(changed),
      subscribeQueuedShares(changed),
      () => events.forEach((name) => window.removeEventListener(name, changed)),
    ];
  }
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
    if (listeners.size > 0) return;
    stops.forEach((stop) => stop());
    stops = [];
  };
}

/** Moves on whenever what is held does. */
export const phoneHoldsVersion = () =>
  `${queuedWritesVersion()}:${commandOutboxVersion()}:${version}`;

async function sendPosts(uid: string): Promise<void> {
  if (queuedShares(uid).length === 0) return;
  const [{ postActivity }, { recordSharedActivity }] = await Promise.all([
    import("@/lib/socialApi"),
    import("@/lib/sessionDelete"),
  ]);
  await drainQueue(uid, async (payload, source) => {
    const key = source && `${uid}:${postKey({ id: "", source })}`;
    let activityId: string;
    try {
      activityId = await postActivity(
        payload as Parameters<typeof postActivity>[0]
      );
    } catch (error) {
      if (key)
        postTrouble.set(key, refusedForGood(error) ? "refused" : "failed");
      throw error;
    }
    if (key) postTrouble.delete(key);
    /* The same link a post made online records, so deleting the session
       deletes this one too. Best-effort inside: a link that could not be
       written must not send the post again, so it comes after. */
    if (source) await recordSharedActivity(uid, source, activityId);
    // Passed back so an Undo can delete this post by its id.
    return activityId;
  });
  // A post that went back in the queue did so after its answer was noted.
  changed();
}

/**
 * Sends everything held for this account, once there is a connection. Each
 * queue keeps what it could not send for the next try, and one that fails
 * never holds up another. Resolves when all of them have been tried.
 */
export async function sendPhoneHolds(uid: string): Promise<void> {
  if (!navigator.onLine) return;
  const tries: [string, () => Promise<unknown>][] = [
    ["weigh-ins", () => flushQueuedWeights(uid)],
    ["saves", () => flushQueue(db, uid)],
    ["drinks", () => flushWater(uid)],
    [
      "plan changes",
      /* Callable invocations, not `setDoc` replays, so they cannot share the
         queue of saves. Safe to replay: the server dedupes on `commandId`. */
      async () => {
        if (outboxLength(uid) === 0) return;
        const { flushProgramCommands } =
          await import("@/features/program/programCommandClient");
        await flushProgramCommands(uid);
      },
    ],
    ["posts", () => sendPosts(uid)],
  ];
  await Promise.all(
    tries.map(async ([what, send]) => {
      try {
        await send();
      } catch (error) {
        // A chunk that did not load (a stale deploy) ends here too.
        logger.warn(`[phoneHolds] ${what} kept for the next try`, error);
      }
    })
  );
}

/** Lets go of one change no retry can save, by its key. */
export async function discardPhoneHold(
  uid: string,
  key: string
): Promise<void> {
  const post = queuedShares(uid).find((item) => postKey(item) === key);
  if (!post) {
    await discardRefusedSaves(uid, key);
    return;
  }
  if (post.source) cancelQueuedShare(uid, post.source);
  postTrouble.delete(`${uid}:${key}`);
}

import {
  doc,
  getDoc,
  runTransaction,
  writeBatch,
  type DocumentReference,
  type WriteBatch,
} from "firebase/firestore";
import { db } from "@/lib/firebase";
import { updateDocGuarded, deleteDocGuarded } from "@/lib/firestoreWrite";
import { stripUndefined } from "@/lib/firestoreGuards";
import { invalidateLiftRecords } from "@/lib/liftRecordsStore";
import { dropPlacedRun } from "@/lib/runPlacingHistory";
import {
  planWithoutSession,
  type SavedProgrammeCompletion,
} from "@/lib/workoutCompletion";
import type { ProgramState } from "@/features/program/programTypes";
import {
  flushQueue,
  hasQueuedWorkoutCompletion,
  isSaveWaiting,
  queueBehindWaitingSave,
} from "@/lib/offlineQueue";
import { logger } from "@/lib/logger";
import { countedMetres, shoeMovedBy } from "@/lib/shoeMileage";
import { removeHealthRun } from "@/lib/healthRunMemory";
import { healthWorkoutIdOf } from "@/lib/healthRunRecord";
import {
  queueHealthWorkoutDeletion,
  reconcilePendingHealthExports,
} from "@/lib/healthWorkoutExport";

/**
 * Deleting one logged session — the client half of ADR-0012.
 *
 * The server half (`onWorkoutDeleted` / `onRunDeleted`) is what makes this
 * safe to offer at all. Before it existed, deleting a session fired
 * nothing: challenge standing and lifetime totals kept the deleted
 * session's contribution forever, so `useWorkouts.deleteWorkout` was
 * written and deliberately wired to nothing, and runs had no delete path
 * at all. Do not call this from a build where those triggers are not
 * deployed — the damage would be silent, and the user has been told the
 * record is gone.
 *
 * What the user gets back, per ADR-0012: challenge progress and lifetime
 * totals are reversed by the trigger; the Performance Index recovers on
 * its next recompute; a `fastest_effort` best whose driving run is
 * deleted is REBUILT from surviving runs (third amendment); milestone
 * badges stay. The confirmation copy says so rather than implying a
 * clean undo.
 *
 * A deleted workout also marks the best-lift map stale, in the same
 * commit, so its next load rebuilds the bests from the workouts that
 * remain: a mis-logged best must not stay the best to beat. The map is a
 * cache only this app writes (`liftRecordsStore.ts`), so its repair is
 * here rather than in the trigger.
 *
 * And it puts the plan back (Lift4 (14), ADR-0012's fifth amendment):
 * when nothing has moved on since the session (the check a correction
 * makes, `sessionStillInPlan`), the lifts it stepped return to the weights
 * and reps they had and its day is no longer done, in the same
 * transaction as the delete.
 *
 * `deleteDoc` is raw on purpose. The `firestoreWrite` guards exist to
 * strip `undefined` (which Firestore rejects) and to survive offline-queue
 * replay — a delete carries no payload to strip, and there is no
 * delete-shaped guard to route through.
 */

export type SessionKind = "workout" | "run";

/**
 * A deleted run's distance comes off its shoe, in the delete's own commit:
 * the finish put it there, and only Settings' recount would otherwise take
 * it off again, so a mistaken run brought the pair's replacement forward.
 * Read before the delete, while the run still says which pair it was in.
 * A read that fails leaves the shoe as it is and never holds the delete.
 */
async function shoeLessRun(
  uid: string,
  run: DocumentReference
): Promise<((batch: WriteBatch) => void) | undefined> {
  try {
    const saved = (await getDoc(run)).data() as
      Record<string, unknown> | undefined;
    const shoeId = saved?.shoeId;
    if (!saved || typeof shoeId !== "string" || !shoeId) return undefined;
    const metres = countedMetres(saved);
    if (metres === 0) return undefined;
    const ref = doc(db, "users", uid, "shoes", shoeId);
    const shoe = (await getDoc(ref)).data() as
      Record<string, unknown> | undefined;
    const lighter = shoe && shoeMovedBy(shoe, -metres / 1000);
    return lighter ? (batch) => batch.update(ref, lighter) : undefined;
  } catch (err) {
    logger.warn("[sessionDelete] the run's shoe was not read:", err);
    return undefined;
  }
}

const COLLECTION: Record<SessionKind, string> = {
  workout: "workouts",
  run: "runs",
};

/**
 * A shared feed post is a SEPARATE document, not a view of the session, so
 * deleting the session would otherwise strand a public claim about a
 * session that no longer exists — and nothing in the app can delete a post
 * on its own, so the user would have no way to clear it.
 *
 * Every share path records the link via `recordSharedActivity` below —
 * the save-time composers (programme, routine, run), `/workout/:id`'s
 * share sheet, and the offline drain, which carries a `ShareSource` on
 * the queued item for exactly this. Sessions shared before the run-side
 * and drain-side markers existed have no link, and the confirmation copy
 * says their post stays rather than pretending otherwise.
 */
export async function deleteLoggedSession({
  uid,
  kind,
  id,
  sharedActivityId,
}: {
  uid: string;
  kind: SessionKind;
  id: string;
  sharedActivityId?: string | null;
}): Promise<void> {
  // A queued create must finish before deletion, or replay could restore it.
  // Retain the local recovery copy if reconnect or sync fails.
  if (kind === "run" && isSaveWaiting(uid, `users/${uid}/runs`, id)) {
    if (!navigator.onLine) throw new Error("Connect to delete this run.");
    await flushQueue(db, uid);
    if (isSaveWaiting(uid, `users/${uid}/runs`, id))
      throw new Error("Sync this run before deleting it.");
  }
  // A finished workout whose save is still queued, or failed and kept to
  // retry, shows in History from the queue but is not on the server yet:
  // the delete would find nothing, and the next flush would save it and
  // tick its plan day. Send it first, so the delete takes it and its
  // progression back off.
  if (kind === "workout" && hasQueuedWorkoutCompletion(uid, id)) {
    if (!navigator.onLine) throw new Error("Connect to delete this workout.");
    await flushQueue(db, uid);
    if (hasQueuedWorkoutCompletion(uid, id))
      throw new Error("Sync this workout before deleting it.");
  }
  // Persist the native HealthKit cleanup intent BEFORE deleting a run. If the
  // app dies just after Firestore accepts the delete, the next foreground can
  // still remove its app-owned workout. Reconciliation waits until the server
  // confirms the run is absent, so a failed delete never removes Health data.
  if (kind === "run" && !queueHealthWorkoutDeletion(uid, id))
    throw new Error("Could not prepare Apple Health cleanup. Try again.");
  // Post FIRST, session second. The reverse order strands the post if the
  // second delete fails — and the post is the half the user cannot clear
  // by retrying, because the session it was reachable from is already
  // gone. This way a partial failure leaves the session in place and a
  // retry is a plain repeat (deleting an already-deleted doc succeeds).
  if (sharedActivityId) {
    await deleteDocGuarded(doc(db, "activities", sharedActivityId));
  }
  const session = doc(db, "users", uid, COLLECTION[kind], id);
  if (kind === "run") {
    // Run31: a run added from Apple Health is still in Health once it is
    // deleted here. That it was removed goes with the delete, or the next
    // open adds it back.
    const workoutId = healthWorkoutIdOf(id);
    const alongside = await shoeLessRun(uid, session);
    if (workoutId) await removeHealthRun(uid, workoutId, session, alongside);
    else {
      const batch = writeBatch(db);
      batch.delete(session);
      alongside?.(batch);
      await batch.commit();
    }
    // The run no longer ranks the runs after it on their pages.
    dropPlacedRun(uid, id);
    // The pre-delete attempt may have seen the still-existing server run.
    // Retry once it settles, then keep the durable intent for future retries.
    void reconcilePendingHealthExports(uid)
      .then(() => reconcilePendingHealthExports(uid))
      .catch(() => {});
    return;
  }
  const programRef = doc(db, "users", uid, "programState", "current");
  await runTransaction(db, async (transaction) => {
    const snapshot = await transaction.get(session);
    const saved = snapshot.exists()
      ? (snapshot.data() as { programmeCompletion?: SavedProgrammeCompletion })
          .programmeCompletion
      : undefined;
    if (saved) {
      const program = await transaction.get(programRef);
      const restored = program.exists()
        ? planWithoutSession(program.data() as ProgramState, saved, id)
        : null;
      if (restored)
        transaction.set(
          programRef,
          stripUndefined({ ...restored, updatedAt: Date.now() })
        );
    }
    transaction.delete(session);
    invalidateLiftRecords(transaction, uid);
  });
}

/** Where a feed post came from — carried on queued shares so the drain
 *  can record the link after posting. */
export interface ShareSource {
  kind: SessionKind;
  id: string;
}

/**
 * Record a posted activity's id back onto its source session.
 *
 * This link is the ONLY thing that lets `deleteLoggedSession` clear the
 * feed post when the session is deleted — without it the post is
 * stranded: a public claim about a session that no longer exists, which
 * nothing in the app can remove. It also dedupes: `/workout/:id` reads it
 * to show "Shared to your feed" instead of offering a second post.
 *
 * One helper instead of a copy per share surface, because it had already
 * started drifting: the two workout save-composers wrote it inline, the
 * share sheet wrote a third copy, and the run path and the offline drain
 * wrote nothing — so a shared run, or ANY session shared offline,
 * stranded its post on delete.
 *
 * Best-effort by contract: a failed marker costs a possible duplicate
 * post (and a stranded one if the session is later deleted) — never the
 * post itself, and never the save. Every caller relied on that, so the
 * swallow lives here rather than being re-implemented at each site.
 */
export async function recordSharedActivity(
  uid: string,
  source: ShareSource,
  activityId: string
): Promise<void> {
  try {
    await writeSharedMarker(uid, source, activityId);
  } catch (err) {
    logger.warn("[sessionDelete] shared marker write failed:", err);
  }
}

/**
 * Clears the link when the post itself is taken back (the finish screen's
 * Undo), so `/workout/:id` offers "Share to feed" again rather than
 * claiming a post that no longer exists. Null, not a deleted field: a run
 * still waiting in the durable queue carries this as queued JSON, and a
 * delete sentinel cannot be serialised into it. Every reader treats null
 * as "not shared".
 *
 * Unlike `recordSharedActivity` this throws: an Undo that left the link
 * behind has not finished, and the caller says so.
 */
export async function clearSharedActivity(
  uid: string,
  source: ShareSource
): Promise<void> {
  await writeSharedMarker(uid, source, null);
}

async function writeSharedMarker(
  uid: string,
  source: ShareSource,
  activityId: string | null
): Promise<void> {
  const marker = { sharedActivityId: activityId };
  const collection = COLLECTION[source.kind];
  // Runs and workouts both save through the offline queue.
  if (
    queueBehindWaitingSave(
      db,
      uid,
      `users/${uid}/${collection}`,
      source.id,
      marker
    )
  )
    return;
  await updateDocGuarded(doc(db, "users", uid, collection, source.id), marker);
}

/** The post a session links to, read from the session itself: an Undo
 *  whose queued post drained before the tap only knows the session. */
export async function readSharedActivityId(
  uid: string,
  source: ShareSource
): Promise<string | null> {
  const snap = await getDoc(
    doc(db, "users", uid, COLLECTION[source.kind], source.id)
  );
  const id = snap.exists() ? snap.data().sharedActivityId : null;
  return typeof id === "string" && id.length > 0 ? id : null;
}

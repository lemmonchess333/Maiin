/**
 * Assigning or changing the running shoe on a saved run.
 *
 * Updates `users/{uid}/runs/{runId}.shoeId` and reconciles the mileage on the
 * affected active shoes in one atomic Firestore batch so shoe totals stay in
 * sync when a runner tags an imported GPX/TCX run or corrects a mis-attributed
 * session. Retired shoes keep their historical mileage untouched.
 */
import { doc, writeBatch } from "firebase/firestore";
import { db } from "@/lib/firebase";
import { queueBehindWaitingSave } from "@/lib/offlineQueue";
import { settleWrite } from "@/lib/settleWrite";
import { shoeMovedBy } from "@/lib/shoeMileage";
import type { Shoe } from "@/hooks/useShoes";

export type ShoeMileageAlert = "warning" | "replace" | null;

export interface AssignRunShoeOptions {
  /** Shoe currently stored on the run, or null when unassigned. */
  previousShoeId: string | null;
  /** New shoe to assign, or null to clear the assignment. */
  nextShoeId: string | null;
  /** Run distance in metres. */
  distanceMeters: number;
  /** False for invalid / saved-anyway runs that should not change mileage. */
  volumeEligible: boolean;
  /** Current shoe roster for the runner. */
  shoes: readonly Shoe[];
}

/**
 * Persists a run’s shoe and moves its distance between the affected active
 * pairs in one batch. While the run itself still waits in the offline queue
 * its shoe is queued behind it, and the distance moves now all the same: the
 * finish already put it on the first pair, and nothing moves it later.
 */
export async function assignRunShoe(
  uid: string,
  runId: string,
  options: AssignRunShoeOptions
): Promise<ShoeMileageAlert> {
  const { previousShoeId, nextShoeId, distanceMeters, volumeEligible, shoes } =
    options;
  if (previousShoeId === nextShoeId) return null;

  const batch = writeBatch(db);
  const queued = queueBehindWaitingSave(db, uid, `users/${uid}/runs`, runId, {
    shoeId: nextShoeId,
  });
  if (!queued)
    batch.update(doc(db, "users", uid, "runs", runId), { shoeId: nextShoeId });

  let alert: ShoeMileageAlert = null;
  const km =
    volumeEligible && Number.isFinite(distanceMeters) && distanceMeters > 0
      ? distanceMeters / 1000
      : 0;
  const active = (id: string | null) =>
    id ? shoes.find((shoe) => shoe.id === id && !shoe.retired) : undefined;

  const previous = active(previousShoeId);
  const lighter = previous && shoeMovedBy({ ...previous }, -km);
  if (previous && lighter)
    batch.update(doc(db, "users", uid, "shoes", previous.id), lighter);

  const next = active(nextShoeId);
  const heavier = next && shoeMovedBy({ ...next }, km);
  if (next && heavier) {
    const used = next.maxKm > 0 ? heavier.totalKm / next.maxKm : 0;
    const past85 = used >= 0.85 && !next.alert85Shown;
    const past100 = used >= 1 && !next.alert100Shown;
    batch.update(doc(db, "users", uid, "shoes", next.id), {
      ...heavier,
      ...(past85 ? { alert85Shown: true } : {}),
      ...(past100 ? { alert100Shown: true } : {}),
    });
    alert = past100 ? "replace" : past85 ? "warning" : null;
  }

  // Without a signal Firestore holds the batch and sends it later, so the
  // picker is not left locked until the phone is back online.
  await settleWrite(batch.commit(), { label: "assignRunShoe" });
  return alert;
}

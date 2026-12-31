/**
 * Renaming a saved run, from its page.
 *
 * The run keeps the new name in `name`, the field its finish screen saved
 * it under. A shared run's post takes the name from the server
 * (`functions/lib/runRename.js`, run by onRunUpdated): the rules let a
 * post's author change only who sees it, and the new name passes the same
 * word filter the post's first name did.
 */
import { doc } from "firebase/firestore";
import { db } from "@/lib/firebase";
import { updateDocGuarded } from "@/lib/firestoreWrite";
import { settleWrite } from "@/lib/settleWrite";
import { queueBehindWaitingSave } from "@/lib/offlineQueue";
import { RUN_NAME_MAX } from "@/lib/runNameLimit";

/** A typed name as a run is saved under it: trimmed and cut at
 *  `RUN_NAME_MAX`, or null when nothing is left. */
export function runRenameValue(typed: string): string | null {
  const name = typed.trim().slice(0, RUN_NAME_MAX).trim();
  return name || null;
}

/**
 * Saves a run's new name, returning the name saved. The name of a run still
 * waiting in the offline queue waits behind it.
 */
export async function renameRun(
  uid: string,
  runId: string,
  typed: string
): Promise<string> {
  const name = runRenameValue(typed);
  if (!name) throw new Error("A run needs a name");
  if (queueBehindWaitingSave(db, uid, `users/${uid}/runs`, runId, { name }))
    return name;
  await settleWrite(
    updateDocGuarded(doc(db, "users", uid, "runs", runId), { name }),
    { label: "runRename" }
  );
  return name;
}

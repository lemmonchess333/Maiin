import { useEffect, useState } from "react";
import { doc, onSnapshot } from "firebase/firestore";
import { isAdminUid } from "@/lib/adminAuth";
import { captureError } from "@/lib/errorReporting";
import { db } from "@/lib/firebase";

/**
 * What the signed-in account may do on the moderation page:
 *
 *   checking   not known yet
 *   owner      in VITE_ADMIN_UIDS: all of it, and who the moderators are
 *   moderator  the owner added them, in the app
 *   removed    they were one while this was watching, and are not now
 *   none       neither
 *   unread     it couldn't be read: no connection, or a refused read
 */
export type ModeratorAccess =
  "checking" | "owner" | "moderator" | "removed" | "none" | "unread";

/**
 * Whether this account sees the moderation page and the Settings row to it.
 *
 * Read live from the account's own `users/{uid}/_engine/moderator`, which only
 * the server writes (functions/lib/moderators.js), so adding or removing
 * someone shows on their phone at once and needs no new build. It decides what
 * is shown and nothing more: the callables read the same record themselves.
 */
export function useModeratorAccess(
  uid: string | null | undefined
): ModeratorAccess {
  const owner = isAdminUid(uid);
  const [read, setRead] = useState<{
    uid: string;
    access: ModeratorAccess;
  } | null>(null);

  useEffect(() => {
    if (!uid || owner) return;
    let was = false;
    const settle = (access: ModeratorAccess) => setRead({ uid, access });
    return onSnapshot(
      doc(db, "users", uid, "_engine", "moderator"),
      // A phone with no connection answers that a record it never read is
      // not there. Only the server's word makes someone no moderator.
      { includeMetadataChanges: true },
      (snap) => {
        if (snap.data()?.role === "moderator") {
          was = true;
          settle("moderator");
        } else if (snap.metadata.fromCache) settle("unread");
        else settle(was ? "removed" : "none");
      },
      (err) => {
        captureError(err, "network", { hook: "useModeratorAccess" });
        settle("unread");
      }
    );
  }, [uid, owner]);

  if (!uid) return "none";
  if (owner) return "owner";
  return read?.uid === uid ? read.access : "checking";
}

/** Whether the moderation page is open to them. */
export const canModerate = (access: ModeratorAccess) =>
  access === "owner" || access === "moderator";

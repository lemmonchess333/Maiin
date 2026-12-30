/**
 * ONE-TIME: the shoe roles a phone kept for itself, moved to the pairs in the
 * account. Part of `phoneListsCopyUp.ts`, which says when it can go.
 */
import { doc, runTransaction, waitForPendingWrites } from "firebase/firestore";
import { isAccount } from "@/lib/accountCall";
import { db } from "@/lib/firebase";
import { readJson, readString, remove, writeJson } from "@/lib/localStore";
import { logger } from "@/lib/logger";
import { refusedForGood } from "@/lib/offlineQueue";
import { isShoeRole, type ShoeRole } from "@/lib/shoeRotation";

const rolesKey = (uid: string) => `${uid}:tropos.running.shoeRoles`;

function waitingShoeRoles(uid: string): [shoeId: string, role: ShoeRole][] {
  const kept = readJson<Record<string, unknown> | null>(rolesKey(uid), null);
  return Object.entries(kept ?? {}).flatMap(([shoeId, role]) =>
    shoeId && isShoeRole(role) ? [[shoeId, role]] : []
  );
}

/** The role this phone still holds for a pair the account has none for. */
export function waitingShoeRole(uid: string, shoeId: string): ShoeRole | null {
  return waitingShoeRoles(uid).find(([id]) => id === shoeId)?.[1] ?? null;
}

/** The pair's role is the account's business now. */
export function dropWaitingShoeRole(uid: string, shoeId: string): void {
  if (readString(rolesKey(uid)) === null) return;
  const left = waitingShoeRoles(uid).filter(([id]) => id !== shoeId);
  if (left.length > 0) writeJson(rolesKey(uid), Object.fromEntries(left));
  else remove(rolesKey(uid));
}

export async function copyShoeRolesUp(uid: string): Promise<void> {
  const waiting = waitingShoeRoles(uid);
  if (waiting.length === 0) return;
  // A pair added with no signal has to be in the account before its role.
  await waitForPendingWrites(db);
  for (const [shoeId, role] of waiting) {
    if (!isAccount(uid)) return;
    const pair = doc(db, "users", uid, "shoes", shoeId);
    try {
      await runTransaction(db, async (tx) => {
        const saved = (await tx.get(pair)).data();
        // A pair that is gone stays gone, and a role it has, or had taken
        // off it, stands.
        if (saved && !("role" in saved)) tx.update(pair, { role });
      });
    } catch (err) {
      if (!refusedForGood(err) || !isAccount(uid)) return;
      logger.warn("[shoeRolesCopyUp] shoe role refused", err);
      continue;
    }
    dropWaitingShoeRole(uid, shoeId);
  }
}

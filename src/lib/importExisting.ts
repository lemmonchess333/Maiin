/**
 * What is already in the account, for an import to leave alone.
 *
 * A file can hold sessions and meals that are here already: Tropos's own
 * export of them, or the same file picked twice. The import reads the
 * collection first and adds only what is not in it, so it has to be the
 * whole collection. This phone's copy can be missing what was saved on
 * another one, so the read is the server's, with this phone's unsent
 * writes laid over it, and an import that cannot make it does not start.
 */
import {
  collection,
  getDocsFromServer,
  query,
  where,
  type DocumentData,
} from "firebase/firestore";
import { db } from "@/lib/firebase";
import { ImportError } from "@/lib/importResult";
import { pendingDocumentWrites } from "@/lib/offlineQueue";

/** An import that could not start, or could not finish, for want of a
 *  connection. */
export class ImportConnectionError extends ImportError {
  constructor(message: string) {
    super(message);
    this.name = "ImportConnectionError";
  }
}

export async function accountDocs(
  uid: string,
  name: string,
  /** Only the documents dated in this range, both ends included. */
  days?: { from: string; to: string }
): Promise<Map<string, DocumentData>> {
  const docs = new Map<string, DocumentData>();
  const all = collection(db, "users", uid, name);
  try {
    if (typeof navigator !== "undefined" && navigator.onLine === false)
      throw new Error("offline");
    const snapshot = await getDocsFromServer(
      days
        ? query(
            all,
            where("date", ">=", days.from),
            where("date", "<=", days.to)
          )
        : all
    );
    for (const saved of snapshot.docs) docs.set(saved.id, saved.data());
  } catch {
    throw new ImportConnectionError(
      "Couldn’t check what’s already in your account. Check your connection and try again."
    );
  }
  for (const entry of pendingDocumentWrites(uid, `users/${uid}/${name}`)) {
    const saved = docs.get(entry.id);
    if (entry.merge) docs.set(entry.id, { ...saved, ...entry.data });
    else if (!saved) docs.set(entry.id, entry.data);
  }
  return docs;
}

/**
 * Whether the account holds a record, by its key, each held one answering
 * yes once: two coffees in the diary stand for two of the file's three.
 */
export function heldOnce(keys: Iterable<string>): (key: string) => boolean {
  const left = new Map<string, number>();
  for (const key of keys) left.set(key, (left.get(key) ?? 0) + 1);
  return (key) => {
    const count = left.get(key) ?? 0;
    if (count > 0) left.set(key, count - 1);
    return count > 0;
  };
}

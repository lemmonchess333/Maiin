/**
 * Batched Firestore persistence for bulk data imports (CSV & JSON backups).
 *
 * Uses Firestore `writeBatch` in chunks of 450 documents (below Firestore's
 * 500-operation ceiling), fewer where they are large, instead of sequential
 * per-document transactions + O(N²) `localStorage` queue rewrites. When
 * offline or on a transient network failure, falls back cleanly to a
 * single-pass `queueDurableWritesBatch` call so no imported records are lost.
 *
 * A batch that writes workouts marks the best-lift map stale in the same
 * commit (`liftRecordsStore.ts`): a stored map wins over a rebuild, so left
 * as it was it would never learn the imported sessions, and the workout
 * screen would celebrate a "best" an imported session already beat. Queued
 * workouts mark it as they land (`offlineQueue.ts`).
 */
import { doc, writeBatch } from "firebase/firestore";
import { db } from "@/lib/firebase";
import { stripUndefined } from "@/lib/firestoreGuards";
import { invalidateLiftRecords } from "@/lib/liftRecordsCache";
import { ImportConnectionError } from "@/lib/importExisting";
import { queueDurableWritesBatch } from "@/lib/offlineQueue";

export const BULK_IMPORT_BATCH_SIZE = 450;
/** A commit may carry 10 MiB. A run holds its route and the wire format is
 *  several times the size of the JSON, so a batch closes well before that. */
export const BULK_IMPORT_BATCH_CHARS = 1_500_000;

export interface BulkImportEntry {
  collectionPath: string;
  docId: string;
  data: Record<string, unknown>;
  /** When true, merges into existing docs (e.g. updating a date-keyed weigh-in). */
  merge?: boolean;
}

export interface BulkImportProgress {
  written: number;
  total: number;
}

const PERMANENT_ERROR_CODES = new Set([
  "permission-denied",
  "invalid-argument",
  "failed-precondition",
  "unauthenticated",
  "out-of-range",
]);

function isPermanentFirestoreError(err: unknown): boolean {
  if (!err || typeof err !== "object") return false;
  const code = (err as { code?: unknown }).code;
  if (typeof code !== "string") return false;
  const normalized = code.replace(/^firestore\//, "");
  return PERMANENT_ERROR_CODES.has(normalized);
}

/** Where each batch ends: at the most documents, or the most text. */
function batchesOf(entries: readonly BulkImportEntry[]): BulkImportEntry[][] {
  const batches: BulkImportEntry[][] = [];
  let batch: BulkImportEntry[] = [];
  let chars = 0;
  for (const entry of entries) {
    const size = JSON.stringify(entry.data).length;
    if (
      batch.length > 0 &&
      (batch.length >= BULK_IMPORT_BATCH_SIZE ||
        chars + size > BULK_IMPORT_BATCH_CHARS)
    ) {
      batches.push(batch);
      batch = [];
      chars = 0;
    }
    batch.push(entry);
    chars += size;
  }
  if (batch.length > 0) batches.push(batch);
  return batches;
}

/** What is left of an import goes to the phone's queue, which is small: a
 *  few megabytes. Full, it says so, and what is already saved stays. */
function queueRest(uid: string, entries: readonly BulkImportEntry[]): void {
  try {
    queueDurableWritesBatch(uid, entries);
  } catch {
    throw new ImportConnectionError(
      "Couldn’t finish. Check your connection and choose the file again. Nothing will be added twice."
    );
  }
}

/**
 * Commits bulk import documents via Firestore `writeBatch` (450 docs per
 * batch) with optional progress reporting, falling back to a single batched
 * durable offline enqueue when offline or on transient network errors.
 */
export async function commitBulkImportWrites(
  uid: string,
  entries: readonly BulkImportEntry[],
  onProgress?: (progress: BulkImportProgress) => void
): Promise<number> {
  const total = entries.length;
  if (total === 0) return 0;

  const isOffline =
    typeof navigator !== "undefined" && navigator.onLine === false;
  if (isOffline) {
    queueRest(uid, entries);
    onProgress?.({ written: total, total });
    return total;
  }

  const workoutsPath = `users/${uid}/workouts`;
  let written = 0;
  for (const slice of batchesOf(entries)) {
    try {
      const batch = writeBatch(db);
      for (const entry of slice) {
        const ref = doc(db, entry.collectionPath, entry.docId);
        const clean = stripUndefined(entry.data);
        if (entry.merge) {
          batch.set(ref, clean, { merge: true });
        } else {
          batch.set(ref, clean);
        }
      }
      if (slice.some((entry) => entry.collectionPath === workoutsPath))
        invalidateLiftRecords(batch, uid);
      await batch.commit();
      written += slice.length;
      onProgress?.({ written, total });
    } catch (err) {
      if (isPermanentFirestoreError(err)) {
        throw err;
      }
      // Transient connectivity loss mid-import: hand the remaining uncommitted
      // entries to the durable offline queue in one single storage write.
      queueRest(uid, entries.slice(written));
      onProgress?.({ written: total, total });
      return total;
    }
  }

  return written;
}
